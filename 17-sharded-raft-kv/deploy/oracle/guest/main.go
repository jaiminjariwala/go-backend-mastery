// Each slot owns a controller, six replica processes and a temporary data directory.
// Only this gateway can connect to those loopback listeners.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

const (
	cookieName = "__Host-raft"
	lifetime   = 10 * time.Minute
	idle       = 2 * time.Minute
)

type session struct {
	id                              string
	origin                          string
	expires, last, window, nextTest time.Time
	calls, changes, active          int
	closing                         bool
	stop                            func()
	benchmark                       benchmarkState
}

type pool struct {
	mu    sync.Mutex
	slots [3]*session

	runBenchmark func(context.Context, benchmarkOptions) (json.RawMessage, error)
}

var client = &http.Client{
	Transport:     &http.Transport{DisableKeepAlives: true},
	Timeout:       6 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func (s *session) expired(now time.Time) bool {
	return s.closing || !now.Before(s.expires) || now.Sub(s.last) >= idle
}

func (p *pool) reap(now time.Time) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for i, s := range p.slots {
		if s == nil || s.closing || s.active != 0 || !s.expired(now) {
			continue
		}
		// Don't reuse even the port numbers until all calls and children are gone.
		s.closing = true
		go func() {
			s.stop()
			p.mu.Lock()
			p.slots[i] = nil
			p.mu.Unlock()
		}()
	}
}

func launch(slot int) (string, func(), error) {
	dir, err := os.MkdirTemp("", "guest-")
	if err != nil {
		return "", nil, err
	}
	port := 12000 + slot*10
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	cmd := exec.Command("/raft", "-mode=sharded", "-listen="+addr, fmt.Sprintf("-base-port=%d", port+1), "-data-dir="+dir)
	cmd.Env = []string{"TMPDIR=" + dir, "GOMAXPROCS=1"}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err = cmd.Start(); err != nil {
		os.RemoveAll(dir)
		return "", nil, err
	}
	stop := func() {
		// Nothing persists beyond a visit, including failure-test files.
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		_ = cmd.Wait()
		if err := os.RemoveAll(dir); err != nil {
			log.Print(err)
		}
	}
	origin := "http://" + addr
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for _, row := range [][2]string{{"Maya", "Seattle"}, {"Kai", "Boston"}, {"Ava", "Austin"}, {"Omar", "Miami"}, {"Leo", "Denver"}} {
		data, _ := json.Marshal(map[string]string{"Operation": "write", "Key": row[0], "Value": row[1], "RequestID": rand.Text()})
		for {
			req, _ := http.NewRequestWithContext(ctx, "POST", origin+"/api/kv", bytes.NewReader(data))
			req.Header.Set("Content-Type", "application/json")
			resp, err := client.Do(req)
			if err == nil {
				resp.Body.Close()
				if resp.StatusCode == 200 {
					break
				}
			}
			select {
			case <-ctx.Done():
				stop()
				return "", nil, fmt.Errorf("timed out starting guest")
			case <-time.After(200 * time.Millisecond):
			}
		}
	}
	return origin, stop, nil
}

func (p *pool) find(r *http.Request, now time.Time) *session {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return nil
	}
	for _, s := range p.slots {
		if s != nil && s.id != "" && s.id == cookie.Value && !s.expired(now) {
			return s
		}
	}
	return nil
}

func (p *pool) start(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("X-Raft-Demo") != "start" {
		http.Error(w, "Open the demo to begin.", 400)
		return
	}
	p.mu.Lock()
	now := time.Now()
	s := p.find(r, now)
	if s == nil {
		slot := -1
		for i, v := range p.slots {
			if v == nil {
				slot = i
				break
			}
		}
		if slot < 0 {
			p.mu.Unlock()
			w.Header().Set("Retry-After", "30")
			http.Error(w, "All three demo slots are in use. Try again in a moment.", 503)
			return
		}
		p.slots[slot] = &session{closing: true}
		p.mu.Unlock()
		origin, stop, err := launch(slot)
		p.mu.Lock()
		if err != nil {
			p.slots[slot] = nil
			p.mu.Unlock()
			log.Print(err)
			http.Error(w, "The cluster couldn’t start. Please try again.", 503)
			return
		}
		now = time.Now()
		s = &session{id: rand.Text(), origin: origin, stop: stop, expires: now.Add(lifetime)}
		p.slots[slot] = s
	}
	s.last = now
	p.mu.Unlock()
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: s.id, Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, Path: "/", MaxAge: int(lifetime.Seconds())})
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]int{"seconds": int(s.expires.Sub(now).Seconds())})
}

func allowed(r *http.Request) bool {
	switch r.URL.Path {
	case "/api/kv":
		return r.Method == "POST"
	case "/api/shards", "/api/experiments/run.json", "/api/experiments/replay.html":
		return r.Method == "GET"
	case "/api/cluster", "/api/experiments", "/api/benchmarks":
		return r.Method == "GET" || r.Method == "POST"
	}
	return false
}

func (p *pool) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if r.Method == "POST" && r.URL.Path == "/api/session" {
		p.start(w, r)
		return
	}
	if !allowed(r) {
		http.NotFound(w, r)
		return
	}
	var body []byte
	if r.Method == "POST" {
		if r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "JSON required", 415)
			return
		}
		var err error
		body, err = io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
		if err != nil {
			http.Error(w, "Request too large", 413)
			return
		}
	}
	p.mu.Lock()
	now := time.Now()
	s := p.find(r, now)
	if s == nil {
		p.mu.Unlock()
		http.Error(w, "Session ended. Reload for a fresh cluster.", 401)
		return
	}
	if now.Sub(s.window) >= time.Second {
		s.window = now
		s.calls = 0
	}
	test := r.Method == "POST" && r.URL.Path == "/api/experiments"
	if s.calls >= 12 || s.active >= 4 || (test && now.Before(s.nextTest)) || (r.Method == "POST" && s.changes >= 120) {
		p.mu.Unlock()
		http.Error(w, "Demo limit reached. Wait before trying again.", 429)
		return
	}
	if test {
		s.nextTest = now.Add(30 * time.Second)
	}
	if r.Method == "POST" {
		s.changes++
	}
	s.last = now
	s.calls++
	s.active++
	p.mu.Unlock()
	defer func() { p.mu.Lock(); s.active--; p.mu.Unlock() }()

	if r.URL.Path == "/api/benchmarks" {
		p.benchmarks(w, s, body, r.Method == "POST")
		return
	}

	// Construct a fresh request. Neither client headers nor arbitrary URLs pass through.
	req, err := http.NewRequestWithContext(r.Context(), r.Method, s.origin+r.URL.Path, bytes.NewReader(body))
	if err != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	req.URL.RawQuery = r.URL.Query().Encode()
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "Cluster unavailable. Try again.", 503)
		return
	}
	defer resp.Body.Close()
	for _, key := range []string{"Content-Type", "Content-Disposition"} {
		if v := resp.Header.Get(key); v != "" {
			w.Header().Set(key, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, resp.Body)
}

type benchmarkOptions struct {
	Writes  int
	Workers int
}

type benchmarkState struct {
	Running bool
	Report  json.RawMessage `json:",omitempty"`
	Error   string
}

// The job owns its files and process group. Even a timeout must stop the replicas.
func runBenchmark(ctx context.Context, opts benchmarkOptions) (json.RawMessage, error) {
	dir, err := os.MkdirTemp("", "benchmark-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	cmd := exec.CommandContext(ctx, "/raft", "-mode=benchmark",
		fmt.Sprintf("-operations=%d", opts.Writes), fmt.Sprintf("-workers=%d", opts.Workers), "-output="+dir)
	cmd.Env = []string{"TMPDIR=" + dir, "GOMAXPROCS=1"}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(filepath.Join(dir, "benchmark.json"))
	if err != nil || !json.Valid(data) {
		return nil, fmt.Errorf("could not read benchmark report")
	}
	return data, nil
}

func (p *pool) benchmarks(w http.ResponseWriter, s *session, body []byte, start bool) {
	p.mu.Lock()
	if start {
		var opts benchmarkOptions
		decoder := json.NewDecoder(bytes.NewReader(body))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&opts) != nil || decoder.Decode(new(any)) != io.EOF ||
			(opts.Writes != 24 && opts.Writes != 48) ||
			(opts.Workers != 1 && opts.Workers != 2 && opts.Workers != 4) {
			p.mu.Unlock()
			http.Error(w, "Choose 24 or 48 writes and 1, 2 or 4 workers.", 400)
			return
		}
		if status, message := p.startBenchmark(s, opts); status != 0 {
			p.mu.Unlock()
			http.Error(w, message, status)
			return
		}
	}
	state := s.benchmark
	p.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	if start {
		w.WriteHeader(http.StatusAccepted)
	}
	json.NewEncoder(w).Encode(state)
}

// Called with p.mu held. Reserve one ordinary slot so we never start a fourth database.
func (p *pool) startBenchmark(s *session, opts benchmarkOptions) (int, string) {
	const timeout = 105 * time.Second
	if time.Until(s.expires) < timeout+10*time.Second {
		return 409, "This session is almost over. Start a new session before running a benchmark."
	}
	slot := -1
	for i, other := range p.slots {
		if other == nil {
			slot = i
		} else if other.benchmark.Running {
			return 409, "A benchmark is already running. Try again shortly or view the example."
		}
	}
	if slot < 0 {
		return 503, "All three slots are busy. Try again shortly or view the example."
	}
	if time.Now().Before(s.nextTest) {
		return 429, "Wait 30 seconds between tests."
	}
	p.slots[slot] = &session{closing: true}
	s.nextTest = time.Now().Add(30 * time.Second)
	s.active++
	s.benchmark = benchmarkState{Running: true}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		run := p.runBenchmark
		if run == nil {
			run = runBenchmark
		}
		report, err := run(ctx, opts)
		result := benchmarkState{Report: report}
		if err != nil {
			log.Printf("benchmark failed: %v", err)
			result = benchmarkState{Error: "The benchmark couldn’t finish. Try a shorter run or view the example."}
		}
		p.mu.Lock()
		defer p.mu.Unlock()
		s.benchmark = result
		s.active--
		p.slots[slot] = nil
	}()
	return 0, ""
}

func main() {
	p := new(pool)
	go func() {
		for now := range time.Tick(5 * time.Second) {
			p.reap(now)
		}
	}()
	server := &http.Server{Addr: ":8080", Handler: http.NewCrossOriginProtection().Handler(p), ReadTimeout: 8 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	log.Fatal(server.ListenAndServe())
}
