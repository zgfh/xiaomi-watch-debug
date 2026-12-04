package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf16"
)

type Template struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Runtime  string `json:"runtime"`
	Category string `json:"category"`
	File     string `json:"file"`
	Expected string `json:"expected"`
	Seconds  int    `json:"seconds"`
	Mode     string `json:"mode"`
	Note     string `json:"note"`
	Code     string `json:"code"`
}

func loadTemplates() ([]Template, error) {
	raw, e := assets.ReadFile("templates/index.json")
	if e != nil {
		return nil, e
	}
	var out []Template
	if e = json.Unmarshal(raw, &out); e != nil {
		return nil, e
	}
	seen := map[string]bool{}
	for i := range out {
		t := &out[i]
		if seen[t.ID] || !scriptLogID.MatchString(t.ID) || !validRuntime(t.Runtime) || !strings.HasPrefix(t.ID, t.Runtime+".") || !strings.HasSuffix(t.File, "."+t.Runtime) || strings.Contains(t.File, "/") || t.Name == "" || t.Expected == "" || t.Category == "" || t.Seconds < 0 || (t.Mode != "safe" && t.Mode != "manual" && t.Mode != "probe") {
			return nil, fmt.Errorf("invalid template %q", t.ID)
		}
		seen[t.ID] = true
		b, e := assets.ReadFile("templates/" + t.File)
		if e != nil {
			return nil, e
		}
		t.Code = string(b)
		if strings.TrimSpace(t.Code) == "" || (t.Runtime == "lua" && len(b) > 24000) || (t.Runtime == "js" && len(utf16.Encode([]rune(t.Code))) > 16000) {
			return nil, fmt.Errorf("invalid code size: %s", t.ID)
		}
	}
	return out, nil
}
