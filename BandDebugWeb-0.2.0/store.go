package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"syscall"
)

type Script struct {
	ID          string `json:"script_id"`
	Runtime     string `json:"runtime"`
	Name        string `json:"name"`
	Code        string `json:"code"`
	PublishedAt int64  `json:"published_at"`
}
type Log struct {
	Source     string          `json:"source"`
	RunID      string          `json:"run_id"`
	ScriptID   string          `json:"script_id"`
	Seq        int64           `json:"seq"`
	Timestamp  int64           `json:"timestamp"`
	Level      string          `json:"level"`
	Message    string          `json:"message"`
	Data       json.RawMessage `json:"data"`
	ReceivedAt int64           `json:"received_at"`
}
type logKey struct {
	Source, RunID string
	Seq           int64
}

func (l Log) key() logKey { return logKey{l.Source, l.RunID, l.Seq} }

type event struct {
	Kind    string  `json:"kind"`
	Runtime string  `json:"runtime,omitempty"`
	Script  *Script `json:"script,omitempty"`
	Logs    []Log   `json:"logs,omitempty"`
}
type Store struct {
	mu        sync.RWMutex
	f         *os.File
	max, size int64
	failed    bool
	scripts   map[string]*Script
	history   []Script
	logs      []Log
	keys      map[logKey]struct{}
}

var errCapacity = errors.New("storage limit reached; archive offline before continuing")

func openStore(dir string, max int64) (*Store, error) {
	if e := os.MkdirAll(dir, 0700); e != nil {
		return nil, e
	}
	f, e := os.OpenFile(filepath.Join(dir, "events.jsonl"), os.O_CREATE|os.O_RDWR, 0600)
	if e != nil {
		return nil, e
	}
	if e = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		f.Close()
		return nil, fmt.Errorf("data directory already in use: %w", e)
	}
	s := &Store{f: f, max: max, scripts: map[string]*Script{}, keys: map[logKey]struct{}{}}
	// Ensure creation of journal directory entry is durable before acknowledging writes.
	d, e := os.Open(dir)
	if e != nil {
		f.Close()
		return nil, e
	}
	e = d.Sync()
	d.Close()
	if e != nil {
		f.Close()
		return nil, e
	}
	r := bufio.NewReader(f)
	for {
		line, err := r.ReadBytes('\n')
		if len(line) > 0 && err == nil {
			var ev event
			if e = json.Unmarshal(line, &ev); e != nil {
				f.Close()
				return nil, fmt.Errorf("journal corruption at %d: %w", s.size, e)
			}
			if e = s.apply(ev); e != nil {
				f.Close()
				return nil, e
			}
			s.size += int64(len(line))
		}
		if err == io.EOF {
			if len(line) > 0 {
				if e = f.Truncate(s.size); e == nil {
					e = f.Sync()
				}
				if e != nil {
					f.Close()
					return nil, e
				}
			}
			break
		}
		if err != nil {
			f.Close()
			return nil, err
		}
	}
	_, e = f.Seek(s.size, io.SeekStart)
	if e != nil {
		f.Close()
		return nil, e
	}
	return s, nil
}
func (s *Store) Close() error { return s.f.Close() }
func (s *Store) apply(e event) error {
	switch e.Kind {
	case "script":
		if e.Script == nil || !validRuntime(e.Script.Runtime) {
			return errors.New("invalid script journal")
		}
		s.scripts[e.Script.Runtime] = e.Script
		s.history = append(s.history, *e.Script)
	case "clear":
		if !validRuntime(e.Runtime) {
			return errors.New("invalid runtime journal")
		}
		delete(s.scripts, e.Runtime)
	case "logs":
		for _, l := range e.Logs {
			if _, ok := s.keys[l.key()]; !ok {
				s.keys[l.key()] = struct{}{}
				s.logs = append(s.logs, l)
			}
		}
	default:
		return errors.New("unknown journal event")
	}
	return nil
}

// Caller holds write lock. No ACK before fsync; write failure freezes further writes.
func (s *Store) append(e event) error {
	if s.failed {
		return errors.New("journal write failed; restart after checking storage")
	}
	b, err := json.Marshal(e)
	if err != nil {
		return err
	}
	b = append(b, '\n')
	if s.size+int64(len(b)) > s.max {
		return errCapacity
	}
	n, err := s.f.Write(b)
	if err == nil && n != len(b) {
		err = io.ErrShortWrite
	}
	if err == nil {
		err = s.f.Sync()
	}
	if err != nil {
		s.failed = true
		return err
	}
	s.size += int64(n)
	return s.apply(e)
}
func (s *Store) publish(v Script) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.append(event{Kind: "script", Script: &v})
}
func (s *Store) clear(runtime string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.scripts[runtime] == nil {
		return nil
	}
	return s.append(event{Kind: "clear", Runtime: runtime})
}
func (s *Store) current(runtime string) *Script {
	s.mu.RLock()
	defer s.mu.RUnlock()
	v := s.scripts[runtime]
	if v == nil {
		return nil
	}
	copy := *v
	return &copy
}
func (s *Store) versions(runtime string) []Script {
	s.mu.RLock()
	defer s.mu.RUnlock()
	a := []Script{}
	for i := len(s.history) - 1; i >= 0 && len(a) < 30; i-- {
		if s.history[i].Runtime == runtime {
			a = append(a, s.history[i])
		}
	}
	return a
}
func (s *Store) ingest(logs []Log) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fresh := []Log{}
	seen := map[logKey]bool{}
	for _, l := range logs {
		if _, ok := s.keys[l.key()]; ok || seen[l.key()] {
			continue
		}
		seen[l.key()] = true
		fresh = append(fresh, l)
	}
	if len(fresh) == 0 {
		return 0, nil
	}
	if e := s.append(event{Kind: "logs", Logs: fresh}); e != nil {
		return 0, e
	}
	return len(fresh), nil
}

type Filter struct{ Source, Level, ScriptID, RunID, Q string }

func (f Filter) match(l Log) bool {
	if f.Source != "" && l.Source != f.Source || f.Level != "" && l.Level != f.Level || f.ScriptID != "" && l.ScriptID != f.ScriptID || f.RunID != "" && l.RunID != f.RunID {
		return false
	}
	if f.Q == "" {
		return true
	}
	return bytes.Contains(bytes.ToLower([]byte(l.Message+" "+string(l.Data)+" "+l.ScriptID+" "+l.RunID)), bytes.ToLower([]byte(f.Q)))
}
func (s *Store) query(f Filter, limit int, before int) ([]Log, int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if before <= 0 || before > len(s.logs) {
		before = len(s.logs)
	}
	out := []Log{}
	i := before - 1
	for ; i >= 0; i-- {
		if f.match(s.logs[i]) {
			out = append(out, s.logs[i])
			if len(out) >= limit {
				break
			}
		}
	}
	next := 0
	if i > 0 {
		next = i
	}
	return out, next
}
func (s *Store) snapshot() []Log {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return append([]Log(nil), s.logs...)
}
func (s *Store) stats() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	counts := map[string]int{}
	for _, l := range s.logs {
		counts[l.Source]++
	}
	return map[string]any{"total": len(s.logs), "sources": counts, "bytes": s.size, "max_bytes": s.max, "write_failed": s.failed}
}
