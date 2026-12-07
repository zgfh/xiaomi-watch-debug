package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const captureLimit = 96 << 10
const segmentRows = 500

type requestEntry struct {
	Seq       int64             `json:"seq"`
	ID        string            `json:"id"`
	At        time.Time         `json:"at"`
	Method    string            `json:"method"`
	Path      string            `json:"path"`
	Status    int               `json:"status"`
	MS        int64             `json:"ms"`
	Reason    string            `json:"reason"`
	Params    map[string]string `json:"params"`
	InHeader  map[string]string `json:"request_headers"`
	InBody    string            `json:"request_body"`
	InBytes   int64             `json:"request_bytes"`
	InCut     bool              `json:"request_truncated"`
	OutHeader map[string]string `json:"response_headers"`
	OutBody   string            `json:"response_body"`
	OutBytes  int64             `json:"response_bytes"`
	OutCut    bool              `json:"response_truncated"`
}

type requestHistory struct {
	mu        sync.Mutex
	path      string
	rows      []requestEntry
	current   int
	next      int64
	diskError error
}

func openRequests(dir string) *requestHistory {
	h := &requestHistory{path: filepath.Join(dir, "requests.jsonl")}
	for _, p := range []string{h.path + ".1", h.path} {
		b, e := os.ReadFile(p)
		if os.IsNotExist(e) {
			continue
		}
		if e != nil {
			h.diskError = e
			continue
		}
		for _, line := range bytes.Split(b, []byte{'\n'}) {
			var row requestEntry
			if len(line) == 0 || json.Unmarshal(line, &row) != nil {
				continue
			}
			h.rows = append(h.rows, row)
			if row.Seq > h.next {
				h.next = row.Seq
			}
			if p == h.path {
				h.current++
			}
		}
	}
	return h
}
func (h *requestHistory) add(row requestEntry) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.next++
	row.Seq = h.next
	if len(h.rows) >= 2*segmentRows {
		h.rows[0] = requestEntry{}
		h.rows = h.rows[1:]
	}
	h.rows = append(h.rows, row)
	var err error
	if h.current >= segmentRows {
		err = os.Rename(h.path, h.path+".1")
		if err == nil {
			h.current = 0
		}
	}
	if err == nil {
		var f *os.File
		f, err = os.OpenFile(h.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
		if err == nil {
			err = json.NewEncoder(f).Encode(row)
			ce := f.Close()
			if err == nil {
				err = ce
			}
			if err == nil {
				h.current++
			}
		}
	}
	if err != nil && h.diskError == nil {
		log.Print("request history: ", err)
	}
	h.diskError = err
}
func (h *requestHistory) page(w http.ResponseWriter, r *http.Request) {
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	onlyErrors := r.URL.Query().Get("errors") == "1"
	filter := r.URL.Query().Get("filter")
	h.mu.Lock()
	rows := make([]requestEntry, 0, 20)
	var next int64
	for i := len(h.rows) - 1; i >= 0; i-- {
		v := h.rows[i]
		if before > 0 && v.Seq >= before || onlyErrors && v.Status < 400 || filter != "" && !strings.Contains(v.Path, filter) && v.ID != filter {
			continue
		}
		if len(rows) == cap(rows) {
			next = rows[len(rows)-1].Seq
			break
		}
		v.InBody = clip(v.InBody, 4096)
		v.OutBody = clip(v.OutBody, 4096)
		rows = append(rows, v)
	}
	degraded := h.diskError != nil
	h.mu.Unlock()
	jsonOut(w, 200, map[string]any{"rows": rows, "next": next, "disk_error": degraded})
}

func (h *requestHistory) detail(id string) (requestEntry, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for i := len(h.rows) - 1; i >= 0; i-- {
		if h.rows[i].ID == id {
			return h.rows[i], true
		}
	}
	return requestEntry{}, false
}

func (h *requestHistory) automationTrace(limit int) (poll, upload *requestEntry, rows []requestEntry) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for i := len(h.rows) - 1; i >= 0 && len(rows) < limit; i-- {
		v := h.rows[i]
		if v.Path != "/api/debug/script" && v.Path != "/api/debug/logs" {
			continue
		}
		if poll == nil && v.Path == "/api/debug/script" {
			copy := v
			poll = &copy
		}
		if upload == nil && v.Path == "/api/debug/logs" && v.Method == http.MethodPost {
			copy := v
			upload = &copy
		}
		v.InBody = clip(v.InBody, 1024)
		v.OutBody = clip(v.OutBody, 1024)
		rows = append(rows, v)
	}
	if poll != nil {
		poll.InBody = clip(poll.InBody, 1024)
		poll.OutBody = clip(poll.OutBody, 1024)
	}
	if upload != nil {
		upload.InBody = clip(upload.InBody, 1024)
		upload.OutBody = clip(upload.OutBody, 1024)
	}
	return poll, upload, rows
}

type preview struct {
	buf   bytes.Buffer
	total int64
}

func (p *preview) Write(b []byte) (int, error) {
	p.total += int64(len(b))
	n := min(len(b), captureLimit-p.buf.Len())
	if n > 0 {
		p.buf.Write(b[:n])
	}
	return len(b), nil
}

type observedBody struct {
	io.Reader
	io.Closer
}
type observedResponse struct {
	http.ResponseWriter
	code   int
	body   preview
	reason string
	omit   bool
}

func (w *observedResponse) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *observedResponse) WriteHeader(n int) {
	if w.code == 0 {
		w.code = n
		w.ResponseWriter.WriteHeader(n)
	}
}
func (w *observedResponse) Write(b []byte) (int, error) {
	if w.code == 0 {
		w.WriteHeader(200)
	}
	n, e := w.ResponseWriter.Write(b)
	if !w.omit {
		w.body.Write(b[:n])
	} else {
		w.body.total += int64(n)
	}
	return n, e
}
func detail(w http.ResponseWriter, why string) {
	if v, ok := w.(*observedResponse); ok {
		v.reason = why
	}
}

var sensitiveKey = regexp.MustCompile(`(?i)token|passw|secret|cookie|authorization|credential|api[-_]?key|session|signature|pairing|^pin$`)
var embeddedAuth = regexp.MustCompile(`(?i)\b(?:bearer|basic)\s+[a-z0-9+/_=.~-]+|\bbd1_[a-z0-9_-]+`)

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return s[:n] + "… [截断]"
}
func (s *Server) clean(v string) string {
	for _, secret := range []string{s.password, s.token, s.pairedBearer()} {
		if secret != "" {
			v = strings.ReplaceAll(v, secret, "[脱敏]")
		}
	}
	return embeddedAuth.ReplaceAllString(v, "[脱敏]")
}
func (s *Server) fields(values map[string][]string, headers bool) map[string]string {
	out := map[string]string{}
	for k, vs := range values {
		if len(out) >= 32 {
			out["…"] = "[字段过多]"
			break
		}
		name := clip(s.clean(k), 80)
		if sensitiveKey.MatchString(k) || strings.EqualFold(k, "code") && !(len(vs) == 1 && (vs[0] == "404" || vs[0] == "500")) {
			out[name] = "[脱敏]"
			continue
		}
		if headers {
			switch strings.ToLower(k) {
			case "x-forwarded-for", "x-real-ip", "forwarded", "proxy-authenticate", "referer", "location":
				out[name] = "[隐藏值]"
				continue
			}
		}
		out[name] = clip(s.clean(strings.Join(vs, ", ")), 240)
	}
	return out
}
func scrubJSON(v any) any {
	switch a := v.(type) {
	case map[string]any:
		for k, val := range a {
			if sensitiveKey.MatchString(k) {
				a[k] = "[脱敏]"
			} else {
				a[k] = scrubJSON(val)
			}
		}
	case []any:
		for i := range a {
			a[i] = scrubJSON(a[i])
		}
	}
	return v
}
func (s *Server) renderBody(p *preview, contentType, path string, response bool) string {
	if p.total == 0 {
		return ""
	}
	switch path {
	case "/api/debug/pair", "/api/debug/admin/pair":
		var obj map[string]any
		if json.Unmarshal(p.buf.Bytes(), &obj) != nil {
			return "[配对数据已脱敏]"
		}
		if _, ok := obj["code"]; ok {
			obj["code"] = "[脱敏]"
		}
		if !response {
			return "{\"code\":\"[脱敏]\"}"
		}
		raw, _ := json.Marshal(scrubJSON(obj))
		return clip(s.clean(string(raw)), 4096)
	case "/api/debug/admin/requests":
		return "[请求记录列表已省略]"
	}
	if p.total > captureLimit {
		return fmt.Sprintf("[超出捕获上限，共 %d 字节]", p.total)
	}
	b := p.buf.Bytes()
	var v any
	if json.Unmarshal(b, &v) == nil {
		raw, _ := json.Marshal(scrubJSON(v))
		return clip(s.clean(string(raw)), 65536)
	}
	if strings.Contains(contentType, "application/x-www-form-urlencoded") {
		if q, e := url.ParseQuery(string(b)); e == nil {
			raw, _ := json.Marshal(s.fields(q, false))
			return clip(string(raw), 65536)
		}
	}
	if response && (strings.HasPrefix(contentType, "text/plain") || strings.HasPrefix(contentType, "text/event-stream") || path == "/api/debug/ping" || path == "/api/debug/size" || path == "/api/debug/delay") {
		return clip(s.clean(string(b)), 65536)
	}
	return fmt.Sprintf("[未解析的正文，%d 字节]", p.total)
}
func (s *Server) observeRequests(m *http.ServeMux, h *requestHistory) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		var id [8]byte
		_, _ = rand.Read(id[:])
		rid := hex.EncodeToString(id[:])
		route := r.URL.Path
		_, pattern := m.Handler(r)
		if pattern != "/" && pattern != "/debug/" {
			route = pattern
		}
		if pattern == "/" || pattern == "/debug/" {
			switch route {
			case "/", "/debug/", "/debug/app.js", "/debug/style.css":
			default:
				route = "[其他路径]"
			}
		}
		out := &observedResponse{ResponseWriter: w, omit: route == "/api/debug/admin/requests" || route == "/api/debug/export" || strings.HasPrefix(route, "/debug/")}
		w.Header().Set("X-Request-ID", rid)
		var in preview
		if r.Body != nil {
			r.Body = observedBody{io.TeeReader(r.Body, &in), r.Body}
		}
		defer func() {
			recovered := recover()
			if out.code == 0 {
				out.code = 200
			}
			if recovered != nil {
				out.code = 500
				out.reason = "handler panic"
			} else if r.Context().Err() != nil {
				out.reason = "客户端连接已取消"
			}
			if out.reason == "" {
				out.reason = http.StatusText(out.code)
			}
			body := s.renderBody(&in, r.Header.Get("Content-Type"), route, false)
			if in.total == 0 && r.ContentLength > 0 {
				body = "[处理器未读取正文]"
			}
			reply := ""
			if out.omit {
				reply = fmt.Sprintf("[列表、导出或静态资源，%d 字节]", out.body.total)
			} else {
				reply = s.renderBody(&out.body, w.Header().Get("Content-Type"), route, true)
			}
			inCut := in.total > captureLimit || strings.Contains(body, "[截断]") || body == "[处理器未读取正文]"
			outCut := out.body.total > captureLimit || strings.Contains(reply, "[截断]") || out.omit
			h.add(requestEntry{ID: rid, At: start.UTC(), Method: clip(s.clean(r.Method), 24), Path: route, Status: out.code, MS: time.Since(start).Milliseconds(), Reason: out.reason, Params: s.fields(r.URL.Query(), false), InHeader: s.fields(r.Header, true), InBody: body, InBytes: in.total, InCut: inCut, OutHeader: s.fields(w.Header(), true), OutBody: reply, OutBytes: out.body.total, OutCut: outCut})
			if recovered != nil {
				panic(recovered)
			}
		}()
		m.ServeHTTP(out, r)
	})
}

func authDiagnostic(w http.ResponseWriter, r *http.Request) {
	switch auth := r.Header.Get("Authorization"); {
	case auth == "":
		detail(w, "认证：缺少 Authorization")
	case strings.HasPrefix(auth, "Bearer "):
		detail(w, "认证：设备 Token 校验未通过或此接口仅限管理员")
	case strings.HasPrefix(auth, "Basic "):
		detail(w, "认证：管理凭据无效或此接口仅限设备")
	default:
		detail(w, "认证：不支持的授权格式")
	}
}
