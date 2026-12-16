"use client";

import { motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { ReplicaArtwork } from "./replica-artwork";
import { ReplicaRows } from "./replica-rows";
import type { LogPhase } from "./log-replication";

type Point = { x: number; y: number };
export interface LessonReplica {
  id: number;
  values: Record<string, string>;
  role: string;
  offline: boolean;
  isolated: boolean;
}
// The curve starts at the visible left edge of one server and finishes at the
// other. Its control points leave room for pages and never cross row tables.
function curve(from: Point, to: Point) {
  const bend = Math.max(18, Math.min(from.x, to.x) - 85);
  return `M ${from.x} ${from.y} C ${bend} ${from.y}, ${bend} ${to.y}, ${to.x} ${to.y}`;
}
export function LessonNetwork({
  nodes,
  phase,
  sequence,
  showLogs,
  pace,
  catchupId,
}: {
  nodes: LessonReplica[];
  phase: LogPhase;
  sequence: number;
  showLogs: boolean;
  pace: number;
  catchupId: number | null;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const anchors = useRef<(HTMLDivElement | null)[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const measure = () => {
      const base = element.getBoundingClientRect();
      const next = nodes.map((node) => {
        const anchor = anchors.current[node.id];
        if (!anchor) return null;
        const r = anchor.getBoundingClientRect();
        return {
          x: r.left - base.left + 3,
          y: r.top - base.top + r.height / 2,
        };
      });
      if (next.every((point): point is Point => point !== null))
        setPoints(next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [nodes.length]);
  const source = Math.max(
    0,
    nodes.findIndex((node) => node.role.startsWith("Leader")),
  );
  const followers = nodes.filter(
    (node) =>
      node.id !== source &&
      !node.offline &&
      !node.isolated &&
      (catchupId === null || node.id === catchupId),
  );
  const ready = points.length === nodes.length;
  const transferring =
    sequence > 0 && (phase === "replicating" || phase === "committed");
  return (
    <div
      ref={canvas}
      className="relative mt-6"
      aria-label="Guided server connections"
    >
      {ready && nodes.length > 1 && (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
        >
          {nodes.flatMap((a, index) =>
            nodes
              .slice(index + 1)
              .map((b) => (
                <path
                  key={`${a.id}-${b.id}`}
                  d={curve(points[a.id], points[b.id])}
                  fill="none"
                  stroke={a.isolated || b.isolated ? "#b78264" : "#dce2ea"}
                  strokeWidth="1.8"
                  strokeDasharray={
                    a.offline || b.offline || a.isolated || b.isolated
                      ? "5 6"
                      : undefined
                  }
                />
              )),
          )}
          {transferring &&
            followers.map((node, index) => (
              <path
                key={`pulse-${sequence}-${node.id}`}
                d={curve(points[source], points[node.id])}
                fill="none"
                stroke="#2962cd"
                strokeWidth="3"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="0.055 1"
                style={{
                  opacity: reduce ? 0 : undefined,
                  animation: reduce
                    ? "none"
                    : `lesson-pulse ${(index === 0 ? 2.6 : 3.2) * pace}s linear ${index * 2.8 * pace}s both`,
                }}
              />
            ))}
          {/* Every recipient replies after its own page arrives. The later reply is
          still visible after the first majority has allowed the write. */}
          {transferring &&
            followers.map((node, index) => (
              <path
                key={`reply-${sequence}-${node.id}`}
                aria-label={`Acknowledgment from Server ${node.id + 1} to Server ${source + 1}`}
                d={curve(points[node.id], points[source])}
                fill="none"
                stroke="#2962cd"
                strokeWidth="3"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="0.055 1"
                style={{
                  opacity: reduce ? 0 : undefined,
                  animation: reduce
                    ? "none"
                    : `lesson-pulse ${(index === 0 ? 1.4 : 2.2) * pace}s linear ${(index === 0 ? 2.6 : 6) * pace}s both`,
                }}
              />
            ))}
        </svg>
      )}
      {ready && showLogs && phase === "recorded" && (
        <div
          className="pointer-events-none absolute z-10 h-24 w-20"
          style={{ left: points[source].x - 70, top: points[source].y - 50 }}
        >
          <LogPage />
        </div>
      )}
      {ready &&
        showLogs &&
        transferring &&
        followers.map((node, index) => (
          <div
            key={`log-${sequence}-${node.id}`}
            className="pointer-events-none absolute left-0 top-0 z-10 h-24 w-20"
            style={{
              offsetPath: `path('${curve(points[source], points[node.id])}')`,
              offsetRotate: "0deg",
              animation: reduce
                ? "none"
                : `lesson-log-travel ${(index === 0 ? 2.6 : 3.2) * pace}s ease-in-out ${index * 2.8 * pace}s both`,
              opacity: reduce ? 0 : undefined,
            }}
          >
            <LogPage />
          </div>
        ))}
      <div className="space-y-6">
        {nodes.map((node) => (
          <div
            key={node.id}
            className="relative flex items-center gap-3 pl-20 sm:gap-7 sm:pl-24"
          >
            <div className="w-24 shrink-0 text-center sm:w-28">
              <div
                ref={(el) => {
                  anchors.current[node.id] = el;
                }}
                className={`mx-auto h-28 w-24 sm:w-28 ${node.offline ? "opacity-30" : ""}`}
              >
                <ReplicaArtwork />
              </div>
              <p className="mt-2 text-xs font-medium">Server {node.id + 1}</p>
              <motion.p
                key={node.role}
                initial={{ opacity: reduce ? 1 : 0.4 }}
                animate={{ opacity: 1 }}
                transition={{ duration: reduce ? 0 : 0.9 }}
                className={`mt-1 text-ui-11 ${node.role.startsWith("Leader") ? "text-brand" : "text-gray-400"}`}
              >
                {node.role}
              </motion.p>
            </div>
            <div className="min-w-0 flex-1">
              <ReplicaRows
                values={node.values}
                applied={false}
                online={!node.offline}
                label={`Example Server ${node.id + 1} rows`}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
function LogPage() {
  return (
    <div className="size-full" aria-label="Moving log instruction">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logs-large.png"
        alt="logs"
        className="size-full object-contain"
        draggable={false}
      />
    </div>
  );
}
