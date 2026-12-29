// ============================================================================
// DEXTA EXTENSIONS — response validators
//
// Vega প্রোভাইডার API-র যে shape অ্যাপের VegaMap / Subject / Detail / Play
// বোঝে, ঠিক সেই shape-ই এখানে যাচাই করা হয়। কোনো ফিল্ড হারালে (যেমন `image`
// খালি হয়ে গেলে বা `linkList` না এলে) CI তখনই ধরে ফেলবে — ইউজার অ্যাপে
// খালি স্ক্রিন দেখার আগেই।
// ============================================================================
"use strict";

const isStr = (v) => typeof v === "string" && v.trim().length > 0;
const isArr = (v) => Array.isArray(v);

function checkPosts(posts) {
  const issues = [];
  if (!isArr(posts)) return { ok: false, issues: ["posts: array নয়"] };
  if (posts.length === 0) return { ok: false, issues: ["posts: খালি (0 আইটেম)"] };
  let good = 0;
  posts.forEach((p, i) => {
    const row = [];
    if (!p || typeof p !== "object") row.push("object নয়");
    else {
      if (!isStr(p.title)) row.push("title নেই");
      if (!isStr(p.link)) row.push("link নেই");
      if (!isStr(p.image)) row.push("image নেই");
    }
    if (row.length) {
      if (issues.length < 6) issues.push(`posts[${i}]: ${row.join(", ")}`);
    } else good++;
  });
  return { ok: good > 0, issues, valid: good, total: posts.length };
}

function checkInfo(info) {
  const issues = [];
  if (!info || typeof info !== "object") return { ok: false, issues: ["info: object নয়"] };
  if (!isStr(info.title)) issues.push("title নেই");
  if (!isStr(info.type)) issues.push("type নেই (movie/series)");
  if (!isArr(info.linkList) || info.linkList.length === 0) issues.push("linkList খালি");
  let direct = 0;
  let episodic = 0;
  for (const l of isArr(info.linkList) ? info.linkList : []) {
    if (!l || typeof l !== "object") continue;
    if (isStr(l.episodesLink)) episodic++;
    if (isArr(l.directLinks)) {
      for (const d of l.directLinks) if (d && isStr(d.link)) direct++;
    }
  }
  if (direct === 0 && episodic === 0) issues.push("কোনো directLinks বা episodesLink নেই (প্লেব্যাক সম্ভব নয়)");
  return { ok: issues.length === 0, issues, direct, episodic };
}

function checkEpisodes(list) {
  const issues = [];
  if (!isArr(list)) return { ok: false, issues: ["episodes: array নয়"] };
  if (list.length === 0) return { ok: false, issues: ["episodes: খালি"] };
  let good = 0;
  list.forEach((e, i) => {
    const row = [];
    if (!e || typeof e !== "object") row.push("object নয়");
    else {
      if (!isStr(e.title)) row.push("title নেই");
      if (!isStr(e.link)) row.push("link নেই");
    }
    if (row.length) {
      if (issues.length < 6) issues.push(`episodes[${i}]: ${row.join(", ")}`);
    } else good++;
  });
  return { ok: good > 0, issues, valid: good, total: list.length };
}

function checkStreams(list) {
  const issues = [];
  if (!isArr(list)) return { ok: false, issues: ["streams: array নয়"] };
  if (list.length === 0) return { ok: false, issues: ["streams: খালি (প্লেবল লিংক নেই)"] };
  let good = 0;
  list.forEach((s, i) => {
    const row = [];
    if (!s || typeof s !== "object") row.push("object নয়");
    else {
      if (!isStr(s.server)) row.push("server নেই");
      if (!isStr(s.link)) row.push("link নেই");
      if (!isStr(s.type)) row.push("type নেই (hls/mp4/mkv)");
      if (isStr(s.link) && !/^https?:\/\//i.test(s.link) && !/^[a-z]+:\/\//i.test(s.link)) {
        row.push("link http(s) নয়");
      }
    }
    if (row.length) {
      if (issues.length < 6) issues.push(`streams[${i}]: ${row.join(", ")}`);
    } else good++;
  });
  return { ok: good > 0, issues, valid: good, total: list.length };
}

function checkCatalog(cat) {
  const issues = [];
  if (!isArr(cat)) return { ok: false, issues: ["catalog: array নয়"] };
  if (cat.length === 0) return { ok: false, issues: ["catalog: খালি"] };
  const usable = cat.filter((c) => c && isStr(c.title) && c.filter !== undefined);
  if (!usable.length) issues.push("কোনো বৈধ {title, filter} এন্ট্রি নেই");
  return { ok: issues.length === 0, issues, usable: usable.length, total: cat.length };
}

/** পোস্টের টাইটেল থেকে পরিষ্কার সার্চ কোয়েরি (Vega-র হুবহু পদ্ধতি)। */
function deriveSearchQuery(title) {
  const cleaned = String(title || "")
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, " ")
    .replace(/\|.*$/, " ")
    .replace(
      /\b(480p|720p|1080p|2160p|4k|uhd|web[-\s.]?dl|webrip|bluray|hdrip|hdtc|hdts|dvdrip|x264|x265|hevc|avc|aac|ddp?\s?\d(?:\.\d)?|esubs?|msubs?|dual\s+audio|multi\s+audio|season\s*\d+|s\d{1,2}(?:e\d{1,2})?|ep?\s*\d+|hindi|english|tamil|telugu|malayalam|kannada|punjabi|bengali|marathi|gujarati)\b.*/i,
      " ",
    )
    .replace(/[:–—-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "avengers";
  return cleaned.split(" ").slice(0, 3).join(" ");
}

module.exports = {
  checkPosts,
  checkInfo,
  checkEpisodes,
  checkStreams,
  checkCatalog,
  deriveSearchQuery,
};
