"use client";

import { useEffect, useRef, useState } from "react";
import { Chevron } from "./chevron";
import "./failure-lab.css";
import { DisclosureSummary } from "./disclosure-summary";
import { ReplicaArtwork } from "./replica-artwork";
import {
  FailureTimeline,
  type ReplayEvent,
  type ReplayState,
} from "./failure-timeline";

type Report = {
  Version: number;
  Config: { Seed: number; Operations: number; Shards: number };
  Status: string;
  Error: string;
  TraceSHA256: string;
  Generated: number;
  Completed: number;
  Unresolved: number;
  Ticks: number;
  Counts: Record<string, number>;
  Checks: string[];
  History: { Shard: number }[];
  Events: ReplayEvent[];
  States?: ReplayState[];
};

function NumberField({
  label, name, value, onChange, min, max, disabled, invalid,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  disabled: boolean;
  invalid: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const step = (up: boolean) => {
    const field = input.current;
    if (!field) return;
    // Keep native step rounding, bounds and keyboard behavior.
    if (up) field.stepUp();
    else field.stepDown();
    onChange(field.value);
  };

  return (
    <div className="number-field">
      <label>
        {label}
        <input
          ref={input}
          aria-label={name}
          aria-describedby={label === "Seed" ? "seed-help" : undefined}
          aria-invalid={invalid}
          type="number"
          min={min}
          max={max}
          step={1}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <div className="number-steps">
        {["Increase", "Decrease"].map((action) => {
          const up = action === "Increase";
          const atLimit = up ? max !== undefined && Number(value) >= max
            : min !== undefined && Number(value) <= min;
          return (
            <button
              key={action}
              type="button"
              aria-label={`${action} ${label.toLowerCase()}`}
              tabIndex={-1}
              disabled={disabled || (value !== "" && atLimit)}
              onClick={() => step(up)}
            >
              <Chevron />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CheckIcon({ passed }: { passed: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="10" r="8.2" />
      <path d={passed ? "M6 10 9 13 14 7.5" : "M10 5.8v5 M10 14v.2"} />
    </svg>
  );
}

const eventCounts = [
  ["crash", "Server crashes"],
  ["partition", "Network splits"],
  ["drop", "Dropped messages"],
  ["delay", "Delay periods"],
  ["reply-loss", "Lost replies"],
  ["retry-old-id", "Retries with an earlier ID"],
  ["snapshot", "Snapshots saved"],
];

function TestReport({ report, consistent, recovered }: {
  report: Report;
  consistent: boolean;
  recovered: boolean;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const { Seed, Operations, Shards } = report.Config;
  const command = `go run ./17-sharded-raft-kv -mode=verify -seed=${Seed} -operations=${Operations} -verify-shards=${Shards}`;
  const shardCounts = Array<number>(Shards).fill(0);
  for (const operation of report.History) shardCounts[operation.Shard]++;
  const completed = report.Completed.toLocaleString();
  const headline = report.Status === "failed" ? "The test failed"
    : report.Status !== "passed" ? "The result is inconclusive"
    : report.Completed === Operations
      ? Operations === 1 ? "1 request completed" : `All ${completed} requests completed`
      : `${completed} of ${Operations.toLocaleString()} requests completed`;

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Select the command to copy it manually.");
    }
  }

  return (
    <details className="test-more">
      <DisclosureSummary>Test details and downloads</DisclosureSummary>
      <div className="report-heading">
        <div>
          <h3>{headline}</h3>
          <p>Seed {Seed} · {Shards} {Shards === 1 ? "shard" : "shards"} · {Shards * 3} servers</p>
        </div>
        <div className="report-files">
          {[
            ["replay.html", "HTML report"],
            ["run.json", "JSON data"],
          ].map(([file, label]) => (
            <a key={file} className="pill-button" download href={`/api/experiments/${file}`}
              aria-label={`Download ${label}`}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 2.5v10m-4-4 4 4 4-4M3 13v2.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V13" />
              </svg>
              {label}
            </a>
          ))}
        </div>
      </div>
      <div className="report-body">
        <div className="report-checks">
          {report.Error && <p className="text-red-700">{report.Error}</p>}
          <section>
            <h4 data-verified={consistent}><CheckIcon passed={consistent} />{consistent ? "Results were consistent" : "Consistency unverified"}</h4>
            <p>{consistent
              ? "On each shard, the completed requests gave the same results as running them one at a time in a valid order."
              : "The test could not confirm a valid order for all completed requests."}</p>
            {report.Completed > 0 && (
              <div className="report-distribution" aria-label="Completed requests per shard" role="group">
                <div aria-hidden="true">
                  {shardCounts.map((count, i) => count > 0 && (
                    <span key={i} style={{ flex: count }} data-shard={i} />
                  ))}
                </div>
                <div>
                  {shardCounts.map((count, i) => (
                    <span key={i} data-shard={i}>Shard {i + 1} <strong>{count.toLocaleString()}</strong></span>
                  ))}
                </div>
              </div>
            )}
          </section>
          <section>
            <h4 data-verified={recovered}><CheckIcon passed={recovered} />{recovered ? "All servers recovered" : "Recovery unverified"}</h4>
            <p>{recovered
              ? `After restarting from disk, all ${Shards * 3} servers held the expected rows. Reading the keys again confirmed the results.`
              : "The test did not confirm that every server restored the expected rows and that reads succeeded after restart."}</p>
          </section>
        </div>
        <section className="report-counts">
          <h4>Recorded events</h4>
          <dl>
            {eventCounts.map(([kind, label]) => (
              <div key={kind}>
                <dt>{label}</dt>
                <dd>{(report.Counts[kind] || 0).toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <p className="report-scope">
        <strong>What this test covers</strong> This run uses the real Raft code and disk logs.
        One process simulates time and network faults. The result applies only to this sequence
        and excludes physical power loss and real network outages.
      </p>
      <details className="report-extra">
        <DisclosureSummary>Verification log</DisclosureSummary>
        <p>Porcupine checks each shard’s request history, including retries. The runner then restarts every replica and checks its data.</p>
        <ul>{report.Checks.map((check) => <li key={check}>{check}</li>)}</ul>
      </details>
      <details className="report-extra" onToggle={event => { if (!event.currentTarget.open) setCopyStatus(""); }}>
        <DisclosureSummary>Repeat this test</DisclosureSummary>
        <p>Use seed {Seed} and {Operations.toLocaleString()} {Operations === 1 ? "operation" : "operations"} with the same code version, or run this from the project root.</p>
        <div className="report-command">
          <code>{command}</code>
          <button type="button" className="pill-button" onClick={copyCommand}>Copy command</button>
        </div>
        <p role="status">{copyStatus}</p>
        <p>Compare the logical trace fingerprints to check whether two runs followed the same sequence.</p>
        <code className="report-trace">SHA-256 · {report.TraceSHA256}</code>
      </details>
    </details>
  );
}

// This job owns private nodes and WAL files. Its results never describe the
// user's live processes. Keep that boundary visible next to the run controls.
export function FailureLab() {
  const [seed, setSeed] = useState("42"),
    [operations, setOperations] = useState("1000");
  const [running, setRunning] = useState(false),
    [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const busy = running || submitting;
  useEffect(() => {
    if (!loading && !running) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch("/api/experiments", { cache: "no-store" });
        if (!response.ok)
          throw new Error(
            "Cannot reach the failure runner. Check that the local Go backend is running.",
          );
        const job = await response.json();
        if (!cancelled) {
          if (job.Report) {
            setSeed(String(job.Report.Config.Seed));
            setOperations(String(job.Report.Config.Operations));
          }
          setRunning(job.Running);
          setReport(job.Report);
          setError(job.Error || "");
        }
      } catch (e) {
        if (!cancelled)
          setError(
            e instanceof Error ? e.message : "Unable to load the test result.",
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void poll();
    const timer = running ? setInterval(poll, 1500) : undefined;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [running, loading]);
  const start = async () => {
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          Seed: Number(seed),
          Operations: Number(operations),
          Shards: 2,
        }),
      });
      if (!response.ok) throw new Error(await response.text());
      setReport(null);
      setRunning(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start the test.");
    } finally {
      setSubmitting(false);
    }
  };
  const validSeed = seed.trim() !== "" && Number.isSafeInteger(Number(seed));
  const validOperations =
    Number.isInteger(Number(operations)) &&
    Number(operations) >= 1 &&
    Number(operations) <= 2000;
  const valid = validSeed && validOperations;
  const passed = report?.Status === "passed";
  const historyChecks =
    report?.Checks.filter((check) => /: Ok \(/.test(check)) || [];
  const consistent = !!report && historyChecks.length === report.Config.Shards;
  // The runner's recovery descriptions are not independent pass receipts.
  // Only the overall passing verdict establishes that recovery checks passed.
  const recovered =
    passed &&
    report.Checks.filter((check) => check.includes("after full restart"))
      .length === report.Config.Shards;

  const hasFaults = report && ["crash", "partition", "drop", "delay", "reply-loss"].some(
    (kind) => report.Counts[kind] > 0,
  );

  return (
    <section className="failure-lab" aria-label="Seeded failure testing">
      <div className="test-setup">
        <div className="console-intro">
          <h2>Can the database recover?</h2>
          <p>Simulate failures without changing your live data.</p>
        </div>
        <form
          className="test-controls"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !busy && !loading) void start();
          }}
        >
          <NumberField
            label="Operations"
            name="Failure operation count"
            value={operations}
            onChange={setOperations}
            min={1}
            max={2000}
            disabled={busy || loading}
            invalid={!validOperations}
          />
          <NumberField
            label="Seed"
            name="Failure seed"
            value={seed}
            onChange={setSeed}
            disabled={busy || loading}
            invalid={!validSeed}
          />
          <button disabled={loading || busy || !valid} className="pill-button primary">
            {busy ? "Running…" : "Run test"}
          </button>
          <p id="seed-help" role="tooltip">
            Use the same seed and operation count to repeat a test.
          </p>
        </form>
      </div>
      {!valid && (
        <p className="mt-2 text-right text-ui-13 text-amber-800" role="status">
          {!validSeed ? "Use a whole number for the seed." : "Choose between 1 and 2,000 operations."}
        </p>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      {(busy || loading) && (
        <div role="status" className="failure-stage flex min-h-64 items-center justify-center gap-3 text-sm text-gray-600">
          <span aria-hidden="true" className="size-4 rounded-full border-2 border-gray-200 border-t-brand motion-safe:animate-spin" />
          {loading ? "Checking for a previous test…" : "Running requests and checking recovery…"}
        </div>
      )}
      {!report && !busy && !loading && !error && (
        <div className="failure-stage replay-scene py-10 text-center">
          <p className="text-xs font-medium text-gray-500">Example</p>
          <h3 className="mt-1 text-xl font-semibold tracking-tight">The leader goes offline</h3>
          <p className="mx-auto mt-1 max-w-xl px-3 text-balance text-sm text-gray-600">
            The other two servers can elect a new leader and keep taking requests.
          </p>
          <div className="mx-auto my-10 grid w-full max-w-xl grid-cols-3">
            {["Offline", "New leader", "Follower"].map((role, index) => (
              <div key={role}>
                <div className={`replay-rack mb-2 ${index === 0 ? "opacity-25 grayscale" : ""}`}>
                  <ReplicaArtwork compact />
                </div>
                <p className="text-sm font-semibold">Server {index + 1}</p>
                <p className={`text-ui-13 ${index === 1 ? "text-brand" : "text-gray-500"}`}>{role}</p>
              </div>
            ))}
          </div>
          <p className="mx-auto max-w-md text-sm text-gray-600">
            Run a test to replay the failures and see if every server restores the expected rows after a restart.
          </p>
        </div>
      )}
      {report && !busy && (
        <>
          <div className="test-result" role="status" aria-label="Final test result">
            <div className="test-verdict" data-passed={passed}>
              <strong>
                <CheckIcon passed={passed} />
                {passed ? "Test passed" : report.Status === "inconclusive" ? "Inconclusive" : "Test failed"}
              </strong>
            </div>
            <span>
              <strong>{report.Completed.toLocaleString()} of {report.Generated.toLocaleString()}</strong>{" "}
              {report.Generated === 1 ? "request" : "requests"} completed
            </span>
            <span>{recovered
              ? <><strong>{report.Config.Shards * 3} servers</strong> recovered</>
              : "Recovery unverified"}</span>
          </div>
          {report.Unresolved > 0 && (
            <p className="mt-2 text-ui-13 text-amber-800">
              {report.Unresolved} {report.Unresolved === 1 ? "request" : "requests"} still pending.
            </p>
          )}
          {!hasFaults && (
            <p className="mt-2 text-ui-13 text-amber-800">
              No failures occurred in this run. Try more operations.
            </p>
          )}
          {report.Error && <p role="alert" className="mt-2 text-sm text-red-700">{report.Error}</p>}
          <FailureTimeline
            key={report.TraceSHA256}
            events={report.Events}
            states={report.States}
            ticks={report.Ticks}
          />

          <TestReport report={report} consistent={consistent} recovered={recovered} />
        </>
      )}
    </section>
  );
}
