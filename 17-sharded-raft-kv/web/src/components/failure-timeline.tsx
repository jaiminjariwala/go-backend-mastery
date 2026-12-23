"use client";

import { type ReactNode, useId, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { PlaybackIcon } from "./playback-icon";
import { Chevron } from "./chevron";
import { ReplayToggle } from "./replay-toggle";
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
    Rows: Record<string, string | undefined>;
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
function explanation(e: TimelineEvent, state?: ReplayState, next?: TimelineEvent) {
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
      if (next?.Kind === "leader" && next.Tick > e.Tick) {
        const elapsed = next.Tick - e.Tick;
        return `Server ${next.From + 1} became leader ${elapsed} ${elapsed === 1 ? "tick" : "ticks"} later.`;
      }
      if (state?.Servers.filter(s => s.Up && !s.Isolated && s.Role === "follower").length === 2) {
        return "Both remaining servers must agree on a new leader.";
      }
      return "It will reload its rows on restart.";
    case "partition":
      return "It can’t reach the other two servers.";
    case "leader":
      return "Each write needs a second server’s approval.";
    case "heal":
      return e.restarted !== undefined
        ? "Rows restored from disk."
        : "The servers can communicate again.";
    case "snapshot":
      return "Saved rows and request IDs replace old log entries.";
    case "drop":
      return `Server ${e.From + 1} sent a ${messageNames[e.Detail]?.toLowerCase() || "message"}, but Server ${e.To + 1} didn’t receive it.`;
    case "delay":
      return "A long wait for messages can trigger a new election.";
    case "drain":
      return "No more failures will interrupt the remaining requests.";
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

function EventTimeline({ recorded, states, events, selected, end, onSeek, example, all, playing, children }: {
  example: boolean;
  all: boolean;
  playing: boolean;
  children: ReactNode;
  recorded: TimelineEvent[];
  states?: ReplayState[];
  events: TimelineEvent[];
  selected: number;
  end: number;
  onSeek: (index: number) => void;
}) {
  const current = events[selected];
  const shard = current.Shard;
  const state = current.State === undefined ? undefined : states?.[current.State];
  const servers = state?.Servers;
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [full, setFull] = useState(false);
  const [center, setCenter] = useState(current.Tick);
  const hasServers = !!servers?.length;
  const [hover, setHover] = useState<{ tick: number; id: number } | null>(null);
  const { tracks, indexes } = useMemo(() => {
    const indexes: number[] = [];
    events.forEach((e, i) => {
      if (e.Shard !== shard) return;
      indexes.push(i);
    });
    return { tracks: serverHistory(recorded, states ?? [], shard, end), indexes };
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
  const start = example ? end - span : Math.max(0, Math.min(end - span, Math.round(center / 10) * 10 - span / 2));
  const through = start + span;
  useLayoutEffect(() => {
    if (example) return;
    if ((start > 0 && current.Tick < start + 7) || (through < end && current.Tick > through - 7)) {
      setCenter(current.Tick);
    }
  }, [start, through, current.Tick, end, example]);
  useEffect(() => { setHover(null); }, [events, shard, start, through]);
  const x = (tick: number) => (tick - start) / span * 100;
  // Clip the bars to the visible ticks so both ends retain their outline.
  const inPlot = (tick: number) => Math.max(0, Math.min(100, x(tick)));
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
  const intervalAt = ({ id, tick }: { id: number; tick: number }) =>
    tracks.get(id)?.find(part => part.from <= tick && (part.to > tick || part.to === end && tick === end));
  function targetAt(point: { id: number; tick: number }) {
    // In a close-up a fault or leader bar points to the event that began it.
    // Full-run and message-level seeking stay chronological.
    const part = intervalAt(point);
    if (!full && !all && part && part.from >= start) {
      const event = visible.find(i => {
        const e = events[i];
        if (e.Tick !== part.from) return false;
        if (e.restarted === point.id) return true;
        return e.From === point.id && (
          (part.status === "stopped" && e.Kind === "crash") ||
          (part.status === "isolated" && e.Kind === "partition") ||
          (part.status === "leader" && e.Kind === "leader")
        );
      });
      if (event !== undefined) return event;
    }
    return nearbyEvent(events, visible, point.tick);
  }
  const preview = hover && visible.length ? events[targetAt(hover)] : null;
  const interval = hover && intervalAt(hover);
  const next = current.Kind === "crash"
    ? indexes.find(i => i > selected && milestones.has(events[i].Kind)) : undefined;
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
      <b style={{ left: `${(at - left) / (right - left) * 100}%` }}>
        {descriptions[part.status]}
        {withTime && ` · ${duration} ${duration === 1 ? "tick" : "ticks"}`}
      </b>
    );
  }

  return (
    <section className="event-timeline" aria-label="Test timeline">
      <header className="replay-heading">
        <div aria-live={playing ? "off" : "polite"} aria-atomic="true">
          <div className="replay-title">
            <h3>{eventTitle(current)}</h3>
            <span>Shard {shard + 1}</span>
          </div>
          <p>{explanation(current, state, next === undefined ? undefined : events[next])}</p>
        </div>
        {example ? <span className="example-label">Example replay</span> : hasServers && end > nearbyTicks && (
          <ReplayToggle label="Timeline range" options={["Nearby", "Full run"]} second={full}
            onChange={showFull => {
              if (!showFull) setCenter(current.Tick);
              setFull(showFull);
            }} />
        )}
      </header>
      {hasServers ? (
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
            aria-description="A tick is one step in the simulation."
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
              if (visible.length) onSeek(targetAt(hitTest(e, servers)));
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
                  <div className="history-window">
                    {tracks.get(server.ID)?.map(part => (
                      <span key={part.from} data-status={part.status}
                        data-gap={part.from > start && span <= nearbyTicks}
                        data-preview={part === interval && server.ID === hover?.id}
                        style={{ left: `${inPlot(part.from)}%`, right: `${100 - inPlot(part.to)}%` }}>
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
      ) : <p className="no-history">This event has no recorded server states.</p>}
      <div className="replay-toolbar">
        {children}
        {hasServers && (
          <ul className="history-legend" aria-label="Server states">
            {Object.entries(descriptions).map(([key, title]) => (
              <li key={key}><span data-status={key} />{title}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ServerData({ state }: { state: ReplayState }) {
  const [log, setLog] = useState(false);
  const online = state.Servers.filter(server => server.Up);
  const keys = [...new Set(online.flatMap(server => Object.keys(server.Rows)))]
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const stats = [
    ["Term", "Term"], ["Committed", "Commit"],
    ["Retained log", "LogEntries"], ["Snapshot through", "SnapshotIndex"],
  ] as const;
  const rows = log
    ? stats.map(([label, field]) => ({ label, read: (server: Replica) => server[field] }))
    : keys.map(key => ({ label: key, read: (server: Replica) => server.Rows[key] }));
  return (
    <div className="replica-data">
      <ReplayToggle label="Server data view" options={["Rows", "Raft log"]} second={log} onChange={setLog} />
      <div className="replica-grid" tabIndex={0} role="region" aria-label="Compare servers">
        <table aria-label={log ? "Raft log by server" : "Saved values by server"}>
          <thead>
            <tr>
              <th scope="col">{log ? "State" : "Key"}</th>
              {state.Servers.map(server => (
                <th scope="col" key={server.ID}>
                  Server {server.ID + 1}
                  <small>{server.Up ? roleLabel(server) : "Offline"}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!rows.length && <tr><td colSpan={state.Servers.length + 1}>{online.length ? "No rows yet" : "All servers offline"}</td></tr>}
            {rows.map(({ label, read }) => (
              <tr key={label} data-different={!log && new Set(online.map(server => read(server))).size > 1}>
                <th scope="row">{label}</th>
                {state.Servers.map(server => (
                  <td key={server.ID} data-offline={!server.Up}>
                    {server.Up ? read(server) ?? <span aria-label="Missing key">—</span> : <span aria-label="Offline">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Short action labels leave the shard, endpoints and time aligned across rows.
function EventRow({ event }: { event: TimelineEvent }) {
  const { Kind, Shard, Tick, From, To, Detail, restarted } = event;
  const action = restarted !== undefined ? "restart" : Kind;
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
      <span className="event-tick">Tick {Tick.toLocaleString()}</span>
      <span className="event-copy">
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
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

function ReplayDetails({ panels }: { panels: Record<string, ReactNode> }) {
  const [active, setActive] = useState<string | null>(null);
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const open = active && panels[active] ? active : null;

  useLayoutEffect(() => {
    if (open) group.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "instant" : "smooth" });
  }, [open, reduce]);

  return (
    <div className="replay-details" ref={group}>
      <div className="replay-tools">
        {Object.keys(panels).map(label => panels[label] && (
          <button key={label} type="button" aria-expanded={open === label} aria-controls={id}
            onClick={() => setActive(open === label ? null : label)}>
            {label}<Chevron />
          </button>
        ))}
      </div>
      <section id={id} hidden={!open} aria-label={open || undefined}>
        {open && panels[open]}
      </section>
    </div>
  );
}

// This is a read-only recording, not a controller for the running live database.
// State references come from the runner; no row or role is inferred from a UI timer.
export function FailureTimeline({
  events: rawEvents,
  states,
  ticks,
  example = false,
  reportPanel,
  repeatPanel,
}: {
  example?: boolean;
  reportPanel?: ReactNode;
  repeatPanel?: ReactNode;
  events: ReplayEvent[];
  states?: ReplayState[];
  ticks?: number;
}) {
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
  const events = all ? recorded : highlights;
  const selected = Math.min(position, Math.max(0, events.length - 1));
  const current = events[selected];
  const state = current?.State === undefined ? undefined : states?.[current.State];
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
  const action = playing ? "Pause" : selected === events.length - 1 ? "Replay" : "Play";
  const count = `${(selected + 1).toLocaleString()} / ${events.length.toLocaleString()}`;
  const progress = events.length === 1 ? 100 : (selected / (events.length - 1)) * 100;
  const reportTools = { "Test report": reportPanel, "Repeat this test": repeatPanel };
  if (!current) {
    return (
      <>
        <p className="mt-6 text-sm text-gray-500">No recorded events in this report.</p>
        <ReplayDetails panels={reportTools} />
      </>
    );
  }

  return (
    <div className="replay-workspace">
      <EventTimeline recorded={recorded} states={states} events={events} selected={selected}
        end={end} onSeek={seek} example={example} all={all} playing={playing}>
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
          <span>{count} {all ? "events" : "highlights"}</span>
          <ReplaySpeed value={speed} onChange={setSpeed} />
        </div>
      </EventTimeline>
      {!example && (
        <ReplayDetails panels={{
          "Event log": (
            <div className="replay-history">
              <div className="event-seek">
                {highlights.length > 0 && (
                  <ReplayToggle label="Replay event view" options={["Highlights", "All events"]} second={all} onChange={changeMode} />
                )}
                <input
                  aria-label="Replay event"
                  aria-valuetext={`${selected + 1} of ${events.length}, ${eventTitle(current)}`}
                  type="range" min={1} max={events.length} value={selected + 1}
                  style={{ "--progress": `${progress}%` } as React.CSSProperties}
                  onChange={(e) => seek(Number(e.target.value) - 1)}
                />
              </div>
              <ReplayQueue events={events} selected={selected} onSeek={seek} />
            </div>
          ),
          "Server data": state && <ServerData state={state} />,
          ...reportTools,
        }} />
      )}
    </div>
  );
}
