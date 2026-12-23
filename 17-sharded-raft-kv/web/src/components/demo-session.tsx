"use client";

import { useEffect, useState } from "react";
import { RaftConsole } from "./raft-console";

// Render the console immediately, but wait for the session cookie before polling.
export function DemoSession() {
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
        const message = response.status === 503 ? (await response.text()).trim() : "";
        if (!abort.signal.aborted) setStatus(message || "The demo is unavailable.");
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

  return <RaftConsole sessionReady={ready} sessionError={status} />;
}
