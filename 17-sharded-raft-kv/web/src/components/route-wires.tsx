import { useReducedMotion } from "motion/react";
import { FlowTrace } from "./flow-trace";
import type { ClientExchange, Receipt } from "@/lib/types";
import type { OperationPlayback } from "@/lib/use-operation-playback";
import { REPLY_DELAY, REQUEST_TRAVEL_SECONDS, peerTravel, playbackEventKey } from "@/lib/playback-events";
import { replicaLeftEdge, replicaLink, type ReplicaBox as Box } from "@/lib/replica-route";

// Shards describe ownership, not an extra network hop. Split the outward
// journey into HTTP, the local hash decision and gRPC on the replay clock.
export const HTTP_END = 1.25;
export const HASH_END = 2.4;

export function outcome(receipt: Receipt) {
  if (receipt.Operation === "write") return "Saved";
  if (receipt.Operation === "delete") return "Deleted";
  return receipt.Found ? "Found" : "No row";
}

export function replyAtController(playback: OperationPlayback) {
  return playback.elapsed >= playback.applyAt + REPLY_DELAY + REQUEST_TRAVEL_SECONDS - HASH_END;
}

export function RouteCaption({ playback, exchange, selected, shardCount, remainder, receipt }: {
  playback: OperationPlayback;
  exchange: ClientExchange;
  selected: number;
  shardCount: number;
  remainder: number;
  receipt: Receipt | null;
}) {
  const { elapsed, applyAt, events, starts } = playback;
  const key = exchange.Key;
  const leader = exchange.ServerID ?? exchange.Target;
  const action = exchange.Operation === "read" ? "read" : exchange.Operation === "delete" ? "delete" : "save";
  const acks = events.filter(e => e.Kind === "ack" && elapsed >= starts[playbackEventKey(e)]);
  const received = acks.some(e => elapsed >= starts[playbackEventKey(e)] + peerTravel(e));
  const returning = elapsed - applyAt - REPLY_DELAY;
  const phase = elapsed < HTTP_END ? "Request" : elapsed < HASH_END ? "Hash" :
    elapsed < REQUEST_TRAVEL_SECONDS ? "Route" : returning >= 0 && receipt ? "Response" :
    action === "read" ? "Verify" : acks.length ? "ACK" : "LOG";
  function explain() {
    if (phase === "Request") return `Your browser asks to ${action} “${key}”.`;
    if (phase === "Hash") return shardCount === 2
      ? "Even hashes go to Shard 1. Odd hashes go to Shard 2."
      : `Dividing the hash by ${shardCount} leaves a remainder of ${remainder}, so “${key}” goes to Shard ${selected + 1}.`;
    if (phase === "Route") return `The controller contacts ${leader === undefined ? "the leader" : "Server " + (leader + 1)} on Shard ${selected + 1}.`;
    if (returning < 0) {
      if (action === "read") return "The leader checks with a majority.";
      if (received) return "Two copies recorded. The leader can commit the change.";
      if (acks.length) return "Followers acknowledge the log entry.";
      return `The leader sends followers a log entry to ${action} “${key}”.`;
    }
    if (!receipt) return "The request is unconfirmed.";
    if (!replyAtController(playback))
      return `Server ${(receipt.ServerID ?? 0) + 1} replies to the controller.`;
    if (returning < REQUEST_TRAVEL_SECONDS)
      return "The controller returns the result to your browser.";
    return "Your browser received the result.";
  }
  const message = explain();
  return <p className="replay-caption" data-response={phase === "Response" || phase === "ACK"} role="status">
    <strong>{playback.paused ? "Paused" : "Replay"} · {phase}</strong>
    <span key={message} className="flow-note">{message}</span>
  </p>;
}

// Match the replica links' rounded bends while keeping a separate vertical lane.
function curve(x: number, y: number, toX: number, toY: number, lane = .5) {
  const dy = toY - y;
  if (Math.abs(dy) < 1) return `M ${x} ${y} H ${toX}`;
  const mid = x + (toX - x) * lane;
  const radius = Math.max(0, Math.min(replicaLink.radius, Math.abs(dy) / 2, mid - x - 11, toX - mid - 11));
  if (!radius) return `M ${x} ${y} C ${mid} ${y}, ${mid} ${toY}, ${toX} ${toY}`;
  const delta = Math.sign(dy) * radius;
  return `M ${x} ${y} H ${mid - radius} Q ${mid} ${y} ${mid} ${y + delta} V ${toY - delta} Q ${mid} ${toY} ${mid + radius} ${toY} H ${toX}`;
}

export type RouteBox = Box & { bottom: number };

export function RouteWires({client, controller, stacked, target, playback, failed, routed, exchange, receipt, returning}: {
  client: Box;
  controller: RouteBox;
  stacked: boolean;
  target?: Box;
  playback: OperationPlayback | null;
  exchange: ClientExchange | null;
  receipt: Receipt | null;
  returning: boolean;
  failed: boolean;
  routed: boolean;
}) {
  const reduce = useReducedMotion();
  const start = client.x + client.width / 2 + 3;
  const entry = controller.x - controller.width / 2 - 7;
  const http = curve(start, client.y, entry, controller.y);
  // Hashing is local to the controller. There is just one gRPC call,
  // directly to the chosen server, with no device in between.
  const exit = controller.x + controller.width / 2 + 8;
  const end = target ? replicaLeftEdge(target) : 0;
  const bottom = controller.bottom + 4;
  const laneY = bottom + 34;
  const portY = target ? target.y + (stacked ? -16 : Math.sign(target.y - controller.y) * 19) : 0;
  const bend = replicaLink.radius;
  const rpc = !target ? "" : stacked
    ? `M ${controller.x} ${bottom} V ${laneY - bend} Q ${controller.x} ${laneY} ${controller.x - bend} ${laneY} H ${10 + bend} Q 10 ${laneY} 10 ${laneY + bend} V ${portY - bend} Q 10 ${portY} ${10 + bend} ${portY} H ${end}`
    : curve(exit, controller.y, end, portY, .54);
  // Walk the exact same curves backwards on a confirmed response. The
  // controller uses the gap between the two legs to prepare the HTTP reply.
  const t = !playback ? -1 : returning
    ? REQUEST_TRAVEL_SECONDS - (playback.elapsed - playback.applyAt - REPLY_DELAY)
    : playback.elapsed;
  const replicating = playback && !returning && t >= REQUEST_TRAVEL_SECONDS && exchange?.Operation !== "read";
  const color = returning ? "var(--color-reply)" : routed ? "var(--color-request)" : "#b0bacb";
  const atController = returning && playback && replyAtController(playback);
  const httpStatus = exchange?.HTTPStatus === 200 ? "200 OK" : String(exchange?.HTTPStatus ?? "Reply");
  const request = exchange?.Operation === "read" ? "Read" : exchange?.Operation === "delete" ? "Delete" : "Save";
  const rpcLabel = failed ? "Failed" : returning && receipt ? outcome(receipt) : request;
  const wire = (path: string, from: number, to: number, broken = false) => {
    const progress = returning ? (to - t) / (to - from) : (t - from) / (to - from);
    const tracing = playback && !reduce && !broken && progress < 1;
    return (
      <g className="flow-link" opacity={replicating ? .24 : 1}
        color={broken ? "#ad6837" : color}>
        <path d={path} stroke={tracing ? "#ccd3df" : "currentColor"}
          strokeDasharray={broken ? "4 4" : undefined}
          markerStart={!tracing && returning ? "url(#reply-tip)" : undefined}
          markerEnd={!tracing && !returning && routed && !broken ? "url(#route-tip)" : undefined} />
        {tracing && progress > 0 && (
          <FlowTrace path={path} progress={progress} reverse={returning} />
        )}
      </g>
    );
  };
  const rpcX = stacked ? (controller.x + 10) / 2 : exit + (end - exit) * .21;
  const label = (x: number, y: number, protocol: string, detail: string, pending: boolean) => (
    <g transform={`translate(${x} ${y})`} className="route-label" textAnchor="middle">
      <text y="-13" style={{ fill: pending || !routed ? "#667085" : color }}>{protocol}</text>
      {playback && !pending && detail && <text key={detail} y="20" className="wire-detail" style={{ fill: color }}>{detail}</text>}
    </g>
  );
  return (
    <g fill="none" strokeWidth={replicaLink.strokeWidth}>
      {wire(http, 0, HTTP_END)}
      {/* Leave a gap in the replica line wherever the request crosses it. */}
      {rpc && <path d={rpc} stroke="white" strokeWidth={7} />}
      {rpc && (playback || failed
        ? wire(rpc, HASH_END, REQUEST_TRAVEL_SECONDS, failed)
        : <path className="flow-link" d={rpc} stroke={replicaLink.stroke} />)}
      {entry - start > 32 && !replicating && label((entry + start) / 2, client.y, "HTTP", returning ? httpStatus : "POST", returning && !atController)}
      {rpc && !replicating && label(rpcX, stacked ? laneY : controller.y, "gRPC", rpcLabel, !!playback && !returning && t < HASH_END)}
    </g>
  );
}
