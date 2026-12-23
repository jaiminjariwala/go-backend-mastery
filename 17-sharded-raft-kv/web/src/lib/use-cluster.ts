"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { shardOwner } from "./shard-owner";
import type {
  Action,
  Cluster,
  Receipt,
  PendingWrite,
  ClientExchange,
} from "./types";

export function useCluster(enabled = true) {
  const shardCountRef = useRef(1);
  const [shards, setShards] = useState<Cluster[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(600);
  const lock = useRef(false);
  const [selectedShard, setSelectedShard] = useState(0);
  const shardRef = useRef(0);
  const cluster = shards[selectedShard] ?? null;
  const selectShard = useCallback((id: number) => {
    shardRef.current = id;
    setSelectedShard(id);
  }, []);
  const clientLock = useRef(false);
  const [exchange, setExchange] = useState<ClientExchange | null>(null);
  const [clientBusy, setClientBusy] = useState(false);
  const [clientError, setClientError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [pending, setPending] = useState<PendingWrite | null>(null);
  const pendingRef = useRef<PendingWrite | null>(null);
  useEffect(() => {
    try {
      const stored = JSON.parse(
        sessionStorage.getItem("raft-pending-write") || "null",
      ) as PendingWrite | null;
      if (
        stored &&
        typeof stored.Key === "string" &&
        typeof stored.Value === "string" &&
        typeof stored.RequestID === "string" &&
        (stored.Operation === undefined ||
          stored.Operation === "write" ||
          stored.Operation === "delete")
      ) {
        pendingRef.current = stored;
        setPending(stored);
      }
    } catch {
      /* Storage may be unavailable; retries still work in this tab. */
    }
  }, []);
  const operate = useCallback(
    async (
      operation: "write" | "read" | "delete",
      key: string,
      value = "",
      retry = false,
      target?: number,
    ) => {
      if (clientLock.current) return;
      clientLock.current = true;
      setClientBusy(true);
      setClientError("");
      setReceipt(null);
      let write: PendingWrite | null = null;
      try {
        if (operation !== "read") {
          if (operation === "delete") value = "";
          const previous = pendingRef.current;
          if (
            previous &&
            !retry &&
            (previous.Key !== key ||
              previous.Value !== value ||
              (previous.Operation || "write") !== operation)
          ) {
            throw new Error(
              `An earlier ${previous.Operation === "delete" ? "removal" : "save"} for ${previous.Key} is unconfirmed. Use Retry the earlier request below before saving different data.`,
            );
          }
          write = previous || {
            Operation: operation,
            Key: key,
            Value: value,
            RequestID: crypto.randomUUID(),
          };
          pendingRef.current = write;
          setPending(write);
          try {
            sessionStorage.setItem("raft-pending-write", JSON.stringify(write));
          } catch {
            /* Memory retains the ID. */
          }
        }
        // Take a before-sample from the owning group, even if another shard is
        // selected. Failure to observe must not block the real client request.
        const owner = shardOwner(write?.Key || key, shardCountRef.current);
        selectShard(owner);
        let beforeRows: ClientExchange["BeforeRows"];
        if (operation !== "read") {
          try {
            const observation = await fetch(`/api/cluster?shard=${owner}`, {
              cache: "no-store",
              signal: AbortSignal.timeout(1800),
            });
            if (observation.ok) {
              const sample = (await observation.json()) as Cluster;
              beforeRows = Object.fromEntries(
                sample.Nodes.map((node) => [node.ID, { ...node.KV }]),
              );
            }
          } catch {
            /* No sample means no row playback; the operation still runs. */
          }
        }
        // Animate only actual client operations, never background observation polls.
        const exchangeID = Date.now();
        setExchange({
          ID: exchangeID,
          BeforeRows: beforeRows,
          RequestID: write?.RequestID,
          Operation: operation,
          Key: write?.Key || key,
          ShardID: owner,
          Target: target,
          Phase: "waiting",
        });
        const response = await fetch("/api/kv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // Routing may change on retry; the operation's identity must not.
          body: JSON.stringify({
            Operation: operation,
            ...(write || { Key: key, Value: value }),
            Target: target,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) {
          const message = (await response.text()).trim().replace(/^rpc error: code = \w+ desc = /, "");
          if (operation === "read" && message.startsWith("Read could not confirm a majority")) {
            throw new Error(`Couldn’t verify “${key}”. Shard ${owner + 1} didn’t get two votes in time. No value was returned.`);
          }
          if (/\bnot leader\b/i.test(message)) {
            const reason = target === undefined
              ? "The server contacted by the controller is no longer the leader."
              : "Server " + (target + 1) + " received the request but rejected it because it isn’t the leader of Shard " + (owner + 1) + ".";
            const next = target === undefined ? "Wait for the election to finish." : "Choose Automatic in Network experiments.";
            throw new Error(reason + " " + next + (write ? " Then retry the earlier request." : " Then read again."));
          }
          throw new Error(message);
        }
        const result = (await response.json()) as Receipt;
        setReceipt(result);
        setExchange({
          ID: exchangeID,
          BeforeRows: beforeRows,
          RequestID: write?.RequestID,
          Operation: operation,
          Key: result.Key,
          Phase: "returned",
          HTTPStatus: response.status,
          ShardID: result.ShardID,
          ServerID: result.ServerID,
        });
        if (result.ShardID !== undefined) selectShard(result.ShardID);
        if (write) {
          pendingRef.current = null;
          setPending(null);
          try {
            sessionStorage.removeItem("raft-pending-write");
          } catch {
            /* No persistent storage. */
          }
        }
        return result;
      } catch (e) {
        setExchange((previous) =>
          previous?.Phase === "waiting"
            ? { ...previous, Phase: "failed" }
            : previous,
        );
        setClientError(
          e instanceof Error
            ? e.message
            : "Outcome unknown; retry the same request ID.",
        );
        return null;
      } finally {
        clientLock.current = false;
        setClientBusy(false);
      }
    },
    [selectShard],
  );
  const request = useCallback(async (action?: Action) => {
    // Background observation may skip a refresh, but must not swallow a click.
    const requestedShard = shardRef.current;
    if (action) setBusy(true);
    while (lock.current) {
      if (!action) return false;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    lock.current = true;
    if (action) setBusy(true);
    try {
      // Observe both sets of rows. Only the inspected group receives a control
      // action, even if the user changes the selection while it is pending.
      const observe = async (id: number, command?: Action): Promise<Cluster> => {
        const response = await fetch(`/api/cluster?shard=${id}`, {
          method: command ? "POST" : "GET",
          headers: command ? { "Content-Type": "application/json" } : undefined,
          body: command ? JSON.stringify(command) : undefined,
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
        if (response.status === 401 && process.env.NEXT_PUBLIC_RAFT_DEMO === "1")
          window.dispatchEvent(new Event("demo-expired"));
        if (!response.ok) throw new Error(await response.text());
        return response.json();
      };
      const snapshot = await observe(requestedShard, action);
      const count = snapshot.ShardCount || 1;
      const samples = await Promise.all(
        Array.from({ length: count }, (_, id) =>
          id === requestedShard ? snapshot : observe(id),
        ),
      );
      shardCountRef.current = count;
      setShards(samples);
      setError("");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
      setRunning(false);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    if (enabled) void request();
  }, [enabled, request]);
  useEffect(() => {
    if (!enabled || !cluster?.Live) return;
    const refresh = () => {
      if (!document.hidden) void request();
    };
    const timer = setInterval(refresh, process.env.NEXT_PUBLIC_RAFT_DEMO === "1" ? 1000 : 600);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, cluster?.Live, request]);
  useEffect(() => {
    if (!running || cluster?.Live) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const advance = async () => {
      await request({ Action: "step" });
      if (!cancelled) timer = setTimeout(advance, speed);
    };
    timer = setTimeout(advance, speed);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [running, speed, request, cluster?.Live]);
  const recover = useCallback(async () => {
    const restored = await request({ Action: "recover" });
    if (restored) setClientError("");
    return restored;
  }, [request]);
  return {
    recover,
    shards,
    cluster,
    selectedShard,
    selectShard,
    error,
    clientError,
    busy: busy || clientBusy,
    clientBusy,
    exchange,
    receipt,
    pending,
    operate,
    running,
    speed,
    setSpeed,
    setRunning,
    request,
  };
}
