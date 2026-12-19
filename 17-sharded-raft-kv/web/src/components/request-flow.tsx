"use client";

import { useRef, useState } from "react";

export function RequestFlow() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [run, setRun] = useState(0);
  return (
    <>
      <button type="button" className="inline-flex items-center gap-1.5 text-sm hover:underline"
        onClick={() => { setRun(run + 1); dialog.current?.showModal(); }}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="7" y="2" width="6" height="4" rx="1" />
          <path d="M10 6v4M5 14v-4h10v4" />
          <rect x="2" y="14" width="6" height="4" rx="1" />
          <rect x="12" y="14" width="6" height="4" rx="1" />
        </svg>
        Request flow
      </button>
      <dialog ref={dialog} aria-labelledby="flow-heading"
        className="m-auto max-h-[94dvh] w-[min(96vw,600px)] rounded-2xl bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/25"
        onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
        <header className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold" id="flow-heading">Public demo</h2>
          <button type="button" className="ml-auto text-sm hover:underline motion-reduce:hidden" onClick={() => setRun(run + 1)}>↻ Replay</button>
          <button type="button" className="pill-button" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <p className="mt-2 mb-3 text-sm text-gray-600">Each key takes one path. The leader and either follower can commit a write. All six servers run on one Oracle VM.</p>
        {run > 0 && <a href="/raft-flow.svg" target="_blank" rel="noopener">
          <img key={run} className="mx-auto w-full max-h-[72dvh] object-contain" width={560} height={672}
            src={`/raft-flow.svg?replay=${run}`}
            alt="Caddy sends HTTPS requests to your temporary cluster. The Go controller routes key 102 to Shard 1 or 101 to Shard 2. Two replicas confirm the write before the browser gets a reply." />
        </a>}
      </dialog>
    </>
  );
}
