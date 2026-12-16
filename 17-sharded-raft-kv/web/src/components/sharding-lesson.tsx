"use client";
import { useState } from "react";
import { shardOwner } from "@/lib/shard-owner";
import { ReplicaRows } from "./replica-rows";
import { ReplicaArtwork } from "./replica-artwork";
const source = ["Maya", "Noah", "Ava", "Leo", "Ivy"].map((value, i) => ({
  id: i + 1,
  key: `user:${101 + i}`,
  value,
}));
export function ShardingLesson() {
  const [mode, setMode] = useState<"three" | "live">("three");
  const count = mode === "three" ? 3 : 2;
  const owner = (row: (typeof source)[number]) =>
    mode === "three" ? (row.id - 1) % 3 : shardOwner(row.key, 2);
  return (
    <div
      className="mt-5 space-y-5"
      aria-label="From source rows to shard groups"
    >
      <div className="grid gap-5 md:grid-cols-2">
        <section>
          <h3 className="mb-2 text-sm font-medium">
            Start with one table: five distinct rows
          </h3>
          <table
            className="w-full rounded-lg border border-gray-200 text-left text-xs"
            aria-label="Original rows before sharding"
          >
            <thead className="text-gray-400">
              <tr>
                <th className="px-3 py-2 font-normal">ID</th>
                <th className="px-3 py-2 font-normal">Key</th>
                <th className="px-3 py-2 font-normal">Value</th>
              </tr>
            </thead>
            <tbody>
              {source.map((row) => (
                <tr key={row.id} className="border-t border-gray-100">
                  <td className="px-3 py-2">{row.id}</td>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">
                    {row.key}
                  </td>
                  <td className="px-3 py-2">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h3 className="text-sm font-medium">Choose how to assign each row</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              aria-pressed={mode === "three"}
              onClick={() => setMode("three")}
              className={`rounded-lg border px-3 py-2 text-xs ${mode === "three" ? "border-brand text-brand" : "border-gray-200 text-gray-500"}`}
            >
              Three-shard teaching example
            </button>
            <button
              aria-pressed={mode === "live"}
              onClick={() => setMode("live")}
              className={`rounded-lg border px-3 py-2 text-xs ${mode === "live" ? "border-brand text-brand" : "border-gray-200 text-gray-500"}`}
            >
              Our two-shard rule
            </button>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-gray-600">
            {mode === "three"
              ? "For easy arithmetic, use hash(ID) = ID - 1. Then remainder = hash(ID) % 3. Remainders 0, 1, 2 choose Shards 1, 2, 3. This example does not change the live database."
              : "The live database hashes the entire key with FNV-1a, then uses remainder % 2. Remainder 0 chooses Shard 1; remainder 1 chooses Shard 2. Existing data keeps this fixed rule."}
          </p>
          <ol className="mt-3 space-y-1 text-xs text-gray-500">
            {source.map((row) => (
              <li key={row.id}>
                <code>
                  {mode === "three"
                    ? `ID ${row.id}: (${row.id} - 1) % 3`
                    : row.key}
                </code>{" "}
                → remainder {owner(row)} → Shard {owner(row) + 1}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <p className="text-center text-sm text-brand">
        Source table → ownership rule → separate shard groups
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: count }, (_, shard) => {
          const assigned = source.filter((row) => owner(row) === shard);
          return (
            <section
              key={shard}
              className="rounded-xl border border-gray-200 p-4"
              aria-label={`Example shard group ${shard + 1}`}
            >
              <h3 className="font-medium">Shard {shard + 1}</h3>
              <p className="mt-1 text-xs text-gray-500">
                {assigned.length} distinct row{assigned.length === 1 ? "" : "s"}
                , copied onto these three processes
              </p>
              <div className="my-4 flex justify-between gap-2">
                {[1, 2, 3].map((server) => (
                  <div key={server} className="text-center">
                    <div className="mx-auto size-14">
                      <ReplicaArtwork compact />
                    </div>
                    <p className="mt-1 text-ui-10 text-gray-500">
                      G{shard + 1}/S{server}
                    </p>
                  </div>
                ))}
              </div>
              <ReplicaRows
                values={Object.fromEntries(
                  assigned.map((row) => [row.key, row.value]),
                )}
                applied={false}
                label={`Rows copied on all three servers of example Shard ${shard + 1}`}
              />
              <p className="mt-3 text-xs leading-relaxed text-gray-500">
                Each server above stores this same subset. It does not store the
                other groups’ rows.
              </p>
            </section>
          );
        })}
      </div>
      <p className="text-sm leading-relaxed text-gray-600">
        {count} shards × 3 replicas = {count * 3} server processes and 15 row
        copies. There are still only five distinct rows. These are illustrative
        groups, not additional running servers. Our real service has two shards
        and six processes on your Mac. A process is not necessarily a separate
        physical computer.
      </p>
      <details className="text-sm text-gray-500">
        <summary className="w-fit">
          How does this relate to other partition strategies?
        </summary>
        <p className="mt-3 leading-relaxed">
          Horizontal partitioning divides rows, which our shards do. Vertical
          partitioning divides columns, such as keeping profiles and preferences
          separately. Range sharding assigns intervals of keys. Directory
          sharding looks up ownership in a map. Hash sharding calculates
          ownership from a key. Only fixed hash sharding is implemented by our
          real database.
        </p>
      </details>
    </div>
  );
}
