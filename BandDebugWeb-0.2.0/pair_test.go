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
