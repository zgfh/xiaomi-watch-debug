package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

var probeID = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")

func registerProbes(m *http.ServeMux) {
	var mu sync.Mutex
	var window time.Time
	var count int
	slots := make(chan struct{}, 8)
	for _, name := range []string{"ping", "echo", "size", "delay", "status", "sse"} {
		m.HandleFunc("/api/debug/"+name, func(w http.ResponseWriter, r *http.Request) {
			now := time.Now()
			mu.Lock()
			if now.Sub(window) >= time.Minute {
				window = now
				count = 0
			}
			count++
			limited := count > 180
			mu.Unlock()
			if limited {
				http.Error(w, "rate limit", 429)
				return
			}
			select {
			case slots <- struct{}{}:
				defer func() { <-slots }()
			default:
				http.Error(w, "busy", 429)
				return
			}
			id := r.Header.Get("X-Test-ID")
			if !probeID.MatchString(id) {
				id = "unknown"
			}
			mode := r.Header.Get("X-Debug-Test")
			switch mode {
			case "native", "simple", "native-fetch":
			default:
				mode = "unknown"
			}
			code := 200
			defer func() {
				log.Printf("fetch_probe received=%s id=%s mode=%s endpoint=%s status=%d elapsed_ms=%d", now.UTC().Format(time.RFC3339Nano), id, mode, name, code, time.Since(now).Milliseconds())
			}()
			fail := func(status int) { code = status; http.Error(w, http.StatusText(status), status) }
			if r.Method != "GET" && !(name == "echo" && r.Method == "POST") {
				fail(405)
				return
			}
			w.Header().Set("X-Test-ID", id)
			switch name {
			case "ping":
				fmt.Fprintf(w, "BandDebug ping %s", now.UTC().Format(time.RFC3339Nano))
			case "echo":
				payload := struct {
					Source    string `json:"source"`
					Message   string `json:"message"`
					Timestamp int64  `json:"timestamp"`
				}{}
				if r.Method == "POST" {
					b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
					if err != nil {
						fail(413)
						return
					}
					if json.Unmarshal(b, &payload) != nil {
						fail(400)
						return
					}
				}
				jsonOut(w, 200, map[string]any{"id": id, "test": mode, "value": r.URL.Query().Get("value"), "body": payload})
			case "size", "delay", "status":
				key := map[string]string{"size": "bytes", "delay": "ms", "status": "code"}[name]
				n, err := strconv.Atoi(r.URL.Query().Get(key))
				if err != nil || n < 0 {
					fail(400)
					return
				}
				switch name {
				case "size":
					if n > 32768 {
						fail(400)
						return
					}
					io.WriteString(w, strings.Repeat("0123456789abcdef", (n+15)/16)[:n])
				case "delay":
					if n > 5000 {
						fail(400)
						return
					}
					select {
					case <-time.After(time.Duration(n) * time.Millisecond):
						io.WriteString(w, "delay complete")
					case <-r.Context().Done():
						code = 499
					}
				case "status":
					if n != 404 && n != 500 {
						fail(400)
						return
					}
					fail(n)
				}
			case "sse":
				w.Header().Set("Content-Type", "text/event-stream")
				w.Header().Set("X-Accel-Buffering", "no")
				for i := 1; i <= 3; i++ {
					fmt.Fprintf(w, "event: probe\ndata: %d\n\n", i)
					if err := http.NewResponseController(w).Flush(); err != nil {
						code = 499
						return
					}
					if i < 3 {
						select {
						case <-r.Context().Done():
							code = 499
							return
						case <-time.After(250 * time.Millisecond):
						}
					}
				}
			}
		})
	}
}
