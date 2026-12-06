package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type flushWriter struct {
	header http.Header
	flush  chan struct{}
	body   strings.Builder
	code   int
}

func (w *flushWriter) Header() http.Header            { return w.header }
func (w *flushWriter) WriteHeader(code int)           { w.code = code }
func (w *flushWriter) Write(data []byte) (int, error) { return w.body.Write(data) }
func (w *flushWriter) Flush()                         { w.flush <- struct{}{} }

func TestDebugDataDurationAndStream(t *testing.T) {
	for _, tc := range []struct {
		input string
		want  time.Duration
	}{
		{"", 90 * time.Second},
		{"1", time.Second},
		{"180", 180 * time.Second},
	} {
		got, err := debugDataDuration(tc.input)
		if err != nil || got != tc.want {
			t.Fatalf("debugDataDuration(%q) = %v, %v, want %v", tc.input, got, err, tc.want)
		}
	}
	for _, invalid := range []string{"0", "181", "x"} {
		if _, err := debugDataDuration(invalid); err == nil {
			t.Fatalf("debugDataDuration(%q) accepted invalid value", invalid)
		}
	}

	_, server, _ := setup(t)
	response := req(server, "GET", "/debug/data?seconds=1", "", "", false)
	status(t, response, 200)
	if !response.Flushed || !strings.Contains(response.Body.String(), "tick=0") {
		t.Fatalf("stream did not flush its first chunk: flushed=%v body=%q", response.Flushed, response.Body.String())
	}
	if response.Header().Get("Content-Type") != "text/plain; charset=utf-8" {
		t.Fatalf("unexpected content type: %s", response.Header().Get("Content-Type"))
	}
}

func TestDebugDataStopsWhenClientDisconnects(t *testing.T) {
	_, server, _ := setup(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	request := httptest.NewRequest("GET", "/debug/data?seconds=90", nil).WithContext(ctx)
	writer := &flushWriter{header: make(http.Header), flush: make(chan struct{}, 2)}
	done := make(chan struct{})
	go func() {
		server.handler().ServeHTTP(writer, request)
		close(done)
	}()
	select {
	case <-writer.flush:
		cancel()
	case <-time.After(time.Second):
		t.Fatal("stream did not flush immediately")
	}
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("stream did not stop after client disconnect")
	}
	if writer.code != 200 || !strings.Contains(writer.body.String(), "tick=0") {
		t.Fatalf("unexpected response after disconnect: status=%d body=%q", writer.code, writer.body.String())
	}
}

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
