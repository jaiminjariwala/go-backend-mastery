"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { BenchmarkResults } from "./benchmark-results";
import { KubernetesRecovery } from "./kubernetes-recovery";
import { FailureLab } from "./failure-lab";
import { VisualConcepts } from "./visual-concepts";
import { DisclosureSummary } from "./disclosure-summary";
import { NetworkCanvas } from "./network-canvas";
import { useOperationPlayback } from "@/lib/use-operation-playback";
import { shardOwner } from "@/lib/shard-owner";
import { useCluster } from "@/lib/use-cluster";

const views = [
  ["live", "Live cluster"],
  ["concepts", "Concepts"],
  ["tests", "Failure tests"],
  ["benchmarks", "Benchmarks"],
] as const;

const secondary = "console-button";
const primary = "console-button primary";

export function RaftConsole() {
  const reduceMotion = useReducedMotion();
  const [key, setKey] = useState("101"),
    [value, setValue] = useState("Maya");
  const {
    cluster,
    error,
    busy: databaseBusy,
    running,
    speed,
    setSpeed,
    setRunning,
    request,
    operate,
    pending,
    clientBusy,
    exchange,
    selectedShard,
    selectShard,
    recover,
  } = useCluster(key);
  const { playback, replay, skip } = useOperationPlayback(cluster, exchange);
  const [view, setView] = useState<(typeof views)[number][0]>("live");
  const [practiceBusy, setPracticeBusy] = useState(false);
  const busy = databaseBusy || practiceBusy;
  const addPracticeRows = async () => {
    setPracticeBusy(true);
    try {
      for (const [index, name] of [
        "Maya",
        "Noah",
        "Ava",
        "Leo",
        "Ivy",
      ].entries()) {
        const result = await operate("write", String(101 + index), name);
        if (!result) break; // Preserve an uncertain operation for an explicit retry.
      }
      await request();
    } finally {
      setPracticeBusy(false);
    }
  };
  const [selected, setSelected] = useState<number | null>(null);
  const [showHeartbeats, setShowHeartbeats] = useState(false);
  const [target, setTarget] = useState("auto");
  useEffect(() => {
    setSelected(null);
    setTarget("auto");
  }, [selectedShard]);
  const shardCount = cluster?.ShardCount || 1;
  const sharded = shardCount > 1;
  // Preview the same group the controller will use before the first request.
  useEffect(() => {
    if (key && shardCount > 1) selectShard(shardOwner(key, shardCount));
  }, [key, shardCount, selectShard]);
  const switchingShard = sharded && cluster?.ShardID !== selectedShard;
  const targetID = target === "auto" ? undefined : Number(target);
  const leaders = (cluster?.Nodes || [])
    .filter((n) => n.Up && n.Role === "leader")
    .sort((a, b) => b.Term - a.Term);
  const leader = leaders[0];
  const partitioned =
    (cluster?.PartitionTarget !== null &&
      cluster?.PartitionTarget !== undefined) ||
    cluster?.Isolated?.some(Boolean);
  const isolatedID = cluster?.Isolated?.findIndex(Boolean) ?? -1;
  const onlineCount = (cluster?.Nodes || []).filter((n) => n.Up).length;
  const connectedCount = (cluster?.Nodes || []).filter(
    (n) => n.Up && !cluster?.Isolated?.[n.ID],
  ).length;
  const node = selected !== null ? cluster?.Nodes[selected] : null;

  return (
    <main className="mx-auto max-w-270 px-5 pb-10 pt-6 font-sans sm:px-8 sm:pt-8">
      <header className="console-header">
        <h1>Distributed Database Playground</h1>
        <nav className="project-tabs" aria-label="Project views">
          {views.map(([id, label]) => (
            <button key={id} onClick={() => setView(id)} aria-pressed={view === id}>
              {view === id && (
                <motion.span
                  aria-hidden="true"
                  className="active-view"
                  layoutId="project-view"
                  transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
                />
              )}
              {label}
            </button>
          ))}
        </nav>
      </header>
      {view === "tests" && <FailureLab />}
      {view === "benchmarks" && <BenchmarkResults />}
      {view === "concepts" && <VisualConcepts />}
      {view === "live" && (
        <>
          <div className="console-intro">
            <h2>Can you still read a row if the server that saved it goes offline?</h2>
            <p>
              {cluster?.Deployment === "kubernetes"
                ? "Save a row and compare the copies on each server. Read the same key after Kubernetes replaces a pod."
                : connectedCount < 2 && cluster?.Live
                  ? "Two servers need to be able to reach each other before the group can confirm a change."
                  : cluster?.Live && onlineCount === 2
                    ? "One server is offline. Read a saved key, then restart the missing server and watch it catch up."
                    : "Save a row, stop the leader, then read the same key. Watch which server takes over."}
            </p>
          </div>
          <div className="row-toolbar">
            <form
              id="row-editor"
              onSubmit={(e) => {
                e.preventDefault();
                if (cluster?.Live)
                  void operate("write", key, value, false, targetID);
                else void request({ Action: "write", Key: key, Value: value });
              }}
            >
              <label className="text-ui-13 text-gray-500">
                Key
                <input
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  maxLength={64}
                  required
                  autoComplete="off"
                />
              </label>
              <label className="text-ui-13 text-gray-500">
                Value
                <input
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  maxLength={256}
                  autoComplete="off"
                />
              </label>
              <button className={primary} disabled={busy || !cluster}>
                Save row
              </button>
              {cluster?.Live && (
                <button
                  type="button"
                  className={secondary}
                  disabled={busy || !key}
                  onClick={() => void operate("read", key, "", false, targetID)}
                >
                  Read row
                </button>
              )}
              {cluster?.Live && (
                <button
                  type="button"
                  className={secondary}
                  disabled={busy || !key}
                  onClick={() =>
                    void operate("delete", key, "", false, targetID)
                  }
                >
                  Delete key
                </button>
              )}
            </form>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={cluster?.Live ? "refresh-link" : secondary}
                disabled={!cluster}
                onClick={() =>
                  cluster?.Live ? void request() : setRunning(!running)
                }
              >
                {cluster?.Live
                  ? "Refresh"
                  : running
                    ? "Pause"
                    : "Run experiment ↗"}
              </button>
              {!cluster?.Live && (
                <>
                  <button
                    className={secondary}
                    disabled={busy || !cluster || cluster.Live}
                    title={
                      cluster?.Live
                        ? "Live servers run on their own clocks."
                        : undefined
                    }
                    onClick={() => {
                      setRunning(false);
                      void request({ Action: "step" });
                    }}
                  >
                    Step
                  </button>
                  <button
                    className={secondary}
                    disabled={busy || !cluster || cluster.Durable}
                    title={
                      cluster?.Durable
                        ? "Use a new RAFT_DATA_DIR for a fresh experiment; saved data is protected."
                        : undefined
                    }
                    onClick={() => {
                      setRunning(false);
                      setSelected(null);
                      void request({ Action: "reset" });
                    }}
                  >
                    Reset
                  </button>
                </>
              )}
            </div>
          </div>
          {error && (
            <div
              role="alert"
              className="mt-4 flex flex-wrap items-center gap-3 text-sm text-red-700"
            >
              <span>{error}</span>
              <button
                className="underline underline-offset-4"
                onClick={() => void request()}
              >
                Refresh state
              </button>
            </div>
          )}
          {clientBusy && (
            <p role="status" className="mt-4 text-ui-13 text-gray-500">
              Waiting for a committed response. Server state continues to
              refresh below.
            </p>
          )}
          {cluster?.Live && pending && (
            <div className="mt-4 flex flex-wrap items-center gap-3 text-ui-13 text-gray-500">
              <span>
                Earlier {pending.Operation === "delete" ? "removal" : "save"} is
                still unconfirmed:{" "}
                <span className="font-mono whitespace-nowrap">
                  {pending.Key} = {pending.Value}
                </span>
              </span>
              <button
                className="text-brand underline underline-offset-4 disabled:opacity-40"
                disabled={busy}
                onClick={() =>
                  void operate(
                    pending.Operation || "write",
                    pending.Key,
                    pending.Value,
                    true,
                    targetID,
                  )
                }
              >
                Retry the earlier request
              </button>
              <span className="w-full overflow-x-auto font-mono text-ui-11 text-gray-400">
                Request ID {pending.RequestID}. Keep this ID when retrying.
                Restore a majority first; then retry before saving different
                data.
              </span>
            </div>
          )}
          {switchingShard ? (
            <p className="cluster-section min-h-96 text-sm text-gray-500" role="status">
              Loading Shard {selectedShard + 1}…
            </p>
          ) : (
          <>
          <section className="cluster-section" aria-label="Server cluster">
            {cluster?.Live && (!leader || connectedCount < 2) && (
              <div
                className="mb-5 rounded-xl border border-amber-200 bg-amber-50/30 p-4 text-sm"
                role="status"
              >
                <p className="font-medium">
                  {connectedCount < 2
                    ? "This group cannot form a majority."
                    : "An election is in progress."}
                </p>
                <p className="mt-2 leading-relaxed text-gray-600">
                  {onlineCount}/3 replicas are running and {connectedCount}/3
                  are not isolated. Two communicating replicas are needed.
                  Repeated election attempts increase the term; they do not mean
                  a write succeeded. Heal network does not start stopped
                  processes.
                </p>
                <button
                  className={`${secondary} mt-3`}
                  disabled={busy || cluster?.Deployment === "kubernetes"}
                  onClick={() => void recover()}
                >
                  Restore this group’s servers and links
                </button>
                <p className="mt-2 text-xs text-gray-500">
                  Recovery keeps rows, logs, snapshots, and retry IDs.
                </p>
              </div>
            )}

            {cluster?.Live && (
              <details className="network-tools text-ui-13 sm:float-right open:float-none open:pb-3">
                <DisclosureSummary>
                  Network experiments{partitioned ? " · isolation active" : ""}
                  {target !== "auto"
                    ? ` · requests target Server ${Number(target) + 1}`
                    : ""}
                </DisclosureSummary>
                <div className="space-y-3 pt-3">
                  <p className="text-xs text-gray-500">
                    Controls affect Shard {selectedShard + 1}. Isolation blocks
                    messages while the server keeps running.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={secondary}
                      disabled={busy || !leader || !!partitioned}
                      onClick={() =>
                        leader &&
                        void request({ Action: "partition", ID: leader.ID })
                      }
                    >
                      Isolate leader
                    </button>
                    <button
                      className={secondary}
                      disabled={!partitioned}
                      onClick={() => void request({ Action: "heal" })}
                    >
                      Heal network
                    </button>
                  </div>
                  {partitioned && (
                    <p className="text-xs text-warning">
                      {isolatedID >= 0
                        ? `Server ${isolatedID + 1} is isolated. The other two can elect a leader. The isolated server cannot commit alone.`
                        : "Isolation is configured for a stopped or restarting server."}
                    </p>
                  )}
                  <label className="flex flex-wrap items-center gap-2 text-gray-500">
                    Target server within the key’s shard
                    <select
                      aria-label="Client request destination"
                      className="rounded-md border border-gray-200 bg-white px-2 py-1.5 text-gray-700"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option value="auto">Automatic (find the leader)</option>
                      {cluster.Nodes.map((n) => (
                        <option key={n.ID} value={n.ID}>
                          Server {n.ID + 1}
                          {cluster.Isolated?.[n.ID] ? " · isolated" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <details className="text-xs text-gray-500">
                    <DisclosureSummary>Sample data</DisclosureSummary>
                    <button
                      className={`${secondary} mt-2`}
                      disabled={busy || !!pending}
                      onClick={() => void addPracticeRows()}
                    >
                      {practiceBusy
                        ? "Saving practice users…"
                        : "Add five practice users"}
                    </button>
                    <p className="mt-2">
                      Saves keys 101 to 105 through the real API. Existing
                      values for these keys are replaced.
                    </p>
                  </details>
                </div>
              </details>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-ui-13 text-gray-500">
              <p>
                <strong className="mr-3 font-medium text-gray-900">Shard {(cluster?.ShardID ?? selectedShard) + 1}</strong>
                {leaders.length > 1
                  ? `${leaders.length} servers report leadership · Server ${leader.ID + 1} has the highest term`
                  : leader
                    ? `Server ${leader.ID + 1} is the leader`
                    : "Waiting for a leader"}
                {!cluster?.Live && (
                  <>
                    <span className="mx-2 text-gray-300">·</span>
                    <span className="tabular-nums">
                      Tick {cluster?.Tick || 0}
                    </span>
                  </>
                )}
              </p>
              {playback && playback.shardID === (cluster?.ShardID || 0) && (
                <button
                  className="replay-action"
                  onClick={playback.active ? skip : replay}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {playback.active ? (
                      <path d="M3 3l7 5-7 5z M13 3v10" />
                    ) : (
                      <path d="M2 2v4h4 M2 6a6 6 0 1 1 .5 5" />
                    )}
                  </svg>
                  {playback.active ? "Show live rows" : "Replay last operation"}
                </button>
              )}
              {!cluster?.Live && (
                <div className="ml-auto flex items-center gap-4">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      className="accent-brand"
                      checked={showHeartbeats}
                      disabled={cluster?.Live}
                      onChange={(e) => setShowHeartbeats(e.target.checked)}
                    />
                    Show heartbeats
                  </label>
                  <select
                    aria-label="Playback speed"
                    className="rounded-md bg-white py-1 text-xs text-gray-500"
                    value={speed}
                    disabled={cluster?.Live}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                  >
                    <option value={1000}>0.5× speed</option>
                    <option value={600}>1× speed</option>
                    <option value={300}>2× speed</option>
                  </select>
                </div>
              )}
            </div>
            <KubernetesRecovery cluster={cluster} />
            <NetworkCanvas
              cluster={cluster}
              exchange={exchange}
              playback={playback}
              rowBusy={busy}
              onEdit={(storedKey, storedValue) => {
                setKey(storedKey);
                setValue(storedValue);
                document
                  .getElementById("row-editor")
                  ?.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth", block: "center" });
              }}
              busy={cluster?.Live ? false : busy}
              speed={speed}
              showHeartbeats={showHeartbeats}
              onToggle={(id) => void request({ Action: "toggle", ID: id })}
              onSelect={(id) => {
                setSelected(id);
                const details = document.getElementById(
                  "server-details",
                ) as HTMLDetailsElement | null;
                if (details) {
                  details.open = true;
                  details.scrollIntoView({
                    behavior: reduceMotion ? "instant" : "smooth",
                    block: "start",
                  });
                }
              }}
            />
            {!cluster?.Live && (
              <div className="flex justify-center gap-5 text-ui-11 text-gray-400 sm:text-xs">
                <span>
                  <span className="mr-1.5 inline-block h-0.5 w-3 align-middle bg-brand" />
                  Request
                </span>
                <span>
                  <span className="mr-1.5 inline-block h-0.5 w-3 align-middle bg-reply" />
                  Reply
                </span>
                <span>
                  <span className="mr-1.5 inline-block h-0.5 w-3 align-middle bg-dropped" />
                  Dropped
                </span>
              </div>
            )}
          </section>

          <details id="server-details" className="server-details">
            <DisclosureSummary>Server details and logs</DisclosureSummary>
            <section aria-labelledby="state-title">
              <h2 id="state-title" className="sr-only">
                Server state{sharded ? ` · Shard ${selectedShard + 1}` : ""}
              </h2>
              <div className="overflow-x-auto">
                <table className="server-state w-full min-w-162.5 border-collapse text-left text-sm">
                  <thead className="border-b border-gray-200 text-ui-13 text-gray-500">
                    <tr>
                      {[
                        "Server",
                        "Role",
                        "Term",
                        "Snapshot through",
                        "Retained log",
                        "Committed",
                        "Applied values",
                        "",
                      ].map((h, i) => (
                        <th
                          key={i}
                          className="px-3 py-3 font-medium"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {cluster?.Nodes.map((n) => (
                      <tr key={n.ID} aria-selected={selected === n.ID && n.Up} className="border-b border-gray-100">
                        <td className="px-3 py-4 font-medium">
                          Server {n.ID + 1}
                          {cluster.Live && (
                            <span className="mt-1 block text-ui-11 font-normal text-gray-400">
                              {cluster.PIDs?.[n.ID]
                                ? `PID ${cluster.PIDs[n.ID]}`
                                : "Process stopped"}
                            </span>
                          )}
                        </td>
                        <td data-label="Role"
                          className={`px-3 py-4 capitalize ${n.Role === "leader" ? "text-brand" : "text-gray-500"}`}
                        >
                          {n.Role}
                        </td>
                        <td data-label="Term" className="px-3 py-4 tabular-nums text-gray-600">
                          {cluster.Live && !n.Up ? "n/a" : n.Term}
                        </td>
                        <td data-label="Snapshot through" className="px-3 py-4 tabular-nums text-gray-600">
                          {cluster.Live && !n.Up
                            ? "n/a"
                            : n.Snapshot?.Index || 0}
                        </td>
                        <td data-label="Retained log" className="px-3 py-4 tabular-nums text-gray-600">
                          {cluster.Live && !n.Up ? "n/a" : n.Log?.length || 0}
                        </td>
                        <td data-label="Committed" className="px-3 py-4 tabular-nums text-gray-600">
                          {cluster.Live && !n.Up ? "n/a" : n.Commit}
                        </td>
                        <td data-label="Applied values" className="max-w-62.5 px-3 py-4 font-mono text-ui-13 text-gray-700">
                          {cluster.Live && !n.Up ? "Unavailable" : Object.entries(n.KV).length
                            ? Object.entries(n.KV).map(
                                ([storedKey, storedValue], i, entries) => (
                                  <span
                                    key={storedKey}
                                    className="inline-block whitespace-nowrap"
                                  >
                                    {storedKey} = {storedValue}
                                    {i < entries.length - 1 ? ",\u00a0" : ""}
                                  </span>
                                ),
                              )
                            : "No rows"}
                        </td>
                        <td className="px-3 py-4 text-right">
                          <button
                            className="whitespace-nowrap text-ui-13 text-brand underline-offset-4 enabled:hover:underline disabled:text-gray-400"
                            aria-expanded={selected === n.ID && n.Up}
                            disabled={cluster.Live && !n.Up}
                            title={
                              cluster.Live && !n.Up
                                ? "The stopped process cannot report its log. Restart it to inspect recovered state."
                                : undefined
                            }
                            onClick={() =>
                              setSelected(selected === n.ID ? null : n.ID)
                            }
                          >
                            {cluster.Live && !n.Up ? "Log unavailable" : selected === n.ID ? "Hide log" : "Inspect log"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {node && !(cluster?.Live && !node.Up) && (
                <div key={node.ID} className="server-log mt-5 rounded-2xl bg-slate-50/70 p-5">
                  <div className="flex items-center justify-between gap-4">
                    <h3 className="font-medium">Server {node.ID + 1} log</h3>
                    <button
                      onClick={() => setSelected(null)}
                      className="rounded px-2 text-xl text-gray-400 hover:text-gray-800"
                      aria-label="Close log"
                    >
                      ×
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-ui-13 text-gray-500">
                    <p>
                      {node.Snapshot?.Index
                        ? `Snapshot covers entries 1-${node.Snapshot.Index}.`
                        : "No snapshot yet."}{" "}
                      Retained log begins at entry{" "}
                      {(node.Snapshot?.Index || 0) + 1}.
                    </p>
                    {cluster?.Live && (
                      <button
                        className={secondary}
                        disabled={
                          busy || node.Commit <= (node.Snapshot?.Index || 0)
                        }
                        onClick={() =>
                          void request({ Action: "snapshot", ID: node.ID })
                        }
                      >
                        Snapshot committed log
                      </button>
                    )}
                    <p className="w-full text-xs">
                      A snapshot keeps the current rows and retry receipts. It removes only committed entries.
                    </p>
                    {!!node.Snapshot?.Index && (
                      <p className="w-full text-xs">
                        Saved values:{" "}
                        {Object.keys(node.Snapshot.KV || {}).length} · Saved
                        retry receipts:{" "}
                        {Object.keys(node.Snapshot.Requests || {}).length} ·
                        Boundary term: {node.Snapshot.Term}
                      </p>
                    )}
                    {cluster?.Live && (
                      <p className="w-full text-xs">
                        Current WAL size:{" "}
                        {(cluster.WALBytes?.[node.ID] || 0).toLocaleString()}{" "}
                        bytes.
                      </p>
                    )}
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-87.5 text-left text-ui-13">
                      <thead className="border-b border-gray-200 text-gray-500">
                        <tr>
                          {["Entry", "Term", "Command", "State"].map((h) => (
                            <th className="py-2 pr-3 font-normal" key={h}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {!node.Log?.length && (
                          <tr>
                            <td colSpan={4} className="py-4 text-gray-500">
                              {node.Snapshot?.Index
                                ? `No retained entries. The saved values are in the snapshot; the next write will use entry ${node.Snapshot.Index + 1}.`
                                : "No entries yet. Wait for a leader, then write a value."}
                            </td>
                          </tr>
                        )}
                        {(node.Log || []).map((e, i) => (
                          <tr key={i} className="border-b border-gray-100">
                            <td className="py-3 pr-3">
                              {(node.Snapshot?.Index || 0) + i + 1}
                            </td>
                            <td className="py-3 pr-3">{e.Term}</td>
                            <td className="max-w-62.5 py-3 pr-3 font-mono whitespace-nowrap">
                              {e.ReadKey
                                ? `Read barrier: ${e.ReadKey}`
                                : e.Delete
                                  ? `Remove row: ${e.Key}`
                                  : e.Key
                                    ? `${e.Key} = ${e.Value}`
                                    : "Leader no-op"}
                              {e.RequestID && (
                                <span className="mt-1 block text-ui-10 text-gray-400">
                                  {e.RequestID}
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-gray-500">
                              {(node.Snapshot?.Index || 0) + i < node.Commit
                                ? "Committed"
                                : "Pending"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              <p className="mt-3 text-xs leading-5 text-gray-500">
                {cluster?.Deployment === "kubernetes"
                  ? "Kubernetes replaces failed pods and reattaches their storage. Each shard has three voting members."
                  : cluster?.Live
                    ? "Servers report their rows independently. Use Read row to verify a value."
                    : cluster?.Durable
                      ? "Restarting a server restores its log from disk."
                      : "This simulation keeps its data in memory."}
              </p>
            </section>
          </details>
          </>
          )}
        </>
      )}
    </main>
  );
}
