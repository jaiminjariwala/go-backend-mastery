"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { conceptsURL } from "@/lib/concepts";
import sample from "../../public/benchmarks/local-validation.json";
import { DisclosureSummary } from "./disclosure-summary";
import "./benchmark-results.css";

type Result = Omit<(typeof sample.Cases)[number], "Statuses">;
type Report = Omit<typeof sample, "Cases" | "MeasuredOn" | "RunNote"> & {
  Cases: Result[];
  MeasuredOn?: string;
  RunNote?: string;
};

const command = "go run ./17-sharded-raft-kv -mode=benchmark -operations=500 -workers=8";
const metrics = {
  Throughput: "How many writes finish each second?",
  Latency: "How long does one save take?",
  Errors: "How many writes go unconfirmed?",
  Recovery: "How soon can we save again after a failure?",
};
type Metric = keyof typeof metrics;
const scenarios: Record<string, string> = {
  normal: "Healthy",
  "leader-killed": "Leader stopped",
  "network-split": "Network split",
};
const num = (n: number, digits = 0) => n.toLocaleString("en-US", {maximumFractionDigits: digits});
const shards = (n: number) => n === 1 ? "1 shard" : `${n} shards`;
const scenario = (item: Result) => scenarios[item.Scenario] || item.Scenario;

const caseTitle = (item: Result) => item.Scenario === "normal"
  ? `${item.Shards} healthy ${item.Shards === 1 ? "shard" : "shards"}` : scenario(item);

function readReport(text: string): Report {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.Cases) || !data.Cases.length ||
    !["GoVersion", "OS", "Arch", "Workload", "Measurement"].every(k => typeof data[k] === "string") ||
    !Number.isInteger(data.LogicalCPUs) ||
    (data.RunNote != null && typeof data.RunNote !== "string") ||
    (data.MeasuredOn != null && typeof data.MeasuredOn !== "string") ||
    data.Cases.some((r: Result) => !r || typeof r.Scenario !== "string" || !Object.hasOwn(scenarios, r.Scenario) ||
      ![r.Attempts, r.Successes, r.VerifiedWrites, r.Errors, r.Shards, r.Concurrency].every(v => Number.isSafeInteger(v) && v >= 0) ||
      !r.Shards || !r.Concurrency || !r.Attempts || r.Successes + r.Errors !== r.Attempts ||
      r.VerifiedWrites > r.Successes || r.FaultError ||
      ![r.SuccessfulOpsPerSecond, r.P50MS, r.P95MS, r.P99MS, r.Seconds].every(v => Number.isFinite(v) && v >= 0) ||
      !Number.isFinite(r.FirstAffectedSuccessAfterFaultMS))) throw new Error("Invalid report");
  return data;
}

function measure(item: Result, metric: Metric, rank: number) {
  switch (metric) {
    case "Throughput": return item.SuccessfulOpsPerSecond;
    case "Latency": return item.Successes ? item[percentileKeys[rank]] : null;
    case "Errors": return item.Errors;
    case "Recovery": return item.Scenario === "normal" || item.FirstAffectedSuccessAfterFaultMS < 0
      ? null : item.FirstAffectedSuccessAfterFaultMS / 1000;
  }
}

function display(item: Result, metric: Metric, v: number | null) {
  if (v == null) return metric === "Latency" ? "No saves" : item.Scenario === "normal" ? "No fault" : "Not seen";
  if (metric === "Recovery") return `${num(v, 2)} s`;
  if (metric === "Latency") return `${num(v, 1)} ms`;
  if (metric === "Errors") return `${num(v)} / ${num(item.Attempts)}`;
  return num(v, 2);
}

const metricNames = Object.keys(metrics) as Metric[];
const percentileKeys = ["P50MS", "P95MS", "P99MS"] as const;
const percent = [50, 95, 99];

function LessonLink({ metric, question = false }: { metric: Metric; question?: boolean }) {
  return (
    <a className="bench-learn" href={`${conceptsURL}/#${metric.toLowerCase()}`}
      target="_blank" rel="noopener" aria-label={`Learn about ${metric} in Concepts (opens a new tab)`}>
      {question && <strong>{metric}</strong>}
      <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35">
        <circle cx="9" cy="9" r="7.2"/><path d="M9 8v4" strokeLinecap="round"/><circle cx="9" cy="5.5" r=".85" fill="currentColor" stroke="none"/>
      </svg>
      {question && <span>{metrics[metric]}</span>}
    </a>
  );
}

function Comparison({ cases }: { cases: Result[] }) {
  const [metric, setMetric] = useState<Metric>("Throughput");
  const [rank, setRank] = useState(1);
  const [index, select] = useState(Math.max(0, cases.findIndex(c => c.Shards === 2 && c.Scenario === "normal")));
  const current = cases[index];
  const values = cases.map(c => measure(c, metric, rank));
  const limit = values.reduce<number>((max, v) => Math.max(max, v ?? 0), 0) || 1;
  const normal = current.Scenario === "normal";
  const baseline = cases.find(c => c.Scenario === "normal" && c.Shards === (normal ? 1 : current.Shards) &&
    c.Concurrency === current.Concurrency && c.Attempts === current.Attempts);
  const change = baseline?.SuccessfulOpsPerSecond
    ? (current.SuccessfulOpsPerSecond / baseline.SuccessfulOpsPerSecond - 1) * 100 : null;

  function chooseMetric(next: Metric) {
    if (next === metric) return;
    setMetric(next);
    if (next === "Recovery" && normal) {
      const fault = cases.findIndex(c => c.Scenario !== "normal");
      if (fault !== -1) select(fault);
    }
  }

  const value = values[index];
  const unit = { Throughput: "writes/s", Latency: "ms", Recovery: "s", Errors: `of ${num(current.Attempts)} writes` }[metric];
  const label = {
    Throughput: "Confirmed writes per second",
    Latency: rank === 0 ? "Median wait in milliseconds" : `p${percent[rank]} wait in milliseconds`,
    Errors: "Unconfirmed writes out of all attempts",
    Recovery: "Seconds until the next confirmed write",
  }[metric];
  const fault = current.Scenario === "leader-killed"
    ? "The test stopped the leader of Shard 1."
    : "The test disconnected the leader of Shard 1 from its two peers.";
  const confirmed = current.Errors || current.Attempts === 1
    ? `${num(current.Successes)} of ${num(current.Attempts)} writes`
    : `all ${num(current.Attempts)} writes`;

  return (
    <div className="bench-chart">
      <div className="bench-tabs" role="group" aria-label="Compare by">
        {metricNames.map(name => (
          <button key={name} aria-pressed={metric === name} onClick={() => chooseMetric(name)}>{name}</button>
        ))}
      </div>
      <div className="bench-comparison">
        <div>
          <div className="bench-metric">
            <h3>{metrics[metric]}</h3>
            <LessonLink metric={metric} />
          </div>
          <p className="bench-scale">{label} · {metric === "Throughput" ? "Higher" : "Lower"} is better</p>
          <div className="bench-plot" role="group" aria-label={label}>
            {cases.map((c, i) => {
              const v = values[i];
              const name = display(c, metric, v);
              return (
                <button key={i} className="bench-case" onClick={() => select(i)} aria-pressed={i === index}>
                  <span>{caseTitle(c)}</span>
                  <span className="bench-track" aria-hidden="true">
                    {v !== null && v > 0 && <span style={{width: `${v * 100 / limit}%`}} />}
                  </span>
                  <strong>{name}</strong>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none">
                    <path d="m6 4 4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              );
            })}
          </div>
        </div>
        <div className="bench-summary">
          <div aria-live="polite" aria-atomic="true">
            <h3>{caseTitle(current)}{!normal && ` · ${shards(current.Shards)}`}</h3>
            <div className="bench-value">
              {value == null ? display(current, metric, value) : <>
                {num(value, metric === "Latency" ? 1 : 2)} <small>{unit}</small>
              </>}
            </div>
            {metric === "Throughput" && <>
              <p>The database confirmed <strong>{confirmed}</strong> in <strong>{num(current.Seconds, 2)} seconds</strong>.</p>
              {current.Errors > 0
                ? <p>{!normal && fault} {num(current.Errors)} {current.Errors === 1 ? "write went" : "writes went"} unconfirmed.</p>
                : change !== null && Math.abs(change) >= .05
                  ? <p>That’s <strong>{num(Math.abs(change), 1)}% {change > 0 ? "more" : "fewer"}</strong> writes per second than {normal ? "with one shard" : "in the healthy test with the same number of shards"}.</p>
                  : !normal ? <p>{fault}</p> : current.Shards === 1 && <p>Every write went to the same shard. Compare this with the two-shard test.</p>}
            </>}
            {metric === "Latency" && (current.Successes ? <>
              <p><strong>{num(Math.ceil(current.Successes * percent[rank] / 100))} of {num(current.Successes)}</strong> confirmed writes finished within this time.</p>
              <p>{rank === 0 ? "The median shows a typical wait." : rank === 1
                ? "The slowest 5% can take longer. The median can hide those delays."
                : current.Successes < 100 ? "With fewer than 100 saves, p99 is the slowest wait." : "At most 1% took longer. A few slow writes can shift this number."}</p>
            </> : <p>There were no confirmed writes to time.</p>)}
            {metric === "Errors" && <>
              <p>{current.Errors
                ? "The test client didn’t get confirmation for these writes. Some may still have been saved."
                : "The test client received confirmation for every write."}</p>
              {!normal && <p>{fault}</p>}
            </>}
            {metric === "Recovery" && <p>{normal ? "No failure occurred, so there’s no recovery time to measure." : value == null
              ? "Shard 1 didn’t confirm a new write before the test ended. It may have recovered later."
              : `${fault} This is how long it took Shard 1 to confirm a new write after that.`}</p>}
            {current.VerifiedWrites < current.Successes && <p role="alert">
              Only {num(current.VerifiedWrites)} of {num(current.Successes)} confirmed writes could be read back.
            </p>}
          </div>
          {metric === "Latency" && <div className="bench-options" role="group" aria-label="Choose a percentile">
            {percent.map((pct, n) => (
              <button key={pct} aria-pressed={rank === n} onClick={() => setRank(n)}>
                {n === 0 ? "Median" : `p${pct}`}
              </button>
            ))}
          </div>}
        </div>
      </div>
    </div>
  );
}

type Job = { Running: boolean; Error: string; Report?: Report };

function useBenchmark(ready: boolean) {
  const [job, setJob] = useState<Job>();
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (!ready || starting) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const response = await fetch("/api/benchmarks", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const state: Job = await response.json();
        if (controller.signal.aborted) return;
        setJob(state);
        if (state.Running) timer = setTimeout(check, 1500);
      } catch {
        if (!controller.signal.aborted) {
          setJob(undefined);
          setError("Couldn’t check your run. Reopen Benchmarks to reconnect.");
        }
      }
    }
    check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [ready, starting]);

  async function start(Writes: number, Workers: number) {
    if (!ready || starting || job?.Running) return;
    setStarting(true);
    setError("");
    try {
      const res = await fetch("/api/benchmarks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ Writes, Workers }),
      });
      if (!res.ok) {
        setError((await res.text()).trim() || "Couldn’t start a benchmark.");
        return false;
      }
      setJob(await res.json());
      return true;
    } catch {
      setError("Couldn’t reach the benchmark runner. Check your connection.");
      return false;
    } finally {
      setStarting(false);
    }
  }

  return { job, start, error, setError, running: ready && (starting || job?.Running) };
}

function Choices({ label, options, value, onChange }: {
  label: string; options: number[]; value: number; onChange: (value: number) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span>{label}</span>
      <div className="bench-options">
        {options.map(n => <button key={n} aria-pressed={n === value} onClick={() => onChange(n)}>{n}</button>)}
      </div>
    </div>
  );
}

export function BenchmarkResults({ ready, unavailable }: { ready: boolean; unavailable: string }) {
  const { job, start, error, setError, running } = useBenchmark(ready);
  const [mode, setMode] = useState<"run" | "setup" | "example" | "file">("run");
  const [upload, setUpload] = useState<{name: string; report: Report; revision: number}>();
  const [writes, setWrites] = useState(24);
  const [workers, setWorkers] = useState(4);
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const report = mode === "example" ? sample : mode === "file" ? upload?.report : mode === "run" ? job?.Report : null;
  const source = mode === "example" ? "Recorded example" : mode === "file" ? upload?.name : "Your run · Temporary database";
  const first = report?.Cases[0];
  const uniform = first && report.Cases.every(c => c.Attempts === first.Attempts && c.Concurrency === first.Concurrency);
  return (
    <section className="bench" aria-label="Write benchmarks">
      <div className="bench-heading bench-intro">
        <div>
          <h2>{report ? "Benchmark results" : "Can everyone save their place at once?"}</h2>
          {report ? <p>{source}
            {uniform && ` · ${num(first.Attempts)} writes per test · ${first.Concurrency} ${first.Concurrency === 1 ? "worker" : "workers"}`}</p>
            : <p>Imagine thousands of people pausing Netflix at once. Each saved playback position is a write. A benchmark tests how quickly the database can save those positions, even when a server fails.</p>}
        </div>
        {report && <div className="bench-actions">
          {mode !== "example" && <button className="pill-button" onClick={() => setMode("example")}>View example</button>}
          {mode !== "run" && job?.Report && <button className="pill-button" onClick={() => setMode("run")}>Your run</button>}
          <button className="pill-button primary" onClick={() => setMode("setup")}>{running ? "Run in progress" : "New benchmark"}</button>
        </div>}
      </div>
      {!report && <div className="bench-setup">
        <div className="bench-questions">
          {metricNames.map(metric => <LessonLink key={metric} metric={metric} question />)}
        </div>
        <div className="bench-config">
          <h3>{running ? "Running four tests…" : "Run your own benchmark"}</h3>
          <p>{running ? "We’re testing four scenarios and reading back each confirmed write. You can explore other tabs while this runs. The test stops after 105 seconds." :
            "Compare one shard with two, then see what happens when a leader stops or servers lose contact. The test uses a separate database."}</p>
          {running ? <progress aria-label="Running benchmark" /> : ready ? <>
            <div className="bench-fields">
              <Choices label="Writes per test" options={[24, 48]} value={writes} onChange={setWrites} />
              <Choices label="Parallel workers" options={[1, 2, 4]} value={workers} onChange={setWorkers} />
            </div>
            <p className="bench-note">Up to {workers} {workers === 1 ? "write" : "writes"} at once · {writes * 4} total attempts</p>
          </> : <p>{unavailable || "Connecting to your session…"}</p>}
          <div className="bench-actions">
            {ready && !running && <button className="pill-button primary" onClick={async () => {
              if (await start(writes, workers)) setMode("run");
            }}>Run benchmark</button>}
            <button className="pill-button" onClick={() => setMode("example")}>View example</button>
            {job?.Report && <button className="bench-link" onClick={() => setMode("run")}>Your run</button>}
          </div>
        </div>
      </div>}
      {(error || (mode === "run" && job?.Error)) && <p role="alert">{error || job?.Error}</p>}
      {report && <Comparison key={mode + upload?.revision} cases={report.Cases} />}
      <div className="bench-more">
        {report && <details name="benchmark-info">
          <DisclosureSummary>How we measured</DisclosureSummary>
          <p>Each worker sends one write at a time and waits for a reply before sending another. The clock measures the trip from the test client to the database and back. Your browser connection is outside that measurement.</p>
          {mode === "run" && <p>This run shared a host with live sessions and used temporary storage. Timing varies with server load.</p>}
          {report.MeasuredOn && <p>Measured on {report.MeasuredOn}{mode === "example" && " in a local test"}.</p>}
          <p>{report.GoVersion} · {report.OS}/{report.Arch} · {report.LogicalCPUs} logical CPUs</p>
          {report.RunNote && <p>{report.RunNote}</p>}
          <p>{report.Workload}</p>
          <p>{report.Measurement}</p>
          <p>After the timed run, the test restores the cluster and reads back each confirmed write. Recovery measures the first successful write started after the fault on Shard 1.</p>
          <div className="overflow-x-auto">
            <table>
              <thead><tr>{["Scenario","Workers","Writes/s","p50","p95","p99","Errors / attempts","Verified / confirmed"].map(h => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{report.Cases.map((c, i) => <tr key={i}>
                <td>{scenario(c)} · {shards(c.Shards)}</td><td>{c.Concurrency}</td><td>{num(c.SuccessfulOpsPerSecond, 2)}</td>
                {[c.P50MS, c.P95MS, c.P99MS].map((v, n) => <td key={n}>{c.Successes ? num(v, 1) + " ms" : "—"}</td>)}
                <td>{c.Errors} / {c.Attempts}</td><td>{c.VerifiedWrites} / {c.Successes}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>}
        <details name="benchmark-info">
          <DisclosureSummary>Run locally or open a report</DisclosureSummary>
          <p>Run this from the repository root. The test starts temporary servers and prints the report directory when it finishes.</p>
          <div className="bench-command">
            <code>{command.split(" ").map((arg, i) => (
              <Fragment key={i}>{i > 0 && " "}<span className="whitespace-nowrap">{arg}</span></Fragment>
            ))}</code>
            <button className="console-button" onClick={async () => {
              try { await navigator.clipboard.writeText(command); setCopied(true); }
              catch { setCopied(false); setError("Select the command to copy it manually."); }
            }}>{copied ? "Copied" : "Copy command"}</button>
          </div>
          <p>Select benchmark.json from that directory. Your file stays in this browser.</p>
          <div className="bench-actions">
            <button className="console-button" onClick={() => file.current?.click()}>Open report</button>
            {report && <a className="bench-link" download="benchmark.json"
              href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(report, null, 2))}>Download report</a>}
          </div>
          <input ref={file} type="file" hidden accept="application/json,.json" aria-label="Open a benchmark.json report"
            onChange={async e => {
              const selected = e.target.files?.[0];
              if (!selected) return;
              e.target.value = "";
              try {
                const parsed = readReport(await selected.text());
                setUpload(previous => ({ name: selected.name, report: parsed, revision: (previous?.revision ?? 0) + 1 }));
                setMode("file");
                setError("");
              } catch {
                setError("Choose a valid benchmark.json from the Go runner. The current report is unchanged.");
              }
            }} />
        </details>
      </div>
    </section>
  );
}
