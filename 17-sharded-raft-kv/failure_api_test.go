package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFailureAPIRejectsUnboundedWork(t *testing.T) {
	for _, body := range []string{`{"Seed":42,"Operations":2001,"Shards":2}`, `{"Seed":42,"Operations":10,"Shards":3}`, `{"Seed":42,"Operations":-1,"Shards":2}`} {
		request := httptest.NewRequest("POST", "/api/experiments", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		serveFailures(response, request)
		if response.Code != 400 {
			t.Fatalf("accepted unbounded job: %d", response.Code)
		}
	}
}

func TestFailureReplayEscapesInput(t *testing.T) {
	report := failureReport{Events: []runEvent{{Detail: "</script><script>alert(1)</script>"}}}
	data, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "replay.html")
	if err = writeReplayHTML(path, data); err != nil {
		t.Fatal(err)
	}
	html, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(html, []byte("</script><script>alert(1)")) {
		t.Fatal("report payload escaped its JSON script block")
	}
	if !bytes.Contains(html, []byte(`\u003c/script\u003e`)) {
		t.Fatal("escaped evidence missing")
	}
}
