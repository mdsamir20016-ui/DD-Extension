# প্রোভাইডার টেস্টিং — সম্পূর্ণ গাইড (বাংলা)

Vega-তে `test-providers.yml` + `check-urls.yml` দিয়ে প্রতিদিন সব প্রোভাইডার
চেক করা হয়। এখন DD-Extension-এও ঠিক সেটাই আছে — বরং কিছু জায়গায় বেশি:

| বিষয় | Vega | DD-Extension (এখন) |
|---|---|---|
| প্রতিদিন পুরো চেইন টেস্ট | ✅ | ✅ `test-providers.yml` |
| প্রতিটা প্রোভাইডার আলাদা জব (matrix) | ❌ (এক জব) | ✅ একটা ভাঙলেও বাকিগুলো টেস্ট হয় |
| ডোমেইন বদলালে অটো ফিক্স | ✅ শুধু `urls.json` | ✅ `urls.json` **+ প্রোভাইডার কোড প্যাচ** |
| টেস্ট ফল রিপোতে প্রকাশ | ❌ | ✅ `health.json` + `PROVIDER-STATUS.md` + badge |
| অ্যাপে স্টেটাস দেখায় | শুধু নিজে টেস্ট চালিয়ে | ✅ নিজে টেস্ট + `repo.json` এর CI স্টেটাস |
| আপস্ট্রিম (Vega) থেকে অটো সিঙ্ক | — | ✅ `sync-upstream.yml` |
| npm dependency | অনেক | **শূন্য** |

---

## ১. টেস্ট আসলে কী করে

`node tests/test-providers.js` প্রতিটা এক্সটেনশনের জন্য এই ধাপগুলো চালায় —
ঠিক যেমন অ্যাপে ইউজার চলে:

| ধাপ | কী কল হয় | কী যাচাই হয় |
|---|---|---|
| `runtime` | ৬টা মডিউল লোড | ফাইল আছে, সিনট্যাক্স ঠিক, `vendor/cheerio.js` লোড হয় |
| `settings` | `getSettingsSchema()` | array, প্রতিটা সেটিং বৈধ |
| `catalog` | `catalog` | `{title, filter}` এন্ট্রি আছে |
| `posts` | `getPosts({filter, page:1})` | প্রতিটা পোস্টে `title`, `link`, `image` |
| `search` | `getSearchPosts({searchQuery})` | ফলাফল আসে (না আসলে **warning**, hard fail নয়) |
| `meta` | `getMeta({link})` | `title`, `type`, `linkList` এবং অন্তত একটা `directLinks`/`episodesLink` |
| `episodes` | `getEpisodes({url})` | সিজনের এপিসোড লিস্ট |
| `streams` | `getStream({link, type})` | `server`, `link`, `type` — অন্তত ১টা প্লেবল |

**বুদ্ধিমান অংশগুলো:**

- **একাধিক প্রার্থী:** একটা লিংকের এক্সট্রাক্টর ভাঙা থাকলেও প্রোভাইডার কাজ করতে
  পারে — তাই `streams` ধাপে ৩টা ভিন্ন লিংক পর্যন্ত চেষ্টা হয় (ভুল "ভাঙা" রিপোর্ট কমে)।
- **ডিটারমিনিস্টিক র‍্যান্ডম:** `--seed=3` দিলে একই পোস্ট/এপিসোড বাছা হয়, তাই
  বাগ রিপ্রোডিউস করা যায়।
- **টাইমআউট + রিট্রাই:** প্রতি ধাপে ৬০s (বদলানো যায় `--timeout=90`), একবার রিট্রাই।
- **এরর ক্লাসিফিকেশন:** `network` (ডোমেইন ডেড) / `timeout` / `blocked` (WAF) /
  `shape` (সাইটের HTML বদলেছে) / `provider` — রিপোর্টে কোন ধরনের সমস্যা সেটা থাকে।

## ২. স্টেটাসের তিন রূপ

| Status | মানে | অ্যাপে |
|---|---|---|
| ✅ `working` | সব ধাপ ঠিক | এক্সটেনশন দিয়েই ব্রাউজ/মেটা/স্ট্রিম |
| ⚠️ `degraded` | ব্রাউজ ও মেটা ঠিক, সার্চ বা প্লেব্যাক আংশিক (WAF/এক্সট্রাক্টর) | ভাঙা ধাপে বিল্ট-ইন ক্লায়েন্ট ফলব্যাক |
| ❌ `failed` | কোনো ধাপেই কাজ করছে না (ডোমেইন ডেড / API বদলেছে) | বিল্ট-ইন ক্লায়েন্ট |

`degraded` ইচ্ছাকৃতভাবে আলাদা: সার্চ ভাঙা মানে পুরো প্রোভাইডার বাদ দেওয়া নয়।

## ৩. CI কীভাবে চলে

```
push / প্রতিদিন রাত ১২টা UTC
        │
        ├─► test-providers.yml
        │     ├─ list  : providers/ ফোল্ডার থেকে matrix বানায়
        │     ├─ test  : প্রতিটা প্রোভাইডার আলাদা জবে (fail-fast: false)
        │     │           node tests/test-providers.js --provider=<id>
        │     └─ report: সব health.json জোড়া দিয়ে কমিট করে
        │                 health.json + PROVIDER-STATUS.md
        │
        ├─► check-urls.yml (প্রতিদিন)
        │     urls.json এর ডোমেইন চেক → সরলে urls.json + প্রোভাইডার কোড প্যাচ
        │     → কমিট → build.yml নিজেই নতুন version + signature দেয়
        │
        └─► sync-upstream.yml (প্রতিদিন ৬টা UTC)
              Vega-তে নতুন বিল্ড এলে নামিয়ে আনে (আমাদের লোকাল প্যাচ রিপ্লে করে)
              → কমিট → build.yml সাইন করে
```

## ৪. লোকালে চালানো

```bash
# সব
node tests/test-providers.js

# একটা, প্রতিটা রিকোয়েস্ট দেখতে
node tests/test-providers.js --provider=moviebox --verbose

# একটা প্রোভাইডার নিয়ে গভীরে (রিকোয়েস্ট URL + বডি প্রিভিউ সহ)
node tests/test-provider.js moviebox

# শুধু রিপোর্ট, exit code 1 করবে না (CI-তে "রিপোর্ট অনলি" মোড)
node tests/test-providers.js --report-only

# ডোমেইন
node .github/scripts/url-checker.js
```

সব অপশন:

| ফ্ল্যাগ | কাজ |
|---|---|
| `--provider=<id>` | শুধু ওই এক্সটেনশন |
| `--verbose` | প্রতিটা HTTP রিকোয়েস্ট + এরর স্ট্যাক দেখায় |
| `--timeout=<sec>` | প্রতি ধাপের টাইমআউট (ডিফল্ট 60) |
| `--attempts=<n>` | স্ট্রিমে কতটা ভিন্ন লিংক চেষ্টা করবে (ডিফল্ট 3) |
| `--seed=<n>` | একই পোস্ট/এপিসোড বাছা (রিপ্রোডিউসিবল) |
| `--query=<text>` | সার্চ টেস্টে নিজের কোয়েরি |
| `--report-only` | ফেল করলেও exit 0 (রিপোর্ট শুধু) |
| `--skip-stream` | স্ট্রিম ধাপ বাদ (দ্রুত টেস্ট) |
| `--health=<file>` | অন্য health ফাইলে লিখবে |

## ৫. প্রোভাইডার ভাঙলে কী করবেন (সিরিয়াল)

1. **PROVIDER-STATUS.md** দেখুন — কোন ধাপে ভেঙেছে (`posts`? `meta`? `streams`?)
2. `node tests/test-provider.js <id>` চালান — পুরো লগ দেখুন
3. `node scripts/sync-vega.mjs <id>` — অধিকাংশ ক্ষেত্রে Vega-তে ফিক্স এসে গেছে
4. ডোমেইন সমস্যা হলে `node .github/scripts/url-checker.js`
5. সাইটের HTML/API সত্যিই বদলালে: `providers/<id>/provider.json` → `upstream.localReplacements`
   বা নতুন মডিউল ফাইল — `build.yml` নিজেই version বাড়িয়ে সাইন করবে

## ৬. নতুন প্রোভাইডার যোগ করা

```bash
mkdir providers/mysite
# repo.json-এ যা যা লাগবে — provider.json
cat > providers/mysite/provider.json <<'EOF'
{
  "id": "mysite",
  "name": "MySite",
  "version": "1.0",
  "minAppVersion": 28,
  "icon": "https://example.com/icon.png",
  "hasSettings": false,
  "lang": "en",
  "type": "movie,series",
  "author": "you",
  "upstream": { "repo": "Zenda-Cross/vega-providers", "provider": "vega" },
  "modules": ["catalog", "posts", "meta", "episodes", "stream", "settings"]
}
EOF
node scripts/sync-vega.mjs mysite     # upstream বিল্ড নামাও
node tests/test-providers.js --provider=mysite --verbose
```

`urls.json`-এ ডোমেইনটাও যোগ করুন — নাহলে `check-urls` ওটাকে চিনবে না।

## ৭. লোকাল প্যাচ (upstream না বদলে আমাদের নিজের ফিক্স)

`provider.json → upstream.localReplacements` — upstream ফাইল নামানোর সময়
স্ট্রিং বদলে দেয়। উদাহরণ (movies4u এখন আমাদের নিজের `urls.json` পড়ে, Vega-র নয়):

```json
"upstream": {
  "repo": "Zenda-Cross/vega-providers",
  "provider": "movies4u",
  "localReplacements": [
    {
      "why": "ডোমেইন লিস্ট আমাদের নিজের রিপো থেকে",
      "from": "https://raw.githubusercontent.com/Zenda-Cross/vega-providers/refs/heads/main/urls.json",
      "to":   "https://raw.githubusercontent.com/mdsamir20016-ui/DD-Extension/refs/heads/main/urls.json",
      "modules": ["posts", "meta"]
    }
  ]
}
```

## ৮. অ্যাপের সাথে সম্পর্ক

- `health.json` → `build.yml` → `repo.json` এর প্রতিটা এক্সটেনশনে `test` ফিল্ড:
  `{ status, checkedAt, durationMs, failedStage, note }`
- অ্যাপের **Settings → Extensions** স্ক্রিন এটাই দেখায় (CI স্টেটাস), আর
  **Test** বাটন চাপলে অ্যাপ নিজেই একই চেইন চালিয়ে লোকাল ফল দেখায়।

## ৯. প্রথমবার push করার পর

1. GitHub → Actions → **Test Providers** → **Run workflow** (একবার হাতে)
2. Actions → **build-extensions** আগের মতোই `repo.json` রিজেনারেট করবে
   (এতে `test` ফিল্ড যোগ হবে)
3. রিপোর উপরে badge গুলো সবুজ/হলুদ/লাল হয়ে যাবে
