import { PillChoice } from "./pill-buttons";
import { useId } from "react";
import type { ObservedShard } from "./shard-overview";

export function ShardSelector({ groups, selected, onShard }: {
  groups: ObservedShard[];
  selected: number;
  onShard: (id: number) => void;
}) {
  const indicator = useId();
  return (
    <div className="shard-selector" role="group" aria-label="Choose which shard’s servers to inspect">
      {groups.map((group, i) => {
        const current = selected === i;
        const status = `${group.online} of ${group.serverCount} servers online`;
        return (
          <PillChoice key={i} indicator={indicator} selected={current} onClick={() => onShard(i)}
            aria-label={`Inspect Shard ${i + 1}, ${status}`}
            aria-description={`Remainder ${i}`}>
            Shard {i + 1}
            <span className="replica-count" title={status} data-degraded={group.online < group.serverCount}>
              {group.online}/{group.serverCount} online
            </span>
          </PillChoice>
        );
      })}
    </div>
  );
}
