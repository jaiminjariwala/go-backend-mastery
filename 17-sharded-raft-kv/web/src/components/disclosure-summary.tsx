import type { ReactNode } from "react";
import { Chevron } from "./chevron";

export function DisclosureSummary({ children, pill = false }: { children: ReactNode; pill?: boolean }) {
  return (
    <summary className={pill ? "disclosure-summary pill-button" : "disclosure-summary"}>
      {children}
      <Chevron />
    </summary>
  );
}
