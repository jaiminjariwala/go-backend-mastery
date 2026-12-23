import { ShortArrow } from "@/components/short-arrow";
import { createRoot } from "react-dom/client";
import { VisualConcepts } from "@/components/visual-concepts";

createRoot(document.getElementById("root")!).render(
  <main className="mx-auto max-w-320 px-5 pb-10 pt-6 font-sans sm:px-8 sm:pt-8">
    <header className="console-header">
      <h1>Sharded Distributed Database with Raft Consensus</h1>
      <a className="pill-button cluster-link" href="https://raft.193-122-230-228.sslip.io/">
        <span>Open live cluster</span>
        <ShortArrow />
      </a>
    </header>
    <VisualConcepts />
  </main>,
);
