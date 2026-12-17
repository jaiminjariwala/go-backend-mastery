"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { DisclosureSummary } from "./disclosure-summary";
import { ReplicaArtwork } from "./replica-artwork";
import { PillButtons } from "./pill-buttons";
import { ReplaySpeed } from "./replay-speed";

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
// A heal can end a split, a delay or a crash. Name a restart only when
// consecutive observations of the same shard show the server coming back.
type TimelineEvent = ReplayEvent & { restarted?: number };
function describeRestarts(events: ReplayEvent[], states?: ReplayState[]): TimelineEvent[] {
  if (!states) return events;
  const previous = new Map<number, ReplayState>();
  return events.map((event) => {
    const state = event.State === undefined ? undefined : states[event.State];
    if (!state) return event;
    const before = previous.get(event.Shard);
    previous.set(event.Shard, state);
    if (event.Kind !== "heal" || !before) return event;
    const server = state.Servers.find(s =>
      s.Up && before.Servers.some(old => old.ID === s.ID && !old.Up)
    );
    return server ? { ...event, restarted: server.ID } : event;
  });
}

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
// Highlights tell the recovery story. Every message, retry and snapshot
// stays in All events and contributes to the server history in either view.
const milestones = new Set(["crash", "partition", "heal", "leader", "delay", "drain"]);
function eventTitle(e: TimelineEvent) {
  if (e.restarted !== undefined) return `Server ${e.restarted + 1} restarted`;
  if (e.Kind === "leader") return `Server ${e.From + 1} elected leader`;
  if (e.Kind === "crash") return `Server ${e.From + 1} stopped`;
  if (e.Kind === "partition") return `Server ${e.From + 1} isolated`;
  if (e.Kind === "snapshot") return `Server ${e.From + 1} saved a snapshot`;
  if (e.Kind === "deliver" || e.Kind === "drop")
    return `${messageNames[e.Detail] || "Message"} ${e.Kind === "drop" ? "lost" : "delivered"}`;
  return titles[e.Kind] || e.Kind;
}
const messageNames: Record<string, string> = {
  ack: "Reply",
  append: "Log update",
  vote: "Vote request",
  ballot: "Vote response",
  snapshot: "Snapshot",
};
function explanation(e: TimelineEvent, state?: ReplayState) {
  // A partitioned leader can still believe it leads until a newer term reaches it.
  if (state && (e.Kind === "leader" || e.Kind === "heal")) {
    const leaders = state.Servers.filter(server => server.Up && server.Role === "leader")
      .sort((a, b) => b.Term - a.Term);
    const [latest, previous] = leaders;
    if (previous && previous.Term < latest.Term) {
      return previous.Isolated
        ? `Server ${previous.ID + 1} is isolated and can’t reach a majority. Server ${latest.ID + 1} leads in term ${latest.Term}.`
        : `Server ${previous.ID + 1} still shows term ${previous.Term}. It will step down when it learns about term ${latest.Term}.`;
    }
  }
  switch (e.Kind) {
    case "crash":
      if (state?.Servers.filter(s => s.Up && !s.Isolated && s.Role === "follower").length === 2) {
        return "Both remaining servers must vote for the same leader.";
      }
      return "When it restarts, the server will rebuild its rows from disk.";
    case "partition":
      return "The server is running but can’t reach its peers.";
    case "leader":
      return "The leader needs one other server to confirm each write.";
    case "heal":
      return e.restarted !== undefined
        ? "The server rebuilt its rows from the log on disk."
        : "The servers can exchange messages normally again.";
    case "snapshot":
      return "A snapshot saves rows and request IDs so the server can discard old log entries.";
    case "drop":
      return `Server ${e.To + 1} missed the ${messageNames[e.Detail]?.toLowerCase() || "message"}. The sender can try again.`;
    case "delay":
      return "A long wait for messages can trigger a new election.";
    case "drain":
      return "The test has stopped introducing failures. Pending requests can finish.";
    case "reply-loss":
      return "The client retries with the same ID to avoid applying a change twice.";
    case "reply-loss-armed":
      return "The test will drop the next reply to see how the client handles a missing answer.";
    case "invoke":
      return `The client asked the database to ${e.Detail.replace(" key:", " key ")}.`;
    case "response":
      return `Server ${e.From + 1} answered the request to ${e.Detail.replace(" key:", " key ")}.`;
    case "deliver":
      return `Server ${e.To + 1} received the ${messageNames[e.Detail]?.toLowerCase() || "message"} from Server ${e.From + 1}.`;
    default:
      return e.Detail;
  }
}

type Replica = ReplayState["Servers"][number];

const descriptions: Record<string, string> = {
  leader: "Leader", follower: "Follower", candidate: "Candidate",
  isolated: "Isolated", stopped: "Stopped",
};

function serverStatus(server: Replica) {
  return !server.Up ? "stopped" : server.Isolated ? "isolated" : server.Role;
}

function roleLabel(server: Replica) {
  return server.Up && server.Isolated
    ? `${descriptions[server.Role]} · isolated`
    : descriptions[serverStatus(server)];
}

type Interval = { from: number; to: number; status: string };

// Use the full trace even in Highlights. A vote or delivery can change a role
// without a corresponding highlight. The last observation at a tick wins.
function serverHistory(recorded: TimelineEvent[], states: ReplayState[], shard: number, end: number) {
  const byTick = new Map<number, ReplayState>();
  for (const e of recorded) {
    if (e.Shard === shard && e.State !== undefined && states[e.State]) {
      byTick.set(e.Tick, states[e.State]);
    }
  }
  const tracks = new Map<number, Interval[]>();
  for (const [tick, state] of byTick) {
    for (const server of state.Servers) {
      const status = serverStatus(server);
      const intervals = tracks.get(server.ID) ?? [];
      const last = intervals.at(-1);
      if (last?.status === status) continue;
      if (last) last.to = tick;
      intervals.push({ from: tick, to: end, status });
      tracks.set(server.ID, intervals);
    }
  }
  return tracks;
}

const nearbyTicks = 80;

function tickLabels(start: number, end: number, width: number) {
  // Use even divisions on the local scale, including near the end of a run.
  if (end - start === nearbyTicks) {
    const divisions = width >= 540 ? 8 : width >= 228 ? 4 : 2;
    return Array.from({ length: divisions + 1 }, (_, i) => start + i * nearbyTicks / divisions);
  }
  const target = (end - start) / Math.max(2, Math.round(width / 78));
  const base = 10 ** Math.floor(Math.log10(target));
  const step = Math.max(1, [1, 2, 5, 10].map(n => n * base).find(n => n >= target) ?? 1);
  const ticks = [start];
  for (let t = Math.ceil(start / step) * step; t < end; t += step) {
    if (Math.min(t - start, end - t) * width / (end - start) >= 52) ticks.push(t);
  }
  return [...ticks, end];
}

function nearbyEvent(events: TimelineEvent[], indexes: number[], tick: number) {
  // Search the active replay list, preferring state changes over messages
  // recorded in the same tick (for instance the vote that elected a leader).
  let left = 0, right = indexes.length - 1;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (events[indexes[middle]].Tick < tick) left = middle + 1;
    else right = middle;
  }
  const after = events[indexes[left]].Tick;
  const before = left ? events[indexes[left - 1]].Tick : after;
  const closest = tick - before < after - tick ? before : after;
  while (left > 0 && events[indexes[left - 1]].Tick === closest) left--;
  for (let i = left; i < indexes.length && events[indexes[i]].Tick === closest; i++) {
    if (milestones.has(events[indexes[i]].Kind)) return indexes[i];
  }
  return indexes[left];
}

function eventSummary(event: TimelineEvent) {
  if (event.Kind === "deliver" || event.Kind === "drop") {
    return `${eventTitle(event)} · Server ${event.From + 1} → Server ${event.To + 1}`;
  }
  if (event.Kind === "invoke" || event.Kind === "response") {
    const request = event.Detail.replace(" key:", " key ");
    const source = event.Kind === "invoke" ? "Client request" : `Server ${event.From + 1} replied`;
    return `${source} · ${request}`;
  }
  return eventTitle(event);
}

function EventTimeline({ recorded, states, events, selected, end, onSeek }: {
  recorded: TimelineEvent[];
  states?: ReplayState[];
  events: TimelineEvent[];
  selected: number;
  end: number;
  onSeek: (index: number) => void;
}) {
  const current = events[selected];
  const shard = current.Shard;
  const servers = current.State === undefined ? undefined : states?.[current.State]?.Servers;
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [full, setFull] = useState(false);
  const [center, setCenter] = useState(current.Tick);
  const hasServers = !!servers?.length;
  const [hover, setHover] = useState<{ tick: number; id: number } | null>(null);
  const { tracks, indexes, changes } = useMemo(() => {
    const indexes: number[] = [], changes: number[] = [];
    events.forEach((e, i) => {
      if (e.Shard !== shard) return;
      indexes.push(i);
      if (milestones.has(e.Kind)) changes.push(i);
    });
    return { tracks: serverHistory(recorded, states ?? [], shard, end), indexes, changes };
  }, [recorded, states, events, shard, end]);

  useLayoutEffect(() => {
    if (!plot.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, [hasServers]);

  // Keep the scale stable through a failure, election and recovery. Move the
  // window only when playback approaches its edge or jumps to a new incident.
  const span = full ? end : Math.min(end, nearbyTicks);
  const start = Math.max(0, Math.min(end - span, Math.round(center / 10) * 10 - span / 2));
  const through = start + span;
  useLayoutEffect(() => {
    if ((start > 0 && current.Tick < start + 7) || (through < end && current.Tick > through - 7)) {
      setCenter(current.Tick);
    }
  }, [start, through, current.Tick, end]);
  useEffect(() => { setHover(null); }, [events, shard, start, through]);
  const x = (tick: number) => (tick - start) / span * 100;
  const visible = useMemo(() => indexes.filter(i =>
    events[i].Tick >= start && events[i].Tick <= through
  ), [events, indexes, start, through]);
  const hitTest = (e: React.PointerEvent<HTMLDivElement>, rows: Replica[]) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const row = Math.floor((e.clientY - rect.top) / rect.height * rows.length);
    const id = rows[Math.max(0, Math.min(rows.length - 1, row))].ID;
    return { tick: start + fraction * span, id };
  };
  const preview = hover && visible.length
    ? events[nearbyEvent(events, visible, hover.tick)] : null;
  const interval = hover && tracks.get(hover.id)?.find(part =>
    part.from <= hover.tick && (part.to > hover.tick || part.to === end && hover.tick === end)
  );
  const earlier = changes.filter(i => i < selected).at(-1);
  const later = changes.find(i => i > selected);
  const steps = tickLabels(start, through, width);

  // Label only the visible part. Leave room for the playhead and include
  // a duration only for a fault with both endpoints in the trace.
  function intervalLabel(part: Interval) {
    if (!width || span > nearbyTicks) return null;
    const left = Math.max(start, part.from);
    const right = Math.min(through, part.to);
    const available = (right - left) * width / span;
    if (available < 82) return null;
    const fault = part.status === "isolated" || part.status === "stopped";
    const duration = part.to - part.from;
    const showDuration = fault && available >= 146 && part.to < end
      && part.from >= start && part.to <= through;
    const center = (left + right) / 2;
    const distance = Math.abs(center - current.Tick) * width / span;
    const withTime = showDuration && distance >= 71;
    let at = center;
    if (distance < 40) {
      const offset = 42 * span / width;
      if (current.Tick - left >= offset * 2) at = (left + current.Tick) / 2;
      else if (right - current.Tick >= offset * 2) at = (current.Tick + right) / 2;
      else return null;
    }
    return (
      <b style={{ left: `${(at - part.from) / duration * 100}%` }}>
        {descriptions[part.status]}
        {withTime && ` · ${duration} ${duration === 1 ? "tick" : "ticks"}`}
      </b>
    );
  }

  if (!hasServers && earlier === undefined && later === undefined) return null;
  return (
    <section className="event-timeline" aria-label="Test timeline">
      <header className="history-heading">
        <h4>{hasServers ? "Server history" : "Changes"} <span>Shard {shard + 1}</span></h4>
        {hasServers && (
          <ul className="history-legend" aria-label="Server states">
            {Object.entries(descriptions).map(([key, title]) => (
              <li key={key}><span data-status={key} />{title}</li>
            ))}
          </ul>
        )}
        {hasServers && end > nearbyTicks && (
          <div className="history-range" role="group" aria-label="Timeline range">
            <PillButtons items={[["nearby", "Nearby"], ["full", "Full run"]]}
              value={full ? "full" : "nearby"} onSelect={value => {
                setCenter(current.Tick);
                setFull(value === "full");
              }} />
          </div>
        )}
      </header>
      {hasServers && (
        <>
          <div className="history-chart">
            <div className="history-labels">
              {servers.map(server => (
                <div key={server.ID}>
                  <strong>Server {server.ID + 1}</strong>
                  <span className="sr-only">{roleLabel(server)}</span>
                </div>
              ))}
            </div>
            <div className="history-plot" ref={plot} role="slider" tabIndex={0}
              aria-label={`Shard ${shard + 1} timeline. Use arrow keys to move between events`}
              aria-valuemin={1} aria-valuemax={indexes.length}
              aria-valuenow={indexes.indexOf(selected) + 1}
              aria-valuetext={`Tick ${current.Tick.toLocaleString()} · ${eventSummary(current)}`}
              onKeyDown={e => {
                const at = indexes.indexOf(selected);
                const next: Record<string, number> = {
                  ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1,
                  Home: 0, End: indexes.length - 1,
                };
                if (e.key === "Escape") setHover(null);
                if (!Object.hasOwn(next, e.key)) return;
                e.preventDefault();
                setHover(null);
                onSeek(indexes[Math.max(0, Math.min(next[e.key], indexes.length - 1))]);
              }}
              onPointerDown={e => {
                if (!e.isPrimary || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                onSeek(selected);
                setHover(hitTest(e, servers));
              }}
              onPointerMove={e => { if (e.isPrimary) setHover(hitTest(e, servers)); }}
              onPointerLeave={() => setHover(null)}
              onPointerCancel={() => setHover(null)}
              onPointerUp={e => {
                if (!e.isPrimary || e.button !== 0 || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                setHover(null);
                if (visible.length) onSeek(nearbyEvent(events, visible, hitTest(e, servers).tick));
              }}
            >
              <div className="history-scale" aria-hidden="true">
                {steps.map(tick => (
                  <div key={tick} style={{ left: `${x(tick)}%` }}>
                    <span>{tick.toLocaleString()}</span>
                  </div>
                ))}
              </div>
              <div className="history-strips" data-dense={span > nearbyTicks} aria-hidden="true">
                {servers.map(server => (
                  <div className="history-row" key={`${shard}-${server.ID}`}>
                    <div className="history-window"
                      style={{ left: `${x(0)}%`, width: `${end / span * 100}%` }}>
                      {tracks.get(server.ID)?.map(part => (
                        <span key={part.from} data-status={part.status}
                          data-preview={part === interval && server.ID === hover?.id}
                          style={{ left: `${part.from / end * 100}%`, width: `${(part.to - part.from) / end * 100}%` }}>
                          {intervalLabel(part)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="history-head" aria-hidden="true" style={{ left: `${x(current.Tick)}%` }}>
                <span style={{ left: Math.min(0, width * (1 - x(current.Tick) / 100) - 43) }}>
                  Tick {current.Tick.toLocaleString()}
                </span>
              </div>
              {hover && preview && (
                <div className="history-peek" aria-hidden="true"
                  style={{ "--at": `${x(hover.tick)}%` } as React.CSSProperties}>
                  <div>
                    {interval && (
                      <strong>
                        <span data-status={interval.status} />
                        Server {hover.id + 1} · {descriptions[interval.status]}
                        <small>{interval.from.toLocaleString()}–{interval.to.toLocaleString()}</small>
                      </strong>
                    )}
                    <span>Jump to {preview.Tick.toLocaleString()}<span> · {eventSummary(preview)}</span></span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {(earlier !== undefined || later !== undefined) && (
        <div className="history-steps">
          {[earlier, later].map((i, side) => i !== undefined && (
            <button type="button" key={side} data-next={side === 1} onClick={() => onSeek(i)}
              aria-label={`${side ? "Next" : "Previous"} change · ${eventTitle(events[i])}, tick ${events[i].Tick}`}>
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden="true">
                <path d={side ? "m6 3 5 5-5 5" : "m10 3-5 5 5 5"} />
              </svg>
              <span>{eventTitle(events[i])}</span>
              <small>{events[i].Tick.toLocaleString()}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function ServerData({ event, state }: { event: TimelineEvent; state: ReplayState }) {
  return (
    <details className="test-more">
      <DisclosureSummary>Server data</DisclosureSummary>
      <div className="data-context">
        Shard {event.Shard + 1} · Tick {event.Tick.toLocaleString()}
        {event.Index > 0 && ` · ${event.Kind === "leader" ? "Commit" : "Log entry"} ${event.Index.toLocaleString()}`}
      </div>
      <div className="recorded-rows">
        {state.Servers.map(server => {
          const rows = Object.entries(server.Rows).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
          return (
            <article key={server.ID}>
              <h4>Server {server.ID + 1}</h4>
              {server.Up ? (
                <>
                  <div className="replay-rows" tabIndex={rows.length > 3 ? 0 : undefined}
                    role="region" aria-label={`Server ${server.ID + 1} · ${rows.length} recorded rows`}>
                    <table aria-label={`Server ${server.ID + 1} recorded rows`}>
                      <thead>
                        <tr><th>Key</th><th>Value</th></tr>
                      </thead>
                      <tbody>
                        {rows.map(([key, value]) => (
                          <tr key={key}><td>{key}</td><td>{value}</td></tr>
                        ))}
                        {!rows.length && <tr><td colSpan={2}>No rows yet</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <p className="replay-commit">
                    {rows.length} {rows.length === 1 ? "row" : "rows"}
                  </p>
                </>
              ) : (
                <div className="replay-offline">
                  <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.55"
                    fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2.5" y="11" width="19" height="8" rx="2.5" />
                    <path d="m3 12 3.5-6a2 2 0 0 1 1.8-1h7.4a2 2 0 0 1 1.8 1l3.5 6M6 15h.1m3 0h.1" />
                  </svg>
                  <strong>Offline</strong>
                  <span>Log saved on disk</span>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <table className="event-replicas" aria-label={`Shard ${event.Shard + 1} at tick ${event.Tick}`}>
        <thead>
          <tr>
            <th scope="col">Replica</th>
            <th scope="col">Term</th>
            <th scope="col">Committed</th>
            <th scope="col">Retained log</th>
            <th scope="col">Snapshot through</th>
          </tr>
        </thead>
        <tbody>
          {state.Servers.map(s => (
            <tr key={s.ID}>
              <th scope="row">Server {s.ID + 1}</th>
              {s.Up ? (
                <>
                  <td>{s.Term}</td>
                  <td>{s.Commit}</td>
                  <td>{s.LogEntries}</td>
                  <td>{s.SnapshotIndex}</td>
                </>
              ) : <td colSpan={4}>Offline</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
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
        fill="none"
        stroke={dropped ? "#c85353" : "#2962cd"}
        strokeWidth="2"
        strokeLinecap="round"
        initial={reduced ? false : { pathLength: 0 }}
        animate={{ pathLength: dropped ? .5 : 1 }}
        transition={{ duration: reduced ? 0 : duration, ease: "easeInOut" }}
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
        stroke="white" strokeWidth="5" paintOrder="stroke"
        textAnchor="middle"
        fill={dropped ? "#c85353" : "#64748b"}
        fontSize="11"
      >
        {messageNames[event.Detail] || event.Detail}
      </text>
    </svg>
  );
}

// Short action labels leave the shard, endpoints and time aligned across rows.
const eventIcons: Record<string, string> = {
  leader: "m2 5 4.5 4L10 3l3.5 6L18 5l-2 9H4ZM5 17h10",
  crash: "M10 2v7M5.5 4.9a7 7 0 1 0 9 0",
  restart: "M3 4v5h5M3.2 9a7 7 0 1 1 1.7 6.1",
  partition: "M2 2l16 16M6.5 7A11 11 0 0 0 2 9.5M5 12.5a7.4 7.4 0 0 1 5.4-2M8.3 15.5a2.4 2.4 0 0 1 3.4 0M10.1 6.3A11.5 11.5 0 0 1 18 9.5",
  heal: "M2 7a12 12 0 0 1 16 0M5 10.5a7.5 7.5 0 0 1 10 0M8 14a3 3 0 0 1 4 0M10 17h.01",
  delay: "M17.5 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM10 5.5V10l3 2",
  snapshot: "m2 6 8-4 8 4-8 4Zm0 4 8 4 8-4M2 14l8 4 8-4",
  drain: "M3 10.5 8 15l9-10",
  deliver: "M2.5 10h15m-6-6 6 6-6 6",
  response: "M3 9h8a5 5 0 0 1 5 5v2M8 4 3 9l5 5",
  drop: "M2 10h3m10 0h3M7.5 7.5l5 5m0-5-5 5",
};

function EventRow({ event }: { event: TimelineEvent }) {
  const { Kind, Shard, Tick, From, To, Detail, restarted } = event;
  const action = restarted !== undefined ? "restart" : Kind;
  const reply = Kind === "deliver" && (Detail === "ack" || Detail === "ballot");
  const icon = reply ? "response" : Kind === "invoke" ? "deliver"
    : Kind.startsWith("reply-loss") ? "drop" : action;
  const server = restarted ?? From;
  let label = titles[Kind] || Kind;
  let detail = `Shard ${Shard + 1}`;
  if (action === "restart") label = "Server restarted";
  if (["leader", "crash", "partition", "restart", "snapshot"].includes(action)) {
    detail += ` · Server ${server + 1}`;
  } else if (Kind === "deliver" || Kind === "drop") {
    label = Kind === "drop" ? eventTitle(event) : messageNames[Detail] || label;
    if (Kind === "deliver" && Detail === "ack") label = "Log reply";
    detail += ` · Server ${From + 1} → ${To + 1}`;
  } else if (Kind === "invoke" || Kind === "response") {
    label = Kind === "invoke" ? "Client request" : "Client response";
    detail += ` · ${Detail.replace(" key:", " key ")}`;
  } else if (Kind === "drain") {
    label = "Finishing requests";
  }

  return (
    <>
      <span className="event-icon" data-kind={icon} aria-hidden="true">
        <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor"
          strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <path d={eventIcons[icon] || eventIcons.delay} />
        </svg>
      </span>
      <span className="event-copy">
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <span className="event-tick">Tick {Tick.toLocaleString()}</span>
    </>
  );
}

// Large runs can include thousands of deliveries. Keep only the visible
// part of the list and a few rows on each side mounted during playback.
const rowHeight = 53;
function ReplayQueue({ events, selected, onSeek }: {
  events: TimelineEvent[];
  selected: number;
  onSeek: (index: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [firstVisible, setFirstVisible] = useState(selected);
  const [height, setHeight] = useState(0);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    setHeight(el.clientHeight);
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const center = useCallback((el: HTMLDivElement) => {
    const top = (selected + .5) * rowHeight - el.clientHeight / 2;
    const nearby = Math.abs(top - el.scrollTop) < el.clientHeight;
    el.scrollTo({ top, behavior: nearby && !reduce ? "smooth" : "instant" });
    setFirstVisible(Math.round(el.scrollTop / rowHeight));
  }, [selected, reduce]);
  useLayoutEffect(() => {
    if (list.current && height) center(list.current);
  }, [center, events, height]);

  const pageSize = Math.max(1, Math.round(height / rowHeight));
  const offscreen = selected < firstVisible ? "above"
    : selected >= firstVisible + pageSize ? "below" : null;
  const start = Math.max(0, Math.min(firstVisible - 4, events.length - 18));
  const visible = events.slice(start, start + 18).map((_, i) => start + i);
  if (!visible.includes(selected)) visible.push(selected);

  return (
    <div className="queue-window" style={{ "--step-height": `${rowHeight}px` } as React.CSSProperties}>
      <div className="replay-queue" ref={list}
        role="listbox" tabIndex={0} aria-label="Recorded events"
        aria-activedescendant={`replay-step-${selected}`}
        onScroll={e => setFirstVisible(Math.round(e.currentTarget.scrollTop / rowHeight))}
        onKeyDown={(e) => {
          const keys: Record<string, number> = {
            ArrowDown: selected + 1, ArrowUp: selected - 1, Home: 0, End: events.length - 1,
            PageDown: selected + pageSize, PageUp: selected - pageSize,
          };
          if (!Object.hasOwn(keys, e.key)) return;
          e.preventDefault();
          const index = Math.max(0, Math.min(keys[e.key], events.length - 1));
          if (index === selected) center(e.currentTarget);
          onSeek(index);
        }}
      >
        <div style={{ height: events.length * rowHeight }} className="relative">
          {visible.map((index) => {
            const event = events[index];
            return (
              <div key={index} id={`replay-step-${index}`} role="option"
                aria-selected={index === selected} aria-posinset={index + 1} aria-setsize={events.length}
                className="replay-step" style={{ top: index * rowHeight, height: rowHeight }}
                aria-description={eventSummary(event)}
                onClick={() => onSeek(index)}>
                <EventRow event={event} />
              </div>
            );
          })}
        </div>
      </div>
      {height > 0 && offscreen && (
        <div className="event-return" data-side={offscreen}>
          <button type="button" onClick={() => {
            if (!list.current) return;
            list.current.focus({ preventScroll: true });
            center(list.current);
          }}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 2v12m-5-5 5 5 5-5" />
            </svg>
            Back to tick {events[selected].Tick.toLocaleString()}
          </button>
        </div>
      )}
    </div>
  );
}

function PlaybackIcon({ action }: { action: "Play" | "Pause" | "Replay" | "Previous" | "Next" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      {action === "Play" && <path d="M6 4.4a1 1 0 0 1 1.5-.87l9.2 5.6a1 1 0 0 1 0 1.74l-9.2 5.6A1 1 0 0 1 6 15.6z" />}
      {action === "Pause" && <path d="M5 4h3.5v12H5zm6.5 0H15v12h-3.5z" />}
      {action === "Replay" && <path d="M3 3v5h5M3 8a7 7 0 1 1 .5 5" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
      {(action === "Previous" || action === "Next") && (
        <path d="M5 4.5v11M15 4.5 7.5 10l7.5 5.5" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
          transform={action === "Next" ? "rotate(180 10 10)" : undefined} />
      )}
    </svg>
  );
}

// This is a read-only recording, not a controller for the running live database.
// State references come from the runner; no row or role is inferred from a UI timer.
export function FailureTimeline({
  events: rawEvents,
  states,
  ticks,
}: {
  events: ReplayEvent[];
  states?: ReplayState[];
  ticks?: number;
}) {
  const replicaAnchors = useRef<(HTMLDivElement | null)[]>([]);
  const replicaContainer = useRef<HTMLDivElement | null>(null);
  const recorded = useMemo(() => describeRestarts(rawEvents, states), [rawEvents, states]);
  const highlights = useMemo(() => recorded.filter(e => milestones.has(e.Kind)), [recorded]);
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
    if (next === all || (!next && !highlights.length)) return;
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
  const traffic =
    ["deliver", "drop"].includes(current.Kind) &&
    current.From >= 0 &&
    current.To >= 0;

  const action = playing ? "Pause" : selected === events.length - 1 ? "Replay" : "Play";
  const progress = events.length === 1 ? 100 : (selected / (events.length - 1)) * 100;

  return (
    <>
      <div className="replay-workspace">
        <div className="replay-stage">
          <div className="replay-scene">
            <div className="replay-heading" aria-live={playing ? "off" : "polite"} aria-atomic="true">
              <p>Shard {current.Shard + 1} · Tick {current.Tick.toLocaleString()}</p>
              <div key={`${all}:${selected}`} className="flow-note">
                <h3>{eventTitle(current)}</h3>
                <p>{explanation(current, state)}</p>
              </div>
            </div>
            {state ? (
              <div ref={replicaContainer} className="replay-servers">
                {traffic && (
                  <PeerReplayLinks
                    key={`${selected}:${all}`}
                    event={current}
                    anchors={replicaAnchors}
                    container={replicaContainer}
                    duration={(speed / 1000) * .7}
                    reduced={!!reduceMotion}
                  />
                )}
                {state.Servers.map(server => (
                  <article key={server.ID} className="replay-server" data-role={serverStatus(server)}>
                    <div
                      ref={(element) => { replicaAnchors.current[server.ID] = element; }}
                      className="replay-rack"
                    >
                      <ReplicaArtwork compact />
                    </div>
                    <h4>Server {server.ID + 1}</h4>
                    <p className="replay-role">{roleLabel(server)}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="m-auto max-w-sm p-6 text-center text-sm text-gray-500">
                This report only contains events. Run a new test to see each server’s rows.
              </p>
            )}
          </div>

          <div className="replay-progress" role="group" aria-label="Replay controls">
            <button className="replay-skip" aria-label="Previous replay event" title="Previous event"
              disabled={selected === 0} onClick={() => seek(selected - 1)}>
              <PlaybackIcon action="Previous" />
            </button>
            <button className="pill-button primary" aria-label={action} title={action}
              onClick={() => {
                if (selected >= events.length - 1) setPosition(0);
                setPlaying(!playing);
              }}
              disabled={events.length < 2}
            >
              <PlaybackIcon action={action} />
            </button>
            <button className="replay-skip" aria-label="Next replay event" title="Next event"
              disabled={selected >= events.length - 1} onClick={() => seek(selected + 1)}>
              <PlaybackIcon action="Next" />
            </button>
            <input
              aria-label="Replay event"
              aria-valuetext={`${selected + 1} of ${events.length}, ${eventTitle(current)}`}
              type="range" min={1} max={events.length} value={selected + 1}
              style={{ "--progress": `${progress}%` } as React.CSSProperties}
              onChange={(e) => seek(Number(e.target.value) - 1)}
            />
            <span>{(selected + 1).toLocaleString()} / {events.length.toLocaleString()}</span>
            <ReplaySpeed value={speed} onChange={setSpeed} />
          </div>
        </div>
        <aside className="replay-history" aria-label="Event log">
          <div className="replay-filter" role="group" aria-label="Replay event view">
            <PillButtons
              items={highlights.length ? [["moments", "Highlights"], ["all", "All events"]] : [["all", "All events"]]}
              value={all ? "all" : "moments"}
              onSelect={(value) => changeMode(value === "all")}
            />
          </div>
          <ReplayQueue events={events} selected={selected} onSeek={seek} />
        </aside>
        <EventTimeline recorded={recorded} states={states} events={events} selected={selected} end={end} onSeek={seek} />
      </div>
      {state && <ServerData event={current} state={state} />}
    </>
  );
}
