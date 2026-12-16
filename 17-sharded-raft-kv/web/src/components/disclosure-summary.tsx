import type { ReactNode } from "react";
import { Chevron } from "./chevron";

export function DisclosureSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="disclosure-summary">
      {children}
      <Chevron />
    </summary>
  );
}
