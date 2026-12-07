package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

//go:embed web/* templates/*
var assets embed.FS
var idPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,160}$`)
var scriptLogID = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,160}$`)

func validRuntime(s string) bool { return s == "js" || s == "lua" }
func equal(a, b string) bool     { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

type Server struct {
	store                 *Store
	user, password, token string
}

func (s *Server) admin(r *http.Request) bool {
	u, p, ok := r.BasicAuth()
	return ok && equal(u, s.user) && equal(p, s.password)
}
func (s *Server) device(r *http.Request) bool {
	auth := r.Header.Get("Authorization")
	return s.token != "" && (equal(auth, "Bearer "+s.token) || equal(auth, "Bearer "+s.pairedBearer()))
}
func jsonOut(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func problem(w http.ResponseWriter, status int, msg string) {
	if t, ok := w.(*observedResponse); ok {
		if t.reason == "" {
			t.reason = msg
		}
		id := w.Header().Get("X-Request-ID")
		jsonOut(w, status, map[string]any{"ok": false, "error": msg + " [" + id + "]", "request_id": id})
		return
	}
	jsonOut(w, status, map[string]any{"ok": false, "error": msg})
}
func (s *Server) guard(w http.ResponseWriter, r *http.Request, deviceOK bool) bool {
	if s.admin(r) {
		if r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-BandDebug-Admin") != "1" {
			problem(w, 403, "missing admin request header")
			return false
		}
		return true
	}
	if deviceOK && s.device(r) {
		return true
	}
	if !deviceOK {
		w.Header().Set("WWW-Authenticate", `Basic realm="BandDebug", charset="UTF-8"`)
	}
	authDiagnostic(w, r)
	problem(w, 401, "authentication required")
	return false
}
func method(w http.ResponseWriter, r *http.Request, m string) bool {
	if r.Method != m {
		w.Header().Set("Allow", m)
		problem(w, 405, "method not allowed")
		return false
	}
	return true
}
func readJSON(w http.ResponseWriter, r *http.Request, dst any, max int64) error {
	r.Body = http.MaxBytesReader(w, r.Body, max)
	dec := json.NewDecoder(r.Body)
	if e := dec.Decode(dst); e != nil {
		return e
	}
	var extra any
	if e := dec.Decode(&extra); e != io.EOF {
		return errors.New("expected one JSON document")
	}
	return nil
}
func writeErr(w http.ResponseWriter, e error) {
	log.Print("storage error: ", e)
	if errors.Is(e, errCapacity) {
		problem(w, 507, e.Error())
	} else {
		problem(w, 503, "storage write unavailable")
	}
}
func (s *Server) script(w http.ResponseWriter, r *http.Request) {
	if !method(w, r, "GET") || !s.guard(w, r, true) {
		return
	}
	runtime := r.URL.Query().Get("runtime")
	if !validRuntime(runtime) {
		problem(w, 400, "runtime must be js or lua")
		return
	}
	v := s.store.current(runtime)
	if v == nil {
		detail(w, "认证通过，当前无待同步脚本")
		jsonOut(w, 200, map[string]any{"script_id": nil})
		return
	}
	detail(w, "认证通过，已返回脚本")
	jsonOut(w, 200, v)
}
func (s *Server) publish(w http.ResponseWriter, r *http.Request) {
	if !s.guard(w, r, false) {
		return
	}
	switch r.Method {
	case "GET":
		runtime := r.URL.Query().Get("runtime")
		if !validRuntime(runtime) {
			problem(w, 400, "invalid runtime")
			return
		}
		jsonOut(w, 200, s.store.versions(runtime))
	case "POST":
		var v Script
		if e := readJSON(w, r, &v, 256*1024); e != nil {
			problem(w, 400, "invalid script JSON")
			return
		}
		v.Name = strings.TrimSpace(v.Name)
		if !validRuntime(v.Runtime) || v.Name == "" || len([]rune(v.Name)) > 100 || strings.TrimSpace(v.Code) == "" || (v.Runtime == "js" && len(utf16.Encode([]rune(v.Code))) > 16000) || (v.Runtime == "lua" && len(v.Code) > 24000) {
			problem(w, 400, "invalid runtime/name/code or client size limit (JS 16000 UTF-16 units; Lua 24000 bytes)")
			return
		}
		b := make([]byte, 16)
		if _, e := rand.Read(b); e != nil {
			problem(w, 500, "ID generation failed")
			return
		}
		v.ID = hex.EncodeToString(b)
		v.PublishedAt = time.Now().UnixMilli()
		if e := s.store.publish(v); e != nil {
			writeErr(w, e)
			return
		}
		jsonOut(w, 201, v)
	case "DELETE":
		runtime := r.URL.Query().Get("runtime")
		if !validRuntime(runtime) {
			problem(w, 400, "invalid runtime")
			return
		}
		if e := s.store.clear(runtime); e != nil {
			writeErr(w, e)
			return
		}
		jsonOut(w, 200, map[string]bool{"ok": true})
	default:
		problem(w, 405, "method not allowed")
	}
}
func filter(r *http.Request) Filter {
	q := r.URL.Query()
	return Filter{q.Get("source"), q.Get("level"), q.Get("script_id"), q.Get("run_id"), q.Get("q")}
}
func (s *Server) logs(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case "GET":
		if !s.guard(w, r, false) {
			return
		}
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit < 1 || limit > 500 {
			limit = 100
		}
		before, _ := strconv.Atoi(r.URL.Query().Get("before"))
		rows, next := s.store.query(filter(r), limit, before)
		jsonOut(w, 200, map[string]any{"logs": rows, "next_before": next})
	case "POST":
		if !s.guard(w, r, true) {
			return
		}
		var b struct {
			Source string `json:"source"`
			Logs   []Log  `json:"logs"`
		}
		if e := readJSON(w, r, &b, 2<<20); e != nil || len(b.Logs) == 0 || len(b.Logs) > 200 {
			problem(w, 400, "invalid log batch (1–200 records, max 2 MiB)")
			return
		}
		now := time.Now().UnixMilli()
		for i := range b.Logs {
			l := &b.Logs[i]
			if l.Source == "" {
				l.Source = b.Source
			}
			if (l.Source != "lua" && l.Source != "quickapp" && l.Source != "plugin") || (b.Source != "" && b.Source != l.Source) || !idPattern.MatchString(l.RunID) || !scriptLogID.MatchString(l.ScriptID) || l.Seq < 1 || l.Seq > 9007199254740991 || l.Timestamp < 0 || len(l.Level) == 0 || len(l.Level) > 32 || len(l.Message) > 4096 || len(l.Data) > 65536 {
				problem(w, 400, fmt.Sprintf("invalid log record %d", i))
				return
			}
			l.ReceivedAt = now
			if l.Data == nil {
				l.Data = json.RawMessage("null")
			}
		}
		n, e := s.store.ingest(b.Logs)
		if e != nil {
			writeErr(w, e)
			return
		}
		detail(w, fmt.Sprintf("日志已持久化：新增 %d，重复 %d", n, len(b.Logs)-n))
		jsonOut(w, 200, map[string]any{"ok": true, "accepted": n, "duplicates": len(b.Logs) - n})
	default:
		problem(w, 405, "method not allowed")
	}
}
func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	if !method(w, r, "GET") || !s.guard(w, r, false) {
		return
	}
	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="banddebug-logs.jsonl"`)
	enc := json.NewEncoder(w)
	f := filter(r)
	for _, l := range s.store.snapshot() {
		if f.match(l) {
			if e := enc.Encode(l); e != nil {
				return
			}
		}
	}
}
func (s *Server) handler() http.Handler {
	m := http.NewServeMux()
	history := openRequests(filepath.Dir(s.store.f.Name()))
	m.HandleFunc("/api/debug/admin/requests", func(w http.ResponseWriter, r *http.Request) {
		if method(w, r, "GET") && s.guard(w, r, false) {
			if id := r.URL.Query().Get("id"); id != "" {
				if row, ok := history.detail(id); ok {
					jsonOut(w, 200, row)
				} else {
					problem(w, 404, "request record not found")
				}
				return
			}
			history.page(w, r)
		}
	})
	m.HandleFunc("/api/debug/admin/automation", func(w http.ResponseWriter, r *http.Request) {
		if !method(w, r, "GET") || !s.guard(w, r, false) {
			return
		}
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit < 1 || limit > 100 {
			limit = 50
		}
		logs, _ := s.store.query(Filter{Source: "quickapp"}, min(limit*4, 400), 0)
		var status, lifecycle any
		relevant := make([]Log, 0, limit)
		for _, row := range logs {
			if status == nil && row.Message == "device.status" {
				status = row
			}
			if lifecycle == nil && (row.Message == "lifecycle.hide" || row.Message == "lifecycle.show") {
				lifecycle = row
			}
			if row.Message == "device.status" || strings.HasPrefix(row.Message, "lifecycle.") || strings.HasPrefix(row.Message, "background.") || strings.HasPrefix(row.Message, "automation.") {
				relevant = append(relevant, row)
				if len(relevant) == limit {
					break
				}
			}
			if status != nil && lifecycle != nil {
				if len(relevant) >= limit {
					break
				}
			}
		}
		current := s.store.current("js")
		var task any
		if current != nil {
			task = map[string]any{"script_id": current.ID, "name": current.Name, "runtime": current.Runtime, "published_at": current.PublishedAt}
		}
		poll, upload, trace := history.automationTrace(8)
		jsonOut(w, 200, map[string]any{"server_time": time.Now().UTC(), "task": task, "device_status": status, "lifecycle": lifecycle, "device_logs": relevant, "last_poll": poll, "last_upload": upload, "request_trace": trace})
	})
	m.HandleFunc("/debug/data", s.debugData)
	registerProbes(m)
	s.registerPairing(m)
	m.HandleFunc("/api/debug/auth/check", func(w http.ResponseWriter, r *http.Request) {
		if !method(w, r, "GET") {
			return
		}
		if !s.device(r) {
			authDiagnostic(w, r)
			problem(w, 401, "设备凭据未获授权")
			return
		}
		jsonOut(w, 200, map[string]bool{"authenticated": true})
	})
	m.HandleFunc("/api/debug/script", s.script)
	m.HandleFunc("/api/debug/admin/scripts", s.publish)
	m.HandleFunc("/api/debug/logs", s.logs)
	m.HandleFunc("/api/debug/export", s.export)
	m.HandleFunc("/api/debug/stats", func(w http.ResponseWriter, r *http.Request) {
		if method(w, r, "GET") && s.guard(w, r, false) {
			jsonOut(w, 200, s.store.stats())
		}
	})
	m.HandleFunc("/api/debug/templates", func(w http.ResponseWriter, r *http.Request) {
		if !method(w, r, "GET") || !s.guard(w, r, false) {
			return
		}
		out, err := loadTemplates()
		if err != nil {
			log.Print(err)
			problem(w, 500, "template catalog unavailable")
			return
		}
		jsonOut(w, 200, out)
	})
	m.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		if method(w, r, "GET") {
			jsonOut(w, 200, map[string]bool{"ok": true})
		}
	})
	web, _ := fs.Sub(assets, "web")
	files := http.FileServer(http.FS(web))
	m.HandleFunc("/debug/", func(w http.ResponseWriter, r *http.Request) {
		if s.guard(w, r, false) {
			http.StripPrefix("/debug", files).ServeHTTP(w, r)
		}
	})
	m.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			problem(w, 404, "unknown API")
			return
		}
		if !s.guard(w, r, false) {
			return
		}
		files.ServeHTTP(w, r)
	})
	audited := s.observeRequests(m, history)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		audited.ServeHTTP(w, r)
	})
}
func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
func main() {
	password := os.Getenv("BD_ADMIN_PASSWORD")
	token := os.Getenv("BD_DEVICE_TOKEN")
	if len(password) < 12 || len(token) < 24 || password == token {
		log.Fatal("set distinct BD_ADMIN_PASSWORD (>=12 chars) and BD_DEVICE_TOKEN (>=24 chars)")
	}
	mb, e := strconv.ParseInt(env("BD_MAX_STORE_MB", "128"), 10, 64)
	if e != nil || mb < 1 || mb > 1024 {
		log.Fatal("BD_MAX_STORE_MB must be 1–1024")
	}
	store, e := openStore(env("BD_DATA_DIR", "./data"), mb<<20)
	if e != nil {
		log.Fatal(e)
	}
	defer store.Close()
	s := &Server{store, env("BD_ADMIN_USER", "admin"), password, token}
	addr := env("BD_ADDR", "127.0.0.1:8080")
	log.Printf("BandDebug Web listening on %s", addr)
	srv := &http.Server{Addr: addr, Handler: s.handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 4 * time.Minute, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	log.Fatal(srv.ListenAndServe())
}
