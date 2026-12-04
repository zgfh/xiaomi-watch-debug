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
	counts := map[string]int{}
	suite := map[string]int{}
	for _, v := range ts {
		counts[v.Runtime]++
		if v.ID == v.Runtime+".safe-suite" && v.Mode == "safe" {
			suite[v.Runtime]++
		}
		b, _ := json.Marshal(map[string]string{"runtime": v.Runtime, "name": v.Name, "code": v.Code})
		status(t, req(s, "POST", "/api/debug/admin/scripts", string(b), "admin", true), 201)
		w := req(s, "GET", "/api/debug/script?runtime="+v.Runtime, "", "device", false)
		status(t, w, 200)
		var got Script
		if e := json.Unmarshal(w.Body.Bytes(), &got); e != nil || got.Code != v.Code || got.Name != v.Name || got.ID == "" {
			t.Fatalf("template roundtrip failed: %s %v", v.ID, e)
		}
	}
	if counts["js"] != 27 || counts["lua"] != 32 || suite["js"] != 1 || suite["lua"] != 1 {
		t.Fatalf("catalog counts %v / %v", counts, suite)
	}
	t.Logf("all %d templates published and retrieved unchanged", len(ts))
}
