"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";

import { ReplicaArtwork } from "./replica-artwork";
import { PeerLogReplay } from "./peer-log-replay";
import { ReplicaRows } from "./replica-rows";
import type { Cluster, ClientExchange } from "@/lib/types";
import {
  REQUEST_HOP_SECONDS,
  REQUEST_TRAVEL_SECONDS,
} from "@/lib/playback-events";
import { type OperationPlayback } from "@/lib/use-operation-playback";
import { usePulses } from "@/lib/use-pulses";

import {
  replicaRoute as peerRoute,
  replicaLeftEdge,
  type ReplicaBox as Box,
} from "@/lib/replica-route";
interface Props {
  cluster: Cluster | null;
  exchange: ClientExchange | null;
  playback: OperationPlayback | null;
  busy: boolean;
  rowBusy: boolean;
  speed: number;
  showHeartbeats: boolean;
  onToggle: (id: number) => void;
  onSelect: (id: number) => void;
  onEdit: (key: string, value: string) => void;
}
export function NetworkCanvas({
  cluster,
  exchange,
  playback,
  busy,
  rowBusy,
  speed,
  showHeartbeats,
  onToggle,
  onSelect,
  onEdit,
}: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const anchors = useRef<(HTMLButtonElement | null)[]>([]);
  const client = useRef<HTMLDivElement>(null);
  const controller = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [clientBox, setClientBox] = useState<Box | null>(null);
  const [controllerBox, setControllerBox] = useState<Box | null>(null);
  const pulses = usePulses(cluster);
  const reduce = useReducedMotion();
  const servers = cluster?.Nodes || [];
  const reportedLeader = servers
    .filter((n) => n.Up && n.Role === "leader")
    .sort((a, b) => b.Term - a.Term)[0];
  const sameShard =
    exchange?.ShardID === undefined ||
    exchange.ShardID === (cluster?.ShardID || 0);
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
      const box = (node: HTMLElement | null): Box | null => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return {
          x: r.left + r.width / 2 - base.left,
          y: r.top + r.height / 2 - base.top,
          width: r.width,
          height: r.height,
        };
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
        const next = box(controller.current);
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
    measure();
    return () => observer.disconnect();
  }, [cluster, exchange]);
  const showingRequest =
    exchange && sameShard && (exchange.Phase === "waiting" || replayHere);
  const routeServer = showingRequest ? target : reportedLeader?.ID;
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
    clientBox && controllerBox && targetBox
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
        {replayHere && (
          <p className="replay-caption" role="status">
            Replay · {playback.elapsed < REQUEST_TRAVEL_SECONDS
              ? "Sending the request"
              : playback.elapsed < REQUEST_TRAVEL_SECONDS + 2.4
                ? "Copying the log entry"
                : playback.elapsed < playback.applyAt
                  ? "Waiting for followers to confirm"
                  : "Showing the recorded rows"}
          </p>
        )}
        <div
          ref={canvas}
          className="relative cluster-map"
          aria-label="Browser to Go controller to the selected shard’s servers"
        >
          <svg
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <marker id="route-tip" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="9" markerHeight="9" orient="auto">
                <path d="M2 1 Q6 4 10 6 L2 11" stroke="#2962cd" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              </marker>
            </defs>
            {boxes.length === 3 &&
              [
                [0, 1],
                [0, 2],
                [1, 2],
              ].map(([a, b]) => (
                <path
                  key={`${a}-${b}`}
                  d={peerRoute(boxes[a], boxes[b])}
                  fill="none"
                  stroke={
                    cluster?.Isolated?.[a] || cluster?.Isolated?.[b]
                      ? "#b78264"
                      : "#aeb5bc"
                  }
                  strokeWidth="1.5"
                  strokeDasharray={
                    !servers[a]?.Up ||
                    !servers[b]?.Up ||
                    cluster?.Isolated?.[a] ||
                    cluster?.Isolated?.[b]
                      ? "4 5"
                      : undefined
                  }
                />
              ))}
            {routes.map((path, i) => (
              <path
                key={i}
                d={path}
                fill="none"
                stroke="#2962cd"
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
                const responseAt = playback.applyAt + 0.2;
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
                      stroke={returning ? "#648e9c" : "#2962cd"}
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
                  stroke="#2962cd"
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
                      exchange.Phase === "returned" ? "#648e9c" : "#c28b72"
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
              {boxes.length === 3 &&
                pulses
                  .filter((p) => showHeartbeats || !p.message.Quiet)
                  .map((p) => {
                    const m = p.message;
                    return (
                      <motion.path
                        key={`peer-${m.ID}`}
                        d={peerRoute(boxes[m.From], boxes[m.To])}
                        pathLength={100}
                        fill="none"
                        stroke={
                          p.status === "dropped"
                            ? "#c28b72"
                            : m.Kind === "ack" || m.Kind === "ballot"
                              ? "#648e9c"
                              : "#2962cd"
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
          </svg>
          {replayHere &&
            playback &&
            !reduce &&
            requestPaths.map((path, leg) => {
              const returning = playback.elapsed >= playback.applyAt + 0.2;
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
                  <div className="-translate-y-6 whitespace-nowrap rounded-md border border-blue-100 bg-white px-2 py-1 text-ui-11 font-semibold text-brand shadow-sm">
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
          <PeerLogReplay
            playback={replayHere ? playback : null}
            boxes={boxes}
          />
          <div className="client-node">
            <div ref={client}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/client-computer.png" alt="Client computer" className="w-full" />
            </div>
            <p>Your browser</p>
          </div>
          <div className="route-node" style={{ left: controllerCenterX ?? "30%" }}>
            <div ref={controller}>
              <svg aria-hidden="true" viewBox="0 0 170 130" preserveAspectRatio="none">
                <path d="M9 3 Q75 1 161 4 Q168 4 167 13 L168 119 Q168 128 157 127 Q92 125 10 128 Q2 128 3 117 L2 13 Q1 4 9 3Z" />
                <path d="M6 4 Q70 3 159 2 M166 12 Q169 70 166 115 M12 126 Q72 129 161 126 M4 118 Q1 58 4 11" opacity=".35" />
              </svg>
              <h3>Go controller</h3>
              <p className="text-xs leading-4 text-neutral-600">Finds the shard for your key and contacts its leader.</p>
              {exchange && sameShard && (
                <div
                  className="mt-1.5 text-xs leading-4"
                  aria-live="polite"
                >
                  <p
                    className="truncate font-mono text-gray-700"
                    title={exchange.Key}
                  >
                    Key {exchange.Key}
                  </p>
                  <p className="mt-0.5 text-brand">
                    Shard {(cluster?.ShardID || 0) + 1}
                    {target !== undefined
                      ? ` · Server ${target + 1}`
                      : " · finding leader"}
                  </p>
                </div>
              )}
            </div>
          </div>
          {servers.map((n) => (
            <article
              key={n.ID}
              className="server-row"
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
                  className={`whitespace-nowrap text-xs capitalize ${n.Role === "leader" ? "text-brand" : "text-gray-500"}`}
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
          {!cluster && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">
              Connecting to the Go backend…
            </p>
          )}
        </div>
      </div>
      {cluster?.Live && exchange && sameShard && exchange.Phase === "returned" && (
        <p role="status" key={exchange.ID} className="operation-result mt-3 text-center text-ui-13 text-gray-600">
          {exchange.Operation === "delete" ? "Row removed" : exchange.Operation === "write" ? "Row saved" : "Read verified"}
          {exchange.ServerID !== undefined && ` by Server ${exchange.ServerID + 1}`}
        </p>
      )}
    </div>
  );
}
