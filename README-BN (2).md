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
