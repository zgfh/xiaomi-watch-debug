package main

import (
	"encoding/json"
	"testing"
)

func TestCatalogPublishEveryTemplate(t *testing.T) {
	_, s, _ := setup(t)

	status(t, req(s, "GET", "/api/debug/templates", "", "device", false), 401)

	w := req(s, "GET", "/api/debug/templates", "", "admin", false)
	status(t, w, 200)

	var ts []Template
	if e := json.Unmarshal(w.Body.Bytes(), &ts); e != nil {
		t.Fatal(e)
	}

	if len(ts) == 0 {
		t.Fatal("template catalog is empty")
	}

	seen := map[string]bool{}

	for _, v := range ts {
		if v.ID == "" {
			t.Fatal("template ID is empty")
		}

		if seen[v.ID] {
			t.Fatalf("duplicate template ID: %s", v.ID)
		}
		seen[v.ID] = true

		if v.Runtime != "js" && v.Runtime != "lua" {
			t.Fatalf("invalid runtime: %s (%s)", v.ID, v.Runtime)
		}

		if v.Code == "" {
			t.Fatalf("empty template code: %s", v.ID)
		}

		b, err := json.Marshal(map[string]string{
			"runtime": v.Runtime,
			"name":    v.Name,
			"code":    v.Code,
		})
		if err != nil {
			t.Fatalf("template marshal failed: %s: %v", v.ID, err)
		}

		status(t, req(s, "POST", "/api/debug/admin/scripts", string(b), "admin", true), 201)

		w := req(s, "GET", "/api/debug/script?runtime="+v.Runtime, "", "device", false)
		status(t, w, 200)

		var got Script
		if e := json.Unmarshal(w.Body.Bytes(), &got); e != nil ||
			got.Code != v.Code ||
			got.Name != v.Name ||
			got.ID == "" {
			t.Fatalf("template roundtrip failed: %s %v", v.ID, e)
		}
	}

	t.Logf("all %d templates published and retrieved unchanged", len(ts))
}
