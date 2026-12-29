// ============================================================================
// DEXTA EXTENSIONS — Node runtime harness
//
// এই ফাইলটা অ্যাপের `assets/provider/runtime.js`-এর হুবহু Node সংস্করণ।
// অ্যাপে যা যা পাওয়া যায় — vendor cheerio, global fetch, providerContext
// (cheerio / axios / commonHeaders / kvStore / Aes) — সব এখানেও দেওয়া আছে,
// তাই CI-তে টেস্ট পাস মানে অ্যাপেও প্রোভাইডার চলবে (এবং উল্টোটাও)।
//
// ব্যবহার:
//   const { loadProvider, providerContext } = require("./lib/runtime");
//   const p = loadProvider("providers/moviebox");
//   await p.posts.getPosts({ filter: "", page: 1, providerContext });
// ============================================================================
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..", "..");
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

// ---------------------------------------------------------------------------
// cheerio (vendor/cheerio.js — অ্যাপও ঠিক এই ফাইলটাই লোড করে)
// ---------------------------------------------------------------------------
let cheerioCache = null;
function loadCheerio() {
  if (cheerioCache) return cheerioCache;
  const file = path.join(ROOT, "vendor", "cheerio.js");
  if (!fs.existsSync(file)) {
    throw new Error("vendor/cheerio.js নেই — এক্সটেনশন রানটাইম চলবে না");
  }
  const code = fs.readFileSync(file, "utf8");
  const box = { module: { exports: {} }, exports: {} };
  box.exports = box.module.exports;
  // vendor ফাইলটা `var cheerio=(...)()` — শেষে cheerio রিটার্ন করে
  let out = vm.runInNewContext(
    code + "\n;typeof cheerio !== 'undefined' ? cheerio : module.exports;",
    { ...box, window: {}, globalThis: {}, console },
    { filename: "vendor/cheerio.js", timeout: 20000 },
  );
  // esbuild-এর CJS/interop আউটপুটে cheerio টা `{ default: cheerio }` হয়ে যায়।
  // অ্যাপের runtime.js-ও همین unwrap করে (নাহলে cheerio.load undefined হতো)।
  if (out && !out.load && out.default && typeof out.default.load === "function") {
    out = out.default;
  }
  if (!out || typeof out.load !== "function") {
    throw new Error("vendor/cheerio.js লোড হলো কিন্তু cheerio.load নেই");
  }
  cheerioCache = out;
  return out;
}

// ---------------------------------------------------------------------------
// axios shim — অ্যাপের WebView-এ axios নেই, শুধু fetch আছে।
// অ্যাপের runtime.js-ও এই একই shim ব্যবহার করে (দেখুন assets/provider/runtime.js)
// ---------------------------------------------------------------------------
function createAxios(fetchImpl, defaults) {
  const request = async (config) => {
    const cfg = typeof config === "string" ? { url: config } : { ...config };
    const method = String(cfg.method || "get").toUpperCase();
    const headers = { ...(defaults.headers || {}), ...(cfg.headers || {}) };
    let url = cfg.url;
    if (cfg.params) {
      const u = new URL(url);
      for (const [k, v] of Object.entries(cfg.params)) {
        if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
      }
      url = u.toString();
    }
    let body;
    if (cfg.data !== undefined && cfg.data !== null) {
      if (typeof cfg.data === "string") {
        body = cfg.data;
      } else if (typeof FormData !== "undefined" && cfg.data instanceof FormData) {
        body = cfg.data;
      } else if (cfg.data instanceof URLSearchParams) {
        body = cfg.data.toString();
        headers["Content-Type"] =
          headers["Content-Type"] || "application/x-www-form-urlencoded";
      } else {
        body = JSON.stringify(cfg.data);
        headers["Content-Type"] = headers["Content-Type"] || "application/json";
      }
    }
    const res = await fetchImpl(url, {
      method,
      headers,
      body,
      redirect: cfg.maxRedirects === 0 ? "manual" : "follow",
      signal: cfg.signal,
    });
    const text = await res.text();
    const type = res.headers.get("content-type") || "";
    let data = text;
    if (cfg.responseType === "arraybuffer") {
      data = new TextEncoder().encode(text);
    } else if (type.includes("json") || /^[[{]/.test(text.trim())) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    const out = {
      data,
      status: res.status,
      statusText: res.statusText,
      headers: Object.fromEntries(res.headers.entries()),
      config: cfg,
      request: { res: { responseUrl: res.url } },
    };
    if (cfg.validateStatus && !cfg.validateStatus(res.status)) {
      const err = new Error(`Request failed with status code ${res.status}`);
      err.response = out;
      throw err;
    }
    if (res.status >= 400 && !cfg.validateStatus) {
      const err = new Error(`Request failed with status code ${res.status}`);
      err.response = out;
      throw err;
    }
    return out;
  };
  const instance = (config) => request(config);
  for (const m of ["get", "delete", "head", "options"]) {
    instance[m] = (url, config = {}) => request({ ...config, method: m, url });
  }
  for (const m of ["post", "put", "patch"]) {
    instance[m] = (url, data, config = {}) => request({ ...config, method: m, url, data });
  }
  instance.request = request;
  instance.create = (d = {}) => createAxios(fetchImpl, { ...defaults, ...d });
  instance.defaults = defaults;
  instance.interceptors = {
    request: { use: () => {} },
    response: { use: () => {} },
  };
  return instance;
}

// ---------------------------------------------------------------------------
// KV store — অ্যাপে SharedPreferences bridge, এখানে ফাইলে (test-runs/<id>.kv.json)
// ---------------------------------------------------------------------------
function createKvStore(id, { dir } = {}) {
  const file =
    dir || path.join(ROOT, ".test-cache");
  fs.mkdirSync(file, { recursive: true });
  const storeFile = path.join(file, `${id || "provider"}.kv.json`);
  let memory = {};
  try {
    memory = JSON.parse(fs.readFileSync(storeFile, "utf8")) || {};
  } catch {
    memory = {};
  }
  const flush = () => {
    try {
      fs.writeFileSync(storeFile, JSON.stringify(memory, null, 2));
    } catch {}
  };
  return {
    get: async (key) => (key in memory ? memory[key] : null),
    set: async (key, val) => {
      if (val === null || val === undefined) delete memory[key];
      else memory[key] = String(val);
      flush();
    },
    delete: async (key) => {
      delete memory[key];
      flush();
    },
    _dump: () => ({ ...memory }),
  };
}

// ---------------------------------------------------------------------------
// providerContext — অ্যাপের runtime.js-এর makeProviderContext()-এর সমান
// ---------------------------------------------------------------------------
const COMMON_HEADERS = {
  "User-Agent": UA,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

/**
 * প্রোভাইডারগুলো ডোমেইন-লিস্ট (urls.json) রিপো থেকে ফেচ করে। CI-তে রিপোতে
 * push না করেও টেস্ট যেন ঠিক চলে, তাই আমাদের নিজের urls.json লোকাল ফাইল থেকে
 * সার্ভ করি — Vega-র test harness-ও ঠিক এটাই করে।
 */
function withLocalUrls(fetchImpl) {
  const localUrls = path.join(ROOT, "urls.json");
  return async (input, init) => {
    const url = typeof input === "string" ? input : input && input.url;
    if (
      typeof url === "string" &&
      /\/urls\.json(\?|$)/.test(url) &&
      /mdsamir20016-ui\/DD-Extension|Zenda-Cross\/vega-providers/.test(url) &&
      fs.existsSync(localUrls)
    ) {
      const body = fs.readFileSync(localUrls, "utf8");
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return fetchImpl(input, init);
  };
}

function createProviderContext(id, opts = {}) {
  const rawFetch = opts.fetch || globalThis.fetch;
  const fetchImpl = withLocalUrls(rawFetch);
  const headers = { ...COMMON_HEADERS, ...(opts.headers || {}) };
  return {
    cheerio: loadCheerio(),
    axios: createAxios(fetchImpl, { headers }),
    commonHeaders: headers,
    kvStore: createKvStore(id, opts),
    Aes: {},
    // অ্যাপের openWebView (WAF solver) সব প্রোভাইডারে নেই — কল করলে স্পষ্ট এরর
    openWebView: async () => {
      throw new Error("openWebView: টেস্ট এনভায়রনমেন্টে সাপোর্ট নেই");
    },
    fetch: fetchImpl,
  };
}

// ---------------------------------------------------------------------------
// প্রোভাইডার লোড — প্রতিটা মডিউল আলাদা sandbox-এ, ঠিক অ্যাপের মতো
// ---------------------------------------------------------------------------
function loadProvider(dir, opts = {}) {
  const abs = path.isAbsolute(dir) ? dir : path.join(ROOT, dir);
  const id = path.basename(abs);
  const metaFile = path.join(abs, "provider.json");
  const meta = fs.existsSync(metaFile)
    ? JSON.parse(fs.readFileSync(metaFile, "utf8"))
    : { id, modules: [] };

  const cheerio = loadCheerio();
  const fetchImpl = withLocalUrls(opts.fetch || globalThis.fetch);

  // মডিউলগুলো HOST realm-এই চালানো হয় (vm-context নয়) — নাহলে crypto.subtle,
  // ArrayBuffer/Buffer instanceof ইত্যাদি cross-realm সমস্যায় ভাঙে, যা
  // অ্যাপের WebView-এ কখনোই হয় না। গ্লোবালগুলো function-arg হিসেবে ইনজেক্ট।
  const globals = {
    fetch: fetchImpl,
    cheerio,
    TextDecoder,
    TextEncoder,
    URL,
    URLSearchParams,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    atob,
    btoa,
    FormData,
    Headers,
    Request,
    Response,
    Blob,
    Buffer,
    structuredClone,
    crypto: globalThis.crypto,
    process: { env: {}, version: process.version },
    console,
    window: globalThis,
    self: globalThis,
    globalThis: globalThis,
  };

  const modules = {};
  const errors = [];
  for (const name of meta.modules || []) {
    const file = path.join(abs, `${name}.js`);
    if (!fs.existsSync(file)) {
      errors.push(`${name}.js নেই`);
      continue;
    }
    const code = fs.readFileSync(file, "utf8");
    try {
      const keys = Object.keys(globals);
      const fn = new Function(
        "exports",
        "module",
        "require",
        "__filename",
        "__dirname",
        ...keys,
        code,
      );
      const moduleObj = { exports: {} };
      const requireStub = () => {
        throw new Error("require() টেস্ট/harness-এ নেই");
      };
      fn.call(
        moduleObj.exports,
        moduleObj.exports,
        moduleObj,
        requireStub,
        `${id}/${name}.js`,
        abs,
        ...keys.map((k) => globals[k]),
      );
      modules[name] = moduleObj.exports;
    } catch (e) {
      errors.push(`${name}.js: ${e.message}`);
    }
  }

  return {
    id,
    dir: abs,
    meta,
    modules,
    loadErrors: errors,
    catalog: modules.catalog || {},
    posts: modules.posts || {},
    meta_:
      modules.meta ||
      {},
    episodes: modules.episodes || {},
    stream: modules.stream || {},
    settings: modules.settings || {},
    /** অ্যাপের Dexta.call() এর সমতুল্য একক এন্ট্রি পয়েন্ট */
    async call(method, args, providerContext) {
      const map = {
        // অ্যাপের runtime.js ঠিক এভাবেই catalog অ্যারে রিটার্ন করে
        catalog: () => (modules.catalog || {}).catalog || [],
        posts: (a) => (modules.posts || {}).getPosts(a),
        search: (a) => (modules.posts || {}).getSearchPosts(a),
        meta: (a) => (modules.meta || {}).getMeta(a),
        episodes: (a) => (modules.episodes || {}).getEpisodes(a),
        stream: (a) => (modules.stream || {}).getStream(a),
        settings: (a) => (modules.settings || {}).getSettingsSchema(a),
      };
      const fn = map[method];
      if (!fn) throw new Error(`method not available: ${method}`);
      return fn({ providerValue: meta.id, ...(args || {}), providerContext });
    },
  };
}

module.exports = {
  ROOT,
  withLocalUrls,
  UA,
  loadCheerio,
  createAxios,
  createKvStore,
  createProviderContext,
  loadProvider,
};
