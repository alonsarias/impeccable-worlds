/**
 * Build data/sitemap-lastmod.json from git history of data/worlds.json.
 *
 * Vercel shallow clones usually lack enough history for per-world blame at build
 * time, so this file is committed and read during `vite build`. Re-run after
 * catalog changes when you have full git history:
 *   npm run sitemap:lastmod
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const worldsPath = path.join(root, "data", "worlds.json");
const outPath = path.join(root, "data", "sitemap-lastmod.json");

const WORLDS_REL = "data/worlds.json";

function git(args) {
  return spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

function isShallowClone() {
  const result = git(["rev-parse", "--is-shallow-repository"]);
  return result.status === 0 && result.stdout.trim() === "true";
}

/** @returns {Map<string, [number, number]>} id -> [startLine, endLine] inclusive, 1-based */
function worldLineRanges(lines) {
  const ranges = new Map();
  let inWorlds = false;
  let depth = 0;
  let currentId = null;
  let start = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inWorlds) {
      if (/^\s*"worlds"\s*:\s*\{/.test(line)) inWorlds = true;
      continue;
    }

    const keyMatch = line.match(/^\s*"([^"]+)"\s*:\s*\{/);
    if (keyMatch && depth === 0) {
      currentId = keyMatch[1];
      start = i + 1;
      depth = 1;
      continue;
    }

    if (!currentId || depth <= 0) continue;

    for (const ch of line) {
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
    }
    if (depth === 0) {
      ranges.set(currentId, [start, i + 1]);
      currentId = null;
      start = null;
    }
  }

  return ranges;
}

/** @returns {Map<number, string>} line number -> YYYY-MM-DD */
function blameLineDates() {
  const result = git(["blame", "-w", "--line-porcelain", WORLDS_REL]);
  if (result.status !== 0) {
    throw new Error(result.stderr || "git blame failed");
  }

  const lineDates = new Map();
  let pendingLine = null;
  let pendingDate = null;

  for (const row of result.stdout.split("\n")) {
    if (row.startsWith("author-time ")) {
      const seconds = Number(row.slice("author-time ".length));
      pendingDate = new Date(seconds * 1000).toISOString().slice(0, 10);
    } else if (/^[0-9a-f]{40}\s/.test(row)) {
      pendingLine = Number(row.split(" ")[2]);
    } else if (row.startsWith("\t") && pendingLine && pendingDate) {
      lineDates.set(pendingLine, pendingDate);
      pendingLine = null;
      pendingDate = null;
    }
  }

  return lineDates;
}

function fallbackFromLastSeenAt(store) {
  /** @type {Record<string, string>} */
  const worlds = {};
  let home = "";
  for (const [id, world] of Object.entries(store.worlds)) {
    const iso =
      typeof world.lastSeenAt === "string"
        ? world.lastSeenAt
        : world.firstSeenAt;
    const day = iso.slice(0, 10);
    worlds[id] = day;
    if (day > home) home = day;
  }
  return { home, worlds, source: "fallback:lastSeenAt-in-worlds.json" };
}

function readExisting() {
  if (!fs.existsSync(outPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(outPath, "utf8"));
  } catch {
    return null;
  }
}

function main() {
  const content = fs.readFileSync(worldsPath, "utf8");
  const store = JSON.parse(content);
  const ids = Object.keys(store.worlds);
  const lines = content.split("\n");
  const ranges = worldLineRanges(lines);

  const shallow = isShallowClone();
  let source = "git-blame:data/worlds.json";
  let worlds = /** @type {Record<string, string>} */ ({});

  try {
    if (shallow) {
      throw new Error("shallow clone — skipping blame");
    }
    const lineDates = blameLineDates();
    const missingRange = ids.filter((id) => !ranges.has(id));
    if (missingRange.length > 0) {
      throw new Error(`missing line ranges for ${missingRange.length} worlds`);
    }

    for (const id of ids) {
      const [start, end] = ranges.get(id);
      let max = "";
      for (let line = start; line <= end; line++) {
        const day = lineDates.get(line);
        if (day && day > max) max = day;
      }
      if (!max) {
        throw new Error(`no blame dates for world ${id}`);
      }
      worlds[id] = max;
    }

  } catch (error) {
    const existing = readExisting();
    if (existing?.worlds && Object.keys(existing.worlds).length > 0) {
      console.warn(
        `sitemap:lastmod: ${error instanceof Error ? error.message : error}; keeping existing dates and filling gaps from lastSeenAt`,
      );
      worlds = { ...existing.worlds };
      source = existing.source ?? "committed:data/sitemap-lastmod.json";
      for (const id of ids) {
        if (worlds[id]) continue;
        const world = store.worlds[id];
        const iso =
          typeof world.lastSeenAt === "string"
            ? world.lastSeenAt
            : world.firstSeenAt;
        worlds[id] = iso.slice(0, 10);
      }
    } else {
      console.warn(
        `sitemap:lastmod: ${error instanceof Error ? error.message : error}; using lastSeenAt from worlds.json`,
      );
      const fallback = fallbackFromLastSeenAt(store);
      worlds = fallback.worlds;
      source = fallback.source;
    }
  }

  let home = "";
  for (const day of Object.values(worlds)) {
    if (day > home) home = day;
  }

  const missing = ids.filter((id) => !worlds[id]);
  if (missing.length > 0) {
    throw new Error(`still missing lastmod for ${missing.length} worlds`);
  }

  const payload = {
    home,
    worlds,
    source,
  };

  const json = `${JSON.stringify(payload, null, 2)}\n`;
  fs.writeFileSync(outPath, json);
  console.log(
    `wrote ${outPath} (${ids.length} worlds, home ${home}, source: ${source})`,
  );
}

main();