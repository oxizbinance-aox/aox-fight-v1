// NEON CLASH — make.fun entrypoint (Node 22, stdlib only).
// The grader runs `node /bot/main.ts` with cwd `/`, /bot read-only,
// an empty writable /output, no network, 10s wall time.
// This program copies the playable game into the output directory
// and exits 0. Every path resolves from import.meta.url, never cwd.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? join(root, "out");

const FILES = ["index.html", "game.js", "README.md"];
const DIRS = ["screenshots"];

// Fail loudly on a missing game file instead of shipping a partial game.
for (const name of FILES) {
  const src = join(root, name);
  if (!existsSync(src) || statSync(src).size === 0) {
    console.error(`NEON CLASH: missing or empty required file: ${name}`);
    process.exit(1);
  }
}

mkdirSync(outDir, { recursive: true });

const copied = [];
for (const name of FILES) {
  const src = join(root, name);
  if (existsSync(src)) {
    cpSync(src, join(outDir, name));
    copied.push(name);
  }
}
for (const name of DIRS) {
  const src = join(root, name);
  if (existsSync(src)) {
    cpSync(src, join(outDir, name), { recursive: true });
    for (const f of readdirSync(src).sort()) copied.push(`${name}/${f}`);
  }
}

const manifest = {
  name: "NEON CLASH",
  version: "1.0.0",
  files: [...copied].sort(),
  play: "Open index.html in a desktop browser. Two players, one keyboard.",
};
writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(`NEON CLASH ready: ${copied.length} files copied to ${outDir}`);
