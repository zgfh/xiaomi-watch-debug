package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublicProbes(t *testing.T) {
	m := http.NewServeMux()
	registerProbes(m)
	for _, tc := range []struct {
		path string
		code int
		size int
	}{{"size?bytes=16384", 200, 16384}, {"size?bytes=999999", 400, -1}, {"delay?ms=6000", 400, -1}, {"status?code=500", 500, -1}, {"sse", 200, -1}, {"echo?value=ok", 200, -1}} {
		r := httptest.NewRequest("GET", "/api/debug/"+tc.path, nil)
		r.Header.Set("Authorization", "Bearer private-value")
		w := httptest.NewRecorder()
		m.ServeHTTP(w, r)
		if w.Code != tc.code || tc.size >= 0 && w.Body.Len() != tc.size || strings.Contains(w.Body.String(), "private-value") {
			t.Fatal(tc.path, w.Code, w.Body.Len())
		}
	}
}
