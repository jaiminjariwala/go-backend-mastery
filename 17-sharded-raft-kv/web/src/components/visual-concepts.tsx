"use client";

import { useEffect, useState } from "react";
import { shardOwner } from "@/lib/shard-owner";
import { HashLesson, ShardFork, VotingExample } from "./routing-lessons";
import { Chevron } from "./chevron";
import { LedgerPaper } from "./ledger-paper";
import { PlaybackIcon } from "./playback-icon";
import { ReplicaArtwork } from "./replica-artwork";
import "./visual-concepts.css";

const topics = [
  ["rows", "Rows"],
  ["replication", "Replication"],
  ["sharding", "Sharding"],
  ["hashing", "How hashing works"],
  ["agreement", "Agreement"],
  ["votes", "Why two votes?"],
  ["elections", "Elections"],
  ["split", "Network split"],
  ["reads", "Reads & retries"],
  ["snapshots", "Snapshots"],
  ["grpc", "gRPC"],
  ["kubernetes", "Kubernetes"],
] as const;
const names = ["Maya", "Noah", "Ava", "Leo", "Ivy"];
const colors = ["#9a83e7", "#5078ed", "#9a83e7", "#56b77a", "#1caaa8"];
type Row = { id: string; name: string; color: string };
const original: Row[] = names.map((name, i) => ({
  id: String(101 + i),
  name,
  color: colors[i],
}));
const updated = original.map((row, i) =>
  i === 0 ? { ...row, name: "Maya Chen" } : row,
);
const button = "pill-button primary";

// These scenes are illustrations, not fabricated observations of live servers.
// Each action changes only its scene; no database request is sent.
export function VisualConcepts({ lastKey }: { lastKey?: string }) {
  const [topicIndex, setTopicIndex] = useState(0);
  const [topic, title] = topics[topicIndex];
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState("101");
  const changeTopic = (index: number) => {
    setTopicIndex(index);
    setStep(0);
  };
  const next = (maximum: number) => (
    <>
      <span>Step {step + 1} of {maximum + 1}</span>
      <button className={button} onClick={() => setStep(n => (n + 1) % (maximum + 1))}>
        {step === maximum ? "Replay" : "Next step →"}
      </button>
    </>
  );
  let diagram: React.ReactNode;
  let caption = "";
  let detail: React.ReactNode = null;
  let methods: React.ReactNode = null;
  let controls: React.ReactNode = null;

  const routing = topic === "hashing" || topic === "votes";
  if (routing) {
    diagram = topic === "hashing"
      ? <HashLesson title={title} initialKey={lastKey || "Maya"} />
      : <VotingExample title={title} />;
  } else if (topic === "rows") {
    diagram = (
      <div className="mx-auto max-w-lg">
        <h3 className="mb-3">Users</h3>
        <Table rows={original} highlight="101" />
        <div className="mt-5 flex justify-center gap-3">
          <Tag>Key: 101</Tag>
          <Tag>Value: Maya</Tag>
        </div>
      </div>
    );
    caption = "A key is a name tag. A value is what we save.";
  } else if (topic === "replication") {
    diagram = (
      <Columns>
        {[0, 1, 2].map((id) => (
          <Server
            key={id}
            id={id}
            rows={step ? updated : original}
            highlight={step ? "101" : undefined}
          />
        ))}
      </Columns>
    );
    caption = "Three copies. Same rows.";
    detail =
      "These three servers form one group: a team storing copies of the same data.";
    controls = (
      <button className={button} onClick={() => setStep((n) => (n ? 0 : 1))}>
        {step ? "Restore Maya" : "Change Maya to Maya Chen"}
      </button>
    );
  } else if (topic === "agreement") {
    diagram = (
      <>
        <div className="mb-7 flex flex-wrap items-center justify-center gap-4">
          <Tag>Save 101 Maya Chen</Tag>
          <span className="text-3xl text-brand">→</span>
          <Tag>
            {step === 0
              ? "Waiting"
              : step === 1
                ? "1 of 3 recorded"
                : "2 of 3 recorded"}
          </Tag>
        </div>
        <Columns>
          {[0, 1, 2].map((id) => (
            <Server
              key={id}
              id={id}
              role={id === 0 ? "Leader" : "Follower"}
              rows={step >= 2 && (id < 2 || step === 3) ? updated : original}
              highlight={step >= 2 ? "101" : undefined}
              note={
                (step >= 1 && id === 0) || (step >= 2 && id === 1) || step === 3
                  ? "✓ Instruction recorded on disk"
                  : "Waiting for instruction"
              }
            />
          ))}
        </Columns>
      </>
    );
    caption =
      step < 2
        ? "The leader records it. A follower records a copy."
        : "Saved means two of three agreed.";
    detail =
      step === 3
        ? "The third copy has caught up too."
        : "The leader replies after agreement and after applying the change to its rows.";
    controls = next(3);
  } else if (topic === "elections" || topic === "split") {
    const split = topic === "split";
    const separated = split && step > 0 && step < 3;
    diagram = (
      <div className="relative mx-auto max-w-[816px]">
        {separated && (
          <>
            <svg
              role="img"
              aria-label="Network split separates Server 1 from Servers 2 and 3"
              viewBox="0 0 8 520"
              preserveAspectRatio="none"
              className="pointer-events-none absolute -top-2 left-1/3 hidden h-[calc(100%+8px)] w-2 -translate-x-2 text-red-500 md:block"
            >
              <path
                d="M4 4V516"
                fill="none"
                stroke="currentColor"
                strokeWidth="6"
                strokeDasharray="24 16"
                strokeLinecap="round"
              />
            </svg>
            <div className="pointer-events-none absolute left-[calc(66.6667%+4px)] top-4 hidden -translate-x-1/2 text-center text-xs font-medium leading-tight text-brand md:block">
              <span>
                Still
                <br />
                together
              </span>
              <svg
                viewBox="0 0 176 18"
                className="mt-1 h-4 w-28 lg:w-36"
                aria-hidden="true"
              >
                <path d="M7 9H169" stroke="currentColor" strokeWidth="4" />
                <circle cx="7" cy="9" r="5" fill="currentColor" />
                <circle cx="169" cy="9" r="5" fill="currentColor" />
              </svg>
            </div>
            <p className="mb-4 text-center text-sm font-medium text-brand md:hidden">
              Server 1 is alone. Servers 2 and 3 are still together.
            </p>
          </>
        )}
        <Columns>
          {[0, 1, 2].map((id) => (
            <div key={id}>
              <Server
                id={id}
                offline={!split && step > 0 && step < 3 && id === 0}
                rows={
                  step === 3 || (step === 2 && id !== 0) ? updated : original
                }
                role={
                  step === 0
                    ? id === 0
                      ? "Leader"
                      : "Follower"
                    : id === 0
                      ? step === 3
                        ? "Follower · caught up"
                        : split
                          ? "Alone · old leader"
                          : "Stopped"
                      : id === 1
                        ? "New leader"
                        : "Follower"
                }
              />
            </div>
          ))}
        </Columns>
      </div>
    );
    caption =
      step === 3
        ? "Three connected copies. Same saved rows."
        : step === 0
          ? "Three servers. One leader."
          : split
            ? "Running does not mean connected."
            : "Leader stopped. The others pick a new one.";
    detail =
      split && step === 2
        ? "The connected pair saved the new value. The isolated copy still has Maya."
        : "Two connected servers can save a change. One server alone cannot.";
    controls = (
      <>
        <button
          className={button}
          onClick={() => setStep((n) => (n === 0 ? 1 : n === 3 ? 0 : 3))}
        >
          {step === 3
            ? "Reset example"
            : step
              ? split
                ? "Heal network"
                : "Restart server"
              : split
                ? "Isolate leader"
                : "Stop leader"}
        </button>
        {step > 0 && step < 3 && (
          <button className={button} onClick={() => setStep(2)}>
            Save Maya Chen on the pair
          </button>
        )}
      </>
    );
  } else if (topic === "snapshots") {
    const compacted = step === 1;
    caption = "A snapshot saves rows and completed request IDs. Select a log entry to see the table at that step.";
    controls = (
      <button className={button} onClick={() => setStep(compacted ? 0 : 1)}>
        {compacted ? "Show full log" : "Take snapshot through 12"}
      </button>
    );
    diagram = <SnapshotExample key={step} compacted={compacted} />;
    detail = compacted
      ? <>Load the <strong>snapshot</strong> and replay <strong>2 entries</strong> to recover the same five rows.</>
      : <>Starting from an empty table, the server replays <strong>14 entries</strong> to rebuild five rows.</>;
  } else if (topic === "sharding") {
    const owner = shardOwner(selected, 2);
    caption = "Select a row to find its shard. All three servers in that shard store a copy.";
    diagram = (
      <div className="shard-example">
        <div>
          <h3>All rows</h3>
          <Table rows={original} highlight={selected} onSelect={setSelected} />
        </div>
        <ShardFork route={owner} label={`Hash ID ${selected}`}>
          {group => (
            <div className="shard-copies">
              <div>
                <h3>Shard {group + 1}</h3>
                <div className="shard-racks" aria-hidden="true">
                  {[0, 1, 2].map(id => <ReplicaArtwork key={id} compact />)}
                </div>
              </div>
              <Table rows={original.filter(row => shardOwner(row.id, 2) === group)}
                highlight={selected} label={`Shard ${group + 1} rows`} />
            </div>
          )}
        </ShardFork>
      </div>
    );
    detail = <>The FNV-1a hash of ID {selected} leaves a remainder of <strong>{owner}</strong> when divided by 2.
      {" "}The row goes to <strong>Shard {owner + 1}</strong>.</>;
  } else if (topic === "reads") {
    caption = [
      "Server 3 still has an old value for row 101.",
      "The leader checks with a majority before returning the latest value.",
      "The server saved the change, but the reply never reached the browser.",
      "The browser retries with the same request ID. The server returns the saved result.",
    ][step];
    controls = next(3);
    diagram = step === 0 ? (
      <Columns>
        {[0, 1, 2].map(id => (
          <Server key={id} id={id} rows={id === 2 ? original : updated} highlight="101"
            staleKey={id === 2 ? "101" : undefined} role={id === 0 ? "Leader" : "Follower"}
            note={id === 2 ? "Out of date" : "Up to date"} />
        ))}
      </Columns>
    ) : (
      <div className="concept-pair">
        <figure>
          <img className="concept-device" src="/client-computer.png" alt="" />
          <figcaption>Browser</figcaption>
          <p>{step === 1 ? "Read row 101" : "Save Maya Chen to row 101"}</p>
          <p className="concept-result" data-warning={step === 2}>
            {step === 1 ? "Received Maya Chen" : step === 2 ? "No reply" : "Received saved result"}
          </p>
        </figure>
        <Arrow label={step === 1 ? "Read" : step === 2 ? "Request 42" : "Retry 42"} />
        <figure>
          <Table rows={updated} highlight="101" />
          <figcaption>Leader</figcaption>
          <p>{step === 1 ? "Read verified" : "Request 42 already saved"}</p>
        </figure>
      </div>
    );
    detail = [
      "Reading directly from a lagging follower could return Maya instead of Maya Chen.",
      "A verified read returns Maya Chen, even while Server 3 is catching up.",
      "Row 101 identifies the student. Request 42 identifies this particular save.",
      "Reusing request 42 prevents a second write. A new request ID starts a new operation.",
    ][step];
  } else if (topic === "grpc") {
    caption = "gRPC carries messages between processes. Raft decides when a write is committed.";
    diagram = (
      <div className="grpc-route">
        <figure>
          <img className="concept-device" src="/client-computer.png" alt="" />
          <figcaption>Browser</figcaption>
          <p>Send a write</p>
        </figure>
        <Arrow label="HTTP" />
        <figure>
          <img className="concept-device" src="/route-controller.webp" alt="" />
          <figcaption>Go controller</figcaption>
          <p>Find the shard</p>
        </figure>
        <Arrow label="gRPC" method="Execute" />
        <figure>
          <div className="concept-device"><ReplicaArtwork /></div>
          <figcaption>Leader</figcaption>
          <p>Record the write</p>
        </figure>
        <Arrow label="gRPC" method="Deliver" />
        <figure>
          <div className="concept-device"><ReplicaArtwork /></div>
          <figcaption>Follower</figcaption>
          <p>Store a copy</p>
        </figure>
      </div>
    );
    methods = (
      <dl className="grpc-methods">
        <div>
          <dt>Execute</dt>
          <dd>The controller asks the shard’s leader to save, read or delete a row.</dd>
        </div>
        <div>
          <dt>Deliver</dt>
          <dd>Raft servers exchange votes, log entries and snapshots. A receipt confirms delivery only.</dd>
        </div>
      </dl>
    );
  } else if (topic === "kubernetes") {
    caption = [
      "Each Pod runs one server and keeps its data on a persistent volume.",
      "The first Pod stops. Its persistent volume keeps the rows on disk.",
      "A replacement Pod uses the same name and reconnects to the same volume.",
    ][step];
    controls = next(2);
    diagram = (
      <>
        <Columns>
          {[0, 1, 2].map(id => {
            const stopped = id === 0 && step === 1;
            const replaced = id === 0 && step === 2;
            return (
              <div key={id} className="concept-pod">
                <div className="concept-device" data-offline={stopped}><ReplicaArtwork /></div>
                <div>
                  <h3>Pod shard-1-{id}</h3>
                  <p data-warning={stopped} className={replaced ? "text-brand" : ""}>
                    {stopped ? "Stopped" : replaced ? "Replacement running" : "Running"}
                  </p>
                </div>
                <div className="pod-volume" data-active={id === 0 && step > 0}>PVC data-shard-1-{id}</div>
              </div>
            );
          })}
        </Columns>
        <div className="pod-rows">
          <h3>Rows on disk</h3>
          <Table rows={original} />
        </div>
      </>
    );
    detail = "Kubernetes replaces the Pod. Raft still elects the leader and checks for a majority.";
  }
  return (
    <section className="mt-7" aria-label="Visual database concepts">
      <nav
        className="mx-auto mb-6 flex max-w-[850px] flex-wrap justify-center gap-2"
        aria-label="Concepts"
      >
        <div className="grid w-full max-w-sm grid-cols-[38px_minmax(0,1fr)_38px] gap-2 sm:hidden">
          <button type="button" aria-label="Previous concept" disabled={topicIndex === 0}
            className="grid place-items-center rounded-full border border-gray-200 disabled:opacity-40"
            onClick={() => changeTopic(topicIndex - 1)}>
            <span className="rotate-90"><Chevron /></span>
          </button>
          <label className="relative">
            <select aria-label="Choose a concept" value={topicIndex}
              onChange={e => changeTopic(Number(e.target.value))}
              className="h-[38px] w-full appearance-none rounded-full bg-brand pr-8 pl-4 text-sm text-white">
              {topics.map(([id, name], i) => <option key={id} value={i}>{i + 1}. {name}</option>)}
            </select>
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-white"><Chevron /></span>
          </label>
          <button type="button" aria-label="Next concept" disabled={topicIndex === topics.length - 1}
            className="grid place-items-center rounded-full border border-gray-200 disabled:opacity-40"
            onClick={() => changeTopic(topicIndex + 1)}>
            <span className="-rotate-90"><Chevron /></span>
          </button>
        </div>
        {topics.map(([id, name], i) => (
          <button
            key={id}
            onClick={() => changeTopic(i)}
            aria-current={topicIndex === i ? "page" : undefined}
            className={`hidden rounded-full border px-4 py-2 text-sm sm:inline-block ${topicIndex === i ? "border-brand bg-brand text-white" : "border-gray-200 bg-white text-gray-500"}`}
          >
            {i + 1}. {name}
          </button>
        ))}
      </nav>
      <div key={topic} className="concept-scene route-lessons">
        {routing ? diagram : (
          <>
            <header className="lesson-header">
              <div>
                <h2>{title}</h2>
                <p role="status">{caption}</p>
              </div>
              {controls && <div className="lesson-controls flex-wrap">{controls}</div>}
            </header>
            <div className="concept-visual">{diagram}</div>
            {detail && <p className="lesson-outcome" role="status">{detail}</p>}
            {methods}
          </>
        )}
      </div>
    </section>
  );
}

function Columns({ children }: { children: React.ReactNode }) {
  return <div className="concept-columns">{children}</div>;
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-lg bg-blue-50 px-3 py-1.5 text-sm text-brand">{children}</span>;
}

function Arrow({ label, method }: { label: string; method?: string }) {
  return (
    <div className="concept-arrow">
      <span>{label}</span>
      <i aria-hidden="true" />
      {method && <span className="rpc-method">{method}</span>}
    </div>
  );
}

function Server({
  id,
  rows,
  role,
  offline,
  highlight,
  staleKey,
  note,
}: {
  id: number;
  rows: Row[];
  role?: string;
  offline?: boolean;
  highlight?: string;
  staleKey?: string;
  note?: string;
}) {
  return (
    <div className="concept-replica">
      <div>
        <div className="concept-device" data-offline={offline}><ReplicaArtwork /></div>
        <h3>Server {id + 1}</h3>
        {role && <p className={role.toLowerCase().includes("leader") ? "text-brand" : ""}>{role}</p>}
      </div>
      <div data-offline={offline}>
        <Table rows={rows} highlight={highlight} staleKey={staleKey} label={`Server ${id + 1} rows`} />
      </div>
      {note && <p className="replica-note" data-warning={!!staleKey}>{note}</p>}
    </div>
  );
}

function Table({
  rows,
  highlight,
  staleKey,
  onSelect,
  label = "Users",
}: {
  rows: Row[];
  highlight?: string;
  staleKey?: string;
  onSelect?: (id: string) => void;
  label?: string;
}) {
  return (
    <div className="concept-table">
      <table aria-label={label}>
        <thead>
          <tr><th scope="col">ID</th><th scope="col">Student</th></tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id} data-highlight={highlight === row.id} data-stale={staleKey === row.id}>
              <td>
                {onSelect ? (
                  <button type="button" onClick={() => onSelect(row.id)} aria-pressed={highlight === row.id}>
                    {row.id}
                  </button>
                ) : row.id}
              </td>
              <td>
                <i style={{ background: row.color }} aria-hidden="true" />
                {row.name}
                {staleKey === row.id && <span>Stale</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Each line is one write. A null value deletes the row for that ID.
const writes: [id: number, name: string | null][] = [
  [101, "Maya"], [102, "Noah"], [103, "Ava"], [104, "Mina"],
  [105, "Sam"], [104, null], [105, null], [104, "Leo"],
  [106, "Zoe"], [106, null], [107, "Finn"], [107, null],
  [105, "Ivy"], [101, "Maya Chen"],
];
const cutoff = 12;

function applyWrites(rows: Row[], from: number, through: number) {
  const students = new Map(rows.map(row => [row.id, row]));
  for (const [key, name] of writes.slice(from, through)) {
    const id = String(key);
    if (name === null) students.delete(id);
    else students.set(id, { id, name, color: colors[(key - 101) % colors.length] });
  }
  return Array.from(students.values());
}

// For the restore path, start at the checkpoint and apply only later writes.
const savedRows = applyWrites([], 0, cutoff);

function SnapshotExample({ compacted }: { compacted: boolean }) {
  const [index, setIndex] = useState(writes.length);
  const [playing, setPlaying] = useState(false);
  const atSnapshot = compacted && index === cutoff;
  const rightStart = compacted ? cutoff + 1 : 8;
  const onRight = index >= rightStart;
  const atEnd = index === writes.length;
  const action = playing ? "Pause" : atEnd ? "Replay" : "Play";
  const rows = compacted ? applyWrites(savedRows, cutoff, index) : applyWrites([], 0, index);
  const [id, value] = writes[index - 1];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 1 === writes.length) setPlaying(false);
    }, 950);
    return () => window.clearTimeout(timer);
  }, [index, playing]);

  function inspect(entry: number) {
    setPlaying(false);
    setIndex(entry);
  }

  function page(first: number, last: number) {
    return (
      <div className="ledger-page">
        <div className="ledger-line ledger-heading" aria-hidden="true">
          <span>No.</span><span>ID</span><span>Student</span>
        </div>
        {writes.slice(first - 1, last).map(([key, name], i) => {
          const n = first + i;
          return (
            <button type="button" key={n} className="ledger-line" aria-pressed={index === n}
              aria-label={`Entry ${n}, ${name === null ? "delete" : "save " + name}, ID ${key}`}
              onClick={() => inspect(n)}>
              <span>{String(n).padStart(2, "0")}</span>
              <span>{key}</span>
              <span>{name ?? <em>Deleted</em>}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="concept-pair snapshot-example">
      <figure>
        <div className="ledger" role="group" aria-label="Inspect log entries">
          {compacted ? (
            <button type="button" className="ledger-page ledger-snapshot" aria-pressed={atSnapshot}
              aria-label="Inspect snapshot through entry 12" onClick={() => inspect(cutoff)}>
              <strong>
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <circle cx="10" cy="10" r="8" />
                  <path d="m6.5 10 2.3 2.3 4.7-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Snapshot
              </strong>
              <span className="ledger-through">Through entry {cutoff}</span>
              <span className="ledger-line ledger-heading">
                <span>ID</span><span>Student</span>
              </span>
              {savedRows.map(row => (
                <span className="ledger-line" key={row.id}><span>{row.id}</span><span>{row.name}</span></span>
              ))}
            </button>
          ) : page(1, rightStart - 1)}
          {page(rightStart, writes.length)}
          <LedgerPaper right={onRight} row={atSnapshot ? null : index - (onRight ? rightStart : 1)} />
        </div>
        <figcaption>{compacted ? "Snapshot + 2 entries" : "14 log entries"}</figcaption>
      </figure>
      <div className="concept-arrow">
        <button type="button" className="ledger-replay" onClick={() => {
          if (atEnd) setIndex(compacted ? cutoff : 1);
          setPlaying(!playing);
        }}>
          <PlaybackIcon action={action} />
          {action === "Play" ? "Resume" : action}
        </button>
        <i aria-hidden="true" />
      </div>
      <figure>
        <div className="ledger-result">
          <Table rows={rows} highlight={atSnapshot ? undefined : String(id)} />
        </div>
        <figcaption role="status">
          {atSnapshot ? "Saved rows" : atEnd ? "Current rows" : `After entry ${index}`}
          {!atSnapshot && <span className="sr-only">{value === null ? `Deleted ID ${id}` : `Saved ${value} at ID ${id}`}.</span>}
        </figcaption>
      </figure>
    </div>
  );
}
