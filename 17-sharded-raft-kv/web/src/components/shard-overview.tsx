import type { ClientExchange, Cluster, Receipt } from "@/lib/types";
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

export function DatabaseTable({ groups, exchange, onEdit }: {
  groups: ObservedShard[];
  exchange: ClientExchange | null;
  onEdit: (key: string, value: string) => void;
}) {
  const rows = groups.flatMap(group => group.rows).sort((a, b) => a.key.localeCompare(b.key));
  const unavailable = groups.findIndex(group => !group.available);
  return (
    <section aria-label="Database overview">
      <div className="db-title">
        <h2>Database</h2>
        <span>{rowCount(rows.length)}{unavailable >= 0 && " visible"} · {groups.length} shards</span>
      </div>
      <div className="db-scroll">
        <table aria-label="Rows across all shards">
          <thead><tr><th>Key</th><th>Value</th><th>Shard</th></tr></thead>
          <tbody>
            {rows.map(({key, value, shard}) => (
              <tr key={key} data-match={exchange?.Key === key}>
                <td><button title={`Load key ${key}`} onClick={() => onEdit(key, value)}>{key}</button></td>
                <td title={value}><RowDot rowKey={key} />{value || "“”"}</td>
                <td>Shard {shard + 1}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={3}>{unavailable >= 0 ? "No rows visible" : "Save a row to get started."}</td></tr>}
          </tbody>
        </table>
      </div>
      {unavailable >= 0 && <p className="db-note">{groups.map((g, i) => !g.available && <span key={i}>Shard {i + 1} is offline. Its rows are hidden. </span>)}</p>}
    </section>
  );
}

export function OperationResult({ exchange, receipt, error }: {
  error: string;
  exchange: ClientExchange | null;
  receipt: Receipt | null;
}) {
  if (error) return <p className="route-result text-amber-800" role="alert">{error}</p>;
  return (
    <p className="route-result" role="status">
      {receipt ? <>
        <span className="result-check" aria-hidden="true">✓</span>{" "}
        {receipt.Operation === "read"
          ? receipt.Found ? <>Read <strong>{receipt.Key} = {receipt.Value || "“”"}</strong></> : <>No row found for <strong>{receipt.Key}</strong></>
          : receipt.Operation === "write"
            ? <>Saved <strong>{receipt.Key} = {receipt.Value || "“”"}</strong></>
            : <>Deleted <strong>{receipt.Key}</strong></>}
        {" · Shard "}{(receipt.ShardID ?? 0) + 1}
        {receipt.ServerID !== undefined && <> · Server {receipt.ServerID + 1}</>}
      </> : exchange?.Phase === "waiting"
        ? "Waiting for the leader to confirm…"
        : exchange?.Phase === "failed" ? "The request wasn’t confirmed."
        : "Save a name and city, or select a name to read its row."}
    </p>
  );
}
