#!/usr/bin/env node
// ============================================================================
// DEXTA EXTENSIONS — Vega থেকে প্রোভাইডার সিঙ্ক
//
// সমস্যা: আমাদের এক্সটেনশনগুলো আসলে Zenda-Cross/vega-providers এর বিল্ড করা
// ফাইল (movieBoxWeb, movies4u)। সাইট বদলালে Vega টিম সোর্স আপডেট করে dist/
// রিবিল্ড করে — আমরা ম্যানুয়ালি কপি করলে পিছিয়ে পড়ি (ঠিক এজন্যই MovieBox
// v2.17 ভাঙা ছিল: সাইট এখন /detail/ লিংক দেয়, v2.18 সেটা ঠিক করেছে)।
//
// এই স্ক্রিপ্ট Vega-র সর্বশেষ বিল্ড নামিয়ে আমাদের providers/<id>/ এ বসায়,
// version হেডার মিলিয়ে provider.json আপডেট করে। তারপর স্বাভাবিক build:
// hash → sign → repo.json।
//
// ব্যবহার:
//   node scripts/sync-vega.mjs                 # সব এক্সটেনশন
//   node scripts/sync-vega.mjs moviebox        # একটা
//   node scripts/sync-vega.mjs --check         # কিছু লিখবে না, শুধু পুরনো কি না বলবে
// ============================================================================
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CDN = (repo, p) =>
  `https://cdn.jsdelivr.net/gh/${repo}@main/${p}?t=${Date.now()}`;
const RAW = (repo, p) =>
  `https://raw.githubusercontent.com/${repo}/refs/heads/main/${p}`;

const args = process.argv.slice(2);
const CHECK_ONLY = args.includes("--check");
const only = args.filter((a) => !a.startsWith("--"));

const UA = "DEXTA-Extensions-Sync/1.0 (+github.com/mdsamir20016-ui/DD-Extension)";

async function grab(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${url}`);
  return await res.text();
}

async function fetchUpstreamFile(repo, repoPath) {
  let last;
  for (const url of [RAW(repo, repoPath), CDN(repo, repoPath)]) {
    try {
      return await grab(url);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/**
 * upstream ফাইলে আমাদের নিজের ছোট প্যাচ বসায় (provider.json → upstream.localReplacements)।
 * উদাহরণ: movies4u ডোমেইন-লিস্ট Vega-র urls.json এর বদলে আমাদের urls.json থেকে পড়বে —
 * তাহলে Vega টিম কিছু না করলেও আমরা ডোমেইন নিজে ঠিক করতে পারি।
 */
function applyLocalReplacements(id, mod, code, replacements) {
  if (!Array.isArray(replacements) || !replacements.length) return code;
  let out = code;
  for (const r of replacements) {
    if (!r || !r.from || r.to === undefined) continue;
    const before = out;
    out = out.split(r.from).join(r.to);
    // যে মডিউলগুলোতে স্ট্রিংটা থাকার কথা (r.modules) সেখানেই শুধু সতর্ক করি —
    // নাহলে যে ফাইলে কখনোই ছিল না সেটাও "ব্যর্থ" দেখাত
    const expected = !Array.isArray(r.modules) || r.modules.includes(mod);
    if (before === out && expected) {
      console.warn(` ! ${id}/${mod}.js: localReplacement প্রয়োগ হলো না (upstream নিজেই বদলেছে?) — ${r.from.slice(0, 60)}`);
    }
  }
  return out;
}

function versionOf(code) {
  const m = /@vega-version\s+([0-9][0-9A-Za-z.+-]*)/.exec(code || "");
  return m ? m[1] : null;
}

function compareVersions(a, b) {
  const pa = String(a).split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

const providersDir = path.join(ROOT, "providers");
const ids = fs
  .readdirSync(providersDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(providersDir, d.name, "provider.json")))
  .map((d) => d.name)
  .filter((id) => !only.length || only.includes(id));

let changed = 0;
let failed = 0;
const notes = [];

for (const id of ids) {
  const dir = path.join(providersDir, id);
  const metaFile = path.join(dir, "provider.json");
  const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
  const up = meta.upstream;
  if (!up || !up.repo || !up.provider) {
    console.log(`-  ${id}: provider.json এ "upstream" নেই — সিঙ্ক বাদ`);
    continue;
  }
  const modules = meta.modules || ["catalog", "posts", "meta", "episodes", "stream", "settings"];
  const fetched = {};
  let upstreamVersion = null;
  try {
    for (const mod of modules) {
      const code = await fetchUpstreamFile(up.repo, `dist/${up.provider}/${mod}.js`);
      if (!/@vega-provider|module\.exports|exports\./.test(code)) {
        throw new Error(`${mod}.js সন্দেহজনক (প্রোভাইডার বান্ডল মনে হচ্ছে না)`);
      }
      fetched[mod] = applyLocalReplacements(id, mod, code, up.localReplacements);
      upstreamVersion = upstreamVersion || versionOf(code);
    }
  } catch (e) {
    console.error(`✗  ${id}: upstream আনতে পারিনি — ${e.message}`);
    failed++;
    continue;
  }

  const localVersion = meta.version || "0";
  const isNewer = upstreamVersion ? compareVersions(upstreamVersion, localVersion) > 0 : false;
  const diffs = [];
  for (const [mod, code] of Object.entries(fetched)) {
    const file = path.join(dir, `${mod}.js`);
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    // শেষের newline/space তুলনা করি না — upstream ফরম্যাটিংয়ে অকারণ "বদলেছে" আসে
    if (before.trimEnd() !== code.trimEnd()) diffs.push(mod);
  }

  if (!diffs.length) {
    console.log(`=  ${id}: আগেই সর্বশেষ (v${localVersion})`);
    continue;
  }

  if (CHECK_ONLY) {
    console.log(
      `↑  ${id}: upstream v${upstreamVersion || "?"} vs লোকাল v${localVersion} — ${diffs.join(", ")} বদলেছে`,
    );
    changed++;
    continue;
  }

  for (const [mod, code] of Object.entries(fetched)) {
    fs.writeFileSync(path.join(dir, `${mod}.js`), code);
  }
  // লোকাল version কখনো কমবে না — build.mjs নিজেও bump করে
  if (upstreamVersion && (isNewer || compareVersions(upstreamVersion, localVersion) === 0)) {
    meta.version = upstreamVersion;
  }
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n");
  console.log(`↑  ${id}: ${diffs.join(", ")} আপডেট — v${localVersion} → v${meta.version}`);
  notes.push(`${id}: ${diffs.join(", ")} → v${meta.version}`);
  changed++;
}

console.log(
  `\n${CHECK_ONLY ? "চেক" : "সিঙ্ক"} সম্পন্ন — ${changed} পরিবর্তন${failed ? `, ${failed} ব্যর্থ` : ""}`,
);
if (notes.length) console.log(notes.map((n) => " • " + n).join("\n"));
if (failed && !CHECK_ONLY) process.exit(1);
if (CHECK_ONLY && changed) process.exit(2); // CI: আপডেট দরকার
