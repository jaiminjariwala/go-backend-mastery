package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

type benchmarkCase struct {
	Scenario                                                         string
	Shards, Concurrency, Attempts, Successes, Errors, VerifiedWrites int
	Seconds, SuccessfulOpsPerSecond, P50MS, P95MS, P99MS, ErrorP95MS float64
	FaultAtMS, FirstAffectedSuccessAfterFaultMS                      float64
	Statuses                                                         map[int]int
	FaultError                                                       string
}
type benchmarkReport struct {
	Version                  int
	GoVersion, OS, Arch, CPU string
	LogicalCPUs              int
	OperationsPerCase        int
	Workload, Measurement    string
	Cases                    []benchmarkCase
}

func percentile(values []float64, p float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sort.Float64s(values)
	index := int(float64(len(values))*p+0.999999) - 1
	if index < 0 {
		index = 0
	}
	if index >= len(values) {
		index = len(values) - 1
	}
	return values[index]
}

// Benchmarks always start disposable child PROCESSES using the current binary.
// They use real HTTP routing, protobuf gRPC replication, and synced WAL files.
// Logical-clock verification numbers must never be reported as live throughput.
func runBenchmarks(operations, workers int) (*benchmarkReport, error) {
	if operations < 12 || operations > 10000 || workers < 1 || workers > 32 {
		return nil, fmt.Errorf("use 12..10000 operations and 1..32 workers")
	}
	report := &benchmarkReport{Version: 1, GoVersion: runtime.Version(), OS: runtime.GOOS, Arch: runtime.GOARCH, LogicalCPUs: runtime.NumCPU(), OperationsPerCase: operations, Workload: "Closed-loop concurrent writes to unique keys; no automatic retries; verified reads after the timed phase", Measurement: "End-to-end HTTP request duration; successful-request latency percentiles; errors reported separately. Successful ops/s includes time spent on errors. Fault injected at one third of started requests."}
	for _, config := range []struct {
		shards   int
		scenario string
	}{{1, "normal"}, {2, "normal"}, {2, "leader-killed"}, {2, "network-split"}} {
		result, err := runBenchmarkCase(config.shards, config.scenario, operations, workers)
		if err != nil {
			return nil, err
		}
		report.Cases = append(report.Cases, result)
	}
	return report, nil
}

func reserveBenchmarkPorts(count int) (int, error) {
	for attempt := 0; attempt < 100; attempt++ {
		first, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", 20000+(int(time.Now().UnixNano()%18000)+attempt*7)%18000))
		if err != nil {
			continue
		}
		base := first.Addr().(*net.TCPAddr).Port
		listeners := []net.Listener{first}
		ok := base+count < 65536
		if ok {
			for i := 1; i < count; i++ {
				l, e := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", base+i))
				if e != nil {
					ok = false
					break
				}
				listeners = append(listeners, l)
			}
		}
		for _, l := range listeners {
			l.Close()
		}
		if ok {
			return base, nil
		}
	}
	return 0, fmt.Errorf("cannot find private benchmark peer ports")
}

func runBenchmarkCase(shards int, scenario string, operations, workers int) (benchmarkCase, error) {
	result := benchmarkCase{Scenario: scenario, Shards: shards, Concurrency: workers, Statuses: map[int]int{}, FirstAffectedSuccessAfterFaultMS: -1}
	root, err := os.MkdirTemp("", "raft-bench-")
	if err != nil {
		return result, err
	}
	defer os.RemoveAll(root)
	executable, err := os.Executable()
	if err != nil {
		return result, err
	}
	base, err := reserveBenchmarkPorts(shards * replicaCount)
	if err != nil {
		return result, err
	}
	router := &shardedController{}
	defer func() {
		for _, g := range router.groups {
			for id := 0; id < replicaCount; id++ {
				g.kill(id)
			}
			g.rpc.close()
		}
	}()
	for shard := 0; shard < shards; shard++ {
		g := &liveController{executable: executable, base: base + shard*replicaCount, dir: filepath.Join(root, fmt.Sprint(shard)), shardID: shard, shardCount: shards, client: &http.Client{Timeout: 400 * time.Millisecond}}
		router.groups = append(router.groups, g)
		for id := 0; id < replicaCount; id++ {
			if err = g.start(id); err != nil {
				return result, err
			}
		}
	}
	server := httptest.NewServer(router)
	defer server.Close()
	client := &http.Client{Timeout: 5 * time.Second}
	defer client.CloseIdleConnections()
	leader := func(g *liveController) int {
		g.mu.Lock()
		defer g.mu.Unlock()
		best, term := -1, -1
		for id, s := range g.states() {
			if s != nil && s.Node.Role == "leader" && s.Node.Term > term {
				best = id
				term = s.Node.Term
			}
		}
		return best
	}
	for _, g := range router.groups {
		until := time.Now().Add(12 * time.Second)
		for {
			g.mu.Lock()
			states := g.states()
			g.mu.Unlock()
			ready := 0
			for _, state := range states {
				if state != nil && !state.Fault {
					ready++
				}
			}
			if ready == replicaCount && leader(g) >= 0 {
				break
			}
			if time.Now().After(until) {
				return result, fmt.Errorf("benchmark group failed to elect")
			}
			time.Sleep(30 * time.Millisecond)
		}
	}
	send := func(cmd command) (receipt, int, error) {
		payload, _ := json.Marshal(cmd)
		response, err := client.Post(server.URL+"/api/kv", "application/json", bytes.NewReader(payload))
		if err != nil {
			return receipt{}, 0, err
		}
		defer response.Body.Close()
		if response.StatusCode != 200 {
			io.Copy(io.Discard, response.Body)
			return receipt{}, response.StatusCode, fmt.Errorf("HTTP %d", response.StatusCode)
		}
		var out receipt
		err = json.NewDecoder(response.Body).Decode(&out)
		if err == nil && !out.Committed {
			err = fmt.Errorf("uncommitted receipt")
		}
		return out, response.StatusCode, err
	}
	// Warm every shard through the same route and transport before timing.
	for i := 0; i < shards*4; i++ {
		cmd := command{Operation: "write", Key: fmt.Sprintf("warm:%d", i), Value: "ready", RequestID: fmt.Sprintf("warm:%d", i)}
		if _, _, err = send(cmd); err != nil {
			return result, fmt.Errorf("warmup: %w", err)
		}
	}
	var next atomic.Int64
	var mu sync.Mutex
	var latencies, errorLatencies []float64
	var succeeded []command
	var faultOnce sync.Once
	var faultTime time.Time
	start := time.Now()
	var wait sync.WaitGroup
	for worker := 0; worker < workers; worker++ {
		wait.Add(1)
		go func() {
			defer wait.Done()
			for {
				seq := int(next.Add(1)) - 1
				if seq >= operations {
					return
				}
				if seq >= operations/3 && scenario != "normal" {
					faultOnce.Do(func() {
						g := router.groups[0]
						id := leader(g)
						mu.Lock()
						faultTime = time.Now()
						result.FaultAtMS = float64(time.Since(start).Microseconds()) / 1000
						mu.Unlock()
						if id < 0 {
							result.FaultError = "no leader found at injection"
							return
						}
						g.mu.Lock()
						defer g.mu.Unlock()
						if scenario == "leader-killed" {
							if e := g.kill(id); e != nil {
								result.FaultError = e.Error()
							}
						} else {
							g.isolated = &id
							if e := g.control(id, "network", map[string]bool{"Isolated": true}); e != nil {
								result.FaultError = e.Error()
							}
						}
					})
				}
				cmd := command{Operation: "write", Key: fmt.Sprintf("bench:%d", seq), Value: fmt.Sprintf("value:%d", seq), RequestID: fmt.Sprintf("bench:%d", seq)}
				called := time.Now()
				out, status, e := send(cmd)
				finished := time.Now()
				ms := float64(finished.Sub(called).Microseconds()) / 1000
				mu.Lock()
				result.Attempts++
				result.Statuses[status]++
				if e != nil {
					result.Errors++
					errorLatencies = append(errorLatencies, ms)
				} else {
					result.Successes++
					latencies = append(latencies, ms)
					succeeded = append(succeeded, cmd)
					if !faultTime.IsZero() && !called.Before(faultTime) && out.ShardID == 0 {
						gap := float64(finished.Sub(faultTime).Microseconds()) / 1000
						if result.FirstAffectedSuccessAfterFaultMS < 0 || gap < result.FirstAffectedSuccessAfterFaultMS {
							result.FirstAffectedSuccessAfterFaultMS = gap
						}
					}
				}
				mu.Unlock()
			}
		}()
	}
	wait.Wait()
	result.Seconds = time.Since(start).Seconds()
	result.SuccessfulOpsPerSecond = float64(result.Successes) / result.Seconds
	result.P50MS = percentile(latencies, .50)
	result.P95MS = percentile(latencies, .95)
	result.P99MS = percentile(latencies, .99)
	result.ErrorP95MS = percentile(errorLatencies, .95)
	// Stop injecting, restore connectivity, and read EVERY acknowledged write.
	// Unknown/error writes may also have committed; they are never counted as lost.
	for _, g := range router.groups {
		g.mu.Lock()
		g.isolated = nil
		for id := 0; id < 3; id++ {
			if g.children[id] != nil {
				select {
				case <-g.children[id].done:
					g.start(id)
				default:
				}
			}
			_ = g.control(id, "network", map[string]bool{"Isolated": false})
		}
		g.mu.Unlock()
	}
	for _, cmd := range succeeded {
		until := time.Now().Add(12 * time.Second)
		for {
			out, _, e := send(command{Operation: "read", Key: cmd.Key})
			if e == nil {
				if !out.Found || out.Value != cmd.Value {
					return result, fmt.Errorf("acknowledged write missing after recovery: %s", cmd.Key)
				}
				result.VerifiedWrites++
				break
			}
			if time.Now().After(until) {
				return result, fmt.Errorf("verification unavailable: %s", cmd.Key)
			}
			time.Sleep(50 * time.Millisecond)
		}
	}
	if result.FaultError != "" {
		return result, fmt.Errorf("fault injection: %s", result.FaultError)
	}
	return result, nil
}
