import type { Cluster, Receipt } from "@/lib/types";
import { RowDot } from "./replica-rows";

const rowCount = (count: number) => count === 1 ? "1 row" : `${count} rows`;

// Take one copy per shard. Unioning replicas could bring back a deleted key
// while a lagging server catches up. Only Read row is a verified read.
export function observeShard(shard: Cluster) {
  const online = shard.Nodes.filter(n => n.Up);
  const source = online.sort((a, b) =>
    b.Commit - a.Commit || Number(b.Role === "leader") - Number(a.Role === "leader")
  )[0];
  return {
    online: online.length,
    serverCount: shard.Nodes.length,
    available: !!source,
    rows: Object.entries(source?.KV ?? {}).map(([key, value]) => ({
      key, value, shard: shard.ShardID ?? 0,
    })),
  };
}

export type ObservedShard = ReturnType<typeof observeShard>;

export function DatabaseTable({ groups, onEdit, demo }: {
  demo: boolean;
  groups: ObservedShard[];
  onEdit: (key: string, value: string) => void;
}) {
  const rows = groups.flatMap(group => group.rows).sort((a, b) => a.key.localeCompare(b.key));
  const loading = groups.length === 0;
  const unavailable = groups.findIndex(group => !group.available);
  return (
    <section aria-label="Database overview" aria-busy={loading}>
      <div className="db-title">
        <div>
          <h2>Database</h2>
          {!loading && <span>{rowCount(rows.length)}{unavailable >= 0 && " visible"}</span>}
        </div>
        {demo && <span>10 min max · Sample data only</span>}
      </div>
      <div className="db-scroll">
        <table aria-label="Rows across all shards">
          <thead><tr><th>Key</th><th>Value</th><th>Shard</th></tr></thead>
          <tbody>
            {loading && Array.from({ length: 5 }, (_, i) => (
              <tr key={i} aria-hidden="true">
                <td><div className="h-2 w-3/5 rounded bg-gray-100" /></td>
                <td><div className="h-2 w-4/5 rounded bg-gray-100" /></td>
                <td><div className="h-2 w-3/4 rounded bg-gray-100" /></td>
              </tr>
            ))}
            {rows.map(({key, value, shard}) => (
              <tr key={key}>
                <td><button title={`Load key ${key}`} onClick={() => onEdit(key, value)}>{key}</button></td>
                <td title={value}><RowDot rowKey={key} />{value || "“”"}</td>
                <td>Shard {shard + 1}</td>
              </tr>
            ))}
            {!loading && !rows.length && <tr><td colSpan={3}>{unavailable >= 0 ? "No rows visible" : "Save a row to get started."}</td></tr>}
          </tbody>
        </table>
      </div>
      {unavailable >= 0 && <p className="db-note">{groups.map((g, i) => !g.available && <span key={i}>Shard {i + 1} is offline. Its rows are hidden. </span>)}</p>}
    </section>
  );
}

export function OperationResult({ receipt }: { receipt: Receipt }) {
  const key = <bdi>{receipt.Key}</bdi>;
  const value = <bdi>{receipt.Value || "“”"}</bdi>;
  let message;
  if (receipt.Operation === "write") message = <>Saved {value} for {key}</>;
  else if (receipt.Operation === "delete") message = <>Deleted the row for {key}</>;
  else if (receipt.Found) message = <>Found {value} for {key}</>;
  else message = <>No row found for {key}</>;

  return (
    <p className="operation-result cluster-receipt" role="status">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <circle cx="10" cy="10" r="8.5" />
        <path d="m6 10 2.6 2.6 5.4-5.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{message}</span>
      <small>
        Shard {(receipt.ShardID ?? 0) + 1}
        {receipt.ServerID !== undefined && <> · Server {receipt.ServerID + 1}</>}
      </small>
    </p>
  );
}
