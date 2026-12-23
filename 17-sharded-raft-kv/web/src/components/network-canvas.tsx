"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { hashKey } from "@/lib/shard-owner";
import { HASH_END, HTTP_END, outcome, replyAtController, RouteCaption, RouteWires, type RouteBox } from "./route-wires";
import { OperationResult, type ObservedShard } from "./shard-overview";
import { ShardSelector } from "./shard-selector";
import { ReplicaArtwork } from "./replica-artwork";
import { PeerLogReplay } from "./peer-log-replay";
import { ReplicaRows } from "./replica-rows";
import type { Cluster, ClientExchange, Receipt } from "@/lib/types";
import {
  REPLY_DELAY,
  REQUEST_HOP_SECONDS,
  REQUEST_TRAVEL_SECONDS,
} from "@/lib/playback-events";
import { type OperationPlayback } from "@/lib/use-operation-playback";
import { usePulses } from "@/lib/use-pulses";

import {
  replicaPaths,
  replicaLeftEdge,
  replicaLink,
  type ReplicaBox as Box,
} from "@/lib/replica-route";

// Soft corners and a second ink line keep the nodes legible on the dot grid.
function SketchFrame() {
  return (
    <svg className="sketch-frame" aria-hidden="true" viewBox="0 0 160 130" preserveAspectRatio="none">
      <path d="M15 1.5 Q78 .6 145 1.7 Q159 1.8 158.7 15 L158.5 115 Q158.3 128.5 145 128.4 Q76 129.3 15 128.4 Q1.4 128.3 1.5 115 L1.3 15 Q1.2 1.5 15 1.5Z" />
      <path fill="none" opacity=".35" d="M14 2.5 Q79 1 146 2.4 M3 15 Q1 50 2.7 115 M18 127.3 Q65 129.4 140 127.2" />
    </svg>
  );
}

interface Props {
  sharded: boolean;
  groups: ObservedShard[];
  onShard: (id: number) => void;
  cluster: Cluster | null;
  exchange: ClientExchange | null;
  receipt: Receipt | null;
  playback: OperationPlayback | null;
  busy: boolean;
  clientBusy: boolean;
  rowBusy: boolean;
  speed: number;
  showHeartbeats: boolean;
  onToggle: (id: number) => void;
  onSelect: (id: number) => void;
  onEdit: (key: string, value: string) => void;
}
export function NetworkCanvas({
  sharded,
  groups,
  onShard,
  cluster,
  exchange,
  receipt,
  playback,
  busy,
  clientBusy,
  rowBusy,
  speed,
  showHeartbeats,
  onToggle,
  onSelect,
  onEdit,
}: Props) {
  const selected = cluster?.ShardID ?? 0;
  const hash = exchange ? hashKey(exchange.Key) : 0;
  const hashNumber = hash.toLocaleString("en-US");
  const shardCount = groups.length;
  const canvas = useRef<HTMLDivElement>(null);
  const anchors = useRef<(HTMLButtonElement | null)[]>([]);
  const client = useRef<HTMLDivElement>(null);
  const controller = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [clientBox, setClientBox] = useState<Box | null>(null);
  const [controllerBox, setControllerBox] = useState<RouteBox | null>(null);
  const pulses = usePulses(cluster);
  const reduce = useReducedMotion();
  const servers = cluster?.Nodes || [];
  const reportedLeader = servers
    .filter((n) => n.Up && n.Role === "leader")
    .sort((a, b) => b.Term - a.Term)[0];
  const sameShard =
    exchange?.ShardID === undefined ||
    exchange.ShardID === (cluster?.ShardID || 0);
  const visibleReceipt = sameShard && !clientBusy ? receipt : null;
  const replayHere =
    playback?.active && playback.shardID === (cluster?.ShardID || 0);
  const target =
    exchange && sameShard
      ? (exchange?.ServerID ?? exchange?.Target ?? reportedLeader?.ID)
      : undefined;
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const element = canvas.current;
    const measure = () => {
      const base = element.getBoundingClientRect();
      const box = (node: Element | null): Box | null => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return {
          x: r.left + r.width / 2 - base.left,
          y: r.top + r.height / 2 - base.top,
          width: r.width,
          height: r.height,
        };
      };
      // Meet the side of the controller panel at the hardware's height.
      // Stacked layouts run the outgoing wire below the entire panel.
      const device = (node: HTMLElement | null): RouteBox | null => {
        if (!node) return null;
        const frame = node.getBoundingClientRect();
        const art = box(node.querySelector(".node-art") ?? node);
        return art && { ...art, width: frame.width, bottom: frame.bottom - base.top };
      };
      const result = anchors.current.map(box);
      if (result.length === 3 && result.every((v): v is Box => v !== null))
        setBoxes((previous) =>
          JSON.stringify(previous) === JSON.stringify(result)
            ? previous
            : result,
        );
      setClientBox((previous) => {
        const next = box(client.current);
        return JSON.stringify(previous) === JSON.stringify(next)
          ? previous
          : next;
      });
      setControllerBox((previous) => {
        const next = device(controller.current);
        return JSON.stringify(previous) === JSON.stringify(next)
          ? previous
          : next;
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // The canvas can stay the same size while its right-aligned servers move.
    // Observe their layout containers too, so lines follow the actual artwork.
    for (const anchor of anchors.current) {
      if (anchor?.parentElement?.parentElement)
        observer.observe(anchor.parentElement.parentElement);
    }
    if (controller.current) observer.observe(controller.current);
    if (client.current) observer.observe(client.current);
    measure();
    return () => observer.disconnect();
  }, [sharded, !!cluster, !!exchange]);
  const showingRequest =
    exchange && sameShard && (exchange.Phase === "waiting" || replayHere);
  const failedTarget = sameShard && exchange?.Phase === "failed" ? exchange.Target : undefined;
  const hasMajority = servers.filter(n => n.Up && !cluster?.Isolated?.[n.ID]).length >= 2;
  const routed = !!exchange && sameShard && (showingRequest ||
    (exchange.Phase === "returned" && hasMajority && reportedLeader?.ID === exchange.ServerID) ||
    failedTarget !== undefined);
  const routeServer = showingRequest ? target : failedTarget ?? (hasMajority ? reportedLeader?.ID : undefined);
  const returning = !!(replayHere && receipt && playback.elapsed >= playback.applyAt + REPLY_DELAY);
  const atController = sharded && returning && playback && replyAtController(playback);
  const response = receipt && (receipt.Operation === "delete" || (receipt.Operation === "read" && !receipt.Found)
    ? receipt.Key : `${receipt.Key} = ${receipt.Value || "“”"}`);
  const delivered = atController && playback && playback.elapsed >= playback.applyAt + REPLY_DELAY + REQUEST_TRAVEL_SECONDS;
  const stacked = !!controllerBox && controllerBox.x > (boxes[0]?.x ?? Infinity);
  const peerPaths = useMemo(() => replicaPaths(boxes, sharded, stacked), [boxes, sharded, stacked]);
  const targetBox = routeServer !== undefined ? boxes[routeServer] : undefined;
  // Centre the controller in the free space between the client artwork and
  // the leftmost bend of the replica links, rather than using a fixed offset.
  const controllerCenterX =
    clientBox && boxes.length === 3
      ? (clientBox.x +
          clientBox.width / 2 +
          Math.min(...boxes.map(replicaLeftEdge)) -
          51) /
        2
      : undefined;
  // HTTP reaches the controller first. Execute then carries the command over
  // gRPC to the selected server, where Raft peer replication begins.
  const narrow = controllerBox && targetBox && controllerBox.x > targetBox.x;
  const start = clientBox ? clientBox.x + clientBox.width / 2 + 5 : 0;
  const entry = controllerBox ? controllerBox.x - controllerBox.width / 2 - 7 : 0;
  const exit = controllerBox ? controllerBox.x + controllerBox.width / 2 + 6 : 0;
  const end = targetBox ? replicaLeftEdge(targetBox) - 6 : 0;
  const routes =
    !sharded && clientBox && controllerBox && targetBox
      ? [
          `M ${start} ${clientBox.y} Q ${(start + entry) / 2} ${clientBox.y - 5} ${entry} ${controllerBox.y}`,
          narrow
            ? `M ${controllerBox.x} ${controllerBox.y + controllerBox.height / 2 + 4} V 142 Q ${controllerBox.x} 151 ${controllerBox.x - 10} 151 H 22 Q 10 151 10 165 V ${targetBox.y - 10} Q 10 ${targetBox.y} 22 ${targetBox.y} H ${end}`
            : `M ${exit} ${controllerBox.y} C ${exit + 58} ${controllerBox.y - 3}, ${end - 85} ${targetBox.y + 2}, ${end} ${targetBox.y}`,
        ]
      : [];
  const requestPaths = showingRequest ? routes : [];
  const clientPath = requestPaths.length ? requestPaths.join(" ") : null;
  const duration = reduce ? 0 : Math.min(0.48, (speed / 1000) * 0.8);
  return (
    <div className="mt-3">
      <div
        className="relative overflow-x-auto"
        data-playback-run={playback?.shardID === (cluster?.ShardID || 0) ? playback.run : undefined}
        data-playback-phase={replayHere ? (playback.elapsed < playback.applyAt ? "before-apply" : "applied") : "live"}
      >
        {sharded && cluster && (
          <div className="cluster-feedback">
            {clientBusy ? (
              <p className="replay-caption request-pending" role="status">Waiting for the leader to confirm…</p>
            ) : replayHere && exchange && playback ? (
              <RouteCaption playback={playback} exchange={exchange} selected={selected} shardCount={shardCount} remainder={hash % shardCount} receipt={receipt} />
            ) : (
              <LiveCaption cluster={cluster} exchange={sameShard ? exchange : null} receipt={visibleReceipt} />
            )}
            {visibleReceipt && <OperationResult key={exchange?.ID} receipt={visibleReceipt} />}
          </div>
        )}
        {!sharded && replayHere && (
          <p className="replay-caption" role="status">
            Replay · {playback.elapsed < REQUEST_TRAVEL_SECONDS
              ? "Sending the request"
              : exchange?.Operation === "read"
                ? "Returning the verified result"
              : playback.elapsed < REQUEST_TRAVEL_SECONDS + 2.4
                ? "Copying the log entry"
                : playback.elapsed < playback.applyAt
                  ? "Waiting for followers to confirm"
                  : "Showing the recorded rows"}
          </p>
        )}
        <div
          ref={canvas}
          className={sharded ? "relative cluster-map with-shards" : "relative cluster-map"}
          aria-label="Browser to Go controller to the selected shard’s servers"
        >
          <svg
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <marker id="route-tip" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="9" markerHeight="9" orient="auto">
                <path d="M2 1 L10 6 L2 11" stroke="var(--color-request)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              </marker>
              <marker id="reply-tip" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
                <path d="M2 1 L10 6 L2 11" stroke="var(--color-reply)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              </marker>
            </defs>
            {peerPaths?.links.map(({ peers, d }) => {
              const isolated = peers.some(id => cluster?.Isolated?.[id]);
              const broken = isolated || peers.some(id => !servers[id]?.Up);
              return (
                <path
                  key={peers.join("-")}
                  d={d}
                  fill="none"
                  stroke={isolated ? "#b78264" : replicaLink.stroke}
                  strokeWidth={replicaLink.strokeWidth}
                  strokeDasharray={broken ? "4 5" : undefined}
                />
              );
            })}
            {sharded && clientBox && controllerBox && (
              <RouteWires client={clientBox} controller={controllerBox} stacked={stacked}
                routed={routed} target={targetBox} failed={failedTarget !== undefined}
                exchange={exchange} receipt={receipt} returning={returning} playback={replayHere ? playback : null} />
            )}
            {routes.map((path, i) => (
              <path
                key={i}
                d={path}
                fill="none"
                stroke="var(--color-request)"
                strokeWidth="1.5"
                markerEnd="url(#route-tip)"
                strokeDasharray={i && routeServer !== undefined && !servers[routeServer]?.Up ? "4 5" : undefined}
              />
            ))}
            {controllerBox && routes.length > 0 && !replayHere && (
              <g className="route-label" textAnchor="middle">
                {entry - start > 44 && (
                  <text x={(start + entry) / 2} y={controllerBox.y - 13}>HTTP</text>
                )}
                {!narrow && targetBox && end - exit > 66 && (
                  <text x={(exit + end) / 2} y={(controllerBox.y + targetBox.y) / 2 - 13}>gRPC</text>
                )}
              </g>
            )}
            {replayHere &&
              playback &&
              clientPath &&
              exchange &&
              !reduce &&
              (() => {
                const responseAt = playback.applyAt + REPLY_DELAY;
                const returning = playback.elapsed >= responseAt;
                if (
                  (playback.elapsed >= REQUEST_TRAVEL_SECONDS && !returning) ||
                  (returning && exchange.Phase !== "returned")
                )
                  return null;
                const elapsed = returning
                  ? playback.elapsed - responseAt
                  : playback.elapsed;
                return requestPaths.map((path, leg) => {
                  const progress =
                    (elapsed -
                      (returning ? 1 - leg : leg) * REQUEST_HOP_SECONDS) /
                    REQUEST_HOP_SECONDS;
                  if (progress < 0 || progress > 1) return null;
                  return (
                    <path
                      key={leg}
                      d={path}
                      pathLength={1}
                      fill="none"
                      stroke={returning ? "var(--color-reply)" : "var(--color-request)"}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray="0.06 1"
                      strokeDashoffset={returning ? -1 + progress : -progress}
                    />
                  );
                });
              })()}
            <AnimatePresence>
              {!cluster?.Live && clientPath && exchange && sameShard && (
                <motion.path
                  key={`client-send-${exchange.ID}`}
                  d={clientPath}
                  pathLength={1}
                  fill="none"
                  stroke="var(--color-request)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="0.06 1"
                  initial={{ strokeDashoffset: 0.06, opacity: 0 }}
                  animate={{ strokeDashoffset: -1, opacity: [0, 1, 1, 0] }}
                  transition={{ duration: reduce ? 0 : 0.8, ease: "easeInOut" }}
                />
              )}
              {!cluster?.Live &&
                clientPath &&
                exchange &&
                exchange.Phase !== "waiting" &&
                sameShard && (
                  <motion.path
                    key={`client-return-${exchange.ID}`}
                    d={clientPath}
                    pathLength={1}
                    fill="none"
                    stroke={
                      exchange.Phase === "returned" ? "var(--color-reply)" : "#c28b72"
                    }
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray="0.06 1"
                    initial={{ strokeDashoffset: -1, opacity: 0 }}
                    animate={{ strokeDashoffset: 0.06, opacity: [0, 1, 1, 0] }}
                    transition={{
                      duration: reduce ? 0 : 0.8,
                      ease: "easeInOut",
                    }}
                  />
                )}
              {peerPaths &&
                pulses
                  .filter((p) => showHeartbeats || !p.message.Quiet)
                  .map((p) => {
                    const m = p.message;
                    return (
                      <motion.path
                        key={`peer-${m.ID}`}
                        d={peerPaths.between(m.From, m.To)}
                        pathLength={100}
                        fill="none"
                        stroke={
                          p.status === "dropped"
                            ? "#c28b72"
                            : m.Kind === "ack" || m.Kind === "ballot"
                              ? "var(--color-reply)"
                              : "var(--color-request)"
                        }
                        strokeWidth="2"
                        strokeDasharray="4 105"
                        initial={{ strokeDashoffset: 4 }}
                        animate={{
                          strokeDashoffset: 4 - 104 * p.progress,
                          opacity: p.status === "pending" ? 1 : 0,
                        }}
                        transition={{ duration, ease: "linear" }}
                      />
                    );
                  })}
            </AnimatePresence>
            {peerPaths && <PeerLogReplay playback={replayHere ? playback : null} route={peerPaths.between} />}
          </svg>
          {replayHere &&
            playback &&
            !reduce &&
            requestPaths.map((path, leg) => {
              const returning = playback.elapsed >= playback.applyAt + REPLY_DELAY;
              const elapsed = returning
                ? playback.elapsed - playback.applyAt - 0.2
                : playback.elapsed;
              const progress =
                (elapsed - (returning ? 1 - leg : leg) * REQUEST_HOP_SECONDS) /
                REQUEST_HOP_SECONDS;
              if (
                progress < 0 ||
                progress > 1 ||
                (returning && exchange?.Phase !== "returned")
              )
                return null;
              return (
                <div
                  key={`request-label-${leg}`}
                  className="pointer-events-none absolute left-0 top-0 z-30"
                  style={{
                    offsetPath: `path("${path}")`,
                    offsetRotate: "0deg",
                    offsetAnchor: "center",
                    offsetDistance: `${(returning ? 1 - progress : progress) * 100}%`,
                  }}
                >
                  <div className="-translate-y-6 whitespace-nowrap rounded-md border border-gray-200 bg-white px-2 py-1 text-ui-11 font-semibold text-gray-800 shadow-sm">
                    {returning
                      ? leg === 0
                        ? "HTTP response"
                        : "gRPC response"
                      : leg === 0
                        ? "HTTP POST request"
                        : "gRPC Execute"}
                  </div>
                </div>
              );
            })}
          <div className="client-node">
            <div ref={client}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/client-computer.webp" width={384} height={384} alt="Client computer" className="w-full" />
            </div>
            <p>Your browser</p>
            {sharded && delivered && receipt && (
              <div className="browser-receipt" role="status">
                <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="8" cy="8" r="7" fill="currentColor" />
                  <path d="M4.5 8 7 10.5 11.5 5.5" stroke="white" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="truncate">{receipt.Operation === "delete" ? `Deleted ${receipt.Key}` :
                  receipt.Operation === "read" && !receipt.Found ? `${receipt.Key} not found` :
                  `${receipt.Key} = ${receipt.Value || "“”"}`}</span>
              </div>
            )}
          </div>
          <div className="route-node" style={sharded ? undefined : { left: controllerCenterX ?? "30%" }}>
            <div ref={controller} className="diagram-node" data-reply={!!atController}
              data-hashing={!!replayHere && playback.elapsed >= HTTP_END && playback.elapsed < HASH_END}>
              {sharded ? (
                <span className="node-art">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/route-controller.webp" alt="" draggable={false} />
                </span>
              ) : <SketchFrame />}
              <h3>Go controller</h3>
              {atController && receipt ? (
                <div className="controller-result">
                  <span>Server {(receipt.ServerID ?? 0) + 1} · {outcome(receipt)}</span>
                  <span title={response ?? undefined}>{response}</span>
                </div>
              ) : sharded && exchange && sameShard ? (
                <div key={exchange.ID} className="controller-calculation">
                  <div className="controller-destination">
                    <bdi title={exchange.Key}>{exchange.Key}</bdi>
                    <span aria-hidden="true">→</span>
                    <span className="sr-only">goes to</span>
                    <strong>Shard {selected + 1}</strong>
                  </div>
                  <p title={`FNV-1a hash of “${exchange.Key}” divided by ${shardCount} leaves a remainder of ${hash % shardCount}.`}>
                    <span className={shardCount === 2 ? "max-[24rem]:sr-only" : undefined}>Hash </span>
                    {hashNumber}{shardCount === 2 && (hash % 2 ? " is odd" : " is even")}
                  </p>
                </div>
              ) : (
                <p className="controller-hint">{sharded
                  ? <>Routes the key to its shard.</>
                  : "Finds the leader for your key."}</p>
              )}
            </div>
          </div>
          <div className="replica-group" role={sharded ? "group" : undefined}
            aria-label={sharded ? `Servers holding Shard ${selected + 1}` : undefined}>
            {sharded && !cluster && (
              <div aria-hidden="true">
                <div className="shard-selector">
                  <span className="pill-button text-center">Shard 1</span>
                  <span className="pill-button text-center">Shard 2</span>
                </div>
                {[0, 1, 2].map(id => (
                  <div key={id} className="server-row" style={{ bottom: `calc(${2 - id} * var(--row-height))` }}>
                    <div className="server-info">
                      <span className="server-art opacity-40"><ReplicaArtwork /></span>
                      <span className="text-sm font-medium text-gray-500">Server {id + 1}</span>
                    </div>
                    <div className="w-42 space-y-3">
                      <div className="h-2 w-4/5 rounded bg-gray-100" />
                      <div className="h-2 w-3/5 rounded bg-gray-100" />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {sharded && cluster && <ShardSelector groups={groups} selected={selected} onShard={onShard} />}
            {servers.map((n) => (
              <article
                key={n.ID}
                className="server-row"
                data-receiving={!!replayHere && target === n.ID && playback.elapsed >= REQUEST_TRAVEL_SECONDS && playback.elapsed < playback.applyAt + 0.2}
                style={{ bottom: `calc(${2 - n.ID} * var(--row-height))` }}
              >
                <div className="server-info">
                  <button
                    ref={(el) => {
                      anchors.current[n.ID] = el;
                    }}
                    onClick={() => onSelect(n.ID)}
                    aria-label={`Inspect Server ${n.ID + 1}`}
                    aria-controls="server-details"
                    title={n.Up ? "Inspect server log" : "View server details"}
                    className="server-art"
                  >
                    <motion.span
                      className="absolute inset-0"
                      animate={{
                        opacity: n.Up ? 1 : 0.3,
                        filter: n.Up ? "grayscale(0)" : "grayscale(0.8)",
                      }}
                      transition={{ duration: reduce ? 0 : 0.35 }}
                    >
                      <ReplicaArtwork />
                    </motion.span>
                  </button>
                  <h3 className="text-sm font-semibold">
                    Server {n.ID + 1}
                  </h3>
                  <p
                    className={`whitespace-nowrap text-xs capitalize ${n.Role === "leader" ? "font-medium text-gray-900" : "text-gray-500"}`}
                  >
                    {n.Role}
                    {n.Up ? ` · term ${n.Term}` : ""}
                  </p>
                  <button
                    onClick={() => onToggle(n.ID)}
                    disabled={busy || cluster?.Deployment === "kubernetes"}
                    aria-label={
                      cluster?.Deployment === "kubernetes"
                        ? `Server ${n.ID + 1} Pod managed by Kubernetes`
                        : `${n.Up ? "Stop" : "Restart"} Server ${n.ID + 1}`
                    }
                    className="server-toggle disabled:opacity-40"
                  >
                    {cluster?.Deployment === "kubernetes"
                      ? "Pod managed by Kubernetes"
                      : n.Up
                        ? "Stop"
                        : "Restart"}
                  </button>
                  {cluster?.Isolated?.[n.ID] && (
                    <p className="mt-1 text-ui-11 text-partition">
                      Isolated · still running
                    </p>
                  )}
                </div>
                <div className="w-42 min-w-0">
                  <ReplicaRows
                    key={`${cluster?.ShardID || 0}:${n.ID}`}
                    label={`Shard ${(cluster?.ShardID || 0) + 1} Server ${n.ID + 1} rows`}
                    shardNumber={(cluster?.ShardID || 0) + 1}
                    playbackLabel={
                      replayHere
                        ? playback.elapsed < playback.applyAt
                          ? "Replay · before apply"
                          : "Replay · sampled result"
                        : undefined
                    }
                    traceId={sameShard ? exchange?.ID : undefined}
                    tracedKey={sameShard ? exchange?.Key : undefined}
                    values={
                      replayHere
                        ? (playback.elapsed < playback.applyAt
                            ? playback.before[n.ID]
                            : playback.after[n.ID]) || n.KV
                        : n.KV
                    }
                    online={n.Up}
                    busy={rowBusy}
                    onEdit={onEdit}
                  />
                </div>
              </article>
            ))}
          </div>
          {!cluster && !sharded && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">
              Connecting to the Go backend…
            </p>
          )}
        </div>
      </div>
      {cluster?.Live && (cluster.ShardCount ?? 1) === 1 && exchange && sameShard && exchange.Phase === "returned" && (
        <p role="status" key={exchange.ID} className="operation-result mt-3 text-center text-ui-13 text-gray-600">
          {exchange.Operation === "delete" ? "Row removed" : exchange.Operation === "write" ? "Row saved" : "Read verified"}
          {exchange.ServerID !== undefined && ` by Server ${exchange.ServerID + 1}`}
        </p>
      )}
    </div>
  );
}

// Describe what the latest poll actually shows, separately from the last receipt.
function LiveCaption({ cluster, exchange, receipt }: {
  cluster: Cluster;
  exchange: ClientExchange | null;
  receipt: Receipt | null;
}) {
  const online = cluster.Nodes.filter(n => n.Up);
  const leader = online.find(n => n.Role === "leader");
  const offline = cluster.Nodes.find(n => !n.Up);
  const shard = (cluster.ShardID ?? 0) + 1;
  let message;
  if (cluster.Isolated?.some(Boolean)) {
    message = "A network link is blocked. Only servers that can reach a majority can confirm requests.";
  } else if (online.length < 2) {
    message = <>{online.length} of 3 online. A displayed copy alone can’t verify a read. Restart a server or restore the shard.</>;
  } else if (!leader) {
    message = "The servers are electing a leader. The keys stay on this shard.";
  } else if (exchange?.Phase === "failed" && online.length >= 2) {
    message = <>Shard {shard} has a majority. Check the target server and retry the request.</>;
  } else if (offline) {
    message = <>Server {offline.ID + 1} is offline. Server {leader.ID + 1} leads. Two servers can still agree.</>;
  } else if (receipt) {
    const matches = online.every(({ KV }) => receipt.Found
      ? KV[receipt.Key] === receipt.Value
      : !Object.hasOwn(KV, receipt.Key));
    if (matches) message = receipt.Found
      ? "All three copies match."
      : "None of the three servers has this row.";
    else message = "The current copies differ from the last result. Read the row to check.";
  } else {
    return null;
  }
  return <p className="replay-caption" role="status"><strong>Live</strong><span>{message}</span></p>;
}
