import type { ReactNode } from "react";

export type LessonMessage = {
  caption: ReactNode;
  explanation: ReactNode;
};

type LessonHeaderProps = {
  title: string;
  messages: LessonMessage[];
  current?: number;
  children?: ReactNode;
  controlsLabel?: string;
};

export function LessonHeader({ title, messages, current = 0, children, controlsLabel }: LessonHeaderProps) {
  return (
    <header className="lesson-header">
      <div>
        <h2>{title}</h2>
        <p className="lesson-summary" role="status" aria-atomic="true">
          {messages.map(({ caption, explanation }, index) => (
            <span key={index} aria-hidden={current !== index}>
              {caption} <small>{explanation}</small>
            </span>
          ))}
        </p>
      </div>
      {children && (
        <div className="lesson-controls" role={controlsLabel ? "group" : undefined} aria-label={controlsLabel}>
          {children}
        </div>
      )}
    </header>
  );
}
