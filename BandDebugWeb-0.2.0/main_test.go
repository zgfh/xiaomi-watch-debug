package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const testToken = "device-test-token-123456789"
const testPass = "admin-test-pass-123"

func setup(t *testing.T) (*Store, *Server, string) {
	t.Helper()
	dir := t.TempDir()
	s, e := openStore(dir, 8<<20)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { s.Close() })
	return s, &Server{s, "admin", testPass, testToken}, dir
}
func req(s *Server, method, path, body, role string, csrf bool) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if role == "admin" {
		r.SetBasicAuth("admin", testPass)
	} else if role == "device" {
		r.Header.Set("Authorization", "Bearer "+testToken)
	}
	if csrf {
		r.Header.Set("X-BandDebug-Admin", "1")
	}
	w := httptest.NewRecorder()
	s.handler().ServeHTTP(w, r)
	return w
}
func status(t *testing.T, w *httptest.ResponseRecorder, n int) {
	t.Helper()
	if w.Code != n {
		t.Fatalf("status=%d expected=%d body=%s", w.Code, n, w.Body.String())
	}
}
func TestAuth(t *testing.T) {
	_, s, _ := setup(t)
	status(t, req(s, "GET", "/", "", "", false), 401)
	status(t, req(s, "GET", "/", "", "admin", false), 200)
	status(t, req(s, "GET", "/api/debug/script?runtime=js", "", "", false), 401)
	status(t, req(s, "GET", "/api/debug/logs", "", "device", false), 401)
	status(t, req(s, "POST", "/api/debug/admin/scripts", `{}`, "device", false), 401)
	status(t, req(s, "POST", "/api/debug/admin/scripts", `{}`, "admin", false), 403)
	status(t, req(s, "GET", "/healthz", "", "", false), 200)
}
func TestScripts(t *testing.T) {
	_, s, _ := setup(t)
	w := req(s, "GET", "/api/debug/script?runtime=js", "", "device", false)
	status(t, w, 200)
	if !strings.Contains(w.Body.String(), `"script_id":null`) {
		t.Fatal(w.Body.String())
	}
	var ids []string
	for _, rt := range []string{"js", "lua", "js"} {
		w = req(s, "POST", "/api/debug/admin/scripts", `{"runtime":"`+rt+`","name":"test","code":"log('ok')"}`, "admin", true)
		status(t, w, 201)
		var v Script
		json.Unmarshal(w.Body.Bytes(), &v)
		if !idPattern.MatchString(v.ID) {
			t.Fatal(v)
		}
		ids = append(ids, v.ID)
	}
	if ids[0] == ids[2] {
		t.Fatal("reused ID")
	}
	w = req(s, "GET", "/api/debug/script?runtime=lua", "", "device", false)
	if !strings.Contains(w.Body.String(), ids[1]) {
		t.Fatal(w.Body.String())
	}
	w = req(s, "GET", "/api/debug/admin/scripts?runtime=js", "", "admin", false)
	var h []Script
	json.Unmarshal(w.Body.Bytes(), &h)
	if len(h) != 2 || h[0].ID != ids[2] {
		t.Fatal(h)
	}
	status(t, req(s, "DELETE", "/api/debug/admin/scripts?runtime=js", "", "admin", true), 200)
	if s.store.current("js") != nil || s.store.current("lua") == nil {
		t.Fatal("clear wrong runtime")
	}
}
func logBody(src string, seq int) string {
	b, _ := json.Marshal(map[string]any{"source": src, "logs": []Log{{Source: src, RunID: "run-a", ScriptID: "script-a", Seq: int64(seq), Timestamp: 1700000000000, Level: "INFO", Message: "callback", Data: json.RawMessage(`{"raw":123,"visibility":"hide"}`)}}})
	return string(b)
}
func TestLogAckAndDedup(t *testing.T) {
	st, s, _ := setup(t)
	for _, src := range []string{"lua", "quickapp", "plugin"} {
		for i := 0; i < 2; i++ {
			w := req(s, "POST", "/api/debug/logs", logBody(src, 1), "device", false)
			status(t, w, 200)
			if i == 1 && !strings.Contains(w.Body.String(), `"duplicates":1`) {
				t.Fatal(w.Body.String())
			}
		}
	}
	if len(st.logs) != 3 {
		t.Fatal(st.logs)
	}
	bad := strings.Replace(logBody("lua", 2), `"seq":2`, `"seq":0`, 1)
	status(t, req(s, "POST", "/api/debug/logs", bad, "device", false), 400)
	w := req(s, "GET", "/api/debug/logs?source=lua&q=visibility", "", "admin", false)
	status(t, w, 200)
	var out struct{ Logs []Log }
	json.Unmarshal(w.Body.Bytes(), &out)
	if len(out.Logs) != 1 || out.Logs[0].ReceivedAt == 0 {
		t.Fatal(out)
	}
}
func TestPersistence(t *testing.T) {
	st, s, dir := setup(t)
	status(t, req(s, "POST", "/api/debug/logs", logBody("lua", 1), "device", false), 200)
	status(t, req(s, "POST", "/api/debug/admin/scripts", `{"runtime":"lua","name":"test","code":"log(1)"}`, "admin", true), 201)
	if _, e := openStore(dir, 8<<20); e == nil {
		t.Fatal("second writer allowed")
	}
	st.Close()
	f, e := os.OpenFile(filepath.Join(dir, "events.jsonl"), os.O_APPEND|os.O_WRONLY, 0600)
	if e != nil {
		t.Fatal(e)
	}
	f.WriteString(`{"kind":"logs"`)
	f.Close()
	re, e := openStore(dir, 8<<20)
	if e != nil {
		t.Fatal(e)
	}
	defer re.Close()
	if len(re.logs) != 1 || re.current("lua") == nil {
		t.Fatal("recovery failed")
	}
	if n, e := re.ingest(st.logs); n != 0 || e != nil {
		t.Fatal(n, e)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "events.jsonl")); !bytes.HasSuffix(b, []byte("\n")) {
		t.Fatal("torn tail not repaired")
	}
}
func TestFiltersPaginationExport(t *testing.T) {
	_, s, _ := setup(t)
	for i := 1; i <= 5; i++ {
		status(t, req(s, "POST", "/api/debug/logs", logBody("lua", i), "device", false), 200)
	}
	w := req(s, "GET", "/api/debug/logs?limit=2", "", "admin", false)
	var o struct {
		Logs []Log `json:"logs"`
		Next int   `json:"next_before"`
	}
	json.Unmarshal(w.Body.Bytes(), &o)
	if len(o.Logs) != 2 || o.Logs[0].Seq != 5 || o.Next != 3 {
		t.Fatal(o)
	}
	w = req(s, "GET", "/api/debug/logs?limit=2&before=3", "", "admin", false)
	json.Unmarshal(w.Body.Bytes(), &o)
	if len(o.Logs) != 2 || o.Logs[0].Seq != 3 {
		t.Fatal(o)
	}
	w = req(s, "GET", "/api/debug/export?source=lua", "", "admin", false)
	status(t, w, 200)
	if bytes.Count(w.Body.Bytes(), []byte("\n")) != 5 {
		t.Fatal(w.Body.String())
	}
}
func TestLimits(t *testing.T) {
	st, s, _ := setup(t)
	for _, rt := range []string{"js", "lua"} {
		b, _ := json.Marshal(Script{Runtime: rt, Name: "large", Code: strings.Repeat("中", 16001)})
		status(t, req(s, "POST", "/api/debug/admin/scripts", string(b), "admin", true), 400)
	}
	st.max = 1
	status(t, req(s, "POST", "/api/debug/logs", logBody("lua", 1), "device", false), 507)
	if len(st.logs) != 0 {
		t.Fatal("ack without persistence")
	}
}
func TestInvalidInputs(t *testing.T) {
	_, s, _ := setup(t)
	status(t, req(s, "GET", "/api/debug/script?runtime=wrong", "", "device", false), 400)
	status(t, req(s, "POST", "/api/debug/logs", `{"source":"lua","logs":[null]}`, "device", false), 400)
	status(t, req(s, "POST", "/api/debug/logs", logBody("lua", 1)+` {}`, "device", false), 400)
	status(t, req(s, "GET", "/api/debug/templates", "", "admin", false), 200)
	status(t, req(s, "GET", "/api/debug/missing", "", "admin", false), 404)
}

func TestPreviousLuaFixture(t *testing.T) {
	_, s, _ := setup(t)
	raw, e := os.ReadFile("testdata/lua-fixture.txt")
	if e != nil {
		t.Fatal(e)
	}
	lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
	var logs []json.RawMessage
	for _, line := range lines[1 : len(lines)-1] {
		if !json.Valid([]byte(line)) {
			t.Fatal("invalid fixture")
		}
		logs = append(logs, json.RawMessage(line))
	}
	b, _ := json.Marshal(map[string]any{"source": "lua", "logs": logs})
	w := req(s, "POST", "/api/debug/logs", string(b), "device", false)
	status(t, w, 200)
	if len(s.store.logs) != len(logs) {
		t.Fatal("fixture record count mismatch")
	}
	status(t, req(s, "POST", "/api/debug/logs", string(b), "device", false), 200)
	if len(s.store.logs) != len(logs) {
		t.Fatal("duplicate fixture records")
	}
	t.Logf("Accepted all %d previous Lua fixture records", len(logs))
}
