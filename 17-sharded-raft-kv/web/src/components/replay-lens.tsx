import type { Ref } from "react";

// Red and green describe the horizontal and vertical refraction of the curved rim.
export function lensMap(width: number) {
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

export function ReplayLens({ filterId, image, strength }: {
  filterId: string;
  image: Ref<SVGFEImageElement>;
  strength: number;
}) {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <filter id={filterId} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={image} width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={strength} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}
