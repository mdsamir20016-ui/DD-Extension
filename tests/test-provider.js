#!/usr/bin/env node
// ============================================================================
// DEXTA EXTENSIONS — এক প্রোভাইডারের ডিবাগ টেস্ট
//
// test-providers.js যেখানে "পাস/ফেল" বলে, এখানে সেটা "কেন" বলে:
// প্রতিটা HTTP রিকোয়েস্ট (URL + স্টেটাস + বডির শুরু), প্রতিটা ধাপের আউটপুট
// আর এরর স্ট্যাক — সব দেখা যায়।
//
// ব্যবহার:
//   node tests/test-provider.js moviebox
//   node tests/test-provider.js moviebox --post=2      # ৩ নম্বর পোস্ট বাছো
//   node tests/test-provider.js moviebox --no-stream   # স্ট্রিম ধাপ বাদ
//   node tests/test-provider.js moviebox --full-body   # বডির পুরো প্রথম ৪০০ অক্ষর
// ============================================================================
"use strict";

const path = require("node:path");
const { loadProvider, createProviderContext, ROOT } = require("./lib/runtime");

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith("--"));
if (!id) {
  console.error("ব্যবহার: node tests/test-provider.js <provider-id> [--no-stream] [--post=N]");
  process.exit(1);
}
const has = (n) => args.includes(`--${n}`);
const val = (n, d) => {
  const hit = args.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(n.length + 3) : d;
};
const BODY = has("full-body") ? 400 : 140;
const POST_INDEX = Number(val("post", 0)) || 0;

const short = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").slice(0, BODY);
const ms = (t) => `${Date.now() - t}ms`;

let requests = 0;
const fetchLogged = async (input, init) => {
  const url = typeof input === "string" ? input : input && input.url;
  const started = Date.now();
  const method = (init && init.method) || "GET";
  const res = await globalThis.fetch(input, init);
  requests++;
  console.log(`  ⇢ ${method} ${String(url).slice(0, 130)}`);
  console.log(`    ← ${res.status} ${res.statusText} (${ms(started)})`);
  if (process.env.SHOW_BODY === "1") {
    const clone = res.clone();
    const body = await clone.text().catch(() => "");
    console.log(`    ⋯ ${short(body)}`);
  }
  return res;
};

(async () => {
  const started = Date.now();
  console.log(`\n=== ${id} ===`);
  const provider = loadProvider(path.join(ROOT, "providers", id), { fetch: fetchLogged });
  console.log("মডিউল:", Object.keys(provider.modules).join(", ") || "(কিছুই নেই)");
  if (provider.loadErrors.length) {
    console.log("লোড এরর:", provider.loadErrors);
  }
  const ctx = createProviderContext(id, { fetch: fetchLogged });

  const step = async (label, fn) => {
    const t = Date.now();
    try {
      const out = await fn();
      console.log(`\n[${label}] ✔ ${ms(t)}`);
      return out;
    } catch (e) {
      console.log(`\n[${label}] ✘ ${ms(t)} — ${e && e.message}`);
      if (has("trace") && e && e.stack) console.log(e.stack.split("\n").slice(0, 8).join("\n"));
      throw e;
    }
  };

  const catalog = await step("catalog", () => provider.call("catalog", {}, ctx));
  console.log(
    "  ফিল্টার:",
    (catalog || []).map((c) => `${c.title} → ${JSON.stringify(c.filter)}`).join(" | "),
  );

  const filter = val("filter", ((catalog || [])[0] || {}).filter || "");
  const posts = await step("posts", () => provider.call("posts", { filter, page: 1 }, ctx));
  console.log(`  ${posts.length} পোস্ট`);
  posts.slice(0, 5).forEach((p, i) => console.log(`   ${i}. ${short(p.title)} — ${p.link}`));

  const post = posts[Math.min(POST_INDEX, posts.length - 1)];
  if (!post) throw new Error("পোস্ট নেই — এখানেই থামতে হচ্ছে");

  if (provider.posts.getSearchPosts) {
    const q = String(post.title).split(/[\[\(\|]/)[0].trim().split(" ").slice(0, 2).join(" ");
    try {
      const results = await step(`search(“${q}”)`, () =>
        provider.call("search", { searchQuery: q, page: 1 }, ctx),
      );
      console.log(`  ${results.length} ফলাফল`);
    } catch {
      console.log("  (সার্চ ব্যর্থ — অ্যাপের বিল্ট-ইন সার্চ ফলব্যাক করবে)");
    }
  }

  const info = await step("meta", () => provider.call("meta", { link: post.link }, ctx));
  console.log(`  ${info.title} · type=${info.type} · linkList=${(info.linkList || []).length}`);
  console.log(`  ছবি: ${short(info.image)}`);
  console.log(`  synopsis: ${short(info.synopsis)}`);

  let link = null;
  let type = info.type;
  const seasons = (info.linkList || []).filter((l) => l && l.episodesLink);
  if (seasons.length) {
    try {
      const eps = await step("episodes", () =>
        provider.call("episodes", { url: seasons[0].episodesLink }, ctx),
      );
      console.log(`  ${eps.length} এপিসোড — যেমন: ${short((eps[0] || {}).title)}`);
      link = (eps[0] || {}).link;
      type = "series";
    } catch {
      console.log("  (এপিসোড লিস্ট নেই — directLinks দিয়ে চেষ্টা)");
    }
  }
  if (!link) {
    const direct = (info.linkList || []).flatMap((l) => (l && l.directLinks) || []);
    console.log(`  directLinks: ${direct.length}`);
    direct.slice(0, 5).forEach((d, i) => console.log(`   ${i}. ${short(d.title)} — ${short(d.link)}`));
    link = (direct[0] || {}).link;
    type = (direct[0] || {}).type || info.type;
  }

  if (!has("no-stream") && link) {
    try {
      const streams = await step("stream", () => provider.call("stream", { link, type }, ctx));
      console.log(`  ${streams.length} স্ট্রিম:`);
      streams.slice(0, 8).forEach((s) =>
        console.log(`   • [${s.server}] ${s.quality || "?"} ${s.type} — ${short(s.link)}`),
      );
    } catch (e) {
      console.log(`  ✘ ${e.message}`);
    }
  }

  console.log(`\nমোট: ${requests} রিকোয়েস্ট, ${ms(started)}`);
})().catch((e) => {
  console.error(`\nব্যর্থ: ${e && e.message}`);
  process.exit(1);
});
