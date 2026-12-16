package main

import (
	"encoding/json"
	"net/http"
	"os"
	"sync"
)

// One bounded test job at a time, entirely separate from the displayed database.
// Starting another job replaces the previous in-memory report, never live rows.
var failureJob = struct {
	sync.Mutex
	Running bool
	Report  *failureReport
	Error   string
}{}

func serveFailures(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.Path == "/api/experiments" && r.Method == http.MethodPost {
		var config failureConfig
		if r.Header.Get("Content-Type") != "application/json" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&config) != nil || config.Operations < 1 || config.Operations > 2000 || (config.Shards != 1 && config.Shards != 2) {
			http.Error(w, "Use a seed, 1..2000 operations, and 1 or 2 shards.", 400)
			return
		}
		failureJob.Lock()
		if failureJob.Running {
			failureJob.Unlock()
			http.Error(w, "A test is already running.", 409)
			return
		}
		failureJob.Running = true
		failureJob.Report = nil
		failureJob.Error = ""
		failureJob.Unlock()
		go func() {
			report, err := runFailures(config)
			failureJob.Lock()
			defer failureJob.Unlock()
			failureJob.Report = report
			if err != nil {
				failureJob.Error = err.Error()
			}
			failureJob.Running = false
		}()
		w.WriteHeader(http.StatusAccepted)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "GET or POST required", 405)
		return
	}
	failureJob.Lock()
	running, report, message := failureJob.Running, failureJob.Report, failureJob.Error
	failureJob.Unlock()
	if r.URL.Path == "/api/experiments" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(struct {
			Running bool
			Report  *failureReport
			Error   string
		}{running, report, message})
		return
	}
	if report == nil {
		http.Error(w, "No finished report yet.", 404)
		return
	}
	data, err := json.Marshal(report)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	switch r.URL.Path {
	case "/api/experiments/run.json":
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Disposition", `attachment; filename="run.json"`)
		w.Write(data)
	case "/api/experiments/replay.html":
		file, err := os.CreateTemp("", "raft-replay-*.html")
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		name := file.Name()
		file.Close()
		defer os.Remove(name)
		if err = writeReplayHTML(name, data); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		html, err := os.ReadFile(name)
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="replay.html"`)
		w.Write(html)
	default:
		http.NotFound(w, r)
	}
}
