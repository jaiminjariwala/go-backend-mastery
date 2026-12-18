export type ReplicaBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export const replicaLink = { stroke: "#aeb5bc", strokeWidth: 1.5, radius: 13 };

// The rack SVG fits a 780:1110 viewBox inside its button. Anchor to the visible
// rack edge, rather than the wider button's empty margin.
export function replicaLeftEdge(box: ReplicaBox) {
  return box.x - Math.min(box.width, (box.height * 780) / 1110) / 2 - 2;
}

// Between adjacent racks use the vertical gap. On narrow screens that
// gap contains the server controls, so both links run to the left instead.
export function replicaRoute(a: ReplicaBox, b: ReplicaBox, stacked = false) {
  const direction = Math.sign(b.y - a.y);
  const adjacent = Math.abs(a.y - b.y) < 240;
  if (adjacent && !stacked) {
    const from = a.y + direction * (a.height / 2 + 3);
    const to = b.y - direction * (b.height / 2 + 3);
    return `M ${a.x} ${from} L ${b.x} ${to}`;
  }
  const start = replicaLeftEdge(a), end = replicaLeftEdge(b);
  const lane = Math.min(start, end) - (adjacent ? 16 : stacked ? 37 : 28);
  const radius = adjacent ? 9 : replicaLink.radius;
  const from = a.y + direction * (adjacent ? 5 : 14);
  const to = b.y - direction * (adjacent ? 5 : 14);
  return `M ${start} ${from} H ${lane + radius} Q ${lane} ${from} ${lane} ${from + direction * radius} V ${to - direction * radius} Q ${lane} ${to} ${lane + radius} ${to} H ${end}`;
}
