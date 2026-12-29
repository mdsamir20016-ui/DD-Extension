<!-- এই ফাইলটা CI নিজে লেখে — হাতে এডিট করবেন না -->
<!-- .github/workflows/test-providers.yml → tests/test-providers.js -->
# Provider status

**✅ 1 working · ⚠️ 1 degraded**

প্রতিদিন GitHub Actions আসল সাইটে গিয়ে প্রতিটা এক্সটেনশনের পুরো চেইন চালায়:
`catalog → posts → meta → episodes → stream` (+ `search`)।

| | Provider | Version | Status | Stages | Time | Last check |
|---|---|---|---|---|---|---|
| ✅ | **MovieBox** | 2.18 | working | runtime → settings → catalog → posts → search → meta → episodes → streams | 4.1s | 2026-12-29 19:39 UTC |
| ⚠️ | **Movies4U** | 1.35 | degraded | WAF/Cloudflare চ্যালেঞ্জ — অ্যাপে openWebView দিয়ে সমাধান হয় | 3.4s | 2026-12-29 19:39 UTC |

### Status মানে কী

| Status | অর্থ | অ্যাপে কী হয় |
|---|---|---|
| ✅ working | সব ধাপ ঠিক | এক্সটেনশন দিয়েই ব্রাউজ/স্ট্রিম |
| ⚠️ degraded | ব্রাউজ/মেটা ঠিক, সার্চ বা প্লেব্যাক আংশিক | যেটা ভাঙা সেটায় বিল্ট-ইন ক্লায়েন্ট ফলব্যাক |
| ❌ failed | কোনো ধাপেই কাজ করছে না | বিল্ট-ইন ক্লায়েন্ট (এক্সটেনশন নিষ্ক্রিয়) |

সর্বশেষ আপডেট: 2026-12-29T19:39:40.790Z
