#!/usr/bin/env node
// ============================================================================
// DEXTA EXTENSIONS — provider integration test (Vega-র test-providers.js এর সমতুল্য)
//
// প্রতিটা এক্সটেনশনের পুরো চেইন চালিয়ে দেখে আসলেই কাজ করে কি না:
//
//   catalog → posts → meta → (episodes) → stream      (+ search)
//
// যেকোনো ধাপ ভাঙলে কোন ধাপে, কী এরর, কত সেকেন্ড লেগেছে — সব রিপোর্টে আসে।
// রেজাল্ট যায় দুটো জায়গায়:
//   • health.json        → অ্যাপ repo.json দিয়ে পড়ে "Working / Failed" দেখায়
//   • PROVIDER-STATUS.md → রিপোর হোমপেজে টেবিল (GitHub Actions নিজে কমিট করে)
//
// ব্যবহার:
//   node tests/test-providers.js                      # সব এক্সটেনশন
//   node tests/test-providers.js --provider=moviebox # একটা
//   node tests/test-providers.js --verbose            # প্রতিটা রিকোয়েস্ট দেখায়
//   node tests/test-providers.js --report-only        # কখনো exit 1 করবে না
//   node tests/test-providers.js --timeout=90         # প্রতি ধাপে সেকেন্ড
// ============================================================================
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { loadProvider, createProviderContext, ROOT } = require("./lib/runtime");
const {
  checkPosts,
  checkInfo,
  checkEpisodes,
  checkStreams,
  checkCatalog,
  deriveSearchQuery,
} = require("./lib/schema");
const { statusMarkdown } = require("./lib/report");

// --------------------------------------------------------------------- args
const args = process.argv.slice(2);
const flag = (name, def = null) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return def;
  if (hit === `--${name}`) return true;
  return hit.slice(name.length + 3);
};
const has = (name) => args.some((a) => a === `--${name}` || a.startsWith(`--${name}=`));

const VERBOSE = !!flag("verbose", false);
const REPORT_ONLY = !!has("report-only");
const STAGE_TIMEOUT = Math.max(10, Number(flag("timeout", 60)) || 60) * 1000;
const ONLY = flag("provider", null);
const SEARCH_QUERY = flag("query", null);
const SKIP_STREAM = !!has("skip-stream");
const HEALTH_FILE = path.join(ROOT, flag("health", "health.json"));
const STATUS_FILE = path.join(ROOT, "PROVIDER-STATUS.md");

const T0 = Date.now();
const stamp = (ms) => `${(ms / 1000).toFixed(1)}s`;

function log(msg) {
  console.log(msg);
}
function vlog(msg) {
  if (VERBOSE) console.log("   " + msg);
}

/** নেটওয়ার্ক এরর না প্রোভাইডার এরর — অ্যাপে ইউজার কী দেখবে সেটা এতে বদলায়। */
function classify(error) {
  const m = String((error && error.message) || error || "");
  if (/AbortError|aborted|timeout|timed out/i.test(m)) return "timeout";
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|getaddrinfo|network|fetch failed|socket/i.test(m))
    return "network";
  if (/এনভায়রনমেন্ট|openWebView|WAF|captcha|cloudflare|429|403/i.test(m)) return "blocked";
  return "provider";
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ------------------------------------------------------------------ provider
function providerDirs() {
  const dir = path.join(ROOT, "providers");
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (d) =>
        d.isDirectory() &&
        !d.name.startsWith(".") &&
        fs.existsSync(path.join(dir, d.name, "provider.json")),
    )
    .map((d) => d.name);
}

/**
 * এক ধাপ চালায়: টাইমআউট + অ্যাবরট + পুনরায় চেষ্টা (১ বার)।
 * প্রতিটা ধাপের ফল আলাদা করে রিপোর্টে যায়, তাই "কোথায় ভাঙল" সবসময় স্পষ্ট।
 */
async function stage(record, name, fn, { retries = 1, validate = null } = {}) {
  const startedAt = Date.now();
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error("timeout")), STAGE_TIMEOUT);
    try {
      if (attempt > 0) {
        vlog(`${name}: পুনরায় চেষ্টা (${attempt})`);
        await sleep(1500);
      }
      const value = await fn(ctrl.signal);
      const verdict = validate ? validate(value) : { ok: true, issues: [] };
      const ms = Date.now() - startedAt;
      const detail = verdict.ok
        ? summarize(name, value, verdict)
        : (verdict.issues || []).join("; ");
      record.stages.push({
        name,
        ok: verdict.ok,
        ms,
        attempts: attempt + 1,
        detail,
        issues: verdict.ok ? undefined : verdict.issues,
      });
      if (!verdict.ok) {
        record.failedStage = name;
        record.error = detail;
        record.errorKind = "shape";
        log(`      ✗ ${name} — ${detail} (${stamp(ms)})`);
        return { ok: false, value, verdict };
      }
      vlog(`${name} ✔ ${detail} (${stamp(ms)})`);
      log(`      ✓ ${name} — ${detail} (${stamp(ms)})`);
      return { ok: true, value, verdict };
    } catch (e) {
      lastError = e;
      if (VERBOSE) vlog(`${name} এরর: ${e && e.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  const ms = Date.now() - startedAt;
  const message = String((lastError && lastError.message) || lastError || "unknown error")
    .replace(/\s+/g, " ")
    .slice(0, 300);
  record.stages.push({ name, ok: false, ms, attempts: retries + 1, detail: message, issues: [message] });
  record.failedStage = record.failedStage || name;
  record.error = message;
  record.errorKind = classify(lastError);
  log(`      ✗ ${name} — ${message} (${stamp(ms)})`);
  return { ok: false, error: lastError };
}

function summarize(name, value, verdict) {
  switch (name) {
    case "catalog":
      return `${value.length} ফিল্টার`;
    case "posts":
      return `${value.length} পোস্ট (${verdict.valid || 0} বৈধ)`;
    case "search":
      return `${value.length} ফলাফল`;
    case "meta":
      return `"${String(value.title).slice(0, 40)}" · ${verdict.direct || 0} direct · ${verdict.episodic || 0} season`;
    case "episodes":
      return `${value.length} এপিসোড`;
    case "streams":
      return `${value.length} স্ট্রিম (${[...new Set(value.map((s) => s.quality).filter(Boolean))].join("/") || "—"})`;
    default:
      return `${Array.isArray(value) ? value.length + " আইটেম" : "ok"}`;
  }
}

function pick(items, hint) {
  if (!Array.isArray(items) || !items.length) return null;
  if (hint === "first") return items[0];
  if (hint === "last") return items[items.length - 1];
  // ডিটারমিনিস্টিক "র‍্যান্ডম": CI-তে একই ফল রিপ্রোডিউস করা যায়
  const seed = Number(flag("seed", 0)) || 0;
  return items[Math.abs(seed) % items.length];
}

async function runProvider(id) {
  const startedAt = Date.now();
  const record = {
    id,
    name: id,
    version: "",
    status: "failed",
    checkedAt: new Date().toISOString(),
    durationMs: 0,
    failedStage: null,
    error: null,
    errorKind: null,
    stages: [],
    samples: {},
  };
  log(`\n▶ ${id}`);
  const dir = path.join(ROOT, "providers", id);

  // ---- ধাপ ০: লোড (সিনট্যাক্স / ফাইল / vendor) -----------------------------
  let provider;
  try {
    provider = loadProvider(dir);
  } catch (e) {
    record.failedStage = "runtime";
    record.error = String(e.message || e);
    record.errorKind = "runtime";
    record.stages.push({ name: "runtime", ok: false, ms: Date.now() - startedAt, detail: record.error });
    log(`      ✗ runtime — ${record.error}`);
    record.durationMs = Date.now() - startedAt;
    return record;
  }
  record.name = provider.meta.name || id;
  record.version = String(provider.meta.version || "");
  if (provider.loadErrors.length) {
    record.failedStage = "runtime";
    record.error = provider.loadErrors.join(" | ");
    record.errorKind = "runtime";
    record.stages.push({ name: "runtime", ok: false, ms: Date.now() - startedAt, detail: record.error });
    log(`      ✗ runtime — ${record.error}`);
    record.durationMs = Date.now() - startedAt;
    return record;
  }
  record.stages.push({ name: "runtime", ok: true, ms: Date.now() - startedAt, detail: `${Object.keys(provider.modules).length} মডিউল` });
  log(`      ✓ runtime — ${Object.keys(provider.modules).length} মডিউল`);

  const ctx = createProviderContext(id, { fetch: providerFetch(record) });
  const call = (method, payload) => provider.call(method, payload, ctx);

  // ---- ধাপ ১: settings (থাকলে) -------------------------------------------
  if (provider.settings.getSettingsSchema) {
    await stage(record, "settings", async () => provider.settings.getSettingsSchema({ providerValue: id, providerContext: ctx }), {
      retries: 0,
      validate: (v) => ({
        ok: Array.isArray(v),
        issues: Array.isArray(v) ? [] : ["settings: array নয়"],
      }),
    });
  }

  // ---- ধাপ ২: catalog ------------------------------------------------------
  const catRes = await stage(record, "catalog", () => call("catalog", {}), {
    validate: checkCatalog,
  });
  if (!catRes.ok) return finish(record, startedAt);
  const catalog = Array.isArray(catRes.value) ? catRes.value : [];
  const usableFilters = catalog.filter((c) => c && typeof c.filter === "string");
  // প্রথম ফিল্টার প্রায়ই "/" হয় (হোমপেজ) — সেটাই সেরা স্মোক টেস্ট
  const chosen =
    pick(usableFilters.filter((c) => c.filter === "" || c.filter === "/"), "first") ||
    usableFilters[0] ||
    { title: "home", filter: "" };
  record.samples.filter = chosen.filter;

  // ---- ধাপ ৩: posts --------------------------------------------------------
  const postsRes = await stage(
    record,
    "posts",
    () => call("posts", { filter: chosen.filter, page: 1 }),
    { validate: checkPosts },
  );
  if (!postsRes.ok) return finish(record, startedAt);
  const posts = postsRes.value;
  const post = pick(posts, flag("post", null));
  record.samples.post = { title: post.title, link: post.link };

  // ---- ধাপ ৪: search (যদি প্রোভাইডারে থাকে) -------------------------------
  if (provider.posts.getSearchPosts) {
    const query = SEARCH_QUERY || deriveSearchQuery(post.title);
    const searchRes = await stage(
      record,
      "search",
      () => call("search", { searchQuery: query, page: 1 }),
      { validate: checkPosts },
    );
    // সার্চ ভাঙা = পুরো প্রোভাইডার ভাঙা নয়: অ্যাপে সার্চ আবার বিল্ট-ইন
    // ক্লায়েন্টে ফলব্যাক করে, তাই এটা warning — hard fail নয়।
    if (!searchRes.ok) {
      record.warnings = record.warnings || [];
      record.warnings.push({ stage: "search", error: record.error });
      record.failedStage = null;
      record.error = null;
      log("      ! search — ফলব্যাক: অ্যাপের বিল্ট-ইন সার্চ ব্যবহার হবে");
    }
  }

  // ---- ধাপ ৫: meta ---------------------------------------------------------
  const metaRes = await stage(record, "meta", () => call("meta", { link: post.link }), {
    validate: checkInfo,
  });
  if (!metaRes.ok) return finish(record, startedAt);
  const info = metaRes.value;
  record.samples.meta = { title: info.title, type: info.type };

  // ---- ধাপ ৬: playback প্রার্থী (episodes বা direct) ----------------------
  // একাধিক প্রার্থী রাখি: প্রথম লিংকের এক্সট্রাক্টর ভাঙা থাকলেও প্রোভাইডার
  // আসলে কাজ করতে পারে — অ্যাপও ইউজারকে সার্ভার লিস্ট দেয়, তাই ৩টা পর্যন্ত
  // চেষ্টা করা হয় (নাহলে ভুল "ভাঙা" রিপোর্ট আসে)।
  const candidates = [];
  const seasons = (info.linkList || []).filter((l) => l && l.episodesLink);
  if ((info.type === "series" || seasons.length) && seasons.length && provider.episodes.getEpisodes) {
    const season = pick(seasons, flag("season", null));
    const epsRes = await stage(
      record,
      "episodes",
      () => call("episodes", { url: season.episodesLink }),
      { validate: checkEpisodes },
    );
    if (!epsRes.ok) return finish(record, startedAt);
    for (const ep of epsRes.value.slice(0, 3)) {
      candidates.push({ link: ep.link, type: "series", episode: ep.title });
    }
    record.samples.episode = pick(epsRes.value, flag("episode", null)).title;
  }
  const direct = (info.linkList || []).flatMap((l) => (l && l.directLinks) || []);
  for (const d of direct) {
    if (d && d.link) candidates.push({ link: d.link, type: d.type || info.type || "movie", episode: d.title });
  }
  if (!candidates.length) {
    record.failedStage = "playback";
    record.error = "প্লেব্যাক লিংক পাওয়া যায়নি (না episodesLink, না directLinks)";
    record.errorKind = "shape";
    record.stages.push({ name: "playback", ok: false, ms: 0, detail: record.error });
    log(`      ✗ playback — ${record.error}`);
    return finish(record, startedAt);
  }

  // ---- ধাপ ৭: stream (প্রয়োজনে একাধিক প্রার্থী) --------------------------
  if (!SKIP_STREAM) {
    const tries = Math.min(candidates.length, Math.max(1, Number(flag("attempts", 3)) || 3));
    let ok = false;
    let lastKind = null;
    for (let i = 0; i < tries && !ok; i++) {
      const c = candidates[i];
      if (i > 0) vlog(`stream: ${i + 1} নম্বর প্রার্থী চেষ্টা (${String(c.episode || "").slice(0, 40)})`);
      const res = await stage(record, i === 0 ? "streams" : `streams#${i + 1}`, () =>
        call("stream", { link: c.link, type: c.type }),
      { validate: checkStreams, retries: 0 });
      ok = res.ok;
      if (ok) {
        record.samples.playback = { type: c.type, episode: c.episode };
        record.samples.streams = res.value.slice(0, 5).map((s) => ({
          server: s.server,
          type: s.type,
          quality: s.quality || "",
        }));
      } else {
        lastKind = record.errorKind;
      }
    }
    if (!ok) {
      // WAF solver / Cloudflare চ্যালেঞ্জ = প্রোভাইডারের দোষ নয়, টেস্ট হার্নেসের সীমা।
      // অ্যাপে openWebView আছে, তাই এটা "degraded" — "failed" নয়।
      if (lastKind === "blocked") {
        record.status = "degraded";
        record.degradedNote = "WAF/Cloudflare চ্যালেঞ্জ — অ্যাপে openWebView দিয়ে সমাধান হয়";
        return finish(record, startedAt);
      }
      return finish(record, startedAt);
    }
  }

  record.status = "working";
  return finish(record, startedAt);
}

function finish(record, startedAt) {
  record.durationMs = Date.now() - startedAt;
  if (record.status !== "working") {
    record.status =
      record.failedStage === "streams" || record.failedStage === "episodes" ? "degraded" : "failed";
  }
  if (record.status === "working" && Array.isArray(record.warnings) && record.warnings.length) {
    record.status = "degraded";
    record.degradedNote =
      record.degradedNote || record.warnings.map((w) => `${w.stage}: ${String(w.error).slice(0, 80)}`).join(" · ");
  }
  const icon = record.status === "working" ? "✅" : record.status === "degraded" ? "⚠️" : "❌";
  log(
    `   ${icon} ${record.name} v${record.version} — ${record.status.toUpperCase()} ` +
      `(${stamp(record.durationMs)}${record.failedStage ? ", ধাপ: " + record.failedStage : ""})` +
      (record.degradedNote ? `\n      ↳ ${record.degradedNote}` : ""),
  );
  return record;
}

/** প্রতিটা রিকোয়েস্ট গুনে রাখি — কোন হোস্টে ট্রাফিক গেল রিপোর্টে দেখা যাবে। */
function providerFetch(record) {
  record.hosts = record.hosts || {};
  return async (input, init) => {
    const url = typeof input === "string" ? input : input && input.url;
    try {
      const host = new URL(url).host;
      record.hosts[host] = (record.hosts[host] || 0) + 1;
    } catch {}
    if (VERBOSE) log(`         → ${(init && init.method) || "GET"} ${String(url).slice(0, 120)}`);
    return globalThis.fetch(input, init);
  };
}

// ------------------------------------------------------------------- reports
function writeHealth(results, all) {
  let previous = { schema: 1, providers: {} };
  if (fs.existsSync(HEALTH_FILE)) {
    try {
      previous = JSON.parse(fs.readFileSync(HEALTH_FILE, "utf8"));
    } catch {}
  }
  const providers = { ...(previous.providers || {}) };
  for (const r of results) {
    providers[r.id] = {
      id: r.id,
      name: r.name,
      version: r.version,
      status: r.status,
      checkedAt: r.checkedAt,
      durationMs: r.durationMs,
      failedStage: r.failedStage,
      error: r.error,
      errorKind: r.errorKind,
      degradedNote: r.degradedNote || null,
      warnings: r.warnings || [],
      stages: r.stages,
      samples: r.samples,
      hosts: r.hosts || {},
    };
  }
  const health = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    providers,
  };
  fs.writeFileSync(HEALTH_FILE, JSON.stringify(health, null, 2) + "\n");
  log(`\nhealth.json লেখা হয়েছে (${Object.keys(providers).length} প্রোভাইডার)`);
  return providers;
}

function stepSummary(results) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  const lines = ["## DEXTA provider test", "", "| Provider | Status | ধাপ | সময় |", "|---|---|---|---|"];
  for (const r of Object.values(results)) {
    const icon = r.status === "working" ? "✅" : r.status === "degraded" ? "⚠️" : "❌";
    lines.push(
      `| ${r.name} v${r.version} | ${icon} ${r.status} | ${r.failedStage ? "✗ " + r.failedStage + " — " + String(r.error || "").slice(0, 80) : "সব ঠিক"} | ${(r.durationMs / 1000).toFixed(1)}s |`,
    );
  }
  lines.push("");
  const failed = Object.values(results).filter((r) => r.status === "failed");
  if (failed.length) {
    lines.push("### কী ঠিক করতে হবে");
    for (const r of failed) {
      lines.push(`- **${r.name}**: \`${r.failedStage}\` — ${r.error}`);
    }
    lines.push("");
  }
  fs.appendFileSync(file, lines.join("\n") + "\n");
}

// ---------------------------------------------------------------------- main
(async () => {
  const all = providerDirs();
  const targets = ONLY ? all.filter((id) => id === ONLY) : all;
  if (!targets.length) {
    console.error(`প্রোভাইডার পাওয়া যায়নি${ONLY ? ": " + ONLY : ""}`);
    process.exit(1);
  }
  log(`DEXTA provider test — ${targets.length} এক্সটেনশন, প্রতি ধাপে ${STAGE_TIMEOUT / 1000}s টাইমআউট`);

  const results = {};
  for (const id of targets) {
    // একটা প্রোভাইডার ক্র্যাশ করলেও বাকিগুলো টেস্ট হবে
    try {
      results[id] = await runProvider(id);
    } catch (e) {
      results[id] = {
        id,
        name: id,
        version: "",
        status: "failed",
        checkedAt: new Date().toISOString(),
        durationMs: Date.now() - T0,
        failedStage: "runner",
        error: String((e && e.message) || e),
        errorKind: "runner",
        stages: [],
        samples: {},
      };
      log(`   ❌ ${id} — runner crash: ${results[id].error}`);
    }
  }

  // health.json এ আগের রানের ফলও থাকে — টেবিলটাও তাই সম্পূর্ণ রাখি
  const allProviders = writeHealth(Object.values(results), all);
  fs.writeFileSync(STATUS_FILE, statusMarkdown(allProviders));
  stepSummary(results);

  log("\n=== সারসংক্ষেপ ===");
  for (const r of Object.values(results)) {
    const icon = r.status === "working" ? "✅" : r.status === "degraded" ? "⚠️" : "❌";
    log(`${icon} ${r.id.padEnd(14)} ${r.status.padEnd(9)} ${stamp(r.durationMs).padStart(6)}${r.failedStage ? "  ← " + r.failedStage : ""}`);
  }

  const broken = Object.values(results).filter((r) => r.status === "failed");
  if (broken.length && !REPORT_ONLY) {
    log(`\n${broken.length} এক্সটেনশন ভাঙা — উপরের ধাপ দেখে ঠিক করুন (অথবা --report-only দিয়ে শুধু রিপোর্ট)।`);
    process.exit(1);
  }
  log("\nসম্পন্ন ✔");
})().catch((e) => {
  console.error("runner failed:", e);
  process.exit(1);
});
