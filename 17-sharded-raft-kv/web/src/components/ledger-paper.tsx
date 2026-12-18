import { useId } from "react";

// The spread sits behind the interactive rows. Its folds extend slightly
// beyond the 460 × 280 grid so the text and hit areas stay aligned.
export function LedgerPaper({ right, row }: { right: boolean; row: number | null }) {
  const id = useId();
  return (
    <svg className="ledger-paper" aria-hidden="true" viewBox="0 0 460 280" preserveAspectRatio="none">
      <defs>
        <image id={id + "-sheet"} href="/raft-notebook-paper.png" width="540" height="700" />
        <path id={id + "-spread"} d="
          M5 0 H158 C185 0 208 -8 230 6 C252 -8 275 0 302 0 H455 Q460 0 460 5
          V275 Q460 280 455 280 H302 C275 280 252 272 230 286
          C208 272 185 280 158 280 H5 Q0 280 0 275 V5 Q0 0 5 0Z" />
        <clipPath id={id + "-clip"}>
          <use href={"#" + id + "-spread"} />
        </clipPath>
        <linearGradient id={id + "-paper"}>
          <stop stopColor="#f6f6f6" stopOpacity="0" />
          <stop offset=".2" stopColor="#f6f6f6" />
          <stop offset=".8" stopColor="#f6f6f6" />
          <stop offset="1" stopColor="#f6f6f6" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id + "-fold"}>
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".2" stopColor="white" stopOpacity=".38" />
          <stop offset=".33" stopColor="#222732" stopOpacity=".02" />
          <stop offset=".45" stopColor="#222732" stopOpacity=".19" />
          <stop offset=".495" stopColor="#171b24" stopOpacity=".38" />
          <stop offset=".505" stopColor="#171b24" stopOpacity=".46" />
          <stop offset=".53" stopColor="#222732" stopOpacity=".18" />
          <stop offset=".65" stopColor="#222732" stopOpacity=".02" />
          <stop offset=".8" stopColor="white" stopOpacity=".5" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>

      <use href={"#" + id + "-spread"} y="4" fill="#babdc1" />
      <use href={"#" + id + "-spread"} y="3" fill="#fafafa" />
      <use href={"#" + id + "-spread"} y="2" fill="#d1d3d6" />
      <use href={"#" + id + "-spread"} y="1" fill="white" />
      <g clipPath={`url(#${id}-clip)`}>
        {[144.5, 216.5].map((top, side) => (
          <g key={top} transform={`translate(${side * 230})`}>
            {/* Use blank paper between rules for the curved top edge. Overlap by 1px
                so fractional scaling leaves no seam where the regular ruling starts. */}
            <svg y="-4" width="230" height="19" viewBox={`61 ${top + 3} 400 16`}
              preserveAspectRatio="none" overflow="hidden">
              <use href={"#" + id + "-sheet"} />
            </svg>
            <svg y="14" width="230" height="280" viewBox={`61 ${top + 18} 400 360`}
              preserveAspectRatio="none" overflow="hidden">
              <use href={"#" + id + "-sheet"} />
            </svg>
          </g>
        ))}
        {/* Blend the straight rules into the dip at the binding. */}
        <rect x="200" y="-5" width="60" height="292" fill={`url(#${id}-paper)`} />
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} transform={`translate(0 ${28 * (i + 1)})`}
            d="M201 0 Q217 0 230 6 Q243 0 259 0" fill="none" stroke="#91a8b8" strokeOpacity=".55" />
        ))}
        {/* Follow the same curve as the rules. A snapshot occupies the full left page. */}
        <g fill="#639dff" fillOpacity=".15">
          {row === null ? (
            <rect x="0" y="-5" width="230" height="292" />
          ) : (
            <path transform={`translate(${right ? 460 : 0} ${28 * (row + 2)}) scale(${right ? -1 : 1} 1)`}
              d="M0 0 H201 Q217 0 230 6 V34 Q217 28 201 28 H0Z" />
          )}
        </g>
        <rect x="178" y="-5" width="104" height="292" opacity=".7" fill={`url(#${id}-fold)`} />
      </g>
      <use href={"#" + id + "-spread"} fill="none" stroke="#272b31" strokeOpacity=".13" />
    </svg>
  );
}
