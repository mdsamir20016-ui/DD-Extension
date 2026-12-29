# DD-Extension — GitHub আপলোড গাইড (ধাপে ধাপে)

এই ফোল্ডারটা সরাসরি একটা GitHub রিপোর মূলে যাবে। **zip করবেন না** —
ফাইলগুলো যেমন আছে তেমনই push করুন।

## রিপোর কাঠামো

```
DD-Extension/                      ← GitHub রিপোর মূল (public)
├── repo.json                          ← অ্যাপ এটা পড়ে (auto-generated, workflow লেখে)
├── .build-state.json                  ← auto-bump এর স্মৃতি (auto-generated)
├── providers/
│   └── moviebox/
│       ├── provider.json              ← এক্সটেনশনের পরিচয় (id, version...)
│       ├── catalog.js                 ← হোম ক্যাটাগরি লিস্ট
│       ├── posts.js                   ← হোম ফিড / ক্যাটাগরির পোস্ট
│       ├── meta.js                    ← ডিটেইল পেজ
│       ├── episodes.js                ← সিজন/এপিসোড লিস্ট
│       ├── stream.js                  ← প্লে লিংক রেজলভার
│       └── settings.js                ← এক্সটেনশন সেটিংস
├── vendor/
│   └── cheerio.js                     ← runtime vendor (ধাপে ধাপে বদলাবেন না)
├── scripts/
│   └── build.mjs                      ← build + hash + sign + repo.json জেনারেটর
├── .github/
│   └── workflows/
│       └── build.yml                  ← AUTO YML (push হলে নিজে চলে)
└── README-BN.md                       ← এই ফাইল
```

## ধাপ ১ — রিপো তৈরি

1. GitHub-এ নতুন **public** রিপো খুলুন, নাম ঠিক এভাবে: `DD-Extension`
   (অ্যাপের `ExtensionManager.REPO_URLS` এই নামটাই ধরে — অন্য নাম দিলে
   অ্যাপের কোডে সেটা বদলাতে হবে)
2. README সহ initialize করবেন না — খালি রিপো খুলুন

## ধাপ ২ — Secret সেটআপ (সবচেয়ে গুরুত্বপূর্ণ!)

extension গুলো **শুধু আপনার অ্যাপে চলবে** — এর মূল চাবি এই ধাপে:

1. `dexta-sign-key.pem` ফাইলটা খুলুন (আপনার কাছে ডেলিভার করা আছে)
2. রিপোর পেজে → **Settings → Secrets and variables → Actions → New repository secret**
3. Name: `DEXTA_SIGN_KEY` (ঠিক এই বানান)
4. Secret মান: PEM ফাইলের **পুরো কনটেন্ট** (-----BEGIN----- থেকে -----END----- পর্যন্ত)

> ⚠️ প্রাইভেট কী কখনো রিপোতে কমিট করবেন না। শুধু GitHub Secret-এ থাকবে।
> হারিয়ে গেলে নতুন কী বানিয়ে (যেকোনো মেশিনে:
> `node -e "console.log(require('crypto').generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({type:'pkcs8',format:'pem'}))"`)
> নতুন পাবলিক কী অ্যাপে বসিয়ে নতুন APK দিতে হবে।

## ধাপ ৩ — আপলোড

কম্পিউটার থেকে (অথবা GitHub ওয়েব থেকে ফাইল বাই ফাইল upload):

```bash
cd DD-Extension
git init
git add -A
git commit -m "DEXTA extensions: initial"
git branch -M main
git remote add origin https://github.com/mdsamir20016-ui/DD-Extension.git
git push -u origin main
```

**প্রথম রিলিজের আগে লোকালি একবার বিল্ড করে repo.json আগে থেকেই রিপোতে রাখুন**
(workflow-ও প্রথম push-এই বানিয়ে দেবে, তবে এভাবে নিশ্চিত থাকবেন):

```bash
DEXTA_SIGN_KEY=$(cat ../dexta-sign-key.pem) node scripts/build.mjs
git add -A && git commit -m "repo.json" && git push
```

চেক করুন: `https://raw.githubusercontent.com/mdsamir20016-ui/DD-Extension/main/repo.json`
খুললে signed extension লিস্ট দেখাবে।

## ধাপ ৪ — API ভাঙলে ফিক্স (আপনার মূল চাওয়া)

1. যে মডিউল ভাঙা সেটা এডিট করুন, যেমন `providers/moviebox/posts.js`
2. **version বাড়াতে হবে না** — build.yml নিজে বাড়ায় (2.17 → 2.18)
3. push করুন → Actions ট্যাবে workflow চলবে → repo.json নতুন হবে
4. ইউজারের অ্যাপ পরের স্টার্টে repo.json পড়ে নতুন ভার্সন দেখবে → নিজে
   ডাউনলোড + signature verify + reload → **APK ছাড়াই সবার সমস্যা ঠিক**

জরুরি হটফিক্স যাচাই: অ্যাপ Settings → EXTENSIONS → Check extensions।

## নতুন সাইট যোগ করা

1. `providers/moviebox/` ফোল্ডার কপি করে `providers/<newsite>/` বানান
2. `provider.json` এডিট করুন: `id` = ফোল্ডার নাম, নতুন `name`, `version: 1`
3. মডিউল ফাইলগুলোতে নতুন সাইটের লজিক লিখুন (পুরনো ফাইল রেফারেন্স হিসেবে দেখুন)
4. push → workflow নতুন এক্সটেনশন sign করে repo.json-এ যোগ করবে →
   ইউজার Settings → EXTENSIONS থেকে ইনস্টল করবে

## যা যা গ্যারান্টি

- repo.json-এ প্রতিটা ফাইলের sha256 + ECDSA signature থাকে
- অ্যাপ verify ছাড়া কোনো ফাইল চালায় না — তাই কেউ কপি করে নিজের
  "রিপো" বানালেও তার ফাইল আপনার অ্যাপে ইনস্টলই হবে না
- ফরম্যাটটা DEXTA-এর নিজস্ব — Vega/CloudStream/Mihon কোনোটাই এটা পড়তে পারে না
- ম্যানিফেস্টে `providers.enabled: false` দিলে যেকোনো সময় দূর থেকে সব বন্ধ

---

# নতুন (v2): অটো-টেস্ট, অটো-ডোমেইন-ফিক্স, অটো-আপস্ট্রিম-সিঙ্ক

Vega-র `test-providers.yml` / `check-urls.yml` এর সমতুল্য — বরং বেশি।
বিস্তারিত: **[TESTING-BN.md](TESTING-BN.md)**

## যা যোগ হয়েছে

| ফাইল | কাজ |
|---|---|
| `tests/lib/runtime.js` | অ্যাপের WebView runtime-এর Node প্রতিরূপ (cheerio, fetch, axios shim, kvStore) |
| `tests/test-providers.js` | পুরো চেইন টেস্ট: `catalog → posts → search → meta → episodes → stream` |
| `tests/test-provider.js` | এক প্রোভাইডারের ডিবাগ টেস্ট (প্রতিটা রিকোয়েস্ট দেখায়) |
| `urls.json` | প্রতিটা প্রোভাইডারের ডোমেইন (CI নিজে আপডেট করে) |
| `.github/scripts/url-checker.js` | ডোমেইন সরলে `urls.json` **+ প্রোভাইডার কোড** দুটোই ঠিক করে |
| `scripts/sync-vega.mjs` | Vega-র নতুন বিল্ড টেনে আনে (+ আমাদের লোকাল প্যাচ রিপ্লে) |
| `scripts/merge-health.mjs` | matrix টেস্টের ফল জোড়া দেয় |
| `health.json` / `PROVIDER-STATUS.md` / `URL-STATUS.md` | CI নিজে লেখা রিপোর্ট |
| `.github/workflows/test-providers.yml` | প্রতিদিন টেস্ট (matrix) |
| `.github/workflows/check-urls.yml` | প্রতিদিন ডোমেইন চেক + অটো ফিক্স |
| `.github/workflows/sync-upstream.yml` | প্রতিদিন Vega থেকে নতুন বিল্ড |

## এই আপডেটে যেসব বাগ ধরা পড়েছে ও ঠিক হয়েছে

1. **MovieBox v2.17 সম্পূর্ণ ভাঙা ছিল** — সাইট এখন `/detail/<slug>` লিংক দেয়,
   প্রোভাইডার `/moviesDetail/` খুঁজছিল → `posts` ০ আইটেম (অ্যাপে খালি হোম)।
   **ফিক্স:** Vega-র v2.18 বিল্ড সিঙ্ক (`sync-vega.mjs`) — এখন ১৮ পোস্ট + স্ট্রিম আসছে।
2. **`vendor/cheerio.js` unwrap** — বান্ডলটা `{ default: cheerio }` দেয়, অ্যাপের
   runtime.js `window.cheerio.load` খুঁজে পেত না। টেস্ট হার্নেস ও অ্যাপ — দুটোতেই ফিক্স।
3. **`providerContext.axios` ছিল না** — movies4u এর `meta.js` axios ব্যবহার করে
   (TMDB/extra ids), WebView-এ undefined → মেটাডেটা ভাঙত। অ্যাপের runtime.js-এ
   fetch-ভিত্তিক axios শিম যোগ হয়েছে।
4. **movies4u ডোমেইন-লিস্ট** এখন আমাদের নিজের `urls.json` থেকে (Vega-র উপর নির্ভরতা শেষ)।
5. **সার্চ** (MovieBox) সাইটের নতুন POST-API + token চায় — প্রোভাইডার এখন সেটা
   চেষ্টা করে না, কিন্তু টেস্টে এটা **hard fail নয়, warning**, কারণ অ্যাপ
   স্বয়ংক্রিয়ভাবে বিল্ট-ইন সার্চে ফলব্যাক করে।

## অ্যাপের দিকে যা লাগবে (একবারই)

- অ্যাপের `assets/provider/runtime.js`-এ cheerio unwrap + axios শিম + `openWebView`
  (WAF সলভার) — `Test` রিপোতে (অ্যাপ প্রজেক্ট) এগুলো যোগ করা আছে।
- `repo.json` এ এখন প্রতিটা এক্সটেনশনে `test` ফিল্ড আসে:
  `{ status, checkedAt, durationMs, failedStage, note }` — অ্যাপের Provider Manager
  এটাই ব্যাজ হিসেবে দেখায়।

---

# এই রিপো শুধু DEXTA-র — Vega নয়

`mdsamir20016-ui/DD-Extension` আপনার অ্যাপের **নিজস্ব** এক্সটেনশন ফরম্যাট:

- `repo.json` + প্রতিটা ফাইলের **sha256 + ECDSA signature** (পাবলিক কী APK-তে বেক করা)
- লোডার = অ্যাপের ভেতরের `assets/provider/runtime.js` + `JsProvider.java`
- তাই Vega / CloudStream এই ফাইল ইনস্টল বা চালাতে পারবে না (আর দরকারও নেই)

**রানটাইমে বাইরের কোনো নির্ভরতা নেই** (আগে ছিল, এখন সরানো হয়েছে):

| আগে | এখন |
|---|---|
| `movies4u` ডোমেইন-লিস্ট Vega-র `urls.json` থেকে | আমাদের নিজের `urls.json` |
| আইকন Vega-র jsDelivr CDN থেকে | `assets/` ফোল্ডারে নিজের কপি |

`providers/*/provider.json`-এর `upstream` ব্লকটা **ঐচ্ছিক** — শুধু হাতে চালানো
"Sync Provider Source (manual)" workflow-র জন্য (কোনো schedule নেই, নিজে থেকে
কিছু নামে না)। না চাইলে ব্লকটা মুছে দিলেই এক্সটেনশন পুরোপুরি আপনার নিজের কোড।

বিস্তারিত: **[SHUDHU-DEXTA-BN.md](SHUDHU-DEXTA-BN.md)**
