import { useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { RowDot } from "./replica-rows";
import { hashKey } from "@/lib/shard-owner";
import { ReplicaArtwork } from "./replica-artwork";
import { LessonHeader } from "./lesson-header";
import { PillChoice } from "./pill-buttons";
import "./routing-lessons.css";

const fmt = (value: number) => value.toLocaleString("en-US");

// The examples and the editable key use the same routing calculation.
const sampleRows = ["Liam", "Ava", "Mina", "Leo", "Sam", "Noah"].map(key => ({
  key, hash: hashKey(key),
}));

export function HashLesson({ title, initialKey }: { title: string; initialKey: string }) {
  const [key, setKey] = useState(initialKey);
  const tooLong = new TextEncoder().encode(key).length > 64;
  const result = key && !tooLong ? hashKey(key) : undefined;
  const remainder = result === undefined ? undefined : result % 2;
  const sample = remainder === 1 ? "Kai" : "Maya";
  const keyLabel = key.trim() && key.length <= 14 ? <>“<bdi>{key}</bdi>”</> : "This key";
  const caption = tooLong ? "Use a shorter key. The limit is 64 UTF-8 bytes."
    : result === undefined ? "Enter a key to see which shard gets it."
    : <>{fmt(result)} ÷ 2 leaves a remainder of <strong>{remainder}</strong>. {keyLabel} goes to <strong>Shard {result % 2 + 1}</strong>.</>;
  const explanation = "FNV-1a turns a key into a number. We divide by 2 because there are two shards.";

  return (
    <>
      <LessonHeader title={title} messages={[{ caption, explanation }]}>
        <label className="hash-key">
          Key
          <input value={key} maxLength={64} placeholder="Type a key" autoComplete="off"
            aria-invalid={tooLong} spellCheck={false} onChange={e => setKey(e.target.value)} />
        </label>
        <button type="button" className="pill-button" onClick={() => setKey(sample)}>Try {sample}</button>
      </LessonHeader>

      <div className="concept-visual hash-visual">
        <HashShards input={key} hash={result} onSelect={setKey} />
      </div>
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
