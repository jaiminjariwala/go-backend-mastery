"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { DisclosureSummary } from "./disclosure-summary";
import { ReplicaArtwork } from "./replica-artwork";

export type ReplayEvent = {
  Tick: number;
  Shard: number;
  From: number;
  To: number;
  Index: number;
  Kind: string;
  Detail: string;
  State?: number;
};
export type ReplayState = {
  Shard: number;
  Servers: {
    ID: number;
    Term: number;
    Commit: number;
    LogEntries: number;
    SnapshotIndex: number;
    Role: string;
    Up: boolean;
    Isolated: boolean;
    Rows: Record<string, string>;
  }[];
};
const titles: Record<string, string> = {
  crash: "Server stopped",
  partition: "Network split",
  heal: "Network restored",
  leader: "Leader elected",
  drop: "Message dropped",
  delay: "Messages delayed",
  snapshot: "Snapshot saved",
  drain: "Finishing pending requests",
  invoke: "Client request",
  response: "Client received a result",
  deliver: "Message delivered",
  "reply-loss": "Client reply lost",
  "reply-loss-armed": "Reply loss scheduled",
};
const important = new Set([
  "crash",
  "partition",
  "heal",
  "leader",
  "delay",
  "snapshot",
  "drain",
  "reply-loss",
]);
function selectEvents(recorded: ReplayEvent[]) {
  const drops = new Set<string>();
  return recorded.filter((e) => {
    if (important.has(e.Kind)) return true;
    // Keep an actual dropped message from each burst. Every original event is
    // still available in the full event view and in the downloaded evidence.
    if (e.Kind !== "drop") return false;
    const burst = `${e.Shard}:${Math.floor(e.Tick / 30)}`;
    if (drops.has(burst)) return false;
    drops.add(burst);
    return true;
  });
}
function lane(e: ReplayEvent) {
  return e.Kind === "leader"
    ? 1
    : ["snapshot", "heal", "drain"].includes(e.Kind)
      ? 2
      : 0;
}
function color(e: ReplayEvent) {
  if (e.Kind === "response") return "#338063";
  if (e.Kind === "deliver" || e.Kind === "leader") return "#2962cd";
  if (["crash", "partition", "drop", "delay", "reply-loss"].includes(e.Kind))
    return "#c85353";
  return "#708391";
}
function eventTitle(e: ReplayEvent) {
  if (e.Kind === "leader") return `Server ${e.From + 1} elected leader`;
  if (e.Kind === "crash") return `Server ${e.From + 1} stopped`;
  if (e.Kind === "partition") return `Server ${e.From + 1} isolated`;
  if (e.Kind === "snapshot") return `Server ${e.From + 1} saved a snapshot`;
  if (e.Kind === "deliver" || e.Kind === "drop")
    return `Message ${e.Kind === "drop" ? "lost" : "delivered"} · Server ${e.From + 1} → Server ${e.To + 1}`;
  return titles[e.Kind] || e.Kind;
}
const messageNames: Record<string, string> = {
  ack: "Reply",
  append: "Log update",
  vote: "Vote request",
  ballot: "Vote response",
  snapshot: "Snapshot",
};
function explanation(e: ReplayEvent) {
  switch (e.Kind) {
    case "crash":
      return "The rows in memory are gone. When the server restarts, it rebuilds them from disk.";
    case "partition":
      return "The server is still running, but it can’t exchange messages with the other two.";
    case "leader":
      return "The new leader handles requests. It still needs one other server to confirm a write.";
    case "heal":
      return "The servers can talk again. Any server that stopped can now catch up.";
    case "snapshot":
      return "The server saved its current rows and completed request IDs so it can discard older log entries.";
    case "drop":
      return `Server ${e.To + 1} missed the ${messageNames[e.Detail]?.toLowerCase() || "message"}. The sender can try again.`;
    case "delay":
      return "Messages take longer to reach other servers. A long wait can trigger an election.";
    case "drain":
      return "The test stops introducing failures and lets the remaining requests finish.";
    case "reply-loss":
      return "The database finished the request, but the reply got lost. The client retries with the same ID.";
    case "reply-loss-armed":
      return "The test will drop the next reply to see how the client handles a missing answer.";
    case "invoke":
      return `The client asked the database to ${e.Detail}.`;
    case "response":
      return `Server ${e.From + 1} answered the client’s request to ${e.Detail}.`;
    case "deliver":
      return `Server ${e.To + 1} received the ${messageNames[e.Detail]?.toLowerCase() || "message"} from Server ${e.From + 1}.`;
    default:
      return e.Detail;
  }
}

// Measure the artwork instead of guessing where each server sits. This keeps
// the recorded message connected to its endpoints as the layout changes.
function PeerReplayLinks({
  event,
  anchors,
  container,
  duration,
  reduced,
}: {
  event: ReplayEvent;
  anchors: React.RefObject<(HTMLDivElement | null)[]>;
  container: React.RefObject<HTMLDivElement | null>;
  duration: number;
  reduced: boolean;
}) {
  const [route, setRoute] = useState<{
    path: string;
    x: number;
    y: number;
  } | null>(null);
  useEffect(() => {
    const measure = () => {
      const root = container.current?.getBoundingClientRect();
      const from = anchors.current[event.From]?.getBoundingClientRect();
      const to = anchors.current[event.To]?.getBoundingClientRect();
      if (!root || !from || !to) return;
      const right = to.x > from.x;
      const x1 = (right ? from.right : from.left) - root.left;
      const x2 = (right ? to.left : to.right) - root.left;
      const y1 = from.top + from.height / 2 - root.top;
      const y2 = to.top + to.height / 2 - root.top;
      const bend =
        Math.min(y1, y2) - (Math.abs(event.To - event.From) > 1 ? 66 : 38);
      const dx = (x2 - x1) * 0.35;
      setRoute({
        path: `M ${x1} ${y1} C ${x1 + dx} ${bend}, ${x2 - dx} ${bend}, ${x2} ${y2}`,
        x: (x1 + x2) / 2,
        y: (y1 + y2) / 8 + bend * 0.75,
      });
    };
    const observer = new ResizeObserver(measure);
    if (container.current) observer.observe(container.current);
    anchors.current.forEach((anchor) => {
      if (anchor) observer.observe(anchor);
    });
    measure();
    return () => observer.disconnect();
  }, [event.From, event.To, anchors, container]);
  if (!route) return null;
  const dropped = event.Kind === "drop";
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      role="img"
      aria-label={`${event.Detail}: Server ${event.From + 1} to Server ${event.To + 1}, ${dropped ? "dropped" : "delivered"}`}
    >
      <path d={route.path} fill="none" stroke="#dce2ea" strokeWidth="1.5" />
      <motion.path
        d={route.path}
        pathLength={1}
        fill="none"
        stroke="#2962cd"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="0.045 1"
        initial={{ strokeDashoffset: 0, opacity: reduced ? 0 : 1 }}
        animate={{
          strokeDashoffset: dropped ? -0.47 : -1,
          opacity: reduced ? 0 : [1, 1, 0],
        }}
        transition={{
          duration: reduced ? 0 : duration,
          ease: "linear",
          times: [0, 0.95, 1],
        }}
      />
      {dropped && (
        <motion.g
          initial={{ opacity: reduced ? 1 : 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: reduced ? 0 : duration, duration: 0.15 }}
        >
          <circle cx={route.x} cy={route.y} r="10" fill="white" />
          <path
            d={`M ${route.x - 4} ${route.y - 4} l 8 8 M ${route.x + 4} ${route.y - 4} l -8 8`}
            stroke="#c85353"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </motion.g>
      )}
      <text
        x={route.x}
        y={route.y - 16}
        textAnchor="middle"
        fill={dropped ? "#c85353" : "#64748b"}
        fontSize="11"
      >
        {messageNames[event.Detail] || event.Detail}
      </text>
    </svg>
  );
}

// This is a read-only recording, not a controller for the running live database.
// State references come from the runner; no row or role is inferred from a UI timer.
export function FailureTimeline({
  events: recorded,
  states,
  ticks,
}: {
  events: ReplayEvent[];
  states?: ReplayState[];
  ticks?: number;
}) {
  const replicaAnchors = useRef<(HTMLDivElement | null)[]>([]);
  const replicaContainer = useRef<HTMLDivElement | null>(null);
  const highlights = useMemo(() => selectEvents(recorded), [recorded]);
  const [all, setAll] = useState(!highlights.length),
    [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(() => {
    const withRows = highlights.findIndex(
      (e) =>
        e.Kind === "crash" &&
        e.State !== undefined &&
        states?.[e.State]?.Servers.some(
          (s) => s.Up && Object.keys(s.Rows).length > 0,
        ),
    );
    return withRows >= 0
      ? withRows
      : Math.max(
          0,
          highlights.findIndex((e) => e.Kind === "crash"),
        );
  });
  const [speed, setSpeed] = useState(1400);
  const reduceMotion = useReducedMotion();
  const events = all ? recorded : highlights;
  const selected = Math.min(position, Math.max(0, events.length - 1));
  const current = events[selected];
  const state =
    current?.State === undefined ? undefined : states?.[current.State];
  const end = Math.max(1, ticks || recorded[recorded.length - 1]?.Tick || 1);
  const markers = useMemo(() => {
    const bins = new Map<
      string,
      { event: ReplayEvent; index: number; count: number }
    >();
    events.forEach((event, index) => {
      if (!important.has(event.Kind) && event.Kind !== "drop") return;
      const key = `${lane(event)}:${Math.round((event.Tick / end) * 100)}`;
      const previous = bins.get(key);
      const replace =
        !previous || (previous.event.Kind === "drop" && event.Kind !== "drop");
      bins.set(key, {
        event: replace ? event : previous.event,
        index: replace ? index : previous.index,
        count: (previous?.count || 0) + 1,
      });
    });
    return Array.from(bins.values());
  }, [events, end]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setPosition((p) => Math.min(p + 1, events.length - 1)),
      speed,
    );
    return () => clearInterval(timer);
  }, [playing, speed, events.length]);
  useEffect(() => {
    if (position >= events.length - 1) setPlaying(false);
  }, [position, events.length]);
  const seek = (index: number) => {
    setPlaying(false);
    setPosition(index);
  };
  const changeMode = (next: boolean) => {
    const options = next ? recorded : highlights;
    const exact = options.indexOf(current);
    const index = exact >= 0 ? exact : options.findIndex((e) => e.Tick >= current.Tick);
    setAll(next);
    seek(index < 0 ? Math.max(0, options.length - 1) : index);
  };
  if (!current)
    return (
      <p className="mt-6 text-sm text-gray-500">
        No recorded events in this report.
      </p>
    );
  const nearbyStart = Math.max(0, Math.min(selected - 4, events.length - 9));
  const nearby = events.slice(nearbyStart, nearbyStart + 9);
  const traffic =
    ["deliver", "drop"].includes(current.Kind) &&
    current.From >= 0 &&
    current.To >= 0;

  return (
    <>
      <div className="failure-stage replay-stage">
        <div className="replay-heading text-center" aria-live={playing ? "off" : "polite"} aria-atomic="true">
          <p className="text-xs font-medium text-brand">Replay · Shard {current.Shard + 1}</p>
          <h3 className="mt-1 text-xl font-semibold tracking-tight">{eventTitle(current)}</h3>
          <p className="mt-1 text-sm text-gray-600">{explanation(current)}</p>
        </div>
        <div className="mt-4 flex items-center justify-center gap-2">
          <button
            className="console-button"
            aria-label="Previous replay event"
            disabled={selected === 0}
            onClick={() => seek(selected - 1)}
          >
            ← Back
          </button>
          <button
            className="console-button primary min-w-20"
            onClick={() => {
              if (selected >= events.length - 1) setPosition(0);
              setPlaying(!playing);
            }}
            disabled={events.length < 2}
          >
            {playing ? "Pause" : selected === events.length - 1 ? "Replay" : "Play"}
          </button>
          <button
            className="console-button"
            disabled={selected >= events.length - 1}
            onClick={() => seek(selected + 1)}
          >
            Next →
          </button>
        </div>
        {state ? (
          <div
            ref={replicaContainer}
            className="replay-servers"
          >
            {traffic && (
              <PeerReplayLinks
                key={`${selected}:${all}`}
                event={current}
                anchors={replicaAnchors}
                container={replicaContainer}
                duration={(speed / 1000) * 0.8}
                reduced={!!reduceMotion}
              />
            )}
            {state.Servers.map((server) => (
              <article key={server.ID} className="min-w-0">
                <div className="text-center">
                  <div
                    ref={(element) => {
                      replicaAnchors.current[server.ID] = element;
                    }}
                    className={`replay-rack ${!server.Up ? "opacity-25 grayscale" : ""}`}
                  >
                    <ReplicaArtwork compact />
                  </div>
                  <h4 className="mt-2 text-sm font-semibold">
                    Server {server.ID + 1}
                  </h4>
                  <p
                    className={`text-xs capitalize ${!server.Up ? "text-gray-500" : server.Isolated ? "text-amber-700" : server.Role === "leader" ? "text-brand" : "text-gray-500"}`}
                  >
                    {!server.Up
                      ? "Stopped"
                      : server.Isolated
                        ? `${server.Role} · isolated`
                        : server.Role}
                  </p>
                </div>
                <div className="reference-table live-replica-table mt-3">
                  <div className="reference-table-grid max-h-32 overflow-auto">
                    <table aria-label={`Server ${server.ID + 1} recorded rows`} className="w-full text-left text-ui-13">
                      <thead className="sticky top-0 uppercase">
                        <tr>
                          <th className="px-2 py-1.5 font-medium">Key</th>
                          <th className="px-2 py-1.5 font-medium">Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(server.Rows)
                          .sort(([a], [b]) => a.localeCompare(b))
                          .map(([key, value]) => (
                            <tr key={key}>
                              <td className="whitespace-nowrap px-2 py-1.5 text-brand">
                                {key}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5">
                                {value}
                              </td>
                            </tr>
                          ))}
                        {!Object.keys(server.Rows).length && (
                          <tr>
                            <td
                              colSpan={2}
                              className="py-2 text-center text-xs text-gray-500"
                            >
                              {!server.Up
                                ? "Offline"
                                : "No rows yet"}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                <p className="mt-2 text-center text-xs text-gray-500">
                  {server.Up
                    ? `Last commit · ${server.Commit}`
                    : "Log saved on disk"}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center text-sm text-gray-500">
            Run a new test to capture server observations. Older reports
            contain only events.
          </div>
        )}

        <div className="replay-progress">
          <select
            aria-label="Replay event view"
            value={all ? "all" : "moments"}
            onChange={(e) => changeMode(e.target.value === "all")}
          >
            <option value="moments" disabled={!highlights.length}>Highlights</option>
            <option value="all">All events</option>
          </select>
          <span className="tabular-nums">{(selected + 1).toLocaleString()} of {events.length.toLocaleString()}</span>
          <input
            aria-label="Replay event"
            type="range"
            min={1}
            max={events.length}
            value={selected + 1}
            className="min-w-0 flex-1 accent-brand"
            onChange={(e) => seek(Number(e.target.value) - 1)}
          />
          <select
            aria-label="Replay pace"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            <option value={1400}>Normal speed</option>
            <option value={2500}>Slow</option>
          </select>
        </div>
      </div>
      <details className="mx-auto mt-3 max-w-3xl">
        <DisclosureSummary>Event log</DisclosureSummary>
        <p className="mt-3 text-center text-ui-13 text-gray-500">
          Tick {current.Tick} of {end}. Each tick is one step on the test clock. Select a mark to jump to an event.
        </p>
        <div className="mt-2 grid grid-cols-[70px_minmax(0,1fr)] items-center gap-2">
          <div className="flex h-21 flex-col justify-around text-xs">
            <span className="text-red-600">Faults</span>
            <span className="text-brand">Elections</span>
            <span className="text-gray-500">Recovery</span>
          </div>
          <svg
            viewBox="0 0 1000 84"
            preserveAspectRatio="none"
            className="h-21 w-full overflow-visible"
            role="group"
            aria-label="Fault and election markers"
          >
            {[14, 42, 70].map((y) => (
              <line
                key={y}
                x1="0"
                y1={y}
                x2="1000"
                y2={y}
                stroke="#e4e7ec"
                strokeWidth="1"
              />
            ))}
            {markers.map(({ event, index, count }) => (
              <g
                key={index}
                role="button"
                tabIndex={0}
                aria-label={`${eventTitle(event)}, tick ${event.Tick}, shard ${event.Shard + 1}`}
                onClick={() => seek(index)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    seek(index);
                  }
                }}
                className="cursor-pointer"
              >
                <title>
                  {eventTitle(event)} · tick {event.Tick}
                  {count > 1 ? ` · ${count} nearby events` : ""}
                </title>
                <rect
                  x={(event.Tick / end) * 1000 - 5}
                  y={lane(event) * 28 + 4}
                  width="10"
                  height="20"
                  fill="transparent"
                />
                <rect
                  x={(event.Tick / end) * 1000 - 1.5}
                  y={lane(event) * 28 + 8}
                  width="3"
                  height="12"
                  rx="1.5"
                  fill={color(event)}
                  opacity={index === selected ? 1 : 0.65}
                />
              </g>
            ))}
            <line
              x1={(current.Tick / end) * 1000}
              y1="0"
              x2={(current.Tick / end) * 1000}
              y2="84"
              stroke="#2962cd"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <div className="mx-auto mt-3 max-w-lg">
          {nearby.map((event, i) => {
            const index = nearbyStart + i,
              active = index === selected;
            return (
              <button
                key={index}
                onClick={() => seek(index)}
                aria-current={active ? "step" : undefined}
                title={`Shard ${event.Shard + 1} · tick ${event.Tick} · ${eventTitle(event)}`}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition-colors ${active ? "bg-blue-50" : "hover:bg-gray-50"}`}
              >
                <span
                  className="size-1 shrink-0 rounded-full"
                  style={{ background: color(event) }}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-ui-13 ${active ? "font-medium text-gray-900" : "text-gray-500"}`}
                >
                  {eventTitle(event)}
                </span>
                <span className="shrink-0 font-mono text-xs text-gray-500">
                  Shard {event.Shard + 1} · tick {event.Tick}
                </span>
              </button>
            );
          })}

        </div>
        <h4 className="mt-5 text-sm font-semibold">Event details</h4>
        <p className="mt-3 font-mono text-xs">
          {current.Kind} · {current.Detail}
          {current.Index > 0 ? ` · entry ${current.Index}` : ""}
          {traffic
            ? ` · server ${current.From + 1} → server ${current.To + 1}`
            : ""}
        </p>
        {state && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  {[
                    "Replica",
                    "Term",
                    "Committed",
                    "Retained log",
                    "Snapshot through",
                  ].map((h) => (
                    <th key={h} className="py-2 pr-4 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.Servers.map((s) => (
                  <tr key={s.ID} className="border-t border-gray-100">
                    <td className="py-2 pr-4">Server {s.ID + 1}</td>
                    <td className="pr-4">{s.Term}</td>
                    <td className="pr-4">{s.Commit}</td>
                    <td className="pr-4">{s.LogEntries}</td>
                    <td className="pr-4">{s.SnapshotIndex}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      </details>
    </>
  );
}
