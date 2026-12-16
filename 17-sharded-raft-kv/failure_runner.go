package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"time"

	"github.com/anishathalye/porcupine"
)

const failureRunnerVersion = 2

type failureConfig struct {
	Seed               int64
	Operations, Shards int
}
type runEvent struct {
	Tick, Shard, From, To, Index int
	Kind, Detail                 string
	State                        int // Index into immutable, deduplicated server observations.
}

// Replay observations contain applied rows, not inferred client outcomes.
// Each event points to its shard's state at that event, after any delivery.
type replayReplica struct {
	ID, Term, Commit, LogEntries, SnapshotIndex int
	Role                                        string
	Up, Isolated                                bool
	Rows                                        map[string]string
}
type replayState struct {
	Shard   int
	Servers []replayReplica
}
type checkedOperation struct {
	Client, Shard int
	Call, Return  int64
	Input         command
	Output        receipt
}
type failureReport struct {
	BinarySHA256                            string
	Version                                 int
	Config                                  failureConfig
	Status, Error, TraceSHA256              string
	Generated, Completed, Unresolved, Ticks int
	Counts                                  map[string]int
	Checks                                  []string
	History                                 []checkedOperation
	Events                                  []runEvent
	States                                  []replayState
	Final                                   []map[string]string
}

type failureAttempt struct {
	command                                        command
	call                                           int64
	shard, client, node, index, deadline, attempts int
	entry                                          Entry
	replayed, replyLost                            bool
}
type failureGroup struct {
	leaderTerms                    map[int]int
	c                              *Cluster
	isolated, restoreAt, restartAt int
	delayed, dropReply             bool
	scheduled                      map[int]bool
}

// runFailures drives the SAME proposal, receive, election, commit and snapshot
// code as the live replicas, with a logical clock and a seeded network scheduler.
// WAL sync/recovery are real files in an isolated temporary directory. It does
// not simulate physical power failure, gRPC internals, or arbitrary disk damage.
func runFailures(config failureConfig) (*failureReport, error) {
	if config.Operations < 1 || config.Operations > 10000 || (config.Shards != 1 && config.Shards != 2) {
		return nil, fmt.Errorf("use 1..10000 operations and 1 or 2 shards")
	}
	root, err := os.MkdirTemp("", "raft-seeded-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(root) // Only this run's private scratch directory.
	report := &failureReport{Version: failureRunnerVersion, Config: config, Status: "running", Counts: map[string]int{}, Checks: []string{}, History: []checkedOperation{}, Events: []runEvent{}}
	groups := make([]failureGroup, config.Shards)
	for i := range groups {
		c, err := NewDurableCluster(filepath.Join(root, fmt.Sprintf("shard-%d", i)))
		if err != nil {
			return nil, err
		}
		defer c.store.close()
		groups[i] = failureGroup{c: c, isolated: -1, restartAt: -1, scheduled: map[int]bool{}, leaderTerms: map[int]int{}}
	}
	if executable, err := os.Executable(); err == nil {
		if binary, err := os.ReadFile(executable); err == nil {
			digest := sha256.Sum256(binary)
			report.BinarySHA256 = hex.EncodeToString(digest[:])
		}
	}
	rng := rand.New(rand.NewSource(config.Seed))
	lastState := make([]string, config.Shards)
	stateIndex := make([]int, config.Shards)
	event := func(tick, shard int, kind, detail string, from, to, index int) {
		g := &groups[shard]
		state := replayState{Shard: shard}
		for _, n := range g.c.Nodes {
			rows := make(map[string]string, len(n.KV))
			for k, v := range n.KV {
				rows[k] = v
			}
			state.Servers = append(state.Servers, replayReplica{ID: n.ID, Term: n.Term, Commit: n.Commit, LogEntries: len(n.Log), SnapshotIndex: n.Snapshot.Index, Role: n.Role, Up: n.Up, Isolated: g.isolated == n.ID, Rows: rows})
		}
		encoded, _ := json.Marshal(state)
		if string(encoded) != lastState[shard] {
			stateIndex[shard] = len(report.States)
			report.States = append(report.States, state)
			lastState[shard] = string(encoded)
		}
		report.Events = append(report.Events, runEvent{tick, shard, from, to, index, kind, detail, stateIndex[shard]})
	}
	leader := func(g *failureGroup) *Node {
		var best *Node
		for _, n := range g.c.Nodes {
			if n.Up && n.Role == "leader" && (best == nil || n.Term > best.Term) {
				best = n
			}
		}
		return best
	}
	clients := make([]*failureAttempt, config.Shards*2)
	prior := make([][]command, len(clients))
	healed := false
	maxTicks := config.Operations*100 + 2000
	for tick := 1; tick <= maxTicks; tick++ {
		report.Ticks = tick
		// Every 40 ticks inject a different failure. A seeded choice picks its
		// group and server. Faults expire; a final healthy drain resolves uncertain
		// commands using the SAME request ID instead of silently omitting them.
		if report.Generated < config.Operations && tick%40 == 0 {
			shard := rng.Intn(config.Shards)
			g := &groups[shard]
			kind := (tick/40 - 1) % 6
			id := rng.Intn(replicaCount)
			if n := leader(g); n != nil {
				id = n.ID
			}
			switch kind {
			case 0:
				if g.c.Nodes[id].Up {
					g.c.Toggle(id)
					g.restartAt = id
					g.restoreAt = tick + 18
					report.Counts["crash"]++
					event(tick, shard, "crash", "Leader stopped; volatile memory discarded", id, id, 0)
				}
			case 1:
				g.isolated = id
				g.restoreAt = tick + 23
				report.Counts["partition"]++
				event(tick, shard, "partition", "One server cannot communicate with its peers", id, id, 0)
			case 2:
				// Drop the next queued message, even if idle heartbeats are all there is.
				if len(g.c.Messages) > 0 {
					m := g.c.Messages[0]
					g.c.Messages = g.c.Messages[1:]
					report.Counts["drop"]++
					event(tick, shard, "drop", m.Kind, m.From, m.To, m.Index)
				}
			case 3:
				g.delayed = true
				g.restoreAt = tick + 18
				report.Counts["delay"]++
				event(tick, shard, "delay", "Peer messages delayed by 12 logical ticks", -1, -1, 0)
			case 4:
				for _, n := range g.c.Nodes {
					if n.Up && n.Commit > n.Snapshot.Index {
						if err := g.c.TakeSnapshot(n); err != nil {
							return nil, err
						}
						report.Counts["snapshot"]++
						event(tick, shard, "snapshot", "Committed state and retry receipts compacted", n.ID, n.ID, n.Commit)
					}
				}
			case 5:
				// The first response of the next completed command is lost. The client
				// retries without changing the command's identity or invocation time.
				report.Counts["reply-loss-armed"]++
				event(tick, shard, "reply-loss-armed", "Next client response in this shard will be dropped", -1, -1, 0)
				g.dropReply = true
			}
		}
		if report.Generated == config.Operations && !healed {
			healed = true
			for shard := range groups {
				g := &groups[shard]
				g.isolated = -1
				g.delayed = false
				for _, n := range g.c.Nodes {
					if !n.Up {
						g.c.Toggle(n.ID)
					}
				}
				g.restartAt = -1
				event(tick, shard, "drain", "Fault injection stopped; resolve pending requests", -1, -1, 0)
			}
		}
		for shard := range groups {
			g := &groups[shard]
			c := g.c
			if g.restoreAt > 0 && tick >= g.restoreAt {
				if g.restartAt >= 0 {
					c.Toggle(g.restartAt)
					g.restartAt = -1
				}
				g.isolated = -1
				g.delayed = false
				g.restoreAt = 0
				event(tick, shard, "heal", "Communication restored and stopped server restarted", -1, -1, 0)
			}
			c.Tick = tick
			pending := c.Messages
			c.Messages = nil
			// Randomize queue order deterministically. New messages wait until the next
			// tick; no goroutines or wall-clock races influence this execution order.
			rng.Shuffle(len(pending), func(i, j int) { pending[i], pending[j] = pending[j], pending[i] })
			for _, m := range pending {
				if !g.scheduled[m.ID] {
					g.scheduled[m.ID] = true
					m.Due = tick + 1 + rng.Intn(3)
					if g.delayed {
						m.Due += 12
					}
					report.Counts["scheduled"]++
				}
				if m.Due > tick {
					c.Messages = append(c.Messages, m)
					continue
				}
				delete(g.scheduled, m.ID)
				if (g.isolated >= 0 && (m.From == g.isolated || m.To == g.isolated)) || !c.Nodes[m.To].Up {
					report.Counts["drop"]++
					event(tick, shard, "drop", m.Kind, m.From, m.To, m.Index)
					continue
				}
				report.Counts["delivered"]++
				// Keep transport evidence for replay, including votes and successful ACKs.
				c.receive(m)
				event(tick, shard, "deliver", m.Kind, m.From, m.To, m.Index)
			}
			for _, n := range c.Nodes {
				if !n.Up {
					continue
				}
				if n.Role == "leader" {
					if tick%4 == 0 {
						c.broadcast(n)
					}
				} else if tick >= n.Deadline {
					c.election(n)
				}
			}
			if c.storageErr != nil {
				return nil, c.storageErr
			}
			for _, n := range c.Nodes {
				if n.Up && n.Role == "leader" && g.leaderTerms[n.ID] != n.Term {
					g.leaderTerms[n.ID] = n.Term
					event(tick, shard, "leader", fmt.Sprintf("Server %d elected leader in term %d", n.ID+1, n.Term), n.ID, n.ID, n.Commit)
				}
			}
			for _, n := range c.Nodes {
				if !n.Up {
					continue
				}
				if n.Commit < n.Snapshot.Index || n.Commit > n.lastIndex() {
					return nil, fmt.Errorf("invalid commit boundary")
				}
			}
		}
		for id := range clients {
			op := clients[id]
			if op == nil && report.Generated < config.Operations {
				seq := report.Generated
				report.Generated++
				key := fmt.Sprintf("key:%d", rng.Intn(12))
				cmd := command{Operation: "write", Key: key, Value: fmt.Sprintf("value:%d", seq), RequestID: fmt.Sprintf("seed:%d:op:%d", config.Seed, seq)}
				choice := rng.Intn(10)
				if choice < 3 {
					cmd.Operation = "read"
					cmd.Value = ""
				} else if choice < 5 {
					cmd.Operation = "delete"
					cmd.Value = ""
				} else if choice == 9 && len(prior[id]) > 0 {
					cmd = prior[id][rng.Intn(len(prior[id]))]
					report.Counts["retry-old-id"]++
				}
				op = &failureAttempt{command: cmd, call: int64(tick) * 2, shard: shardForKey(cmd.Key, config.Shards), client: id, node: -1}
				clients[id] = op
				event(tick, op.shard, "invoke", cmd.Operation+" "+cmd.Key, id, -1, 0)
			}
			if op == nil {
				continue
			}
			g := &groups[op.shard]
			c := g.c
			if op.node >= 0 {
				n := c.Nodes[op.node]
				if n.Up && n.matches(op.index, op.entry) && n.Commit >= op.index {
					// A lost reply keeps this logical operation open, including its original
					// call time. No successful-but-unobserved write is erased from history.
					if !op.replyLost && !healed && (g.dropReply || rng.Intn(13) == 0) {
						g.dropReply = false
						op.replyLost = true
						op.node = -1
						report.Counts["reply-loss"]++
						event(tick, op.shard, "reply-loss", op.command.RequestID, -1, id, op.index)
						continue
					}
					value, found := n.KV[op.command.Key]
					if op.command.Operation == "write" {
						value = op.command.Value
						found = true
					}
					if op.command.Operation == "delete" {
						value = ""
						found = false
					}
					out := receipt{ShardID: op.shard, ServerID: n.ID, Operation: op.command.Operation, RequestID: op.command.RequestID, Key: op.command.Key, Value: value, Found: found, Index: op.index, Term: op.entry.Term, Committed: true, Replayed: op.replayed}
					report.History = append(report.History, checkedOperation{id, op.shard, op.call, int64(tick)*2 + 1, op.command, out})
					report.Completed++
					if op.command.Operation != "read" {
						prior[id] = append(prior[id], op.command)
					}
					event(tick, op.shard, "response", op.command.Operation+" "+op.command.Key, n.ID, id, op.index)
					clients[id] = nil
					continue
				}
				if !n.Up || n.Role != "leader" || !n.matches(op.index, op.entry) || tick >= op.deadline {
					op.node = -1
					report.Counts["retry"]++
				} else {
					continue
				}
			}
			if n := leader(g); n != nil {
				op.attempts++
				index, entry, replayed, err := c.proposeWithReadID(n, op.command, fmt.Sprintf("read:%s:%d", op.command.RequestID, op.attempts))
				if err == nil {
					op.node = n.ID
					op.index = index
					op.entry = entry
					op.replayed = replayed
					op.deadline = tick + 35
				}
			}
		}
		if report.Completed == config.Operations {
			break
		}
	}
	report.Unresolved = report.Generated - report.Completed
	if report.Unresolved > 0 {
		report.Status = "inconclusive"
		report.Error = "Pending operations did not resolve after healing; no passing correctness claim."
	} else {
		report.Status = "passed"
	}
	for shard := range groups {
		history := []porcupine.Operation{}
		for _, op := range report.History {
			if op.Shard == shard {
				history = append(history, porcupine.Operation{ClientId: op.Client, Input: op.Input, Output: op.Output, Call: op.Call, Return: op.Return})
			}
		}
		result, _ := porcupine.CheckOperationsVerbose(kvModel, history, 10*time.Second)
		report.Checks = append(report.Checks, fmt.Sprintf("Shard %d: %s (%d completed logical operations)", shard+1, result, len(history)))
		if result != porcupine.Ok {
			report.Status = "failed"
			report.Error = fmt.Sprintf("Porcupine returned %s for shard %d", result, shard+1)
		}
		g := &groups[shard]
		// Finish replication, then restart ALL replicas from disk and read back the
		// final state through a newly committed barrier. Completed historical values
		// can be overwritten, so compare against the final checked workload state.
		expected := map[string]string{}
		latest := map[string]int{}
		for _, op := range report.History {
			if op.Shard != shard || op.Input.Operation == "read" || op.Output.Index <= latest[op.Input.Key] {
				continue
			}
			latest[op.Input.Key] = op.Output.Index
			if op.Input.Operation == "delete" {
				delete(expected, op.Input.Key)
			} else {
				expected[op.Input.Key] = op.Input.Value
			}
		}
		report.Final = append(report.Final, expected)
		for _, n := range g.c.Nodes {
			if n.Up {
				g.c.Toggle(n.ID)
			}
		}
		for _, n := range g.c.Nodes {
			g.c.Toggle(n.ID)
		}
		for i := 0; i < 80; i++ {
			g.c.Step()
		}
		for _, n := range g.c.Nodes {
			if !equalKV(n.KV, expected) {
				report.Status = "failed"
				report.Error = fmt.Sprintf("shard %d server %d final recovery mismatch", shard+1, n.ID+1)
			}
		}
		for keyID := 0; keyID < 12; keyID++ {
			key := fmt.Sprintf("key:%d", keyID)
			if shardForKey(key, config.Shards) != shard {
				continue
			}
			n := leader(g)
			if n == nil {
				report.Status = "failed"
				report.Error = "No leader after final restart"
				break
			}
			index, entry, _, err := g.c.proposeWithReadID(n, command{Operation: "read", Key: key}, fmt.Sprintf("recovery:%d:%s", shard, key))
			if err != nil {
				return nil, err
			}
			for wait := 0; wait < 80 && n.Commit < index; wait++ {
				g.c.Step()
			}
			value, found := n.KV[key]
			want, wanted := expected[key]
			if !n.matches(index, entry) || n.Commit < index || value != want || found != wanted {
				report.Status = "failed"
				report.Error = "Verified read mismatch after restart: " + key
			}
		}
		report.Checks = append(report.Checks, fmt.Sprintf("Shard %d: final state checked on all replicas and read barriers after full restart", shard+1))

	}
	// A fingerprint covers logical evidence only, not file paths or wall time.
	evidence, _ := json.Marshal(struct {
		Config  failureConfig
		History []checkedOperation
		Events  []runEvent
		States  []replayState
		Final   []map[string]string
	}{config, report.History, report.Events, report.States, report.Final})
	hash := sha256.Sum256(evidence)
	report.TraceSHA256 = hex.EncodeToString(hash[:])
	return report, nil
}

func equalKV(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if b[k] != v {
			return false
		}
	}
	return true
}

func writeFailureReport(dir string, report *failureReport) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(report, "", "  ")
	if err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(dir, "run.json"), data, 0600); err != nil {
		return err
	}
	return writeReplayHTML(filepath.Join(dir, "replay.html"), data)
}
