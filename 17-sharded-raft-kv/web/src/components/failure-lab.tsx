"use client";

import { useEffect, useRef, useState } from "react";
import { Chevron } from "./chevron";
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

  const crashes = report?.Counts.crash || 0;
  const splits = report?.Counts.partition || 0;

  return (
    <section className="failure-lab" aria-label="Seeded failure testing">
      <div className="console-intro">
        <h2>Can the database recover after a crash?</h2>
        <p>
          The test reads, writes and deletes rows while servers go offline and messages get lost. Your live cluster stays untouched.
        </p>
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
        <button disabled={loading || busy || !valid} className="console-button primary">
          {busy ? "Running…" : "Run test"}
        </button>
        <p className={valid ? "text-gray-500" : "text-amber-800"} role="status">
          {!validSeed
            ? "Use a whole number for the seed."
            : !valid
              ? "Choose between 1 and 2,000 operations."
              : "The seed sets the sequence. Reuse both numbers to repeat the test."}
        </p>
      </form>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      {(busy || loading) && (
        <div role="status" className="failure-stage flex min-h-64 items-center justify-center gap-3 text-sm text-gray-600">
          <span aria-hidden="true" className="size-4 rounded-full border-2 border-gray-200 border-t-brand motion-safe:animate-spin" />
          {loading ? "Checking for a previous test…" : "Running requests and checking recovery…"}
        </div>
      )}
      {!report && !busy && !loading && !error && (
        <div className="failure-stage py-10 text-center">
          <p className="text-xs font-medium text-gray-500">Example</p>
          <h3 className="mt-1 text-xl font-semibold tracking-tight">The leader goes offline</h3>
          <p className="mx-auto mt-1 max-w-xl px-3 text-balance text-sm text-gray-600">
            The other two servers can elect a new leader and keep taking requests.
          </p>
          <div className="mx-auto my-8 grid max-w-lg grid-cols-3">
            {["Offline", "New leader", "Follower"].map((role, index) => (
              <div key={role}>
                <div className={`mx-auto mb-2 h-22 w-16 ${index === 0 ? "opacity-25 grayscale" : ""}`}>
                  <ReplicaArtwork compact />
                </div>
                <p className="text-sm font-semibold">Server {index + 1}</p>
                <p className={`text-ui-13 ${index === 1 ? "text-brand" : "text-gray-500"}`}>{role}</p>
              </div>
            ))}
          </div>
          <p className="mx-auto max-w-md text-sm text-gray-600">
            After a full restart, the test compares each server’s rows with the changes the database confirmed.
          </p>
        </div>
      )}
      {report && !busy && (
        <>
          <div className="test-result" role="status">
            <strong className={passed ? "text-emerald-700" : "text-amber-800"}>
              {passed ? "Passed" : report.Status === "inconclusive" ? "Inconclusive" : "Failed"}
            </strong>
            <span>
              {report.Generated === 1 && report.Completed === 1
                ? "1 request completed."
                : `${report.Completed.toLocaleString()} of ${report.Generated.toLocaleString()} requests completed.`}
              {report.Unresolved > 0 && ` ${report.Unresolved} still pending.`}
              {recovered && ` All ${report.Config.Shards * 3} servers recovered the expected rows.`}
            </span>
            <span className="text-xs text-gray-500 sm:ml-auto">
              {crashes > 0 && `${crashes} ${crashes === 1 ? "crash" : "crashes"} · `}
              {splits > 0 && `${splits} network ${splits === 1 ? "split" : "splits"} · `}
              Seed {report.Config.Seed}
            </span>
          </div>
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

          <details className="mx-auto mt-2 max-w-3xl text-ui-13 text-gray-600">
            <DisclosureSummary>Test details and downloads</DisclosureSummary>
            <div className="my-4 flex flex-wrap justify-center gap-2">
              <a className="console-button" download href="/api/experiments/run.json">
                Download JSON
              </a>
              <a className="console-button" download href="/api/experiments/replay.html">
                Download HTML report
              </a>
            </div>
            <p className="mt-3 text-center text-ui-13 text-gray-600">
              {consistent
                ? "✓ Completed requests passed the consistency check"
                : "Consistency unconfirmed"}{" "}
              ·{" "}
              {recovered
                ? "✓ State recovered after restart"
                : "Recovery unconfirmed"}
            </p>
            <div className="mt-4 grid gap-6 text-xs leading-6 text-gray-500 sm:grid-cols-2">
              <div>
                <p className="font-semibold text-gray-800">
                  Seed {report.Config.Seed} · {report.Config.Shards} shards ·{" "}
                  {report.Config.Shards * 3} replicas
                </p>
                <p className="mt-1">
                  Porcupine compares completed requests with the rules of a
                  correct key-value store, including request-ID retries.
                  Recovery checks restart the replicas from disk and verify the
                  expected state.
                </p>
                <div className="mt-3 font-mono text-ui-11">
                  {report.Checks.map((check) => (
                    <p key={check}>{check}</p>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-semibold text-gray-800">
                  What the test covers
                </p>
                <p className="mt-1">
                  The test uses the same Raft code and separate log files on disk.
                  It simulates time and network failures in one process.
                  A pass covers this sequence only. Real network connections
                  and power loss are outside the test.
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-gray-500">
              {[
                ["crash", "Server crashes"],
                ["partition", "Network splits"],
                ["drop", "Dropped messages"],
                ["delay", "Delay periods"],
                ["snapshot", "Snapshots"],
                ["reply-loss", "Lost replies"],
                ["retry-old-id", "Old-ID retries"],
              ].map(([kind, label]) => (
                <span key={kind}>
                  {label}:{" "}
                  <strong className="font-medium text-gray-800">
                    {report.Counts[kind] || 0}
                  </strong>
                </span>
              ))}
            </div>
            <h3 className="mt-5 font-medium">Repeat this test</h3>
            <p className="mt-3 text-xs text-gray-500">
              Run this command from the project root using the same code version.
            </p>
            <code className="mt-3 block overflow-x-auto rounded-lg bg-gray-50 p-3 text-xs">
              go run ./17-sharded-raft-kv -mode=verify -seed=
              {report.Config.Seed} -operations={report.Config.Operations}{" "}
              -verify-shards={report.Config.Shards}
            </code>
            <p className="mt-3 text-ui-11 text-gray-500">
              Logical trace fingerprint
            </p>
            <p className="mt-1 break-all font-mono text-ui-11 text-gray-500">
              {report.TraceSHA256}
            </p>
          </details>
        </>
      )}
    </section>
  );
}
