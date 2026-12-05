package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"sync"
)

type pairing struct {
	Code     string `json:"code"`
	Attempts int    `json:"attempts"`
}

func savePair(path string, p pairing) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".pair-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(p)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return err
	}
	d, err := os.Open(filepath.Dir(path))
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}

func loadPair(path string) (pairing, error) {
	var p pairing
	b, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(b, &p)
	}
	return p, err
}

func (s *Server) pairedBearer() string {
	mac := hmac.New(sha256.New, []byte(s.token))
	mac.Write([]byte("BandDebug paired device v1"))
	return "bd1_" + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *Server) registerPairing(m *http.ServeMux) {
	var mu sync.Mutex
	path := filepath.Join(filepath.Dir(s.store.f.Name()), "pairing.json")
	m.HandleFunc("/api/debug/admin/pair", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" && r.Method != "GET" {
			w.Header().Set("Allow", "GET, POST")
			problem(w, 405, "method not allowed")
			return
		}
		if !s.guard(w, r, false) {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		p, err := loadPair(path)
		if err != nil && !os.IsNotExist(err) {
			detail(w, "读取配对状态失败")
			problem(w, 503, "pairing unavailable")
			return
		}
		if os.IsNotExist(err) || r.Method == "POST" {
			previous := p.Code
			for {
				n, e := rand.Int(rand.Reader, big.NewInt(10000))
				if e != nil {
					problem(w, 503, "pairing unavailable")
					return
				}
				p = pairing{Code: fmt.Sprintf("%04d", n.Int64()), Attempts: 5}
				if p.Code != previous {
					break
				}
			}
			if savePair(path, p) != nil {
				detail(w, "保存配对状态失败")
				problem(w, 503, "pairing unavailable")
				return
			}
		}
		state := "active"
		code := p.Code
		if p.Code == "" {
			state = "used"
		} else if p.Attempts <= 0 {
			state = "locked"
			code = ""
		}
		jsonOut(w, 200, map[string]string{"code": code, "state": state})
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
		mu.Lock()
		defer mu.Unlock()
		p, err := loadPair(path)
		if err != nil && !os.IsNotExist(err) {
			detail(w, "读取配对状态失败")
			problem(w, 503, "pairing unavailable")
			return
		}
		why := "配对码不匹配"
		switch {
		case os.IsNotExist(err):
			why = "尚未生成配对码"
		case p.Code == "":
			why = "配对码已兑换"
		case p.Attempts <= 0:
			why = "配对码已锁定"
		}
		ok := false
		if p.Attempts > 0 {
			p.Attempts--
			ok = equal(input.Code, p.Code)
			if ok {
				p.Attempts = 0
				p.Code = ""
			}
			if savePair(path, p) != nil {
				detail(w, "保存配对状态失败")
				problem(w, 503, "pairing unavailable")
				return
			}
		}
		if !ok {
			detail(w, why)
			problem(w, 401, "invalid or inactive pairing code")
			return
		}
		detail(w, "配对成功，已签发设备凭据")
		jsonOut(w, 200, map[string]string{"token": s.pairedBearer()})
	})
}
