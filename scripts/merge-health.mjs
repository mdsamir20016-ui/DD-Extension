#!/usr/bin/env node
// ============================================================================
// DEXTA EXTENSIONS — health.json merge
//
// test-providers.yml প্রতিটা প্রোভাইডার আলাদা (matrix) জবে টেস্ট করে, প্রতিটা
// জব নিজের health.json artifact আপলোড করে। এই স্ক্রিপ্ট সেগুলো জোড়া দিয়ে
// একটাই health.json + PROVIDER-STATUS.md বানায় — CI সেটা কমিট করে।
//
// ব্যবহার:
//   node scripts/merge-health.mjs health-parts
// ============================================================================
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { statusMarkdown } = require("../tests/lib/report.js");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const partsDir = path.resolve(ROOT, process.argv[2] || "health-parts");
const HEALTH = path.join(ROOT, "health.json");
const STATUS = path.join(ROOT, "PROVIDER-STATUS.md");

let base = { schema: 1, providers: {} };
if (fs.existsSync(HEALTH)) {
  try {
    base = JSON.parse(fs.readFileSync(HEALTH, "utf8"));
  } catch {}
}
if (!fs.existsSync(partsDir)) {
  console.error(`parts ফোল্ডার নেই: ${partsDir}`);
  process.exit(1);
}

const files = fs
  .readdirSync(partsDir, { recursive: true })
  .map((f) => path.join(partsDir, String(f)))
  .filter((f) => f.endsWith(".json") && fs.statSync(f).isFile());

let merged = 0;
for (const file of files) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.warn(`বাতিল ${file}: ${e.message}`);
    continue;
  }
  for (const [id, entry] of Object.entries(data.providers || {})) {
    base.providers[id] = entry;
    merged++;
    console.log(`+ ${id} → ${entry.status} (v${entry.version})`);
  }
}
if (!merged) {
  console.warn("কোনো ফলাফল মেলানো যায়নি — health.json অপরিবর্তিত");
  process.exit(0);
}

base.schema = 1;
base.generatedAt = new Date().toISOString();
fs.writeFileSync(HEALTH, JSON.stringify(base, null, 2) + "\n");
fs.writeFileSync(STATUS, statusMarkdown(base.providers));
console.log(`health.json + PROVIDER-STATUS.md আপডেট — ${merged} এন্ট্রি`);
