"use client";

export type LogPhase =
  | "idle"
  | "recorded"
  | "replicating"
  | "committed"
  | "complete";

// The moving pages belong to the server connections in LessonNetwork. This
// panel explains the current step without creating a second, unrelated rail.
export function LogReplication({ phase }: { phase: LogPhase }) {
  const active = phase !== "idle";
  const agreed = phase === "committed" || phase === "complete";
  return (
    <figure
      className="mt-5 rounded-lg border border-blue-100 bg-blue-50/20 p-4"
      aria-label="Log replication steps"
    >
      <figcaption className="text-sm font-medium">
        Follow the log pages between the servers below
      </figcaption>
      <ol className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
        <li className={active ? "text-brand" : "text-gray-400"}>
          1. Leader records a proposal
        </li>
        <li
          className={
            phase === "replicating" || agreed ? "text-brand" : "text-gray-400"
          }
        >
          2. Follower records a copy and replies
        </li>
        <li className={agreed ? "text-brand" : "text-gray-400"}>
          3. A majority agrees, then applies
        </li>
      </ol>
      <p className="mt-3 text-xs leading-relaxed text-gray-500" role="status">
        {phase === "idle"
          ? "Change a row to start the steps."
          : phase === "recorded"
            ? "Proposed. Rows remain unchanged while the leader records the instruction."
            : phase === "replicating"
              ? "Log pages travel to the followers. Blue segments follow the gray curves; replies travel back."
              : phase === "committed"
                ? "The first follower replied. A majority agreed, so the leader applies the instruction and can return success."
                : "The remaining follower caught up. All connected replicas show the applied rows."}
      </p>
    </figure>
  );
}
