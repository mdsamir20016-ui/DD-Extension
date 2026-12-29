// ============================================================================
// DEXTA EXTENSIONS — build script (GitHub Actions ও লোকাল দুই জায়গায় চলে)
//
// কাজ:
//   1. providers/<id>/provider.json পড়ে প্রতিটা এক্সটেনশন বোঝে
//   2. মডিউল ফাইলের hash আগের .build-state.json-এর সাথে মিলিয়ে — ফাইল
//      বদলেছে কিন্তু version একই থাকলে AUTO-BUMP করে (2.17 → 2.18)
//   3. প্রতিটা ফাইলের sha256 (hex) হিসাব করে
//   4. প্রতিটা ফাইল ECDSA (P-256, SHA256withECDSA) দিয়ে SIGN করে —
//      private key আসে GitHub Secret "DEXTA_SIGN_KEY" থেকে (PKCS8 PEM)
//   5. repo.json জেনারেট করে — অ্যাপ raw link দিয়ে এটাই পড়ে
//
// লোকাল চালাতে:  DEXTA_SIGN_KEY=$(cat ../dexta-sign-key.pem) node scripts/build.mjs
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const STATE_FILE = path.join(ROOT, '.build-state.json');
const REPO_FILE = path.join(ROOT, 'repo.json');
const HEALTH_FILE = path.join(ROOT, 'health.json');

// tests/test-providers.js প্রতিদিন যে ফল লিখে যায় — অ্যাপ repo.json থেকে
// সেটাই পড়ে "Working / Failed / শেষ কবে চেক" দেখায় (নিজে টেস্ট না চালিয়েও)।
const health = fs.existsSync(HEALTH_FILE)
  ? JSON.parse(fs.readFileSync(HEALTH_FILE, 'utf8'))
  : { providers: {} };

const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
const fileHash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// ---- signature key ---------------------------------------------------------
const keyPem = (process.env.DEXTA_SIGN_KEY || '').trim();
if (!keyPem.includes('PRIVATE KEY')) {
  console.error('ERROR: DEXTA_SIGN_KEY env var নেই — GitHub Secret বা লোকাল env দিন');
  process.exit(1);
}
let signKey;
try {
  signKey = crypto.createPrivateKey(keyPem);
} catch (e) {
  console.error('ERROR: private key পড়া যায়নি: ' + e.message);
  process.exit(1);
}
const sign = (file) =>
  crypto.sign('sha256', fs.readFileSync(file), signKey).toString('base64');

// ---- bump helper: "2.17" -> "2.18" -----------------------------------------
function bumpVersion(v) {
  const m = String(v).trim().match(/^(.*?)(\d+)$/);
  return m ? m[1] + (Number(m[2]) + 1) : String(v) + '.1';
}

// ---- collect extensions ----------------------------------------------------
const providersDir = path.join(ROOT, 'providers');
const ids = fs.readdirSync(providersDir).filter((d) =>
  fs.statSync(path.join(providersDir, d)).isDirectory() &&
  fs.existsSync(path.join(providersDir, d, 'provider.json')));

const extensions = [];
const errors = [];
for (const id of ids) {
  const dir = path.join(providersDir, id);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'provider.json'), 'utf8'));
  if (meta.id !== id) {
    errors.push(`${id}: provider.json id (${meta.id}) ফোল্ডার নামের সাথে মেলে না`);
    continue;
  }
  const modules = [];
  let changed = false;
  for (const mod of meta.modules || []) {
    const rel = `providers/${id}/${mod}.js`;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`${id}: মডিউল ফাইল নেই — ${rel}`);
      continue;
    }
    const code = fs.readFileSync(abs, 'utf8');
    // সিনট্যাক্স যাচাই — ভাঙা JS push হলে বিল্ড ব্যর্থ হবে (রাতভর ভাঙা রিপো নয়)
    try {
      new vm.Script(code, { filename: rel });
    } catch (e) {
      errors.push(`${rel}: সিনট্যাক্স এরর — ${e.message}`);
      continue;
    }
    const h = fileHash(abs);
    const last = (state[rel] || {}).hash;
    if (last && last !== h && state[rel].version === meta.version) {
      console.log(`${id}: ${mod}.js বদলেছে — version auto-bump ${meta.version} ->`);
      meta.version = bumpVersion(meta.version);
    }
    modules.push({ name: mod, path: rel, sha256: h, sig: sign(abs) });
  }
  if (!modules.length) {
    errors.push(`${id}: কোনো বৈধ মডিউল নেই`);
    continue;
  }
  state[meta.id] = {};
  for (const m of modules) state[m.path] = { hash: m.sha256, version: meta.version };

  // vendor: repo-level একটাই cheerio build — প্রতিটা এক্সটেনশন এটা ব্যবহার করে
  const vendorRel = 'vendor/cheerio.js';
  const vendorAbs = path.join(ROOT, vendorRel);
  if (!fs.existsSync(vendorAbs)) {
    errors.push(`${vendorRel} নেই — এক্সটেনশন রানটাইমের জন্য দরকার`);
    continue;
  }
  state[vendorRel] = { hash: fileHash(vendorAbs), version: state[vendorRel]?.version || meta.version };

  fs.writeFileSync(path.join(dir, 'provider.json'), JSON.stringify(meta, null, 2) + '\n');
  extensions.push({
    id: meta.id,
    name: meta.name,
    version: meta.version,
    minAppVersion: meta.minAppVersion || 0,
    icon: meta.icon || '',
    hasSettings: !!meta.hasSettings,
    lang: meta.lang || '',
    type: meta.type || '',
    author: meta.author || '',
    modules,
    vendor: { path: vendorRel, sha256: fileHash(vendorAbs), sig: sign(vendorAbs) },
    // CI টেস্টের সর্বশেষ ফল (অ্যাপের Provider Manager এ ব্যাজ হিসেবে দেখায়)
    test: (() => {
      const h = (health.providers || {})[meta.id];
      if (!h) return null;
      return {
        status: h.status,
        checkedAt: h.checkedAt,
        durationMs: h.durationMs,
        failedStage: h.failedStage || null,
        note: h.degradedNote || null,
      };
    })(),
  });
  const h = (health.providers || {})[meta.id];
  const badge = h ? { working: '✅', degraded: '⚠️', failed: '❌' }[h.status] || '?' : '·';
  console.log(`OK  ${meta.id} v${meta.version}  (${modules.length} modules)  test:${badge} ${h ? h.status : 'অচেক'}`);
}

if (errors.length) {
  console.error('\nBUILD FAILED:');
  for (const e of errors) console.error('  ✗ ' + e);
  process.exit(1);
}

// ---- vendor hash state সব এক্সটেনশনের জন্য শেয়ার করা থাকুক ----------------
const vendorRel = 'vendor/cheerio.js';
for (const e of extensions) state[vendorRel] = state[vendorRel] || { hash: e.vendor.sha256 };

fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');

const repo = {
  repoVersion: 2,
  repoName: 'DEXTA EXTENSIONS',
  app: 'com.dexta.movie',
  updatedAt: new Date().toISOString(),
  extensions,
};
fs.writeFileSync(REPO_FILE, JSON.stringify(repo, null, 2) + '\n');
console.log(`\nrepo.json লেখা হয়েছে — ${extensions.length} extension, signed ✔`);
