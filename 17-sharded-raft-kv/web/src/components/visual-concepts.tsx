"use client";

import { useCallback, useEffect, useState } from "react";
import { BenchmarkLesson, performanceTopics } from "./benchmark-lessons";
import { architectureURL } from "@/lib/concepts";
import { shardOwner } from "@/lib/shard-owner";
import { HashLesson, VotingExample } from "./routing-lessons";
import { RequestFlow } from "./request-flow";
import { ShortArrow } from "./short-arrow";
import { Chevron } from "./chevron";
import { LessonHeader, type LessonMessage } from "./lesson-header";
import { PlaybackIcon } from "./playback-icon";
import { ReplicaArtwork } from "./replica-artwork";
import "./visual-concepts.css";

const topicGroups = [
  {
    title: "How data is stored",
    lessons: [
      ["rows", "Rows"],
      ["replication", "Replication"],
      ["sharding", "Sharding"],
      ["hashing", "How hashing works"],
    ],
  },
  {
    title: "How servers agree",
    lessons: [
      ["agreement", "Agreement"],
      ["votes", "Why two votes?"],
      ["elections", "Elections"],
      ["split", "Network split"],
      ["reads", "Reads & retries"],
      ["snapshots", "Snapshots"],
    ],
  },
  {
    title: "How the cluster runs",
    lessons: [
      ["grpc", "gRPC"],
      ["kubernetes", "Kubernetes"],
      ["request-flow", "Request flow"],
    ],
  },
  { title: "What benchmarks mean", lessons: performanceTopics },
] as const;
const topics = topicGroups.flatMap(({ lessons }) => [...lessons]);
const architectureLabel = "System architecture";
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
  const [topicIndex, setTopicIndex] = useState(() =>
    process.env.NEXT_PUBLIC_LESSON_ASSETS && typeof window !== "undefined"
      ? Math.max(0, topics.findIndex(([id]) => "#" + id === window.location.hash))
      : 0,
  );
  const [topic, title] = topics[topicIndex];
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState("101");
  const changeTopic = (index: number) => {
    if (index === topics.length) {
      window.location.assign(architectureURL);
      return;
    }
    if (process.env.NEXT_PUBLIC_LESSON_ASSETS) {
      history.replaceState(null, "", "#" + topics[index][0]);
    }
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
  let messages: LessonMessage[] = [];
  let controls: React.ReactNode = null;

  const routing = topic === "hashing" || topic === "votes";
  const performance = performanceTopics.find(([id]) => id === topic);
  if (performance) {
    diagram = <BenchmarkLesson topic={performance[0]} />;
  } else if (topic === "request-flow") {
    diagram = <RequestFlow />;
  } else if (routing) {
    diagram = topic === "hashing"
      ? <HashLesson title={title} initialKey={lastKey || "Maya"} />
      : <VotingExample title={title} />;
  } else if (topic === "rows") {
    diagram = (
      <div className="mx-auto max-w-lg">
        <h3 className="mb-3">Users</h3>
        <Table rows={original} />
      </div>
    );
    messages = [{
      caption: <>In row 101, the key is <strong>101</strong> and the value is <strong>“Maya”</strong>.</>,
      explanation: "The ID tells the database which row to find. The student’s name is the value stored there.",
    }];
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
    messages = [
      {
        caption: "Three copies. Same rows.",
        explanation: "These servers form one group. Each server stores a copy of all five rows.",
      },
      {
        caption: <>All three servers now show <strong>“Maya Chen”</strong> in row 101.</>,
        explanation: "You changed one name. Replication copied the update to the other servers.",
      },
    ];
    controls = (
      <button className={button} onClick={() => setStep((n) => (n ? 0 : 1))}>
        {step ? "Restore Maya" : "Change Maya to Maya Chen"}
      </button>
    );
  } else if (topic === "agreement") {
    diagram = <AgreementLesson title={title} />;
  } else if (topic === "elections" || topic === "split") {
    const split = topic === "split";
    // Keep both recovery paths in the header so choosing to save never moves the diagram.
    const stage = { start: 0, apart: 1, saved: 2, unchanged: 3, caughtUp: 4 };
    const apart = step === stage.apart || step === stage.saved;
    const rejoined = step === stage.unchanged || step === stage.caughtUp;
    const savedOnPair = step === stage.saved || step === stage.caughtUp;
    const roles = [
      rejoined ? "Follower" : apart ? (split ? "Isolated leader" : "Stopped") : "Leader",
      apart ? "New leader" : rejoined ? "Leader" : "Follower",
      "Follower",
    ];
    diagram = (
      <div className="relative mx-auto max-w-[816px]">
        {split && apart && (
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
          </>
        )}
        <Columns>
          {roles.map((role, id) => {
            const hasUpdate = savedOnPair && (id !== 0 || rejoined);
            return (
              <Server
                key={id}
                id={id}
                role={role}
                offline={!split && apart && id === 0}
                rows={hasUpdate ? updated : original}
                highlight={hasUpdate ? "101" : undefined}
                staleKey={savedOnPair && !hasUpdate ? "101" : undefined}
              />
            );
          })}
        </Columns>
      </div>
    );
    const returnCaption = split
      ? "The network reconnects. Server 1 rejoins as a follower."
      : "Server 1 restarts as a follower. Server 2 stays leader.";
    messages = [
      {
        caption: <>Server 1 leads the group. All three copies show <strong>“Maya”</strong> in row 101.</>,
        explanation: "Two connected servers can elect a leader and save an update.",
      },
      {
        caption: split
          ? <>Server 1 is isolated. <strong>Server 2</strong> now leads the connected pair.</>
          : <>Server 1 stopped. <strong>Server 2</strong> won the election.</>,
        explanation: "Choosing a new leader leaves row 101 unchanged. All three copies still say “Maya”.",
      },
      {
        caption: <>Servers 2 and 3 saved <strong>“Maya Chen”</strong> in row 101.</>,
        explanation: split
          ? "Server 1 still has “Maya”. Heal the network to let it catch up."
          : "Server 1 last stored “Maya”. Restart it to pick up the saved update.",
      },
      {
        caption: returnCaption,
        explanation: "You didn’t save a new name, so all three copies still show “Maya”.",
      },
      {
        caption: returnCaption,
        explanation: "Server 1 caught up with the pair. All three copies now show “Maya Chen”.",
      },
    ];
    controls = (
      <>
        <button className="pill-button pair-save" disabled={step !== stage.apart}
          aria-label="Save Maya Chen on the pair" onClick={() => setStep(stage.saved)}>
          Save Maya Chen<span> on the pair</span>
        </button>
        {apart ? (
          <button className={button} onClick={() => setStep(savedOnPair ? stage.caughtUp : stage.unchanged)}>
            {split ? "Heal network" : "Restart server"}
          </button>
        ) : rejoined ? (
          <button className={button} onClick={() => setStep(stage.start)}>Reset example</button>
        ) : (
          <button className={button} onClick={() => setStep(stage.apart)}>
            {split ? "Isolate leader" : "Stop leader"}
          </button>
        )}
      </>
    );
  } else if (topic === "snapshots") {
    const compacted = step === 1;
    messages = [
      {
        caption: <>The server replays <strong>14 log entries</strong> to rebuild five rows.</>,
        explanation: "Select an entry to see the table at that step.",
      },
      {
        caption: <>The server loads the snapshot and replays just <strong>2 entries</strong>.</>,
        explanation: "The snapshot saves the rows and completed request IDs through entry 12.",
      },
    ];
    controls = (
      <button className={button} onClick={() => setStep(compacted ? 0 : 1)}>
        {compacted ? "Show full log" : "Take snapshot through 12"}
      </button>
    );
    diagram = <SnapshotExample key={step} compacted={compacted} />;
  } else if (topic === "sharding") {
    const owner = shardOwner(selected, 2);
    messages = [{
      caption: <>The hash of ID {selected} puts this row on <strong>Shard {owner + 1}</strong>.</>,
      explanation: "Select a row to find its shard. Each shard keeps three copies of its rows.",
    }];
    diagram = (
      <div className="shard-example">
        <div className="shard-source">
          <h3>All rows</h3>
          <Table rows={original} highlight={selected} onSelect={setSelected} label="All rows" />
        </div>
        <span aria-hidden="true" className="shard-equals">=</span>
        {[0, 1].map(group => (
          <div key={group} className="shard-copies">
            <div className="shard-racks" aria-hidden="true">
              {[0, 1, 2].map(id => <ReplicaArtwork key={id} compact />)}
            </div>
            <h3>Shard {group + 1}</h3>
            <Table rows={original.filter(row => shardOwner(row.id, 2) === group)}
              highlight={selected} label={`Shard ${group + 1} rows`} />
          </div>
        ))}
      </div>
    );
  } else if (topic === "reads") {
    messages = [
      {
        caption: <>Server 3 still shows <strong>“Maya”</strong> in row 101.</>,
        explanation: "Reading directly from this follower would miss the update to “Maya Chen”.",
      },
      {
        caption: <>The leader checks with a majority and returns <strong>“Maya Chen”</strong>.</>,
        explanation: "A verified read returns the latest value even while Server 3 is catching up.",
      },
      {
        caption: <>The server saved the name, but the browser received <strong>no reply</strong>.</>,
        explanation: "Row 101 identifies the student. Request 42 identifies this particular save.",
      },
      {
        caption: <>The browser retries <strong>request 42</strong>. The server returns the saved result.</>,
        explanation: "Reusing the same request ID prevents a second write. A new ID starts a new operation.",
      },
    ];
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
          <img className="concept-device" src={`${process.env.NEXT_PUBLIC_LESSON_ASSETS || ""}/client-computer.webp`} alt="" />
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
  } else if (topic === "grpc") {
    messages = [{
      caption: <><strong>gRPC Remote Procedure Calls</strong> let a program call a function on another server.</>,
      explanation: "Our Go services use gRPC to share a message format and reuse connections.",
    }];
    controls = (
      <button type="button" className="pill-button" aria-expanded={step === 1}
        aria-controls="grpc-methods" onClick={() => setStep(step ? 0 : 1)}>
        {step ? "Hide" : "Show"} call details <Chevron />
      </button>
    );
    diagram = (
      <div className="grpc-route">
        <figure>
          <img className="concept-device" src={`${process.env.NEXT_PUBLIC_LESSON_ASSETS || ""}/client-computer.webp`} alt="" />
          <figcaption>Browser</figcaption>
          <p>Save row 101</p>
        </figure>
        <Arrow label="HTTP" />
        <figure>
          <img className="concept-device" src={`${process.env.NEXT_PUBLIC_LESSON_ASSETS || ""}/route-controller.webp`} alt="" />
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
        <dl id="grpc-methods" hidden={!step}>
          <div><dt>Execute</dt><dd>The controller asks the leader to read, save or delete a row.</dd></div>
          <div><dt>Deliver</dt><dd>Servers exchange votes, log entries and snapshots. A receipt confirms delivery. Raft decides when a write is final.</dd></div>
        </dl>
      </div>
    );
  } else if (topic === "kubernetes") {
    messages = [
      {
        caption: <>Each Pod runs one server and stores its data on a <strong>persistent volume</strong>.</>,
        explanation: "The volume holds the server’s rows on disk, so they survive a Pod replacement.",
      },
      {
        caption: <>The first Pod stops. Its <strong>volume</strong> keeps the rows on disk.</>,
        explanation: "Kubernetes can replace the Pod while the other two servers keep running.",
      },
      {
        caption: <>The replacement Pod reconnects to the <strong>same volume</strong>.</>,
        explanation: "Kubernetes restores the Pod’s name and storage. Raft still elects the leader and checks for a majority.",
      },
    ];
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
  }
  return (
    <section className="concept-layout mt-7" aria-label="Visual database concepts">
      <nav
        className="concept-nav"
        aria-label="Concepts"
      >
        <div className="concept-mobile mx-auto grid w-full max-w-sm grid-cols-[38px_minmax(0,1fr)_38px] gap-2">
          <button type="button" aria-label="Previous concept" disabled={topicIndex === 0}
            className="grid place-items-center rounded-full border border-gray-200 disabled:opacity-40"
            onClick={() => changeTopic(topicIndex - 1)}>
            <span className="rotate-90"><Chevron /></span>
          </button>
          <label className="relative">
            <select aria-label="Choose a concept" value={topicIndex}
              onChange={e => changeTopic(Number(e.target.value))}
              className="h-[38px] w-full appearance-none rounded-full bg-brand pr-8 pl-4 text-sm text-white">
              {topicGroups.map(group => (
                <optgroup key={group.title} label={group.title}>
                  {group.lessons.map(lesson => (
                    <option key={lesson[0]} value={topics.indexOf(lesson)}>{lesson[1]}</option>
                  ))}
                </optgroup>
              ))}
              <option value={topics.length}>{architectureLabel}</option>
            </select>
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-white"><Chevron /></span>
          </label>
          <button type="button" aria-label={topicIndex === topics.length - 1 ? architectureLabel : "Next concept"}
            className="grid place-items-center rounded-full border border-gray-200"
            onClick={() => changeTopic(topicIndex + 1)}>
            <span className="-rotate-90"><Chevron /></span>
          </button>
        </div>
        <div className="concept-list">
          {topicGroups.map(group => (
            <section key={group.title}>
              <h2>{group.title}</h2>
              {group.lessons.map(lesson => (
                <button key={lesson[0]} type="button" onClick={() => changeTopic(topics.indexOf(lesson))}
                  aria-current={topic === lesson[0] ? "page" : undefined}>
                  {lesson[1]}
                </button>
              ))}
            </section>
          ))}
          <a href={architectureURL}>{architectureLabel} <ShortArrow /></a>
        </div>
      </nav>
      <div key={topic} className="concept-scene route-lessons">
        {performance || routing || topic === "agreement" || topic === "request-flow" ? diagram : (
          <>
            <LessonHeader title={title} messages={messages} current={topic === "grpc" ? 0 : step}>
              {controls}
            </LessonHeader>
            <div className="concept-visual">{diagram}</div>
          </>
        )}
      </div>
    </section>
  );
}

// "in" records a new log entry. "out" applies a committed entry to its table.
type AgreementFrame = { recorded: number; applied: number; signal?: "in" | "out" };
const agreementSteps: (LessonMessage & { frames: AgreementFrame[]; inFlight?: LessonMessage })[] = [
  {
    caption: <>You ask the leader to change row 101 from “Maya” to <strong>“Maya Chen”</strong>.</>,
    explanation: "Two servers must record the instruction before the leader can commit it.",
    frames: [{ recorded: 0, applied: 0 }],
  },
  {
    caption: <>The leader logs <strong>“Maya Chen”</strong>. All three tables still show “Maya”.</>,
    explanation: "Recording saves the instruction on disk. Applying it changes the table.",
    frames: [
      { recorded: 1, applied: 0, signal: "in" },
      { recorded: 1, applied: 0 },
    ],
  },
  {
    caption: <>Server 2 confirms its copy. The leader <strong>commits</strong> and updates its table.</>,
    explanation: "The leader can reply now. Server 2 is still waiting for the commit notice.",
    inFlight: {
      caption: "Server 2 records a second copy of the update.",
      explanation: "Once the leader confirms a majority, it can commit and apply the update.",
    },
    frames: [
      { recorded: 2, applied: 0, signal: "in" },
      { recorded: 2, applied: 0, signal: "out" },
      { recorded: 2, applied: 1 },
    ],
  },
  {
    caption: <>Both followers apply the update. All three tables now show <strong>“Maya Chen”</strong>.</>,
    explanation: "Servers 1 and 2 formed a majority. Server 3 caught up later.",
    inFlight: {
      caption: "The followers are catching up with the leader.",
      explanation: "Each follower needs the log entry and the commit notice to update row 101.",
    },
    // The third copy is late. It doesn't trigger a second commit.
    frames: [
      { recorded: 2, applied: 1, signal: "out" },
      { recorded: 3, applied: 2, signal: "in" },
      { recorded: 3, applied: 2, signal: "out" },
      { recorded: 3, applied: 3 },
    ],
  },
];

// Reserve space for each explanation so the controls stay still during a transfer.
const agreementMessages: LessonMessage[] = agreementSteps.flatMap(
  step => step.inFlight ? [step.inFlight, step] : [step],
);

function confirmedCopies({ recorded, signal }: AgreementFrame) {
  return recorded - (signal === "in" ? 1 : 0);
}

// A pinned server reports what is visible in this frame.
function traceServer(id: number, frame: AgreementFrame) {
  const { recorded, applied } = frame;
  if (id >= recorded) {
    return id === 0
      ? "Server 1 has your request. It hasn’t written the instruction to disk yet."
      : `Server ${id + 1} is waiting for the instruction. Its table still shows “Maya”.`;
  }
  if (id >= applied) {
    if (id === 0) return confirmedCopies(frame) < 2
      ? "Server 1 needs a second copy confirmed before it can commit."
      : "Server 1 has committed the update and is applying it to row 101.";
    return `Server ${id + 1} has the log entry. Its table still shows “Maya” until it applies the update.`;
  }
  if (id === 0) return "Server 1 has updated row 101 and can reply to the client.";
  if (id === 1) return "Server 2 updated its table after the leader confirmed the commit.";
  return "Server 3 caught up after the leader had enough copies to commit.";
}

function AgreementLesson({ title }: { title: string }) {
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [trace, setTrace] = useState<number | null>(null);
  const frames = agreementSteps[step].frames;
  const frame = frames[phase];
  const last = step === agreementSteps.length - 1;

  const lesson = agreementSteps[step];
  const current = frame.signal && lesson.inFlight ? lesson.inFlight : lesson;
  const messages = trace === null ? agreementMessages : [...agreementMessages, {
    caption: current.caption,
    explanation: traceServer(trace, frame),
  }];

  const goTo = useCallback((next: number, play = false) => {
    const skipMotion = next <= step || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPlaying(play && next < agreementSteps.length - 1);
    setStep(next);
    setPhase(skipMotion ? agreementSteps[next].frames.length - 1 : 0);
  }, [step]);

  useEffect(() => {
    // Advance when the log entry or table transfer animates in. Also settle the
    // step if motion is disabled mid-flight or the browser drops the animation.
    if (frame.signal) {
      const finish = () => setPhase(frames.length - 1);
      const media = window.matchMedia("(prefers-reduced-motion: reduce)");
      media.addEventListener("change", finish);
      const timeout = window.setTimeout(finish, 1600);
      return () => {
        media.removeEventListener("change", finish);
        window.clearTimeout(timeout);
      };
    }
    if (!playing) return;
    const timer = window.setTimeout(() => goTo(step + 1, true), 3200);
    return () => window.clearTimeout(timer);
  }, [frame, frames, step, playing, goTo]);

  return (
    <>
      <LessonHeader title={title} messages={messages} current={trace === null ? messages.indexOf(current) : messages.length - 1}
        controlsLabel="Agreement playback">
        <button className="pill-button agreement-back" aria-label="Previous step"
          disabled={step === 0} onClick={() => goTo(step - 1)}>
          <Chevron />
        </button>
        <button className="pill-button agreement-play" aria-label={playing ? "Pause steps" : "Play steps"}
          title={playing ? "Pause steps" : "Play steps"}
          onClick={() => {
            if (playing) setPlaying(false);
            else if (frame.signal && !last) setPlaying(true);
            else goTo(last ? 0 : step + 1, true);
          }}>
          <PlaybackIcon action={playing ? "Pause" : "Play"} />
        </button>
        <span>Step {step + 1} of {agreementSteps.length}</span>
        <button className={button} onClick={() => goTo(last ? 0 : step + 1)}>
          {last ? "Replay" : "Next step →"}
        </button>
      </LessonHeader>
      <div className="concept-visual">
        <Agreement frame={frame} trace={trace} onTrace={setTrace}
          onArrival={() => setPhase(phase + 1)} />
      </div>
    </>
  );
}

function Agreement({ frame, trace, onTrace, onArrival }: {
  frame: AgreementFrame;
  trace: number | null;
  onTrace: (id: number | null) => void;
  onArrival: () => void;
}) {
  const { recorded, applied, signal } = frame;
  const confirmed = confirmedCopies(frame);
  const committed = confirmed >= 2;

  return (
    <div className="agreement" onKeyDown={e => { if (e.key === "Escape") onTrace(null); }}>
      <div className="agreement-heading">
        <h3>Servers</h3>
        {trace === null ? <p>Select to trace</p> : <button onClick={() => onTrace(null)}>Show all</button>}
      </div>
      <div className="agreement-heading">
        <h3>Raft log on disk</h3>
        <p>{recorded} of 3 recorded</p>
      </div>
      <div className="agreement-heading agreement-decision">
        <h3>Majority</h3>
        <p role="status" data-committed={committed}>
          {committed ? (
            <>
              <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
                <path d="m4 10 4 4 8-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Committed
            </>
          ) : confirmed ? "1 more needed" : "2 copies needed"}
        </p>
      </div>
      <div className="agreement-heading">
        <h3>Database table<span> · Row 101</span></h3>
        <p>{applied} of 3 applied</p>
      </div>
      {[0, 1, 2].map(id => {
        const logged = id < recorded;
        const changed = id < applied;
        const selected = trace === id;
        const role = id === 0 ? "Leader" : "Follower";
        const writing = signal === "in" && id === recorded - 1;
        const applying = signal === "out" && id === applied;
        return (
          <div className="agreement-server" key={id} data-selected={selected}
            style={{ "--server": id } as React.CSSProperties}>
            <button className="agreement-identity" aria-label={`Trace Server ${id + 1}, ${role}`}
              aria-pressed={selected} onClick={() => onTrace(selected ? null : id)}>
              <span className="concept-device" aria-hidden="true"><ReplicaArtwork /></span>
              <strong>Server {id + 1}</strong>
              <span>{role}</span>
            </button>
            <div className="agreement-log">
              <span className="sr-only">Server {id + 1} Raft log on disk. </span>
              {logged ? (
                <span className="agreement-entry" data-writing={writing}
                  onAnimationEnd={writing ? onArrival : undefined}>
                  Set row 101 to
                  <strong>{updated[0].name}</strong>
                </span>
              ) : <span>No new entry</span>}
            </div>
            <div className="agreement-path" aria-hidden="true" data-confirmed={id < confirmed} data-applied={changed}>
              {id > 0 && <span />}
              {applying && <i onAnimationEnd={onArrival} />}
            </div>
            <Table rows={[changed ? updated[0] : original[0]]} label={`Server ${id + 1} database table`} />
          </div>
        );
      })}
    </div>
  );
}

function Columns({ children }: { children: React.ReactNode }) {
  return <div className="concept-columns">{children}</div>;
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
        {role && (
          <p data-warning={role === "Isolated leader"} className={role === "Leader" || role === "New leader" ? "text-brand" : ""}>
            {role}
          </p>
        )}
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
                {staleKey === row.id && <span className="stale-label">Stale</span>}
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
        <figcaption>{compacted ? "Snapshot + 2 entries" : "14 log entries"}</figcaption>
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
                <span className="ledger-line" key={row.id}><span>{row.id}</span><span><i style={{ background: row.color }} aria-hidden="true" />{row.name}</span></span>
              ))}
            </button>
          ) : page(1, rightStart - 1)}
          {page(rightStart, writes.length)}
        </div>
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
        <figcaption role="status">
          {atSnapshot ? "Saved rows" : atEnd ? "Current rows" : `After entry ${index}`}
          {!atSnapshot && <span className="sr-only">{value === null ? `Deleted ID ${id}` : `Saved ${value} at ID ${id}`}.</span>}
        </figcaption>
        <div className="ledger-result">
          <Table rows={rows} highlight={atSnapshot ? undefined : String(id)} label="Restored rows" />
        </div>
      </figure>
    </div>
  );
}
