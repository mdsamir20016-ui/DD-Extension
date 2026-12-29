# কেন এই এক্সটেনশন Vega-তে চলবে না (এবং কেন সেটাই ঠিক)

`mdsamir20016-ui/DD-Extension` হলো **শুধু DEXTA MOVIE (`com.dexta.movie`)**-র জন্য
বানানো এক্সটেনশন রিপো। এটা Vega অ্যাপ, CloudStream বা অন্য কোনো অ্যাপ **পড়তে
পারবে না** — ইচ্ছাকৃতভাবেই।

## ১. ফরম্যাটই আলাদা

| | Vega / vega-providers | DEXTA / DD-Extension |
|---|---|---|
| ইনডেক্স | `manifest.json` (প্লেইন লিস্ট) | `repo.json` — প্রতিটা ফাইলের **sha256 + ECDSA (P-256) signature** |
| ফাইল | `dist/<provider>/<module>.js`, প্রতিটার মাথায় `// @vega-provider` হেডার | `providers/<id>/<module>.js`, কোনো লোডার হেডার নেই — **শুধু সাইন করা থাকলে চলে** |
| লোডার | Vega অ্যাপের নিজের JS runtime (`providerManager` + RN bridge) | DEXTA অ্যাপের ভেতরের `assets/provider/runtime.js` + `JsProvider.java` (Android WebView) |
| নিরাপত্তা | কোনো স্বাক্ষর যাচাই নেই | পাবলিক কী APK-তে বেক করা; সই না মিললে ফাইল **চলে না** |
| সেটিংস/সেভ | Vega-র নিজের স্টোরেজ | `DextaBridge.kvGet/kvSet` (অ্যাপের SharedPreferences) |
| WAF চ্যালেঞ্জ | Vega-র `openWebView` | DEXTA-র `WafSolver.java` |

অর্থাৎ Vega অ্যাপ DD-Extension-র `repo.json` পড়লেও ফাইল ইনস্টল করতে পারবে না
(সাইন + পাথ দুটোই মেলে না), আর DEXTA অ্যাপ vega-providers-এর `manifest.json`
দিয়ে কিছু চালায় না।

## ২. রানটাইমে Vega-র উপর কোনো নির্ভরতা নেই

আগে দুটো জায়গায় নির্ভরতা ছিল, দুটোই এখন নিজের:

| আগে | এখন |
|---|---|
| `movies4u` প্রোভাইডার ডোমেইন-লিস্ট পড়ত `raw.githubusercontent.com/Zenda-Cross/vega-providers/.../urls.json` থেকে | আমাদের নিজের `urls.json` (`mdsamir20016-ui/DD-Extension`) |
| আইকন আসত `cdn.jsdelivr.net/gh/Zenda-Cross/vega-providers@main/assets/...` থেকে | `assets/` ফোল্ডারে নিজের কপি → `cdn.jsdelivr.net/gh/mdsamir20016-ui/DD-Extension@main/assets/...` |

এখন যাচাই করা যায়: `grep -r "Zenda-Cross" providers/` → **কিছুই নেই**।
প্রোভাইডার কোডে একটাও বাইরের রিপো/ম্যানিফেস্টের ঠিকানা নেই।

## ৩. তাহলে "upstream" জিনিসটা কী?

`providers/<id>/provider.json`-এ একটা ঐচ্ছিক ব্লক আছে:

```json
"upstream": { "repo": "Zenda-Cross/vega-providers", "provider": "movieBoxWeb" }
```

এটা **শুধু ম্যানুয়াল রক্ষণাবেক্ষণের সুবিধা** — কোনো সাইটের HTML বদলালে ওই
সোর্সে ফিক্স এলে আপনি নিজে Actions → **Sync Provider Source (manual)** →
Run চাপলে নতুন বিল্ড নামবে। এটা:

- ⛔ নিজে থেকে চলে না (কোনো schedule নেই — তৃতীয় পক্ষ থেকে কিছু আসবে না)
- ⛔ অ্যাপে কোনো প্রভাব ফেলে না (অ্যাপ শুধু আপনার রিপোর সাইন করা ফাইল পড়ে)
- ✅ না চাইলে `provider.json` থেকে `upstream` ব্লকটা মুছে দিলেই স্ক্রিপ্ট কিছু
  করবে না — এক্সটেনশন পুরোপুরি আপনার নিজের কোড

`author` ফিল্ডে মূল লেখকের নাম রাখা হয়েছে শুধু কৃতিত্ব/লাইসেন্সের জন্য।

## ৪. এখন এই রিপোর একমাত্র সত্য

```
repo.json  ← একমাত্র ইনডেক্স (build.yml সাইন করে)
providers/ ← একমাত্র প্রোভাইডার কোড
vendor/    ← একমাত্র রানটাইম লাইব্রেরি (cheerio)
assets/    ← একমাত্র আইকন সোর্স
urls.json  ← একমাত্র ডোমেইন-লিস্ট
```

এই পাঁচটার বাইরে অ্যাপ কিছু খোঁজে না, আর কোনো বাইরের রিপো এই রিপোর উপর
প্রভাব ফেলতে পারে না।
