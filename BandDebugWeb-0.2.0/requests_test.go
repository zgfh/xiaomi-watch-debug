package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRequestDetailsAndPrivacy(t *testing.T) {
	_, s, _ := setup(t)
	handler := s.handler()
	call := func(method, path, body string, admin bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Example", "my-test-header")
		r.Header.Set("Cookie", "test_cookie_secret")
		if admin {
			r.SetBasicAuth("admin", testPass)
			r.Header.Set("X-BandDebug-Admin", "1")
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	w := call("POST", "/api/debug/echo?value=hello&token=privateQuery", `{"message":"中文","private_token":"privateBody"}`, false)
	status(t, w, 200)
	id := w.Header().Get("X-Request-ID")
	bad := call("GET", "/api/debug/auth/check", "", false)
	status(t, bad, 401)
	status(t, call("GET", "/api/debug/admin/requests", "", false), 401)
	handler = s.handler()
	query := func(path string) []requestEntry {
		w := call("GET", "/api/debug/admin/requests?"+path, "", true)
		status(t, w, 200)
		var page struct{ Rows []requestEntry }
		if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
			t.Fatal(err)
		}
		for _, sensitive := range []string{"privateBody", "privateQuery", "test_cookie_secret", testToken, testPass} {
			if strings.Contains(w.Body.String(), sensitive) {
				t.Fatal("credentials leaked")
			}
		}
		return page.Rows
	}
	rows := query("filter=" + id)
	if len(rows) != 1 {
		t.Fatal("missing request after reopening journal")
	}
	row := rows[0]
	if row.InHeader["X-Example"] != "my-test-header" || row.Params["value"] != "hello" || row.Status != 200 || !strings.Contains(row.InBody, "中文") || !strings.Contains(row.OutBody, "中文") {
		t.Fatal("incomplete details")
	}
	rows = query("errors=1&filter=" + bad.Header().Get("X-Request-ID"))
	if len(rows) != 1 || !strings.Contains(rows[0].Reason, "缺少") {
		t.Fatal("missing auth diagnosis")
	}
	w = call(http.MethodPost, "/api/debug/admin/pair", "", true)
	var pair pairing
	json.Unmarshal(w.Body.Bytes(), &pair)
	call("POST", "/api/debug/pair", `{"code":"`+pair.Code+`"}`, false)
	repeat := call("POST", "/api/debug/pair", `{"code":"`+pair.Code+`"}`, false)
	status(t, repeat, 401)
	row = query("filter=" + repeat.Header().Get("X-Request-ID"))[0]
	if row.Reason != "配对码已兑换" || strings.Contains(row.InBody, pair.Code) {
		t.Fatal("pair replay not diagnosed safely")
	}
	detail := call("GET", "/api/debug/admin/requests?id="+id, "", true)
	status(t, detail, 200)
	if !strings.Contains(detail.Body.String(), "request_bytes") || !strings.Contains(detail.Body.String(), "response_headers") || strings.Contains(detail.Body.String(), "privateBody") {
		t.Fatal("full request detail missing or sensitive content leaked")
	}
}

func TestAutomationDiagnostics(t *testing.T) {
	_, s, _ := setup(t)
	status(t, req(s, "GET", "/api/debug/admin/automation", "", "", false), 401)
	status(t, req(s, "POST", "/api/debug/admin/scripts", `{"runtime":"js","name":"probe","code":"secret script body"}`, "admin", true), 201)
	status(t, req(s, "POST", "/api/debug/logs", logBody("quickapp", 1), "device", false), 200)
	w := req(s, "GET", "/api/debug/admin/automation?limit=10", "", "admin", false)
	status(t, w, 200)
	for _, field := range []string{`"task"`, `"device_logs"`, `"last_poll"`, `"last_upload"`, `"request_trace"`, `"published_at"`} {
		if !strings.Contains(w.Body.String(), field) {
			t.Fatalf("missing %s in diagnostics", field)
		}
	}
	if strings.Contains(w.Body.String(), "secret script body") {
		t.Fatal("automation diagnostics exposed executable source")
	}
}
