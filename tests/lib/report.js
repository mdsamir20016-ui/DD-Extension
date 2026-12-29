// ============================================================================
// DEXTA EXTENSIONS — PROVIDER-STATUS.md রিপোর্ট তৈরি
// test-providers.js (একক রান) আর scripts/merge-health.mjs (matrix merge) —
// দুজনেই একই ফরম্যাট ব্যবহার করে যাতে ফাইলটা বারবার না বদলায়।
// ============================================================================
"use strict";

const ICON = { working: "✅", degraded: "⚠️", failed: "❌" };
const LABEL = { working: "working", degraded: "degraded", failed: "failed" };

const escapeCell = (v) => String(v == null ? "" : v).replace(/\|/g, "/").replace(/\s+/g, " ").trim();

function stagesOf(provider) {
  return (provider.stages || [])
    .filter((s) => s.ok && !/#/.test(String(s.name)))
    .map((s) => s.name);
}

function statusCell(provider) {
  if (provider.status === "working") {
    const st = stagesOf(provider);
    return st.length ? st.join(" → ") : "সব ঠিক";
  }
  if (provider.degradedNote) return escapeCell(provider.degradedNote).slice(0, 120);
  const stage = provider.failedStage || "?";
  const err = provider.error ? " — " + escapeCell(provider.error).slice(0, 100) : "";
  return `✗ ${stage}${err}`;
}

function statusMarkdown(providers) {
  const list = Object.values(providers || {}).sort((a, b) =>
    String(a.id).localeCompare(String(b.id)),
  );
  const rows = list.map((p) => {
    const icon = ICON[p.status] || "❔";
    const when = p.checkedAt
      ? new Date(p.checkedAt).toISOString().replace("T", " ").slice(0, 16) + " UTC"
      : "—";
    const ms = Number(p.durationMs) || 0;
    return `| ${icon} | **${escapeCell(p.name || p.id)}** | ${escapeCell(p.version || "—")} | ${LABEL[p.status] || "?"} | ${statusCell(p)} | ${(ms / 1000).toFixed(1)}s | ${when} |`;
  });

  const counts = list.reduce((acc, p) => ((acc[p.status] = (acc[p.status] || 0) + 1), acc), {});
  const summary = ["working", "degraded", "failed"]
    .filter((k) => counts[k])
    .map((k) => `${ICON[k]} ${counts[k]} ${LABEL[k]}`)
    .join(" · ");

  return [
    "<!-- এই ফাইলটা CI নিজে লেখে — হাতে এডিট করবেন না -->",
    "<!-- .github/workflows/test-providers.yml → tests/test-providers.js -->",
    "# Provider status",
    "",
    summary ? `**${summary}**` : "_এখনো কোনো টেস্ট চলে নি_",
    "",
    "প্রতিদিন GitHub Actions আসল সাইটে গিয়ে প্রতিটা এক্সটেনশনের পুরো চেইন চালায়:",
    "`catalog → posts → meta → episodes → stream` (+ `search`)।",
    "",
    "| | Provider | Version | Status | Stages | Time | Last check |",
    "|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "### Status মানে কী",
    "",
    "| Status | অর্থ | অ্যাপে কী হয় |",
    "|---|---|---|",
    "| ✅ working | সব ধাপ ঠিক | এক্সটেনশন দিয়েই ব্রাউজ/স্ট্রিম |",
    "| ⚠️ degraded | ব্রাউজ/মেটা ঠিক, সার্চ বা প্লেব্যাক আংশিক | যেটা ভাঙা সেটায় বিল্ট-ইন ক্লায়েন্ট ফলব্যাক |",
    "| ❌ failed | কোনো ধাপেই কাজ করছে না | বিল্ট-ইন ক্লায়েন্ট (এক্সটেনশন নিষ্ক্রিয়) |",
    "",
    `সর্বশেষ আপডেট: ${new Date().toISOString()}`,
    "",
  ].join("\n");
}

module.exports = { statusMarkdown, ICON, escapeCell };
