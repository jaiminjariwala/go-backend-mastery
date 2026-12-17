import { useState } from "react";
import { hashSteps } from "@/lib/shard-owner";

const fmt = (value: number | bigint) => value.toLocaleString("en-US");

export function HashLesson({ initialKey }: { initialKey: string }) {
  const [key, setKey] = useState(initialKey);
  return (
    <>
      <label className="hash-input">
        Key
        <input value={key} maxLength={64} onChange={e => setKey(e.target.value)} />
      </label>
      {key ? <HashWalkthrough key={key} example={key} /> : <p className="text-center">Enter a key to try it.</p>}
    </>
  );
}

function HashWalkthrough({ example }: { example: string }) {
  const steps = hashSteps(example);
  const [index, setIndex] = useState(0);
  const { byte, hash } = steps[index];
  const previous = steps[index - 1]?.hash ?? 2166136261;
  const combined = (previous ^ byte) >>> 0;
  const result = steps[steps.length - 1].hash;
  return (
    <div className="hash-walk">
      <div>
        <h3>1. Turn the key into bytes</h3>
        <p>FNV-1a mixes one byte at a time. The text “{example}” has {steps.length} UTF-8 {steps.length === 1 ? "byte" : "bytes"}. Pick a byte to see the math.</p>
        <div className="hash-picker">
          {steps.map(({ byte }, i) => (
            <button key={i} aria-pressed={i === index} onClick={() => setIndex(i)}>
              {byte >= 33 && byte <= 126 ? `“${String.fromCharCode(byte)}” · ${byte}` : `Byte ${i + 1} · ${byte}`}
            </button>
          ))}
        </div>
      </div>
      <div>
        <h3>2. Mix byte {index + 1} of {steps.length}</h3>
        <p>{index ? "Start with the previous result." : "Start with FNV’s fixed number."} XOR flips the bits where the byte has a 1.</p>
        <p className="hash-math">{fmt(previous)} XOR {byte} = {fmt(combined)}<br />
          × 16,777,619 = {fmt(BigInt(combined) * BigInt(16777619))}<br />
          Keep the last 32 bits → <strong>{fmt(hash)}</strong></p>
        <p>That’s the remainder after dividing by 4,294,967,296 (2³²).</p>
      </div>
      <div>
        <h3>3. Take the remainder</h3>
        <p>The final hash is <strong>{fmt(result)}</strong>. Divide by 2 because there are two shards. The remainder is <strong>{result % 2}</strong>, so the key belongs to <strong>Shard {1 + result % 2}</strong>.</p>
        <p>The same key always takes the same path to its shard, even when its value changes.</p>
      </div>
    </div>
  );
}

export function VotingExample() {
  const [down, setDown] = useState(2);
  return (
    <div className="vote-example">
      <div>
        <h3>Why more than half?</h3>
        <p>A group of three needs two votes. Four needs three. Both can lose one server. Try taking two offline and see what a fifth voter changes.</p>
        <div className="hash-picker" aria-label="Example failures">
          {[0, 1, 2, 3].map(n => <button key={n} aria-pressed={n === down} onClick={() => setDown(n)}>{n} offline</button>)}
        </div>
      </div>
      <div>
        <h3>Votes needed to save a change</h3>
        {[3, 4, 5].map(n => {
          const needed = Math.floor(n / 2) + 1;
          return <div key={n} className="voter-row">
            <span>{n} voters</span>
            <span aria-hidden="true">{Array.from({length:n}, (_,i) => <i key={i} data-up={i < n - down} />)}</span>
            <span>{n - down} online · {needed} needed</span>
            <strong data-pass={n - down >= needed}>{n - down >= needed ? "Can commit" : "No majority"}</strong>
          </div>;
        })}
      </div>
    </div>
  );
}
