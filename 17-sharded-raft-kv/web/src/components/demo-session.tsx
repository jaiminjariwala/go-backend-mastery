"use client";

import { conceptsURL } from "@/lib/concepts";
import { useEffect, useState, type ReactNode } from "react";

// Mount the regular console only after its dedicated cluster is ready.
export function DemoSession({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function start() {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "X-Raft-Demo": "start" },
        signal: abort.signal,
      });
      if (!response.ok) {
        setStatus(response.status === 503 ? await response.text() : "The demo is unavailable.");
        return;
      }
      const { seconds } = await response.json();
      if (abort.signal.aborted) return;
      setReady(true);
      timer = setTimeout(expired, seconds * 1000);
    }
    start().catch(() => {
      if (!abort.signal.aborted) setStatus("Couldn’t reach the demo. Check your connection.");
    });
    function expired() {
      setReady(false);
      setStatus("Your session ended. Start again with fresh sample rows.");
    }
    window.addEventListener("demo-expired", expired);
    return () => {
      window.removeEventListener("demo-expired", expired);
      abort.abort();
      clearTimeout(timer);
    };
  }, []);

  if (ready) return children;
  return (
    <main className="mx-auto max-w-xl px-6 py-24 text-center font-sans">
      <h1 className="text-xl font-semibold">Sharded Raft database</h1>
      <p role="status" className="my-5 text-gray-600">{status || "Starting your six servers…"}</p>
      {status && (
        <button className="pill-button primary" onClick={() => location.reload()}>Try again</button>
      )}
      <p className="mt-5"><a href={conceptsURL} className="underline underline-offset-4">Explore Concepts without a cluster</a></p>
    </main>
  );
}
