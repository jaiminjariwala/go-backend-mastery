// Export the same lessons for static hosting. No Next server or Go API needed.
import { createHash } from "node:crypto";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const out = resolve(process.argv[2] || ".next/raft-concepts");
const assets = "/raft-concepts";
await mkdir(out, { recursive: true });
const result = await build({
  entryPoints: ["src/standalone/concepts.tsx"],
  outfile: out + "/lessons.js",
  bundle: true,
  minify: true,
  metafile: true,
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.NEXT_PUBLIC_LESSON_ASSETS": JSON.stringify(assets),
  },
});
if (Object.keys(result.metafile.inputs).some(path => /use-cluster|demo-session|raft-console/.test(path))) {
  throw new Error("The standalone lessons pulled in a live session dependency.");
}
const globalCSS = resolve("src/app/globals.css");
const { css } = await postcss([tailwind({ optimize: true })]).process(
  await readFile(globalCSS, "utf8"), { from: globalCSS },
);
await writeFile(out + "/base.css", css);
const font = "figtree-latin-wght-normal.woff2";
await copyFile("node_modules/@fontsource-variable/figtree/files/" + font, out + "/" + font);
await copyFile("node_modules/@fontsource-variable/figtree/LICENSE", out + "/figtree-license.txt");
for (const name of ["client-computer.webp", "server-rack.webp", "route-controller.webp", "raft-flow.svg"]) {
  await copyFile("public/" + name, out + "/" + name);
}
// Refresh the standalone lesson assets together when their contents change.
const version = createHash("sha256");
for (const file of ["base.css", "lessons.css", "lessons.js"]) {
  version.update(await readFile(resolve(out, file)));
}
const revision = version.digest("hex").slice(0, 12);
await writeFile(out + "/index.html", `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Concepts · Sharded Raft KV</title>
  <style>@font-face{font-family:"Figtree Variable";font-style:normal;font-weight:300 900;font-display:swap;src:url("${assets}/${font}") format("woff2")}</style>
  <link rel="stylesheet" href="${assets}/base.css?v=${revision}">
  <link rel="stylesheet" href="${assets}/lessons.css?v=${revision}">
  <script defer src="${assets}/lessons.js?v=${revision}"></script>
</head>
<body><div id="root"></div><noscript>Enable JavaScript to explore the interactive lessons.</noscript></body>
</html>\n`);
