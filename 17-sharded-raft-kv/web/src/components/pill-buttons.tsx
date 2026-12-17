"use client";

import { motion, useReducedMotion } from "motion/react";
import { useId, type ComponentPropsWithoutRef } from "react";

export function PillChoice({ indicator, selected, children, ...props }: ComponentPropsWithoutRef<"button"> & {
  indicator: string;
  selected: boolean;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <button {...props} type="button" className="pill-button" aria-pressed={selected}>
      {selected && (
        <motion.span
          aria-hidden="true"
          className="active-view"
          layoutId={indicator}
          transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
        />
      )}
      {children}
    </button>
  );
}

export function PillButtons<T extends string>({ items, value, onSelect }: {
  items: readonly (readonly [T, string])[];
  value: T;
  onSelect: (value: T) => void;
}) {
  const id = useId();
  return items.map(([key, label]) => (
    <PillChoice key={key} indicator={id} selected={key === value} onClick={() => onSelect(key)}>
      {label}
    </PillChoice>
  ));
}
