import { useEffect, useId, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { RowDot } from "./replica-rows";
import { hashKey, hashSteps } from "@/lib/shard-owner";
import { Chevron } from "./chevron";
import { PlaybackIcon } from "./playback-icon";
import { ReplicaArtwork } from "./replica-artwork";
import { LessonHeader } from "./lesson-header";
import { PillChoice } from "./pill-buttons";
import "./routing-lessons.css";

const fmt = (value: number | bigint) => value.toLocaleString("en-US");

function byteLabel(byte: number) {
  if (byte === 32) return "␣";
  if (byte > 32 && byte < 127) return String.fromCharCode(byte);
  // A UTF-8 byte can be just one part of a character. Show it in hex.
  return "0x" + byte.toString(16).padStart(2, "0").toUpperCase();
}

// The examples and the editable key use the same routing calculation.
const sampleRows = ["Liam", "Ava", "Mina", "Leo", "Sam", "Noah"].map(key => ({
  key, hash: hashKey(key),
}));

export function HashLesson({ title, initialKey }: { title: string; initialKey: string }) {
  const [key, setKey] = useState(initialKey);
  const [index, setIndex] = useState(0);
  const [showMath, setShowMath] = useState(false);
  const [playing, setPlaying] = useState(false);
  const bytes = useRef<HTMLDivElement>(null);
  const panel = useId();
  const steps = hashSteps(key);
  const tooLong = steps.length > 64;
  // Inspecting a byte never changes the route for the full key.
  const result = steps.at(-1)?.hash;
  const remainder = result === undefined || tooLong ? undefined : result % 2;
  const sample = remainder === 1 ? "Kai" : "Maya";
  const last = index === steps.length - 1;
  const action = playing ? "Pause" : last ? "Replay" : "Play";

  useEffect(() => {
    if (!playing || last || !steps.length) return;
    const next = index + 1;
    const timer = window.setTimeout(() => {
      setIndex(next);
      if (next === steps.length - 1) setPlaying(false);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [playing, index, last, steps.length]);

  function changeKey(value: string) {
    setPlaying(false);
    setKey(value);
    setIndex(0);
    if (bytes.current) bytes.current.scrollLeft = 0;
  }

  function selectByte(i: number) {
    setPlaying(false);
    setIndex(i);
  }

  useEffect(() => {
    // Move only the byte strip so the calculation stays in view for long keys.
    const strip = bytes.current;
    const target = strip?.children[index];
    if (!strip || !(target instanceof HTMLElement)) return;
    const reveal = () => {
      const left = target.offsetLeft;
      const right = left + target.offsetWidth;
      if (left < strip.scrollLeft) strip.scrollLeft = left;
      else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(target);
    return () => observer.disconnect();
  }, [index, key, showMath]);

  const inspecting = showMath && remainder !== undefined;
  const keyLabel = key.trim() && key.length <= 14 ? <>“<bdi>{key}</bdi>”</> : "This key";
  const caption = tooLong ? "Use a shorter key. The limit is 64 UTF-8 bytes."
    : result === undefined ? "Enter a key to see which shard gets it."
    : inspecting ? <>FNV-1a reads <strong>one byte at a time</strong> to calculate the hash.</>
    : <>{fmt(result)} ÷ 2 leaves a remainder of <strong>{remainder}</strong>. {keyLabel} goes to <strong>Shard {result % 2 + 1}</strong>.</>;
  const explanation = inspecting
    ? "Each byte changes the running hash. The last result determines the shard."
    : "FNV-1a turns a key into a number. We divide by 2 because there are two shards.";

  return (
    <>
      <LessonHeader title={title} messages={[{ caption, explanation }]}>
        <label className="hash-key">
          Key
          <input value={key} maxLength={64} placeholder="Type a key" autoComplete="off"
            aria-invalid={tooLong} spellCheck={false} onChange={e => changeKey(e.target.value)} />
        </label>
        <button type="button" className="pill-button" onClick={() => changeKey(sample)}>Try {sample}</button>
      </LessonHeader>

      <div id={panel} className="concept-visual hash-visual">
        {inspecting ? (
          <div className="hash-inspector">
            <div className="hash-source">
              <h3>UTF-8 {steps.length === 1 ? "byte" : "bytes"}</h3>
              <div className="hash-bytes" ref={bytes} role="group" aria-label="Inspect a byte"
                style={{ "--byte-index": index } as React.CSSProperties}>
                {steps.map(({ byte }, i) => (
                  <button key={i} type="button" aria-pressed={index === i}
                    aria-label={`Byte ${i + 1}, ${byteLabel(byte)}, decimal ${byte}`}
                    onClick={() => selectByte(i)}>
                    <span data-hex={byte >= 127 || byte < 32}>{byteLabel(byte)}</span>
                    <small>{byte}</small>
                  </button>
                ))}
              </div>
              <div className="hash-playback">
                <span>Byte {index + 1} of {steps.length}</span>
                <button type="button" aria-label="Previous byte" disabled={!index} onClick={() => selectByte(index - 1)}><Chevron /></button>
                {steps.length > 1 && (
                  <button type="button" aria-label={`${action} bytes`} title={`${action} bytes`}
                    onClick={() => {
                      if (last) setIndex(0);
                      setPlaying(!playing);
                    }}>
                    <PlaybackIcon action={action} />
                  </button>
                )}
                <button type="button" aria-label="Next byte" disabled={last} onClick={() => selectByte(index + 1)}><Chevron /></button>
              </div>
            </div>
            <ByteMath steps={steps} index={index} />
          </div>
        ) : (
          <HashShards input={key} hash={tooLong ? undefined : result} onSelect={changeKey} />
        )}
      </div>
      {remainder !== undefined && (
        <button type="button" className="hash-toggle" aria-controls={panel} data-back={inspecting}
          onClick={() => { setPlaying(false); setShowMath(!inspecting); }}>
          {inspecting ? <><Chevron /> Back to shards</> : <>Show byte calculations <Chevron /></>}
        </button>
      )}
    </>
  );
}

function HashShards({ input, hash, onSelect }: {
  input: string;
  hash?: number;
  onSelect: (key: string) => void;
}) {
  const inputRow = useId();
  const reduce = useReducedMotion();
  const example = hash !== undefined && !sampleRows.some(row => row.key === input)
    ? { key: input, hash } : null;
  const rows = example ? [...sampleRows, example] : sampleRows;

  return (
    <div className="hash-shards">
      {[0, 1].map(owner => (
        <div key={owner}>
          <div className="hash-racks" aria-hidden="true">
            <ReplicaArtwork compact /><ReplicaArtwork compact /><ReplicaArtwork compact />
          </div>
          <h3>Shard {owner + 1}</h3>
          <p>{owner === 0 ? "Even" : "Odd"} hashes · Remainder {owner}</p>
          <div className="concept-table">
            <table aria-label={`Shard ${owner + 1} example keys`}>
              <thead><tr><th scope="col">Key</th><th scope="col">FNV-1a hash</th></tr></thead>
              <tbody>
                {rows.filter(row => row.hash % 2 === owner).map(row => {
                  const selected = row.key === input;
                  return (
                    <motion.tr key={row === example ? inputRow : row.key} data-current={selected}
                      layoutId={row === example && !reduce ? inputRow : undefined}
                      transition={{ layout: { duration: .3, ease: [.22, .8, .25, 1] } }}>
                      <td>
                        <button type="button" aria-pressed={selected} onClick={() => onSelect(row.key)}>
                          <RowDot rowKey={row.key} />
                          <bdi>{row.key}</bdi>
                        </button>
                      </td>
                      <td>
                        {fmt(row.hash)}
                        {selected && (
                          <span aria-hidden="true" className="hash-marker">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                              <path d="M2.5 8.5 6 12 13.5 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                        )}
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

function ByteMath({ steps, index }: {
  steps: ReturnType<typeof hashSteps>;
  index: number;
}) {
  const { byte, hash } = steps[index];
  const previous = steps[index - 1]?.hash ?? 2166136261;
  const mixed = (previous ^ byte) >>> 0;
  const last = index === steps.length - 1;
  // Only the lowest eight bits can change when XORing with a single byte.
  const bits = [
    { label: "Last 8 bits", value: previous },
    { label: `${byteLabel(byte)} = ${byte}`, value: byte },
    { label: "After XOR", value: mixed },
  ];

  return (
    <div className="hash-arithmetic">
      <div aria-live="polite" aria-atomic="true">
        <dl aria-label={`Calculation for byte ${index + 1}`}>
          <div><dt>{index ? "Previous hash" : "Starting number"}</dt><dd>{fmt(previous)}</dd></div>
          <div><dt>XOR with {byte}</dt><dd>{fmt(mixed)}</dd></div>
          <div><dt>Multiply by 16,777,619</dt><dd>{fmt(BigInt(mixed) * BigInt(16777619))}</dd></div>
          <div><dt>Keep the lowest 32 bits</dt><dd>{fmt(hash)}</dd></div>
        </dl>
        <p>{last ? "This is the final hash." : `Byte ${index + 2} starts with this result.`}</p>
      </div>
      <details className="hash-xor">
        <summary>How XOR works <Chevron /></summary>
        <table aria-label={`XOR of the last 8 bits with byte ${byte}`}>
          <tbody>
            {bits.map(({ label, value }, row) => (
              <tr key={row}>
                <th scope="row">{label}</th>
                {Array.from({ length: 8 }, (_, bit) => (
                  <td key={bit} data-flip={Boolean(byte & (128 >> bit))}>
                    {(value >> (7 - bit)) & 1}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>Each 1 in the byte flips the bit above it.</p>
      </details>
    </div>
  );
}

const voteMessages = [
  <>In a group of three, <strong>two servers</strong> can save “Maya Chen”. The third can catch up later.</>,
  <><strong>All three groups</strong> can save “Maya Chen”. Only the group of five can lose another server.</>,
  <>Only the <strong>group of five</strong> can save “Maya Chen”. It still has the three votes it needs.</>,
  <><strong>No group</strong> can save “Maya Chen”. Even the group of five needs one more server online.</>,
].map(caption => ({
  caption,
  explanation: "Each server that logs the update to row 101 counts as one vote. Raft needs more than half the votes, so only one side of a split can commit.",
}));

export function VotingExample({ title }: { title: string }) {
  const [down, setDown] = useState(2);
  const indicator = useId();
  return (
    <>
      <LessonHeader title={title} messages={voteMessages} current={down} controlsLabel="Servers offline in this simulation">
        <span>Offline servers</span>
        {[0, 1, 2, 3].map(n => (
          <PillChoice key={n} selected={n === down} indicator={indicator}
            aria-label={`${n} offline`} onClick={() => setDown(n)}>{n}</PillChoice>
        ))}
      </LessonHeader>
      <table className="vote-chart">
        <caption className="sr-only">Can each group save “Maya Chen” in row 101 with {down} offline?</caption>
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
                <th scope="row">{size} servers</th>
                <td>
                  <span className="vote-dots" aria-hidden="true">
                    {Array.from({ length: size }, (_, i) => <i key={i} data-up={i < online} />)}
                  </span>
                </td>
                <td>{online}<small> available</small></td>
                <td>{needed}<small> needed</small></td>
                <td>
                  <strong key={missing} data-pass={missing <= 0}>
                    {missing <= 0 ? "Can save" : `${missing} ${missing === 1 ? "vote" : "votes"} short`}
                  </strong>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
