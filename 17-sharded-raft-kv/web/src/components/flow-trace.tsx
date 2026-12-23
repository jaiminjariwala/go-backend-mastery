import type { ReactNode } from "react";

// A single replay position drives the stroke and its tip. The SVG and CSS
// paths use the same coordinates, so pausing also freezes a turn mid-bend.
export function FlowTrace({ path, progress, reverse = false, layer, children }: {
  path: string;
  progress: number;
  reverse?: boolean;
  layer?: "trail" | "tip";
  children?: ReactNode;
}) {
  const travel = progress - .08 * Math.sin(progress * 2 * Math.PI);
  const distance = reverse ? 1 - travel : travel;
  const emphasis = Math.min(1, progress * 6, (1 - progress) * 6);
  return (
    <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      {layer !== "tip" && <g strokeDasharray="1 1" strokeDashoffset={(reverse ? -1 : 1) * (1 - travel)}>
        <path d={path} pathLength={1} strokeWidth="6" opacity={.09 * emphasis} />
        <path d={path} pathLength={1} strokeWidth={1.5 + .65 * emphasis} />
      </g>}
      {layer !== "trail" && <g
        opacity={Math.min(1, progress * 9)}
        style={{
          offsetPath: `path("${path}")`,
          offsetDistance: `${distance * 100}%`,
          offsetAnchor: "0px 0px",
          offsetRotate: children ? "0deg" : reverse ? "auto 180deg" : "auto",
        }}
      >
        {children ?? (
          <path d="M-9 -5.625 0 0 -9 5.625" strokeWidth={1.7 + .45 * emphasis} />
        )}
      </g>}
    </g>
  );
}
