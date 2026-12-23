import { useEffect, useId, useRef, useState } from "react";
import { Chevron } from "./chevron";
import sample from "../../public/benchmarks/local-validation.json";

export const performanceTopics = [
  ["throughput", "Throughput"],
  ["latency", "Latency"],
  ["errors", "Errors"],
  ["recovery", "Recovery"],
] as const;

type Topic = typeof performanceTopics[number][0];
const examples = [
  ["Netflix", "Imagine thousands of viewers pausing Netflix at once. Each pause needs to save a playback position."],
  ["Google Docs", "Imagine a class editing a shared document in Google Docs. Each student wants their changes saved before closing the tab."],
  ["Apple Notes", "Imagine you edit a note in Apple Notes on your phone and open it on your Mac. Your last edit needs to reach the service first."],
  ["Meta · Instagram", "Imagine a concert just ended. Thousands of fans like the same Instagram post. Each tap needs to be recorded."],
  ["OpenAI · ChatGPT", "Imagine you send a message in ChatGPT and close your laptop. You expect to find the message in your chat history later."],
  ["NVIDIA GPUs", "Imagine a team training a model on NVIDIA GPUs. They save a record each time a checkpoint finishes. After a restart, that record tells the team where to resume."],
];
const questions = {
  throughput: "How many saves can the database confirm each second?",
  latency: "How long does one save take, even for the people who wait the longest?",
  errors: "If the app never gets a confirmation, did the database save the change?",
  recovery: "If the server handling saves stops responding, when can the database confirm a new save?",
};
const firstExample = { throughput: 0, latency: 1, errors: 4, recovery: 2 };
const [one, two, stopped, split] = sample.Cases;

function ExamplePicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;

  useEffect(() => {
    if (active !== null) {
      document.getElementById(id + "-" + active)?.scrollIntoView({ block: "nearest" });
    }
  }, [id, active]);

  function choose(index: number) {
    onChange(index);
    setActive(null);
  }

  return (
    <div className="example-picker">
      <button ref={trigger} type="button" role="combobox" className="example-trigger"
        aria-label="Choose a real-world example" aria-expanded={open} aria-controls={id}
        aria-activedescendant={open ? id + "-" + active : undefined}
        onBlur={() => setActive(null)}
        onClick={() => {
          trigger.current?.focus({ preventScroll: true });
          setActive(open ? null : value);
        }}
        onKeyDown={event => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          switch (event.key) {
            case "ArrowDown": setActive(open ? (active + 1) % examples.length : value); break;
            case "ArrowUp": setActive(open ? (active + examples.length - 1) % examples.length : value); break;
            case "Home": setActive(0); break;
            case "End": setActive(examples.length - 1); break;
            case "Escape": setActive(null); break;
            case "Enter":
            case " ":
              if (open) choose(active);
              else setActive(value);
              break;
            default: {
              if (event.key.length !== 1) return;
              const match = examples.findIndex(([name]) => name.toLowerCase().startsWith(event.key.toLowerCase()));
              if (match < 0) return;
              setActive(match);
            }
          }
          event.preventDefault();
        }}>
        {examples[value][0]} <Chevron />
      </button>
      <ul id={id} role="listbox" aria-label="Real-world examples" hidden={!open}
        onMouseDown={event => event.preventDefault()}>
        {examples.map(([name], index) => (
          <li key={name} id={id + "-" + index} role="option" aria-selected={index === value}
            data-active={index === active} onPointerMove={() => setActive(index)} onClick={() => choose(index)}>
            {name}
            {index === value && <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m3 8 3.25 3.25L13 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BenchmarkLesson({ topic }: { topic: Topic }) {
  const [example, setExample] = useState(firstExample[topic]);
  const [choice, setChoice] = useState(topic === "latency" || topic === "throughput" ? 1 : 0);
  const latency = topic === "latency";
  const throughput = topic === "throughput";
  const recovery = topic === "recovery";
  const options = latency ? ["Median · p50", "p95", "p99"] : throughput ? ["1 shard", "2 shards"] : ["Leader stopped", "Network split"];
  const test = latency ? two : throughput ? [one, two][choice] : [stopped, split][choice];
  const rank = [50, 95, 99][choice];
  const threshold = [two.P50MS, two.P95MS, two.P99MS][choice];
  const count = latency ? Math.ceil(rank * test.Successes / 100) : test.Successes;
  const seconds = test.FirstAffectedSuccessAfterFaultMS / 1000;
  return (
    <div className="metric-lesson">
      <header className="lesson-header">
        <h2>{questions[topic]}</h2>
        <ExamplePicker value={example} onChange={setExample} />
      </header>
      <p>{examples[example][1]}</p>
      <div className="concept-visual">
        <div className="metric-demo">
          <div className="metric-switch" role="group" aria-label="Compare examples">
            {options.map((label, i) => <button key={label} aria-pressed={choice === i}
              onClick={() => setChoice(i)}>{label}</button>)}
          </div>
          <div aria-live="polite">
            <strong className="metric-number">
              {latency ? `${threshold.toFixed(1)} ms` : throughput ? `${test.SuccessfulOpsPerSecond.toFixed(2)} writes/s` :
                recovery ? `${seconds.toFixed(2)} seconds` : `${test.Errors} unconfirmed`}
            </strong>
            {throughput || recovery ? (
              <div className="metric-timeline">
                <div><span style={{ width: `${100 * (recovery ? seconds / 3 : test.Seconds / 6)}%` }} /></div>
                <div><span>0 s</span>
                  <span>{recovery ? "3 s" : "6 s"}</span></div>
              </div>
            ) : (
              <div className="metric-dots" aria-hidden="true">
                {Array.from({length: test.Attempts}, (_, i) => <i key={i} data-muted={i >= count} />)}
              </div>
            )}
            <p>{latency ? `${count} of ${test.Successes} saves finished within this time. ${test.Successes - count} took longer.` :
              throughput ? `${test.Successes} confirmed saves ÷ ${test.Seconds.toFixed(2)} seconds` :
              recovery ? "Time from the failure to the first confirmation for a new write on the affected shard." :
              `The client got ${count} confirmations for ${test.Attempts} attempts. We read back all ${test.VerifiedWrites} confirmed values.`}</p>
          </div>
        </div>
      </div>
      <p>{latency ? [
        "The median is the middle wait. Half of the successful writes finished within this time. It tells you what’s typical.",
        "95% finished within this time. Even when the typical wait looks fine, one in twenty saves can take longer.",
        "99% finished within this time. With just 120 writes, the second slowest sets p99. A few slow requests can change it a lot.",
      ][choice] : throughput
        ? "Throughput counts confirmed saves per second. Try switching from one shard to two. Four workers sent the same 120 writes in both tests. Splitting the work across two shards cut the time from 5.60 to 4.12 seconds."
        : recovery ? (choice === 0
          ? "The test stopped the leader of Shard 1. The other two servers had to elect a replacement before that shard could confirm new writes. Shard 2 kept working."
          : "The leader stayed on but couldn’t talk to its two peers. The peers could still elect a leader. The clock includes the time until another request actually succeeded.")
        : "A connection can fail after a save but before the reply reaches you. It could be your Wi-Fi, the service’s network or a link between them. An error alone can’t tell you whether a write was saved."}</p>
      {topic === "errors" && <p>{choice === 1 ? "Here we cut only the links between the leader of Shard 1 and its two peers. Your device stayed connected." : "Here the test stopped the leader of Shard 1. Some requests arrived while the other two servers were choosing a replacement."}</p>}
      <small>Illustrative scenario · Numbers from this Raft project’s recorded local test with four workers.</small>
    </div>
  );
}
