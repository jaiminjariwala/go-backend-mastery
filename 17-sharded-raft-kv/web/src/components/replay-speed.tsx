"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import "./replay-speed.css";

// Red and green describe the horizontal and vertical refraction of the curved rim.
function lensMap(width: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const map = ctx.createImageData(width, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + .5 - Math.max(16, Math.min(width - 16, x + .5));
      const dy = y + .5 - 16;
      const radius = Math.hypot(dx, dy);
      const bend = 110 * Math.pow(Math.min(1, radius / 16), 5) / radius;
      const i = (y * width + x) * 4;
      map.data[i] = 128 - dx * bend;
      map.data[i + 1] = 128 - dy * bend;
      map.data[i + 3] = 255;
    }
  }
  ctx.putImageData(map, 0, 0);
  return canvas.toDataURL();
}

const speeds = [
  { label: "0.5×", interval: 2800 },
  { label: "1×", interval: 1400 },
  { label: "2×", interval: 700 },
];

export function ReplaySpeed({ value, onChange }: {
  value: number;
  onChange: (interval: number) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const lens = useRef<SVGFEImageElement>(null);
  const listId = useId();
  const filterId = listId + "-lens";
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);
  const selected = speeds.findIndex(speed => speed.interval === value);
  const active = highlight ?? selected;

  useLayoutEffect(() => {
    const menu = panel.current!;
    const clip = list.current!.parentElement!;
    let lastWidth = 0;
    const size = () => {
      const width = Math.ceil(label.current!.getBoundingClientRect().width);
      menu.style.setProperty("--list-width", Math.ceil(clip.getBoundingClientRect().width) + "px");
      if (width === lastWidth) return;
      lastWidth = width;
      menu.style.setProperty("--pill", width + "px");
      if (width && CSS.supports("backdrop-filter", "url(#lens)")) {
        const map = lensMap(width);
        if (map) {
          lens.current!.setAttribute("href", map);
          menu.style.setProperty("--lens", `url(#${filterId})`);
        }
      }
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(label.current!);
    observer.observe(clip, { box: "border-box" });
    return () => observer.disconnect();
  }, [filterId]);

  useLayoutEffect(() => {
    if (highlight === null || !list.current) return;
    const option = list.current.children[highlight] as HTMLElement;
    list.current.style.setProperty("--row", option.offsetTop + "px");
  }, [highlight]);

  // The list has its full height even while its wrapper is expanding.
  useLayoutEffect(() => {
    if (!open || !list.current) return;
    const overflow = list.current.getBoundingClientRect().bottom + 12 - window.innerHeight;
    if (overflow > 0) window.scrollBy({ top: overflow, behavior: "instant" });
  }, [open]);

  function close() {
    setOpen(false);
    setHighlight(null);
  }

  function choose(index: number) {
    onChange(speeds[index].interval);
    close();
  }

  // Keep focus on the trigger while navigating. Only a selection changes the timer.
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        setHighlight(open
          ? Math.max(0, Math.min(speeds.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)))
          : selected);
        setOpen(true);
        break;
      case "Home":
      case "End":
        setHighlight(event.key === "Home" ? 0 : speeds.length - 1);
        setOpen(true);
        break;
      case "Enter":
      case " ":
        if (open) choose(active);
        else {
          setHighlight(selected);
          setOpen(true);
        }
        break;
      case "Escape":
        if (!open) return;
        close();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div className="replay-speed">
      <div ref={panel} className="speed-panel" data-open={open}>
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
          <defs>
            <filter id={filterId} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feImage ref={lens} width="100%" height="100%" preserveAspectRatio="none" result="map" />
              <feDisplacementMap in="SourceGraphic" in2="map" scale="34" xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
        </svg>
        <button
          type="button"
          role="combobox"
          aria-label="Replay pace"
          aria-controls={listId}
          aria-expanded={open}
          aria-activedescendant={open ? `${listId}-${active}` : undefined}
          onKeyDown={onKeyDown}
          onBlur={close}
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            if (open) close();
            else setOpen(true);
          }}
        >
          <span ref={label} className="speed-label">
            <span key={value}>{speeds[selected].label}</span>
          </span>
        </button>
        <div className="speed-clip" inert={!open}>
          <div ref={list} role="listbox" id={listId} aria-hidden={!open} aria-label="Replay pace"
            data-highlight={highlight !== null}
            onMouseDown={event => event.preventDefault()}
            onPointerLeave={() => setHighlight(null)}
          >
            {speeds.map(({ label, interval }, i) => (
              <div key={interval} role="option" id={`${listId}-${i}`} aria-selected={i === selected}
                onPointerEnter={event => { if (event.pointerType !== "touch") setHighlight(i); }}
                onClick={() => choose(i)}
              >
                {i === selected && (
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m2.5 8.5 3.5 3.4 7.5-8.2" fill="none" stroke="currentColor"
                      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {label}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
