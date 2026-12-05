package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPairing(t *testing.T) {
	_, s, _ := setup(t)
	h := s.handler()
	send := func(path, body string, admin bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		if admin {
			r.SetBasicAuth("admin", testPass)
			r.Header.Set("X-BandDebug-Admin", "1")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	issue := func() string {
		w := send("/api/debug/admin/pair", "", true)
		status(t, w, 200)
		var reply struct{ Code string }
		if json.Unmarshal(w.Body.Bytes(), &reply) != nil || len(reply.Code) != 4 {
			t.Fatal("invalid code")
		}
		return reply.Code
	}
	use := func(code string) *httptest.ResponseRecorder {
		return send("/api/debug/pair", `{"code":"`+code+`"}`, false)
	}
	status(t, send("/api/debug/admin/pair", "", false), 401)
	code := issue()
	wrong := "0000"
	if code == wrong {
		wrong = "0001"
	}
	for i := 0; i < 5; i++ {
		status(t, use(wrong), 401)
	}
	status(t, use(code), 401)
	code = issue()
	w := use(code)
	status(t, w, 200)
	status(t, use(code), 401)
	var reply struct{ Token string }
	if json.Unmarshal(w.Body.Bytes(), &reply) != nil || reply.Token == testToken {
		t.Fatal("invalid credential")
	}
	r := httptest.NewRequest("GET", "/api/debug/script?runtime=js", nil)
	r.Header.Set("Authorization", "Bearer "+reply.Token)
	if !s.device(r) || s.admin(r) {
		t.Fatal("incorrect device access")
	}
	r.Header.Set("Authorization", "Bearer "+testToken)
	if !s.device(r) {
		t.Fatal("legacy token rejected")
	}
}

func TestAdminPageCodeSurvivesRestart(t *testing.T) {
	store, s, dir := setup(t)
	read := func(admin bool) string {
		w := req(s, "GET", "/api/debug/admin/pair", "", "", false)
		if !admin {
			status(t, w, 401)
			return ""
		}
		w = req(s, "GET", "/api/debug/admin/pair", "", "admin", false)
		status(t, w, 200)
		var reply struct{ Code string }
		if json.Unmarshal(w.Body.Bytes(), &reply) != nil || len(reply.Code) != 4 {
			t.Fatal("missing current code")
		}
		return reply.Code
	}
	read(false)
	first := read(true)
	if first != read(true) {
		t.Fatal("refresh changed code")
	}
	store.Close()
	reopened, err := openStore(dir, 8<<20)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	s.store = reopened
	if first != read(true) {
		t.Fatal("restart changed code")
	}
}

func TestDeviceCredentialCheck(t *testing.T) {
	_, s, _ := setup(t)
	path := "/api/debug/auth/check"
	status(t, req(s, "GET", path, "", "", false), 401)
	status(t, req(s, "GET", path, "", "admin", false), 401)
	w := req(s, "GET", path, "", "device", false)
	status(t, w, 200)
	if !strings.Contains(w.Body.String(), `"authenticated":true`) {
		t.Fatal("device not verified")
	}
}
