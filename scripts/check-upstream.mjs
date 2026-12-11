#!/usr/bin/env node
// Checks the upstream data sources for a new patch and, with --apply, bumps
// the pins the build uses. Run by .github/workflows/upstream-data.yml every
// 15 minutes; also safe to run by hand.
//
//   node scripts/check-upstream.mjs                 report only
//   node scripts/check-upstream.mjs --compare-ref R also report whether ref R
//                                                   (e.g. the open update PR's
//                                                   branch) already has these pins
//   node scripts/check-upstream.mjs --apply CUR_TAG=1.0.1 POB_REF=<sha>
//                                                   rewrite the pins
//
// Sources (only git is used, no API tokens needed):
//   - GGG's tree export: a new version tag (1.0.1, 1.1.0, ...) means a patch.
//   - Path of Building PoE2: its default branch moves often, so a new commit
//     only counts when it touches the files prepare-gems.mjs reads.
//
// Report mode writes key=value lines to $GITHUB_OUTPUT when it is set.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_SH = "scripts/prepare-data.sh";
const GEMS_MJS = "scripts/prepare-gems.mjs";
const EXPORT_REPO = "https://github.com/grindinggear/poe2-skilltree-export.git";
const POB_REPO = "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git";
// Keep in step with SPARSE in prepare-gems.mjs.
const POB_PATHS = ["src/Data/Gems.lua", "src/Data/Skills", "src/Data/Uniques"];

const TAG_RE = /^\d+(\.\d+){1,3}$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const PINS = {
  CUR_TAG: { file: DATA_SH, re: /(CUR_TAG="\$\{CUR_TAG:-)([^}]+)(\}")/, valid: TAG_RE },
  POB_REF: { file: GEMS_MJS, re: /(process\.env\.POB_REF \|\| ")([0-9a-f]{40})(")/, valid: SHA_RE },
};

const git = (...args) => execFileSync("git", args, { stdio: ["ignore", "pipe", "inherit"] }).toString();

function readPins(readFile) {
  const out = {};
  for (const [k, p] of Object.entries(PINS)) {
    const m = readFile(p.file).match(p.re);
    if (!m) throw new Error(`could not find ${k} in ${p.file}`);
    out[k] = m[2];
  }
  return out;
}
const fromDisk = (f) => readFileSync(join(APP, f), "utf8");

function cmpVersion(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

function latestExportTag() {
  const tags = git("ls-remote", "--tags", "--refs", EXPORT_REPO)
    .split("\n")
    .map((l) => l.split("refs/tags/")[1])
    .filter((t) => t && TAG_RE.test(t));
  if (!tags.length) throw new Error("no version tags on the export repo");
  return tags.sort(cmpVersion).at(-1);
}

function pobHead() {
  const sha = git("ls-remote", POB_REPO, "HEAD").split(/\s/)[0];
  if (!SHA_RE.test(sha)) throw new Error("could not read PoB HEAD");
  return sha;
}

// Files under POB_PATHS that differ between two PoB commits. Fetches only the
// two commits' trees (no blobs, no history), so it stays cheap.
function pobDataChanges(from, to) {
  const dir = mkdtempSync(join(tmpdir(), "pob-"));
  try {
    git("init", "--quiet", dir);
    git("-C", dir, "fetch", "--quiet", "--depth", "1", "--filter=blob:none", POB_REPO, from, to);
    return git("-C", dir, "diff", "--name-only", from, to, "--", ...POB_PATHS).split("\n").filter(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function apply(values) {
  for (const [k, v] of Object.entries(values)) {
    const p = PINS[k];
    if (!p) throw new Error(`unknown pin ${k}`);
    if (!p.valid.test(v)) throw new Error(`refusing ${k}=${JSON.stringify(v)}`);
    const src = fromDisk(p.file);
    if (!p.re.test(src)) throw new Error(`could not find ${k} in ${p.file}`);
    writeFileSync(join(APP, p.file), src.replace(p.re, (_, a, _old, c) => a + v + c));
    console.log(`${k} -> ${v}`);
  }
}

function report(compareRef) {
  const pinned = readPins(fromDisk);
  const next = { ...pinned };
  const notes = [];

  const tag = latestExportTag();
  if (cmpVersion(tag, pinned.CUR_TAG) > 0) {
    next.CUR_TAG = tag;
    notes.push(`- **Passive tree**: GGG's export has tag \`${tag}\` (was \`${pinned.CUR_TAG}\`).`);
    const [a, b] = [pinned.CUR_TAG, tag].map((t) => t.split(".").slice(0, 2).join("."));
    if (a !== b)
      notes.push(`  - This is a new ${b} release. The UI still labels the tree "Patch ${a}", and the "changed" diff is still against the old PREV_TAG. Both may need a manual follow-up.`);
  }

  const head = pobHead();
  if (head !== pinned.POB_REF) {
    const files = pobDataChanges(pinned.POB_REF, head);
    if (files.length) {
      next.POB_REF = head;
      const list = files.slice(0, 15).map((f) => `  - \`${f}\``).join("\n");
      const more = files.length > 15 ? `\n  - ...and ${files.length - 15} more` : "";
      notes.push(
        `- **Gems / uniques**: Path of Building's data changed in ${files.length} file(s) ` +
          `([compare](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/compare/${pinned.POB_REF}...${head})):\n${list}${more}`,
      );
    }
  }

  const changed = next.CUR_TAG !== pinned.CUR_TAG || next.POB_REF !== pinned.POB_REF;
  let alreadyProposed = false;
  if (changed && compareRef) {
    try {
      const there = readPins((f) => git("show", `${compareRef}:${f}`));
      alreadyProposed = there.CUR_TAG === next.CUR_TAG && there.POB_REF === next.POB_REF;
    } catch {
      // ref missing: nothing proposed yet
    }
  }

  console.log(JSON.stringify({ pinned, next, changed, alreadyProposed }, null, 2));
  if (notes.length) console.log(notes.join("\n"));

  if (process.env.GITHUB_OUTPUT) {
    const lines = [
      `changed=${changed && !alreadyProposed}`,
      `cur_tag=${next.CUR_TAG}`,
      `pob_ref=${next.POB_REF}`,
      `notes<<NOTES_EOF\n${notes.join("\n")}\nNOTES_EOF`,
    ];
    appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
  }
}

const args = process.argv.slice(2);
if (args[0] === "--apply") {
  apply(Object.fromEntries(args.slice(1).map((a) => a.split("=", 2))));
} else {
  const i = args.indexOf("--compare-ref");
  report(i >= 0 ? args[i + 1] : undefined);
}
