"use client";

import { FlowTrace } from "./flow-trace";
import { useReducedMotion } from "motion/react";
import { peerTravel, playbackEventKey } from "@/lib/playback-events";
import type { OperationPlayback } from "@/lib/use-operation-playback";

function PeerMessage({ path, progress, ack, label, layer }: {
  layer: "trail" | "tip";
  path: string;
  progress: number;
  ack: boolean;
  label: string;
}) {
  if (progress <= 0 || progress >= 1) return null;
  const visibility = Math.min(1, progress * 7, (1 - progress) * 7);
  return (
    <g role={layer === "tip" ? "img" : undefined} aria-label={layer === "tip" ? label : undefined}
      color={ack ? "var(--color-reply)" : "var(--color-request)"} opacity={visibility}>
      <FlowTrace path={path} progress={progress} layer={layer}>
        <rect x="-24" y="-11" width="48" height="22" rx="11"
          stroke={ack ? "var(--color-reply)" : "#b8bec6"} strokeWidth="1"
          fill={ack ? "color-mix(in srgb, var(--color-reply) 12%, white)" : "#f6f7f8"} />
        <g transform="translate(-13 0)">
          {ack ? (
            <path d="M-4 0 L-1 3 L4 -3" stroke="var(--color-reply)" strokeWidth="1.9" />
          ) : (
            <path d="M-4 -6 H1 L5 -2 V6 H-4 Z M1 -6 V-2 H5 M-1.5 1 H2.5 M-1.5 3.5 H1" strokeWidth="1.25" />
          )}
        </g>
        <text x="6" y="3.6" fill={ack ? "var(--color-reply)" : "currentColor"} stroke="none" fontSize="10"
          fontWeight="700" letterSpacing=".35" textAnchor="middle">{ack ? "ACK" : "LOG"}</text>
      </FlowTrace>
    </g>
  );
}

export function PeerLogReplay({ playback, route }: {
  playback: OperationPlayback | null;
  route: (from: number, to: number) => string;
}) {
  const reduce = useReducedMotion();
  if (!playback?.active || reduce) return null;
  // Messages can share part of a curve. Paint all trails below all labels.
  return (["trail", "tip"] as const).map(layer => playback.events.map(event => {
    const start = playback.starts[playbackEventKey(event)];
    const ack = event.Kind === "ack";
    const path = route(event.From, event.To);
    if (!path) return null;
    return <PeerMessage key={event.ID} ack={ack} layer={layer}
      label={`${ack ? "Acknowledgment" : event.Delete ? "Delete log entry" : "Save log entry"} from Server ${event.From + 1} to Server ${event.To + 1} for ${event.Key}`}
      path={path} progress={(playback.elapsed - start) / peerTravel(event)} />;
  }));
}
