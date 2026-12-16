package main

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestSeededFailureReplay(t *testing.T) {
	config := failureConfig{Seed: 42, Operations: 180, Shards: 2}
	a, err := runFailures(config)
	if err != nil {
		t.Fatal(err)
	}
	b, err := runFailures(config)
	if err != nil {
		t.Fatal(err)
	}
	if a.Status != "passed" {
		t.Fatalf("%s: %s", a.Status, a.Error)
	}
	if a.TraceSHA256 != b.TraceSHA256 || !reflect.DeepEqual(a.History, b.History) || !reflect.DeepEqual(a.Events, b.Events) || !reflect.DeepEqual(a.States, b.States) {
		t.Fatal("same seed produced different logical evidence")
	}
	// A replay frame must belong to the event's shard, and capture the
	// transition itself rather than reading mutable nodes after the run.
	for _, e := range a.Events {
		if e.State < 0 || e.State >= len(a.States) {
			t.Fatal("invalid replay state reference")
		}
		state := a.States[e.State]
		if state.Shard != e.Shard || len(state.Servers) != replicaCount {
			t.Fatal("wrong replay group")
		}
		if e.Kind == "crash" && state.Servers[e.From].Up {
			t.Fatal("crash frame still shows a running server")
		}
		if e.Kind == "partition" && !state.Servers[e.From].Isolated {
			t.Fatal("partition missing from replay")
		}
		if e.Kind == "leader" && (state.Servers[e.From].Role != "leader" || !state.Servers[e.From].Up) {
			t.Fatal("leader event missing leader")
		}
	}
	for _, kind := range []string{"crash", "partition", "drop", "delay", "snapshot", "reply-loss", "retry-old-id"} {
		if a.Counts[kind] == 0 {
			t.Errorf("did not exercise %s", kind)
		}
	}
	c, err := runFailures(failureConfig{43, 180, 2})
	if err != nil {
		t.Fatal(err)
	}
	if c.TraceSHA256 == a.TraceSHA256 {
		t.Fatal("different seed produced identical evidence")
	}
	data, _ := json.Marshal(a)
	if !json.Valid(data) {
		t.Fatal("invalid report")
	}
}

func TestFailureRunnerBounds(t *testing.T) {
	for _, config := range []failureConfig{{1, 0, 2}, {1, 10001, 2}, {1, 10, 3}} {
		if _, err := runFailures(config); err == nil {
			t.Fatal("accepted invalid run")
		}
	}
}
