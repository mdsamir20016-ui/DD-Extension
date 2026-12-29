# DEXTA EXTENSIONS

**DEXTA MOVIE** (`com.dexta.movie`) অ্যাপের নিজস্ব signed provider extensions —
প্রতিদিনের অটো-টেস্ট আর অটো ডোমেইন-ফিক্স সহ।

> 🔒 **শুধু DEXTA-র জন্য।** ফাইলগুলো sha256 + ECDSA সাইন করা আর DEXTA-র নিজের
> runtime দিয়ে লোড হয় — Vega / CloudStream / অন্য কোনো অ্যাপ এগুলো চালাতে পারবে না,
> আর এই রিপোর কোনো কিছু ওই সব অ্যাপের উপর নির্ভরও করে না।
> বিস্তারিত: **[SHUDHU-DEXTA-BN.md](SHUDHU-DEXTA-BN.md)**

| Provider | Status | Version |
|---|---|---|
| MovieBox | ![](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmdsamir20016-ui%2FDD-Extension%2Fmain%2Fhealth.json&query=%24.providers.moviebox.status&label=moviebox&color=blue) | ![](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmdsamir20016-ui%2FDD-Extension%2Fmain%2Fhealth.json&query=%24.providers.moviebox.version&label=v&color=green) |
| Movies4U | ![](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmdsamir20016-ui%2FDD-Extension%2Fmain%2Fhealth.json&query=%24.providers.movies4u.status&label=movies4u&color=blue) | ![](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmdsamir20016-ui%2FDD-Extension%2Fmain%2Fhealth.json&query=%24.providers.movies4u.version&label=v&color=green) |

👉 **সর্বশেষ টেস্ট রিপোর্ট: [PROVIDER-STATUS.md](PROVIDER-STATUS.md)**
👉 **ডোমেইন রিপোর্ট: [URL-STATUS.md](URL-STATUS.md)**
👉 **বাংলা গাইড: [README-BN.md](README-BN.md) · [TESTING-BN.md](TESTING-BN.md)**
👉 **কেন শুধু DEXTA: [SHUDHU-DEXTA-BN.md](SHUDHU-DEXTA-BN.md)**

---

## কী কী আছে

```
DD-Extension/
├── repo.json                     ← অ্যাপ এটা পড়ে (CI নিজে লেখে)
├── health.json                   ← প্রতিদিনের টেস্ট ফলাফল (CI লেখে)
├── PROVIDER-STATUS.md            ← টেস্টের টেবিল (CI লেখে)
├── URL-STATUS.md                 ← ডোমেইন চেকের টেবিল (CI লেখে)
├── urls.json                     ← প্রতিটা প্রোভাইডারের ডোমেইন (অটো আপডেট হয়)
├── assets/                       ← এক্সটেনশনের আইকন (নিজের কপি, বাইরের CDN নয়)
├── providers/<id>/               ← provider.json + ৬টা মডিউল (catalog/posts/meta/
│                                    episodes/stream/settings)
├── vendor/cheerio.js             ← রানটাইম vendor (অ্যাপও এটাই ব্যবহার করে)
├── tests/
│   ├── lib/runtime.js            ← অ্যাপের WebView runtime-এর Node প্রতিরূপ
│   ├── lib/schema.js             ← রেসপন্স ভ্যালিডেটর (Vega shape)
│   ├── lib/report.js             ← রিপোর্ট ফরম্যাট
│   ├── test-providers.js         ← পুরো চেইন টেস্ট (catalog→…→stream)
│   └── test-provider.js          ← একটা প্রোভাইডার, ডিবাগ মোডে
├── scripts/
│   ├── build.mjs                 ← hash + sign + repo.json (আগের মতই)
│   ├── sync-vega.mjs             ← Vega-র নতুন বিল্ড টেনে আনে (+ লোকাল প্যাচ)
│   └── merge-health.mjs          ← matrix টেস্টের ফল জোড়া দেয়
└── .github/workflows/
    ├── build.yml                 ← push → auto-bump + sign + repo.json
    ├── test-providers.yml        ← প্রতিদিন আসল সাইটে পুরো চেইন টেস্ট
    ├── check-urls.yml            ← ডোমেইন বদলালে কোড+urls.json অটো ফিক্স
    └── sync-upstream.yml         ← Vega থেকে নতুন প্রোভাইডার বিল্ড
```

## লোকাল কমান্ড

```bash
node tests/test-providers.js                # সব প্রোভাইডার টেস্ট (আসল নেটওয়ার্কে)
node tests/test-providers.js --provider=moviebox --verbose
node tests/test-provider.js moviebox        # ডিবাগ মোড (প্রতিটা রিকোয়েস্ট দেখায়)
node .github/scripts/url-checker.js         # ডোমেইন চেক + অটো ফিক্স
node scripts/sync-vega.mjs --check          # Vega-তে নতুন বিল্ড এসেছে কি?
node scripts/sync-vega.mjs                  # নতুন বিল্ড নামাও (প্যাচ সহ)
DEXTA_SIGN_KEY=$(cat key.pem) node scripts/build.mjs   # sign + repo.json
```

npm dependency **নেই** — শুধু Node 20+ আর built-in `fetch`।

## নিয়ম

1. `providers/**` এ কিছু বদলালে হাতে version বাড়াতে হয় না — `build.yml` নিজেই বাড়ায়।
2. `repo.json` হাতে এডিট করবেন না — ওটা জেনারেটেড আর্টিফ্যাক্ট।
3. টেস্ট ফেল করলে [PROVIDER-STATUS.md](PROVIDER-STATUS.md) এ কোন ধাপে ভেঙেছে লেখা থাকে।
4. ডোমেইন বদলালে কিছু করতে হয় না — `check-urls.yml` নিজেই ঠিক করে দেয়।
5. Vega-তে ফিক্স এলে `sync-upstream.yml` নিজেই টেনে আনে (আমাদের লোকাল প্যাচ অটো রিপ্লে হয়)।

বিস্তারিত: **[TESTING-BN.md](TESTING-BN.md)**
