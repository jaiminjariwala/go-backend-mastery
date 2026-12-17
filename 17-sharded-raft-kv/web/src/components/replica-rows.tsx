"use client";

import { hashKey } from "@/lib/shard-owner";
import { motion, useReducedMotion } from "motion/react";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";

interface Props {
  values: Record<string, string>;
  online?: boolean;
  busy?: boolean;
  onEdit?: (key: string, value: string) => void;
  label: string;
  applied?: boolean;
  shardNumber?: number;
  traceId?: number;
  tracedKey?: string;
  playbackLabel?: string;
}

function ReplicaValue({ value }: { value: string }) {
  const viewport = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);

  useLayoutEffect(() => {
    const clip = viewport.current!;
    const line = text.current!;
    const measure = () => {
      const extra = line.getBoundingClientRect().width - clip.getBoundingClientRect().width;
      setOverflow(Math.max(0, Math.ceil(extra)));
    };
    measure();
    // The column and the text can resize independently as Figtree loads.
    const observer = new ResizeObserver(measure);
    observer.observe(clip);
    observer.observe(line);
    return () => observer.disconnect();
  }, []);

  return (
    <span
      ref={viewport}
      className="replica-value"
      tabIndex={overflow ? 0 : undefined}
      style={overflow ? {
        "--value-offset": `-${overflow}px`,
        "--value-duration": `${Math.max(0.7, overflow / 70)}s`,
      } as CSSProperties : undefined}
    >
      <span ref={text}>{value}</span>
    </span>
  );
}

function revealRow(container: HTMLDivElement | null, key: string) {
  if (!container) return;
  const row = Array.from(container.querySelectorAll<HTMLElement>("[data-row-key]"))
    .find(element => element.dataset.rowKey === key);
  if (!row) return;
  const bounds = container.getBoundingClientRect();
  const header = container.querySelector("thead")?.getBoundingClientRect().height ?? 0;
  const cell = row.getBoundingClientRect();
  if (cell.bottom > bounds.bottom || cell.top < bounds.top + header)
    container.scrollTop += cell.top - bounds.top - header;
}

// These are current applied rows, not a history of the last request.
// Compare values across observations so a refresh never highlights old rows as new.
export function ReplicaRows({
  values,
  online = true,
  busy,
  onEdit,
  label,
  applied = true,
  tracedKey,
  traceId,
}: Props) {
  const reduce = useReducedMotion();
  const previous = useRef(values);
  const scroller = useRef<HTMLDivElement>(null);
  const clearHighlight = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [changedKeys, setChangedKeys] = useState<Set<string>>(new Set());
  const all = Object.entries(values).sort(([a], [b]) => a.localeCompare(b));
  const rows = online ? all : [];
  // Reveal a read once per operation, leaving manual scrolling alone during polls.
  const tracedIndex = rows.findIndex(([key]) => key === tracedKey);
  useLayoutEffect(() => {
    if (tracedKey !== undefined && tracedIndex >= 0) revealRow(scroller.current, tracedKey);
  }, [traceId, tracedKey, tracedIndex]);
  useEffect(() => {
    if (!online) return;
    const changed = Object.keys(values).filter(
      (key) => previous.current[key] !== values[key],
    );
    previous.current = values;
    if (!changed.length) return;
    setChangedKeys(new Set(changed));
    if (clearHighlight.current) clearTimeout(clearHighlight.current);
    clearHighlight.current = setTimeout(() => setChangedKeys(new Set()), 2600);
    revealRow(scroller.current, changed[0]);
  }, [values, online]);
  useEffect(
    () => () => {
      if (clearHighlight.current) clearTimeout(clearHighlight.current);
    },
    [],
  );
  return (
    <div
      className="reference-table live-replica-table min-w-0 text-left"
      aria-label={label}
    >
      <p className="sr-only">
        {online
          ? `${all.length} ${applied ? "applied " : ""}row${all.length === 1 ? "" : "s"}`
          : "Offline · current rows unavailable"}
      </p>
      <div
        ref={scroller}
        className="reference-table-grid max-h-32 overflow-auto"
        tabIndex={0}
        aria-label={`${label}, scroll to see all rows`}
      >
        <table className="w-full table-fixed text-sm">
          <thead className="sticky top-0 z-10 bg-gray-100 text-gray-600">
            <tr>
              <th className="px-3 py-1.5 font-normal">KEY</th>
              <th className="px-2 py-1.5 font-normal">VALUE</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([key, value]) => (
              <motion.tr
                key={key}
                data-row-key={key}
                initial={false}
                animate={{
                  backgroundColor: changedKeys.has(key) ? "#f5f3ff" : tracedKey === key ? "#edf4ff" : "rgba(237, 244, 255, 0)",
                }}
                exit={{ opacity: 0, backgroundColor: "#fee2e2" }}
                transition={{ duration: reduce ? 0 : 0.6 }}
              >
                <td className="border-t border-gray-50 px-3 py-1.5">
                  <span className="block overflow-x-auto whitespace-nowrap ">
                    {onEdit ? (
                      <button
                        className="text-brand underline-offset-2 hover:underline"
                        disabled={busy}
                        onClick={() => onEdit(key, value)}
                        title="Load this row into the editor"
                      >
                        {key}
                      </button>
                    ) : (
                      key
                    )}
                  </span>
                </td>
                <td className="border-t border-gray-50 px-2 py-1.5">
                  <motion.span
                    key={value}
                    initial={false}
                    animate={{ opacity: 1 }}
                    transition={{ duration: reduce ? 0 : 0.9 }}
                    className="flex items-center gap-2"
                  >
                    <span
                      aria-hidden="true"
                      className="size-3 shrink-0 rounded-full"
                      style={{
                        background: [
                          "#9a83e7",
                          "#5078ed",
                          "#9a83e7",
                          "#56b77a",
                          "#1caaa8",
                        ][hashKey(key) % 5],
                      }}
                    />
                    <ReplicaValue value={value} />
                  </motion.span>
                </td>
              </motion.tr>
            ))}
            {!rows.length && (
              <tr>
                <td
                  colSpan={2}
                  className="px-3 py-6 text-center text-xs text-gray-400"
                >
                  {online ? "No rows stored yet" : "Server offline"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="px-1 pt-2 text-xs text-gray-400">
        {online
          ? `${all.length} stored row${all.length === 1 ? "" : "s"}`
          : "Current rows unavailable"}
      </p>
    </div>
  );
}
