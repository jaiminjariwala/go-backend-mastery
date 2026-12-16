package main

import "testing"

func TestBenchmarkPercentiles(t *testing.T) {
	values := []float64{100, 1, 40, 2, 3}
	if percentile(append([]float64{}, values...), .50) != 3 || percentile(append([]float64{}, values...), .95) != 100 || percentile(nil, .99) != 0 {
		t.Fatal("incorrect nearest-rank latency percentile")
	}
}
