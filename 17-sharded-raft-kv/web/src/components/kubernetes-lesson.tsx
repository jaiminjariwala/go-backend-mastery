"use client";

import { useEffect, useState } from "react";
import { ReplicaArtwork } from "./replica-artwork";
import { ReplicaRows } from "./replica-rows";

// This is an explicit teaching model. Actual Pod state comes from the deployed
// cluster's live API, never from these timers or illustration labels.
export function KubernetesLesson() {
  const [step, setStep] = useState("ready");
  const [generation, setGeneration] = useState(1);
  const [replacement, setReplacement] = useState(0);
  useEffect(() => {
    if (replacement === 0) return;
    const recovery = setTimeout(() => {
      setGeneration((n) => n + 1);
      setStep("recovering");
    }, 2500);
    const ready = setTimeout(() => setStep("recovered"), 6000);
    return () => {
      clearTimeout(recovery);
      clearTimeout(ready);
    };
  }, [replacement]);
  const working = step === "replacing" || step === "recovering";
  const values = { "user:101": "Maya", "user:102": "Noah", "user:103": "Ava" };
  return (
    <figure aria-label="Kubernetes Pod replacement example" className="mt-5">
      <figcaption className="text-sm font-medium">
        Same voter and saved volume, new process
      </figcaption>
      <p className="mt-2 text-xs leading-relaxed text-gray-500">
        One shard is shown here. The deployment has two such groups, each with
        three replicas. A Pod runs a server process; its persistent volume keeps
        that server’s WAL and snapshots.
      </p>
      <div className="mt-6 grid gap-6 sm:grid-cols-3">
        {[0, 1, 2].map((id) => (
          <div key={id} className="text-center">
            <div
              className={`mx-auto h-28 w-28 transition-opacity ${id === 0 && step === "replacing" ? "opacity-20" : ""}`}
            >
              <ReplicaArtwork />
            </div>
            <p className="mt-3 text-sm font-medium">Server {id + 1}</p>
            <p className="mt-1 font-mono text-xs text-gray-500">shard-1-{id}</p>
            <p className="mt-2 text-xs text-brand">
              {id === 0 && step === "replacing"
                ? "Pod unavailable"
                : id === 0 && step === "recovering"
                  ? "Recovering WAL"
                  : id === (step === "ready" ? 0 : 1)
                    ? "Leader"
                    : "Follower"}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Process generation {id === 0 ? generation : 1}
            </p>
            <p className="mt-3 border-t border-gray-100 pt-3 font-mono text-ui-11 text-gray-500">
              PVC: data-shard-1-{id}
            </p>
            <p className="mt-1 text-xs text-gray-500">Same retained volume</p>
          </div>
        ))}
      </div>
      <div className="mt-6 max-w-xl">
        <ReplicaRows
          label="Rows retained on the replacement volume"
          values={values}
          applied={false}
        />
      </div>
      <button
        className="mt-5 rounded-lg bg-brand px-4 py-2 text-sm text-white disabled:opacity-40"
        disabled={working}
        onClick={() => {
          setStep("replacing");
          setReplacement((n) => n + 1);
        }}
      >
        {working ? "Replacing example Pod…" : "Replace example Server 1 Pod"}
      </button>
      <p className="mt-3 text-sm leading-relaxed text-gray-600" role="status">
        {step === "ready"
          ? "The StatefulSet keeps three fixed voter identities. Replace a Pod to see what changes and what stays."
          : step === "replacing"
            ? "Server 1 is unavailable. The other two can elect a leader and form a majority. Kubernetes creates a replacement for the same Pod name."
            : step === "recovering"
              ? "A new process mounts the same PVC and recovers the saved WAL. It does not start with an empty database."
              : "Server 1 is back as a follower. Its name, voter ID, and stored rows survived; its process changed. Raft, not Kubernetes, chose the leader."}
      </p>
    </figure>
  );
}
