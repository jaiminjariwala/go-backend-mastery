package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestRoutesStayInSession(t *testing.T) {
	now := time.Now()
	p := new(pool)
	for i, label := range []string{"first", "second"} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/cluster" || r.URL.RawQuery != "shard=1" || r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" {
				t.Error("untrusted request forwarded")
			}
			w.Write([]byte(label))
		}))
		defer srv.Close()
		p.slots[i] = &session{id: label, origin: srv.URL, last: now, expires: now.Add(lifetime)}
	}
	p.slots[2] = &session{id: "stale", last: now.Add(-idle), expires: now.Add(lifetime)}
	for _, tc := range []struct {
		token, method, path string
		status              int
	}{
		{"first", "GET", "/api/cluster?shard=1", 200},
		{"second", "GET", "/api/cluster?shard=1", 200},
		{"unknown", "GET", "/api/cluster", 401},
		{"stale", "GET", "/api/cluster", 401},
		{"", "GET", "/api/shards", 401},
		{"first", "GET", "/api/kv", 404},
		{"first", "GET", "/api/other", 404},
		{"first", "POST", "/api/session", 400},
		{"unknown", "POST", "/api/cluster", 401},
	} {
		r := httptest.NewRequest(tc.method, tc.path, nil)
		r.AddCookie(&http.Cookie{Name: cookieName, Value: tc.token})
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "secret")
		w := httptest.NewRecorder()
		p.ServeHTTP(w, r)
		if w.Code != tc.status || (tc.status == 200 && w.Body.String() != tc.token) {
			t.Fatalf("%v returned %d %q", tc, w.Code, w.Body)
		}
	}
}

func TestReaperWaitsForRequestsAndCleanup(t *testing.T) {
	now := time.Now()
	stopping := make(chan struct{})
	done := make(chan struct{})
	p := new(pool)
	s := &session{last: now, expires: now, active: 1, stop: func() { close(stopping); <-done }}
	p.slots[0] = s
	p.reap(now)
	if s.closing {
		t.Fatal("closed a slot during a request")
	}
	s.active = 0
	p.reap(now)
	select {
	case <-stopping:
	case <-time.After(time.Second):
		t.Fatal("no cleanup")
	}
	if p.slots[0] == nil || !s.closing {
		t.Fatal("reused slot before stopping previous processes")
	}
	close(done)
	for range 100 {
		p.mu.Lock()
		free := p.slots[0] == nil
		p.mu.Unlock()
		if free {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("slot was not freed")
}

func TestSessionLimits(t *testing.T) {
	p := new(pool)
	now := time.Now()
	for i := range p.slots {
		p.slots[i] = &session{id: "existing", last: now, expires: now.Add(lifetime)}
	}
	for _, status := range []int{503, 200, 403} {
		r := httptest.NewRequest("POST", "https://demo.example/api/session", nil)
		r.Header.Set("X-Raft-Demo", "start")
		if status == 200 {
			r.AddCookie(&http.Cookie{Name: cookieName, Value: "existing"})
		}
		if status == 403 {
			r.Header.Set("Origin", "https://other.example")
		}
		w := httptest.NewRecorder()
		http.NewCrossOriginProtection().Handler(p).ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("want %d, got %d", status, w.Code)
		}
		if status == 200 {
			c := w.Result().Cookies()[0]
			if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteStrictMode || c.Path != "/" || c.Domain != "" {
				t.Fatal("unsafe session cookie")
			}
		}
	}
}

func TestBenchmarkIsolationAndLimits(t *testing.T) {
	now := time.Now()
	first := &session{id: "first", last: now, expires: now.Add(lifetime)}
	second := &session{id: "second", last: now, expires: now.Add(lifetime)}
	ready := make(chan struct{})
	p := &pool{runBenchmark: func(ctx context.Context, opts benchmarkOptions) (json.RawMessage, error) {
		if _, ok := ctx.Deadline(); !ok || opts != (benchmarkOptions{24, 4}) {
			t.Error("unexpected job options")
		}
		<-ready
		return json.RawMessage(`{"private":"first"}`), nil
	}}
	p.slots = [3]*session{first, second, {closing: true}}
	call := func(id, body string, want int) benchmarkState {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		r := httptest.NewRequest(method, "/api/benchmarks", strings.NewReader(body))
		r.AddCookie(&http.Cookie{Name: cookieName, Value: id})
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		p.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("expected %d, got %d %s", want, w.Code, w.Body.String())
		}
		var state benchmarkState
		if want < 300 && json.Unmarshal(w.Body.Bytes(), &state) != nil {
			t.Fatal("invalid state")
		}
		return state
	}
	const opts = `{"Writes":24,"Workers":4}`
	call("other", opts, 401)
	call("first", `{"Writes":2400,"Workers":4}`, 400)
	call("first", `{"Writes":24,"Workers":12}`, 400)
	call("first", `{"Writes":24,"Workers":4,"output":"x"}`, 400)
	call("first", opts, 503)
	p.slots[2] = nil
	if !call("first", opts, 202).Running {
		t.Fatal("missing active job")
	}
	call("first", opts, 409)
	call("second", opts, 409)
	p.reap(now)
	if p.slots[2] == nil || first.active != 1 {
		t.Fatal("missing reservation")
	}
	close(ready)
	for range 1000 {
		p.mu.Lock()
		done := p.slots[2] == nil && first.active == 0
		p.mu.Unlock()
		if done {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if len(call("second", "", 200).Report) > 0 || !strings.Contains(string(call("first", "", 200).Report), "first") {
		t.Fatal("bad session isolation")
	}
	call("first", opts, 429)
	second.expires = now.Add(time.Minute)
	call("second", opts, 409)
}
