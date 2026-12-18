export function PlaybackIcon({ action }: { action: "Play" | "Pause" | "Replay" | "Previous" | "Next" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      {action === "Play" && <path d="M6 4.4a1 1 0 0 1 1.5-.87l9.2 5.6a1 1 0 0 1 0 1.74l-9.2 5.6A1 1 0 0 1 6 15.6z" />}
      {action === "Pause" && <path d="M5 4h3.5v12H5zm6.5 0H15v12h-3.5z" />}
      {action === "Replay" && <path d="M3 3v5h5M3 8a7 7 0 1 1 .5 5" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
      {(action === "Previous" || action === "Next") && (
        <path d="M5 4.5v11M15 4.5 7.5 10l7.5 5.5" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
          transform={action === "Next" ? "rotate(180 10 10)" : undefined} />
      )}
    </svg>
  );
}
