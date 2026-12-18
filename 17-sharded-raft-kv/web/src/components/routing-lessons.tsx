import { useId, useRef, useState } from "react";
import { hashSteps } from "@/lib/shard-owner";
import { Chevron } from "./chevron";
import { PillChoice } from "./pill-buttons";
import "./routing-lessons.css";

const fmt = (value: number | bigint) => value.toLocaleString("en-US");

function byteLabel(byte: number) {
  if (byte === 32) return "␣";
  if (byte > 32 && byte < 127) return String.fromCharCode(byte);
  // A UTF-8 byte can be just one part of a character. Show it in hex.
  return "0x" + byte.toString(16).padStart(2, "0").toUpperCase();
}

export function HashLesson({ title, initialKey }: { title: string; initialKey: string }) {
  const [key, setKey] = useState(initialKey);
  const [index, setIndex] = useState(0);
  const [showMath, setShowMath] = useState(false);
  const bytes = useRef<HTMLDivElement>(null);
  const panel = useId();
  const steps = hashSteps(key);
  const result = steps.at(-1)?.hash;
  const remainder = result === undefined ? undefined : result % 2;
  const sample = remainder === 1 ? "Kai" : "Maya";

  function changeKey(value: string) {
    setKey(value);
    setIndex(0);
    if (bytes.current) bytes.current.scrollLeft = 0;
  }

  function selectByte(i: number) {
    setIndex(i);
    setShowMath(true);
    // Keep the stepper in view while revealing off-screen bytes in long keys.
    const strip = bytes.current;
    const target = strip?.children[i];
    if (strip && target instanceof HTMLElement) {
      const left = target.offsetLeft - 4;
      const right = target.offsetLeft + target.offsetWidth + 4;
      if (left < strip.scrollLeft) strip.scrollLeft = left;
      else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
    }
  }

  return (
    <>
      <header className="lesson-header">
        <div>
          <h2>{title}</h2>
          <p>Hashing turns a key into a number. The same key always maps to the same shard.</p>
        </div>
        <div className="lesson-controls">
          <label className="hash-key">
            Key
            <input value={key} maxLength={64} placeholder="Type a key" autoComplete="off"
              spellCheck={false} onChange={e => changeKey(e.target.value)} />
          </label>
          <button type="button" className="pill-button" onClick={() => changeKey(sample)}>Try {sample}</button>
        </div>
      </header>

      <div className="hash-diagram">
        <div className="hash-source">
          <h3>{steps.length} UTF-8 {steps.length === 1 ? "byte" : "bytes"}</h3>
          <div className="hash-bytes" ref={bytes} role="group" aria-label="Inspect a byte">
            {!steps.length && <span>Enter a key</span>}
            {steps.map(({ byte }, i) => (
              <button key={i} type="button" aria-pressed={showMath && index === i}
                aria-label={`Byte ${i + 1}, ${byteLabel(byte)}, decimal ${byte}`}
                onClick={() => selectByte(i)}>
                <span data-hex={byte >= 127 || byte < 32}>{byteLabel(byte)}</span>
                <small>{byte}</small>
              </button>
            ))}
          </div>
        </div>
        <span className="hash-arrow" aria-hidden="true" />
        <div className="hash-total">
          <h3>FNV-1a hash</h3>
          <strong key={result}>{result === undefined ? "—" : fmt(result)}</strong>
        </div>
        <ShardFork route={remainder} label="Divide by 2">
          {n => (
            <div className="hash-target">
              <strong>Shard {n + 1}</strong>
              <span>Remainder {n}</span>
            </div>
          )}
        </ShardFork>
      </div>
      <p className="lesson-outcome" role="status" aria-atomic="true">
        {remainder === undefined
          ? "Enter a key to see which shard stores the row."
          : <>With two shards, {remainder ? "an odd" : "an even"} hash leaves a remainder of <strong>{remainder}</strong>.
            {" "}The row goes to <strong>Shard {remainder + 1}</strong>.</>}
      </p>
      {steps.length > 0 && (
        <div className="hash-explorer">
          <button type="button" className="hash-toggle" aria-expanded={showMath} aria-controls={panel}
            onClick={() => setShowMath(!showMath)}>
            {showMath ? "Hide byte calculations" : "Show byte calculations"} <Chevron />
          </button>
          <div id={panel} hidden={!showMath}>
            {showMath && <ByteMath steps={steps} index={index} onSelect={selectByte} />}
          </div>
        </div>
      )}
    </>
  );
}

export function ShardFork({ route, label, children }: {
  route: number | undefined;
  label: string;
  children: (shard: number) => React.ReactNode;
}) {
  return (
    <div className="hash-fork" data-route={route}>
      <span className="hash-operation">{label}</span>
      {[0, 1].map(n => (
        <div className="hash-branch" key={n} data-active={n === route}>
          <span className="hash-wire" aria-hidden="true">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <path d="M100 0 C50 0 50 100 0 100" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
          </span>
          {children(n)}
        </div>
      ))}
    </div>
  );
}

function ByteMath({ steps, index, onSelect }: {
  steps: ReturnType<typeof hashSteps>;
  index: number;
  onSelect: (i: number) => void;
}) {
  const { byte, hash } = steps[index];
  const previous = steps[index - 1]?.hash ?? 2166136261;
  const mixed = (previous ^ byte) >>> 0;
  return (
    <div className="hash-calculation">
      <div className="hash-stepper">
        <h3>Byte {index + 1} of {steps.length}</h3>
        <div>
          <button type="button" aria-label="Previous byte" disabled={!index} onClick={() => onSelect(index - 1)}><Chevron /></button>
          <button type="button" aria-label="Next byte" disabled={index === steps.length - 1} onClick={() => onSelect(index + 1)}><Chevron /></button>
        </div>
      </div>
      <p>FNV-1a mixes in one byte at a time. Each result becomes the starting number for the next byte.</p>
      <dl key={index} aria-label={`Calculation for byte ${index + 1}`}>
        <div><dt>{index ? "Previous hash" : "Starting number"}</dt><dd>{fmt(previous)}</dd></div>
        <div><dt>XOR with {byte}</dt><dd>{fmt(mixed)}</dd></div>
        <div><dt>Multiply by 16,777,619</dt><dd>{fmt(BigInt(mixed) * BigInt(16777619))}</dd></div>
        <div><dt>Keep 32 bits · {index === steps.length - 1 ? "Final hash" : "Next hash"}</dt><dd>{fmt(hash)}</dd></div>
      </dl>
      <p>XOR flips the bits where the byte has a 1. Keeping 32 bits gives the remainder after dividing by 2³².</p>
    </div>
  );
}

const voteInsights = [
  "All three groups can commit. The fourth voter raises the majority from two to three.",
  "All three groups can commit. Only the group of five can lose one more voter.",
  "With two offline, only the group of five has the three votes needed to commit.",
  "No group can commit. Even the largest group has just two voters online.",
];

export function VotingExample({ title }: { title: string }) {
  const [down, setDown] = useState(2);
  const indicator = useId();
  return (
    <>
      <header className="lesson-header">
        <div>
          <h2>{title}</h2>
          <p>A change needs more than half the votes. With three voters, that means two.</p>
        </div>
        <div className="lesson-controls" role="group" aria-label="Voters offline in this simulation">
          <span>Offline voters</span>
          {[0, 1, 2, 3].map(n => (
            <PillChoice key={n} selected={n === down} indicator={indicator}
              aria-label={`${n} offline`} onClick={() => setDown(n)}>{n}</PillChoice>
          ))}
        </div>
      </header>
      <table className="vote-chart">
        <caption className="sr-only">Can each group commit a change with {down} voters offline?</caption>
        <thead>
          <tr>
            <th scope="col">Group size</th>
            <th scope="col">
              <span className="vote-key">
                <span><i data-up="true" />Online</span>
                <span><i data-up="false" />Offline</span>
              </span>
            </th>
            <th scope="col">Votes available</th>
            <th scope="col">Votes needed</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {[3, 4, 5].map(size => {
            const needed = Math.floor(size / 2) + 1;
            const online = size - down;
            const missing = needed - online;
            return (
              <tr key={size}>
                <th scope="row">{size} voters</th>
                <td>
                  <span className="vote-dots" aria-hidden="true">
                    {Array.from({ length: size }, (_, i) => <i key={i} data-up={i < online} />)}
                  </span>
                </td>
                <td>{online}<small> available</small></td>
                <td>{needed}<small> needed</small></td>
                <td>
                  <strong key={missing} data-pass={missing <= 0}>
                    {missing <= 0 ? "Can commit" : `${missing} ${missing === 1 ? "vote" : "votes"} short`}
                  </strong>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="lesson-outcome" role="status"><span key={down}>{voteInsights[down]}</span></p>
      <p className="vote-rule">Two majorities always share a voter. If the network splits, only one side can have a majority.</p>
    </>
  );
}
