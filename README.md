
# clubagritech — my-agent

وكيل ذكاء اصطناعي زراعي كيخدم على **Cloudflare Workers**. كيجاوب على الأسئلة بـ العربية، الفرنسية والإنجليزية، وكيعتمد على معطيات الطقس، الغطاء النباتي (NDVI) وموسوعة **AgroWiki** الزراعية المغربية.

## الميزات

- دردشة ذكية عبر `?q=` مع مزودين احتياطيين (Groq ← Gemini ← Mistral ← OpenRouter)
- طقس حسب الإحداثيات أو اسم المدينة الموجود فـ السؤال
- مؤشرات الغطاء النباتي (NDVI / EVI) من NASA MODIS MOD13Q1 V061
- موسوعة AgroWiki كمصدر أول للمعلومات الزراعية
- تحويل الصوت لنص (STT) والنص لصوت (TTS)
- واجهة ويب فـ `public/`

## الاستعمال

### الدردشة
```
GET /?q=<السؤال>&lang=ar|fr|en&lat=<lat>&lon=<lon>
```
- `q`: السؤال (500 حرف كحد أقصى)
- `lang`: اللغة (الافتراضي `ar`)
- `lat` و `lon`: اختياريان، لتحديد الموقع للطقس

بلا `q`، كتتعرض الواجهة.

### الغطاء النباتي
```
GET /vegetation?lat=<lat>&lon=<lon>
```

### الصوت
```
POST /stt            # تحويل الصوت لنص
GET  /tts?text=...   # تحويل النص لصوت (600 حرف كحد أقصى)
```

## هيكل المشروع

| الملف / المجلد | الدور |
|---|---|
| `index.js` | نقطة الدخول والمسارات |
| `llm.js` | اختيار المزود وبناء الـ system prompt |
| `providers/` | ربط مع Groq, Gemini, Mistral, OpenRouter |
| `agrowiki.js` | جلب المعطيات من موسوعة AgroWiki |
| `weather.js` | الطقس |
| `vegetation.js` | NDVI / EVI من MODIS |
| `voice.js` | STT و TTS |
| `prompts/` | تعليمات النموذج |
| `data-sources/` | تعريفات مصادر المعطيات |
| `public/` | الواجهة |
| `wrangler.jsonc` | إعدادات Cloudflare Worker |

## الإعداد

### المتغيرات السرية (Secrets)

كلها كتتسجل فـ لوحة Cloudflare (**Workers → Settings → Variables and Secrets**) ولا بـ `wrangler secret put`، **ماشي فـ GitHub ولا فـ `wrangler.jsonc`**:

| الاسم | الوصف |
|---|---|
| `AGROWIKI_API_URL` | رابط API ديال AgroWiki |
| `AGROWIKI_PUBLISHABLE_KEY` | المفتاح العمومي |
| `AGROWIKI_SECRET_KEY` | المفتاح السري (كيتستعمل غير فـ الـ Worker) |

زيد عليهم مفاتيح المزودين (Groq, Gemini, Mistral, OpenRouter) بالأسماء لي كتقراها ملفات `providers/`.

### التشغيل والنشر

```bash
npm install -g wrangler
wrangler dev       # تجربة محلية
wrangler deploy    # نشر
```

بعد أي تعديل فـ الـ secrets، دير deploy جديد.

## الأمان

- المفتاح السري ما كيتحطش فـ `public/` ولا فـ أي كود كيتبعت للمتصفح.
- ما تكتب حتى قيمة سرية فـ `wrangler.jsonc` حيت الـ repo public.
