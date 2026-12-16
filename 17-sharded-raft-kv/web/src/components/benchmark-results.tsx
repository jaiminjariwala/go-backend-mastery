"use client";

import { useEffect, useState } from "react";
type Result = {
  Scenario: string;
  Shards: number;
  Concurrency: number;
  Attempts: number;
  Successes: number;
  Errors: number;
  VerifiedWrites: number;
  SuccessfulOpsPerSecond: number;
  P50MS: number;
  P95MS: number;
  P99MS: number;
  FirstAffectedSuccessAfterFaultMS: number;
};
type Report = {
  GoVersion: string;
  OS: string;
  Arch: string;
  LogicalCPUs: number;
  Workload: string;
  Measurement: string;
  RunNote?: string;
  Cases: Result[];
};
export function BenchmarkResults() {
  const [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    void fetch("/benchmarks/local-validation.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setReport)
      .catch(() => {});
  }, []);
  return (
    <section aria-label="Measured live benchmarks">
      <div className="console-intro">
        <h2>How fast are reads and writes?</h2>
        <p>Compare throughput and response times across workloads. Each run measures real requests to the Go servers.</p>
      </div>
      <details className="border-y border-gray-200 py-4 text-ui-13">
        <summary className="font-medium">Run your own benchmark</summary>
        <p className="mt-4 text-gray-600">Run this command from the repository root, then open the generated report.</p>
      <code className="mt-4 block overflow-x-auto rounded-lg bg-gray-50 p-3 text-xs">
        go run ./17-sharded-raft-kv -mode=benchmark -operations=500 -workers=8
        -output=/tmp/raft-benchmark
      </code>
      <label className="mt-4 block text-sm text-gray-600">
        Open a benchmark.json report
        <input
          type="file"
          accept="application/json,.json"
          className="mt-2 block text-xs file:mr-3 file:cursor-pointer file:rounded-lg file:bg-brand file:px-3 file:py-2 file:text-white"
          onChange={async (e) => {
            try {
              const file = e.target.files?.[0];
              if (!file) return;
              const parsed = JSON.parse(await file.text());
              if (
                !Array.isArray(parsed.Cases) ||
                parsed.Cases.some(
                  (c: Result) =>
                    !Number.isFinite(c.SuccessfulOpsPerSecond) ||
                    !Number.isFinite(c.Attempts),
                )
              )
                throw new Error("Not a benchmark report");
              setReport(parsed);
              setError("");
            } catch (err) {
              setError(String(err));
            }
          }}
        />
      </label>
      </details>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {report && (
        <>
          <p className="mt-5 text-sm leading-6 text-gray-600">
            {report.RunNote ||
              "Report loaded from your benchmark run. Inspect its workload and environment before comparing results."}
          </p>
          <p className="mt-3 text-xs text-gray-500">
            {report.GoVersion} · {report.OS}/{report.Arch} ·{" "}
            {report.LogicalCPUs} logical CPUs
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-gray-500">
                <tr>
                  {[
                    "Scenario",
                    "Shards",
                    "Successful ops/s",
                    "p50 / p95 / p99 ms",
                    "Errors / attempts",
                    "Writes verified",
                  ].map((h) => (
                    <th
                      key={h}
                      className="whitespace-nowrap border-b border-gray-200 px-3 py-3 font-medium"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.Cases.map((c) => (
                  <tr key={`${c.Scenario}:${c.Shards}`}>
                    <td className="border-b border-gray-100 px-3 py-4">
                      {c.Scenario}
                    </td>
                    <td className="border-b border-gray-100 px-3">
                      {c.Shards}
                    </td>
                    <td className="border-b border-gray-100 px-3 font-semibold">
                      {c.SuccessfulOpsPerSecond.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap border-b border-gray-100 px-3">
                      {c.P50MS.toFixed(1)} / {c.P95MS.toFixed(1)} /{" "}
                      {c.P99MS.toFixed(1)}
                    </td>
                    <td className="border-b border-gray-100 px-3">
                      {c.Errors} / {c.Attempts}
                    </td>
                    <td className="border-b border-gray-100 px-3">
                      {c.VerifiedWrites} / {c.Successes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="mt-4 text-xs leading-6 text-gray-500">
            <summary>Workload and measurement details</summary>
            <p>{report.Workload}</p>
            <p>{report.Measurement}</p>
            <p>
              Latency percentiles cover successes. Errors can include writes
              whose outcome is unknown. The script heals the cluster and reads
              every acknowledged write after timing ends.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
