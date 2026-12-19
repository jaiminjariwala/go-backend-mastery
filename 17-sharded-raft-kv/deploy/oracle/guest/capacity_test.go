package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

type visitorSample struct {
	StartedMS             int64
	Polls, Verified, Late int
	RequestUS             []int64
	Errors                []string
}

type visitorReport struct {
	StartedUTC, Revision, Go, Platform     string
	Visitors, Seconds                      int
	Samples                                []visitorSample
	Limits                                 map[string]string
	PeakBytes, SwapPeakBytes, Kills, P95US int64
	TaskPeak                               int64  `json:",omitempty"`
	TaskRefusals                           *int64 `json:",omitempty"`
	Passed                                 bool
}

func cgroup(name string) string {
	b, err := os.ReadFile("/sys/fs/cgroup/" + name)
	if err != nil {
		panic(err)
	}
	return strings.TrimSpace(string(b))
}

func metric(name string) int64 {
	n, err := strconv.ParseInt(cgroup(name), 10, 64)
	if err != nil {
		panic(err)
	}
	return n
}

// Run only via capacity.sh. All requests stay on the container's loopback interface.
func TestGuestCapacity(t *testing.T) {
	if os.Getenv("CAPACITY_VISITORS") == "" {
		t.Skip("requires the isolated test image")
	}
	n, _ := strconv.Atoi(os.Getenv("CAPACITY_VISITORS"))
	seconds, _ := strconv.Atoi(os.Getenv("CAPACITY_SECONDS"))
	p := new(pool)
	if n < 1 || n > len(p.slots) || seconds < 1 || seconds > 50 {
		t.Fatal("invalid test parameters")
	}
	server := httptest.NewServer(http.NewCrossOriginProtection().Handler(p))
	defer func() {
		server.Close()
		for _, s := range p.slots {
			if s != nil && s.stop != nil {
				s.stop()
			}
		}
	}()
	report := visitorReport{
		StartedUTC: time.Now().UTC().Format(time.RFC3339Nano), Revision: os.Getenv("REVISION"),
		Go: runtime.Version(), Platform: runtime.GOOS + "/" + runtime.GOARCH,
		Visitors: n, Seconds: seconds, Samples: make([]visitorSample, n), Limits: map[string]string{},
	}
	for _, k := range []string{"memory.max", "memory.swap.max", "cpu.max", "pids.max"} {
		report.Limits[k] = cgroup(k)
	}
	fmt.Printf("Starting %d independent guest databases. Each has two shards with three servers each.\n", n)
	var ready, done sync.WaitGroup
	ready.Add(n)
	done.Add(n)
	start := make(chan struct{})
	var epoch time.Time
	for i := range report.Samples {
		go func() {
			defer done.Done()
			sample := &report.Samples[i]
			httpClient := http.Client{Timeout: 22 * time.Second}
			var cookie *http.Cookie
			call := func(path string, body map[string]string, dest any) error {
				method := "GET"
				var data []byte
				if body != nil {
					method = "POST"
					data, _ = json.Marshal(body)
				}
				req, err := http.NewRequest(method, server.URL+path, bytes.NewReader(data))
				if err != nil {
					return err
				}
				if cookie != nil {
					req.AddCookie(cookie)
				}
				req.Header.Set("Content-Type", "application/json")
				if path == "/api/session" {
					req.Header.Set("X-Raft-Demo", "start")
				}
				before := time.Now()
				resp, err := httpClient.Do(req)
				if err != nil {
					return err
				}
				defer resp.Body.Close()
				raw, err := io.ReadAll(resp.Body)
				if err != nil {
					return err
				}
				if resp.StatusCode != 200 {
					return fmt.Errorf("%s returned %d", path, resp.StatusCode)
				}
				if path == "/api/session" {
					for _, c := range resp.Cookies() {
						if c.Name == cookieName {
							cookie = c
							return nil
						}
					}
					return fmt.Errorf("missing session cookie")
				}
				if path == "/api/kv" {
					sample.RequestUS = append(sample.RequestUS, time.Since(before).Microseconds())
				}
				return json.Unmarshal(raw, dest)
			}
			before := time.Now()
			err := call("/api/session", map[string]string{}, nil)
			sample.StartedMS = time.Since(before).Milliseconds()
			ready.Done()
			if err != nil {
				sample.Errors = append(sample.Errors, err.Error())
				return
			}
			<-start
			httpClient.Timeout = 8 * time.Second
			round := func(j int) error {
				for shard := 0; shard < 2; shard++ {
					var state struct {
						ShardID int
						Nodes   []struct{ Up bool }
					}
					if err := call(fmt.Sprintf("/api/cluster?shard=%d", shard), nil, &state); err != nil {
						return err
					}
					if state.ShardID != shard || len(state.Nodes) != 3 {
						return fmt.Errorf("wrong shard or size")
					}
					for _, s := range state.Nodes {
						if !s.Up {
							return fmt.Errorf("unavailable replica")
						}
					}
					sample.Polls++
				}
				shard := j % 2
				key := []string{"Kai", "Maya"}[shard]
				value := fmt.Sprintf("visitor-%d-round-%d", i+1, j+1)
				var write, read struct {
					Committed, Found bool
					Value            string
					ShardID          int
				}
				if err := call("/api/kv", map[string]string{"Operation": "write", "Key": key, "Value": value, "RequestID": value}, &write); err != nil {
					return err
				}
				if !write.Committed || write.ShardID != shard {
					return fmt.Errorf("write not confirmed on expected shard")
				}
				if err := call("/api/kv", map[string]string{"Operation": "read", "Key": key}, &read); err != nil {
					return err
				}
				if !read.Found || read.Value != value || read.ShardID != shard {
					return fmt.Errorf("incorrect read")
				}
				sample.Verified++
				return nil
			}
			for j := 0; j < seconds; j++ {
				tick := epoch.Add(time.Duration(j) * time.Second)
				time.Sleep(time.Until(tick))
				if err := round(j); err != nil {
					sample.Errors = append(sample.Errors, fmt.Sprintf("round %d: %v", j+1, err))
				}
				if time.Since(tick) > time.Second {
					sample.Late++
				}
			}
		}()
	}
	ready.Wait()
	fmt.Printf("Checking both shards, then saving and reading a unique value every second for %d seconds.\n", seconds)
	epoch = time.Now()
	close(start)
	done.Wait()
	time.Sleep(time.Until(epoch.Add(time.Duration(seconds) * time.Second)))
	var times []int64
	report.Passed = true
	for i, s := range report.Samples {
		fmt.Printf("Visitor %d    %d shard checks    %d verified reads    %d errors    %d late rounds\n", i+1, s.Polls, s.Verified, len(s.Errors), s.Late)
		if s.Verified != seconds || s.Polls != seconds*2 || s.Late > 0 || len(s.Errors) > 0 {
			report.Passed = false
		}
		times = append(times, s.RequestUS...)
	}
	sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
	if len(times) > 0 {
		report.P95US = times[(95*len(times)+99)/100-1]
	}
	report.PeakBytes = metric("memory.peak")
	report.SwapPeakBytes = metric("memory.swap.peak")
	for _, line := range strings.Split(cgroup("memory.events"), "\n") {
		if strings.HasPrefix(line, "oom_kill ") {
			fmt.Sscanf(line, "oom_kill %d", &report.Kills)
		}
	}
	if os.Getenv("CAPACITY_DIAGNOSTIC") == "yes" {
		report.TaskPeak = metric("pids.peak")
		var denied int64
		if _, err := fmt.Sscanf(cgroup("pids.events"), "max %d", &denied); err != nil {
			t.Fatal(err)
		}
		report.TaskRefusals = &denied
		fmt.Printf("Peak tasks %d    Refusals %d\n", report.TaskPeak, denied)
	}
	report.Passed = report.Passed && report.P95US < 500000 && report.PeakBytes <= 288*1024*1024 && report.SwapPeakBytes == 0 && report.Kills == 0
	fmt.Printf("95th percentile %.2f ms    Peak %.1f MiB    Within targets: %t\n", float64(report.P95US)/1000, float64(report.PeakBytes)/(1024*1024), report.Passed)
	raw, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	fmt.Printf("CAPACITY %s\n", raw)
}
