package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"math/big"
	"net/http"
	"sync"
	"time"
)

type pairing struct {
	mu       sync.Mutex
	code     string
	expires  time.Time
	attempts int
}

func (s *Server) pairedBearer() string {
	mac := hmac.New(sha256.New, []byte(s.token))
	mac.Write([]byte("BandDebug paired device v1"))
	return "bd1_" + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *Server) registerPairing(m *http.ServeMux) {
	var p pairing
	m.HandleFunc("/api/debug/admin/pair", func(w http.ResponseWriter, r *http.Request) {
		if !method(w, r, "POST") || !s.guard(w, r, false) {
			return
		}
		n, err := rand.Int(rand.Reader, big.NewInt(10000))
		if err != nil {
			problem(w, 503, "pairing unavailable")
			return
		}
		code := fmt.Sprintf("%04d", n.Int64())
		p.mu.Lock()
		p.code = code
		p.expires = time.Now().Add(5 * time.Minute)
		p.attempts = 5
		p.mu.Unlock()
		jsonOut(w, 200, map[string]any{"code": code, "expires_in": 300})
	})
	m.HandleFunc("/api/debug/pair", func(w http.ResponseWriter, r *http.Request) {
		if !method(w, r, "POST") {
			return
		}
		var input struct {
			Code string `json:"code"`
		}
		if readJSON(w, r, &input, 128) != nil || len(input.Code) != 4 {
			problem(w, 400, "expected four digits")
			return
		}
		for _, digit := range input.Code {
			if digit < '0' || digit > '9' {
				problem(w, 400, "expected four digits")
				return
			}
		}
		p.mu.Lock()
		ok := false
		if p.attempts > 0 && time.Now().Before(p.expires) {
			p.attempts--
			ok = equal(input.Code, p.code)
			if ok {
				p.attempts = 0
				p.code = ""
			}
		}
		p.mu.Unlock()
		if !ok {
			problem(w, 401, "invalid or expired pairing code")
			return
		}
		jsonOut(w, 200, map[string]string{"token": s.pairedBearer()})
	})
}
