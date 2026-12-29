#!/usr/bin/env node
// ============================================================================
// DEXTA EXTENSIONS — URL checker (Vega-র check-urls.yml + url-checker.js এর সমতুল্য)
//
// কী করে:
//   1. urls.json এর প্রতিটা প্রোভাইডার ডোমেইনে GET করে রিডাইরেক্ট ফলো করে
//   2. ডোমেইন সরলে (পুরনো → নতুন) urls.json আপডেট করে
//   3. সাথে সাথে প্রোভাইডার কোডেও পুরনো ঠিকানা বদলে দেয় (আমাদের বান্ডলে
//      base URL হার্ডকোড করা থাকে) — push হলে build.yml নতুন version + sig দেবে
//   4. health.json এ যে হোস্টগুলো দেখা গেছে সেগুলোর DNS/HTTP রিচেবিলিটিও দেখে
//   5. শেষে রিপোর্ট: কোনটা ঠিক, কোনটা সরেছে, কোনটা ডেড
//
// ব্যবহার:
//   node .github/scripts/url-checker.js            # চেক + অটো-ফিক্স
//   node .github/scripts/url-checker.js --dry-run  # কিছু লিখবে না
//   node .github/scripts/url-checker.js --json     # মেশিন-রিডেবল রেজাল্ট
// ============================================================================
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const URLS_FILE = path.join(ROOT, "urls.json");
const HEALTH_FILE = path.join(ROOT, "health.json");
const REPORT_FILE = path.join(ROOT, "URL-STATUS.md");

const DRY = process.argv.includes("--dry-run");
const JSON_OUT = process.argv.includes("--json");
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const TIMEOUT = 20000;

const changed = [];   // { id, oldUrl, newUrl, patchedFiles }
const dead = [];      // { id, url, reason }
const notes = [];     // লোকাল রিপোর্ট লাইন

function originOf(u) {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
}

async function head(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    return { ok: res.ok || res.status < 500, status: res.status, finalUrl: res.url || url };
  } catch (e) {
    return { ok: false, status: 0, error: String(e.message || e), finalUrl: url };
  } finally {
    clearTimeout(timer);
  }
}

/** পুরনো হোস্টের বদলে নতুন হোস্ট প্রোভাইডারের সব ফাইলে বসায়। */
function patchProviderCode(id, oldHost, newHost) {
  const dir = path.join(ROOT, "providers", id);
  if (!fs.existsSync(dir)) return [];
  const patched = [];
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".js")) continue;
    const full = path.join(dir, file);
    const before = fs.readFileSync(full, "utf8");
    if (!before.includes(oldHost)) continue;
    const after = before.split(oldHost).join(newHost);
    if (!DRY) fs.writeFileSync(full, after);
    patched.push(`providers/${id}/${file}`);
  }
  return patched;
}

async function main() {
  if (!fs.existsSync(URLS_FILE)) {
    console.error("urls.json নেই");
    process.exit(1);
  }
  const urls = JSON.parse(fs.readFileSync(URLS_FILE, "utf8"));
  const results = [];

  for (const [id, entry] of Object.entries(urls)) {
    if (id.startsWith("_")) continue;
    const probeUrl = entry.url.replace(/\/$/, "") + (entry.probe || "/");
    process.stdout.write(`• ${id.padEnd(12)} ${entry.url} … `);
    const res = await head(probeUrl);
    if (!res.ok) {
      console.log(`✗ (${res.status || res.error})`);
      dead.push({ id, url: entry.url, reason: res.error || `HTTP ${res.status}` });
      results.push({ id, url: entry.url, ok: false, status: res.status, error: res.error || null });
      continue;
    }
    const finalOrigin = originOf(res.finalUrl);
    const oldOrigin = originOf(entry.url);
    if (finalOrigin && oldOrigin && finalOrigin !== oldOrigin) {
      console.log(`↻ ${oldOrigin} → ${finalOrigin}`);
      const oldHost = new URL(oldOrigin).host;
      const newHost = new URL(finalOrigin).host;
      const patched = patchProviderCode(id, oldHost, newHost);
      const oldUrl = entry.url;
      entry.url = finalOrigin;
      changed.push({ id, oldUrl, newUrl: finalOrigin, patchedFiles: patched });
      results.push({ id, url: entry.url, ok: true, moved: true, from: oldUrl, to: finalOrigin, patched });
      continue;
    }
    console.log(`✓ ${res.status}`);
    results.push({ id, url: entry.url, ok: true, status: res.status });
  }

  // ---- হোস্ট রিচেবিলিটি (health.json-এ যেগুলো দেখা গেছে) --------------------
  const hostReport = [];
  if (fs.existsSync(HEALTH_FILE)) {
    const health = JSON.parse(fs.readFileSync(HEALTH_FILE, "utf8"));
    const hosts = new Set();
    for (const p of Object.values(health.providers || {})) {
      for (const h of Object.keys(p.hosts || {})) hosts.add(h);
      for (const h of (urls[p.id] && urls[p.id].hosts) || []) hosts.add(h);
    }
    if (hosts.size) console.log("\nহোস্ট চেক:");
    for (const host of hosts) {
      const res = await head(`https://${host}/`);
      const reachable = res.ok || [401, 403, 404, 405, 429].includes(res.status);
      console.log(`  ${reachable ? "✓" : "✗"} ${host.padEnd(32)} ${res.status || res.error}`);
      hostReport.push({ host, status: res.status, reachable, error: res.error || null });
      if (!reachable && !dead.some((d) => d.url.includes(host))) {
        dead.push({ id: "host", url: `https://${host}`, reason: res.error || `HTTP ${res.status}` });
      }
    }
  }

  // ---- লেখা ---------------------------------------------------------------
  if (changed.length && !DRY) {
    fs.writeFileSync(URLS_FILE, JSON.stringify(urls, null, 2) + "\n");
  }

  const lines = [
    "<!-- CI নিজে লেখে: .github/scripts/url-checker.js -->",
    "# URL status",
    "",
    `শেষ চেক: ${new Date().toISOString()}`,
    "",
    "| Provider | URL | অবস্থা |",
    "|---|---|---|",
    ...results.map((r) => {
      const state = !r.ok ? "❌ ডেড" : r.moved ? `↻ ${r.from} → ${r.to}` : "✅ ঠিক";
      return `| ${r.id} | ${r.url} | ${state} |`;
    }),
    "",
  ];
  if (hostReport.length) {
    lines.push("## হোস্ট", "", "| Host | HTTP | অবস্থা |", "|---|---|---|");
    lines.push(...hostReport.map((h) => `| ${h.host} | ${h.status || "—"} | ${h.reachable ? "✅" : "❌"} |`));
    lines.push("");
  }
  if (dead.length) {
    lines.push("## মনোযোগ দরকার", "", ...dead.map((d) => `- **${d.id}** — ${d.url} — ${d.reason}`), "");
  }
  if (!DRY) fs.writeFileSync(REPORT_FILE, lines.join("\n"));

  // ---- CI আউটপুট ---------------------------------------------------------
  console.log(`\n=== সারসংক্ষেপ ===`);
  console.log(`সরে গেছে: ${changed.length} | ডেড: ${dead.length}`);
  if (changed.length) {
    console.log("\n### UPDATED_PROVIDERS_START ###");
    for (const c of changed) {
      console.log(`${c.id}|${c.oldUrl}|${c.newUrl}`);
      if (c.patchedFiles.length) console.log(`   কোড প্যাচ: ${c.patchedFiles.join(", ")}`);
    }
    console.log("### UPDATED_PROVIDERS_END ###");
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) fs.appendFileSync(summary, lines.join("\n") + "\n");
  if (JSON_OUT) console.log("\n" + JSON.stringify({ results, hostReport, dead, changed }, null, 2));

  // ডেড ডোমেইন থাকলে CI ফেল করি — কেউ যেন চোখে না পড়ে বাদ না দেয়
  if (dead.length) process.exitCode = 3;
}

main().catch((e) => {
  console.error("url-checker crashed:", e);
  process.exit(1);
});
