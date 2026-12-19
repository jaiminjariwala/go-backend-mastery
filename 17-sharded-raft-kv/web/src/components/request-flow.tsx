"use client";

import { useState } from "react";
import { LessonHeader } from "./lesson-header";

const assets = process.env.NEXT_PUBLIC_LESSON_ASSETS || "";

export function RequestFlow() {
  const [run, setRun] = useState(0);
  return (
    <>
      <LessonHeader title="Request flow" messages={[{
        caption: "Each write goes to one shard. The key decides which one.",
        explanation: "Once the leader and one follower record the change, the leader can commit it.",
      }]}>
        <button className="pill-button primary motion-reduce:hidden" type="button"
          onClick={() => setRun(n => n + 1)}>Replay</button>
      </LessonHeader>
      <img key={run} className="mx-auto mt-6 h-auto w-full max-w-[560px]" width={560} height={672}
        src={`${assets}/raft-flow.svg?replay=${run}`}
        alt="Caddy receives a write over HTTPS. Your session’s Go controller routes key 102 to Shard 1 or 101 to Shard 2. After two replicas record it, the leader commits and replies through Caddy." />
    </>
  );
}
