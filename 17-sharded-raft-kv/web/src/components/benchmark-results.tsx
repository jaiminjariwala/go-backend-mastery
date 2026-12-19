"use client";

import { Fragment, useRef, useState } from "react";
import sample from "../../public/benchmarks/local-validation.json";
import { DisclosureSummary } from "./disclosure-summary";
import { PillButtons } from "./pill-buttons";
import "./benchmark-results.css";

type Result = Omit<(typeof sample.Cases)[number], "Statuses">;
type Report = Omit<typeof sample, "Cases" | "MeasuredOn" | "RunNote"> & {
  Cases: Result[];
  MeasuredOn?: string;
  RunNote?: string;
};

const command = "go run ./17-sharded-raft-kv -mode=benchmark -operations=500 -workers=8";
const metrics = {
  Throughput: "Successful writes per second",
  Latency: "95th percentile write latency",
  Errors: "Requests without confirmation",
  Recovery: "Recovery time on the affected shard",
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

function measure(item: Result, metric: Metric) {
  switch (metric) {
    case "Throughput": return item.SuccessfulOpsPerSecond;
    case "Latency": return item.Successes ? item.P95MS : null;
    case "Errors": return item.Errors;
    case "Recovery": return item.Scenario === "normal" || item.FirstAffectedSuccessAfterFaultMS < 0
      ? null : item.FirstAffectedSuccessAfterFaultMS / 1000;
  }
}

function display(item: Result, metric: Metric, v: number | null) {
  if (v == null) return metric === "Latency" ? "No writes" : item.Scenario === "normal" ? "No fault" : "Unobserved";
  if (metric === "Recovery") return `${num(v, 2)} s`;
  if (metric === "Latency") return `${num(v, 1)} ms`;
  if (metric === "Errors") return `${num(v)} / ${num(item.Attempts)}`;
  return num(v, 2);
}

function scaleFor(values: (number | null)[], count: boolean) {
  const max = Math.max(...values.map(value => value ?? 0));
  if (!max) return { limit: 1, ticks: [0] };

  // Round up to a readable interval, with whole ticks for request counts.
  const interval = max / 6;
  const unit = 10 ** Math.floor(Math.log10(interval));
  const step = [1, 2, 2.5, 5, 10].map(n => n * unit)
    .find(n => n >= interval && (!count || Number.isInteger(n))) ?? 1;
  const divisions = Math.ceil(max / step);
  return {
    limit: step * divisions,
    ticks: Array.from({ length: divisions + 1 }, (_, i) => step * i),
  };
}

const metricButtons = (Object.keys(metrics) as Metric[]).map(name => [name, name] as const);

function Comparison({ cases }: { cases: Result[] }) {
  const [metric, setMetric] = useState<Metric>("Throughput");
  const [index, select] = useState(Math.max(0, cases.findIndex(c => c.Shards === 2 && c.Scenario === "normal")));
  const current = cases[index];
  const values = cases.map(c => measure(c, metric));
  const { limit, ticks } = scaleFor(values, metric === "Errors");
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

  function takeaway() {
    if (metric === "Recovery") {
      if (normal) return "No fault was introduced in this test.";
      if (values[index] == null) return "No further write was confirmed on the affected shard during this test.";
      return current.Scenario === "leader-killed"
        ? "Time until Shard 1 confirmed another write after its leader stopped."
        : "Time until Shard 1 confirmed another write after its leader lost contact with its peers.";
    }
    if (metric === "Latency") return current.Successes
      ? "95% of successful writes finished within this time."
      : "There were no successful writes to time.";
    if (metric === "Errors") return current.Errors
      ? "These requests returned errors. Their writes may still have committed."
      : "Every request received a successful response.";
    if (change !== null && Math.abs(change) >= .05) {
      const comparison = normal ? "with one shard" : "in the healthy run with the same shard count";
      return `${num(Math.abs(change), 1)}% ${change > 0 ? "more" : "fewer"} writes per second than ${comparison}.`;
    }
    return `${num(current.Successes)} writes succeeded in ${num(current.Seconds, 2)} seconds.`;
  }

  const value = values[index];
  const higherIsBetter = metric === "Throughput";
  const unit = { Throughput: "writes/s", Latency: "ms", Recovery: "s", Errors: `of ${num(current.Attempts)} requests` }[metric];
  return (
    <div className="bench-chart">
      <div className="bench-heading">
        <div className="bench-metric">
          <h3 key={metric}>{metrics[metric]}</h3>
          <span className="bench-direction">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" transform={higherIsBetter ? undefined : "rotate(180 8 8)"}
                stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {higherIsBetter ? "Higher is better" : "Lower is better"}
          </span>
        </div>
        <div className="project-tabs" role="group" aria-label="Compare by">
          <PillButtons items={metricButtons} value={metric} onSelect={chooseMetric} />
        </div>
      </div>
      <div className="bench-comparison">
        <div className="bench-scroll">
          <div className="bench-plot" role="group" aria-label={metrics[metric]}>
            <div className="bench-axis" aria-hidden="true">
              {ticks.map(n => (
                <span key={n} style={{bottom: `${100 * n / limit}%`}}><span>{num(n, 3)}</span></span>
              ))}
            </div>
            {cases.map((c, i) => {
              const v = values[i];
              const label = display(c, metric, v);
              return (
                <button key={i} className="bench-case" onClick={() => select(i)} aria-pressed={i === index}
                  aria-label={`${scenario(c)}, ${shards(c.Shards)}, ${label}`}>
                  <span className="bench-column" aria-hidden="true" style={{height: `${(v ?? 0) * 100 / limit}%`}}>
                    <span className="bench-fill" />
                    <b key={metric} data-missing={v == null} data-empty={v == null || v === 0}>
                      {metric === "Errors" ? num(c.Errors) : label}
                    </b>
                  </span>
                  <span className="bench-name">{scenario(c)}<small>{shards(c.Shards)}</small></span>
                  {i === index && (
                    <span className="bench-selected" aria-hidden="true">
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                        <path d="m2 6 2.5 2.5L10 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Selected
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="bench-summary" key={metric + index} aria-live="polite">
          <h3>{scenario(current)} · {shards(current.Shards)}</h3>
          <div className="bench-value">
            {value == null ? display(current, metric, value) : <>
              {num(value, metric === "Latency" ? 1 : 2)} <small>{unit}</small>
            </>}
          </div>
          <p>{takeaway()}</p>
          <p className="bench-check" data-verified={current.VerifiedWrites === current.Successes}>
            {current.Successes ? <>{current.VerifiedWrites === current.Successes && "✓ "}{num(current.VerifiedWrites)} of {num(current.Successes)} confirmed writes verified</> : "No confirmed writes to verify"}
          </p>
          <dl aria-label="Response time">
            {([["Median", current.P50MS], ["95th percentile", current.P95MS], ["99th percentile", current.P99MS]] as const).map(([label, v]) => (
              <div key={label}><dt>{label}</dt><dd>{current.Successes ? <>{num(v, 1)} <small>ms</small></> : "—"}</dd></div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

export function BenchmarkResults() {
  const [report, setReport] = useState<Report>(sample);
  const [revision, setRevision] = useState(0);
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const first = report.Cases[0];
  const uniform = report.Cases.every(c => c.Attempts === first.Attempts && c.Concurrency === first.Concurrency);
  return (
    <section className="bench" aria-label="Write benchmarks">
      <div className="bench-heading bench-intro">
        <div>
          <h2>How do failures affect writes?</h2>
          <p>{source || "Recorded local run"}{report.MeasuredOn && ` · ${report.MeasuredOn}`}
            {uniform && ` · ${num(first.Attempts)} requests per test · ${first.Concurrency} workers`}</p>
        </div>
        <div className="flex items-center gap-2">
          {source && <button className="refresh-link" onClick={() => { setReport(sample); setSource(""); setError(""); }}>Reset</button>}
          <button className="console-button" onClick={() => file.current?.click()}>Open report</button>
          <input ref={file} type="file" hidden accept="application/json,.json" aria-label="Open a benchmark.json report"
            onChange={async e => {
              const selected = e.target.files?.[0];
              if (!selected) return;
              e.target.value = "";
              try {
                const parsed = readReport(await selected.text());
                setReport(parsed);
                setRevision(n => n + 1);
                setSource(selected.name);
                setError("");
              } catch {
                setError("Choose a valid benchmark.json from the Go runner. The current report is unchanged.");
              }
            }} />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-amber-800">{error}</p>}
      <Comparison key={source + revision} cases={report.Cases} />
      <div className="bench-more">
        <details name="benchmark-info">
          <DisclosureSummary>How we measured</DisclosureSummary>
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
        </details>
        <details name="benchmark-info">
          <DisclosureSummary>Run your own benchmark</DisclosureSummary>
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
          <p>Choose Open report and select benchmark.json from that directory. Your file stays in this browser.</p>
        </details>
      </div>
    </section>
  );
}
