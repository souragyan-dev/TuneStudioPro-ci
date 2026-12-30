# Tune Studio Pro

دی‌ای‌دبلیوی حرفه‌ای برای مک و ویندوز — ساخته‌شده برای استودیو: از ضبط سشن تا میکس، مسترینگ و تحویل.

محصول یک اپ دسکتاپ نیتیو است (`apps/tune_studio/`، C++ + JUCE): پنجرهٔ خودش را دارد، دستگاه صدا را با CoreAudio/ASIO/WASAPI باز می‌کند، پردازش صدا در C++ انجام می‌شود و رابط کاربری (همان چیدمان Studio One با ظاهر LUNA) داخل WebView خود اپ اجرا می‌شود. نسخهٔ وب در `index.html` فقط پیش‌نمایش سریع همین رابط است.

## اپ دسکتاپ (مک و ویندوز)

- بیلد با JUCE 9 (`apps/tune_studio/CMakeLists.txt`)، فقط با `-DTUNE_BUILD_DESKTOP=ON`.
- در Actions برای هر دو سیستم‌عامل ساخته و بسته‌بندی می‌شود: `TuneStudioPro-macOS.zip` (فایل `.app`) و `TuneStudioPro-Windows.zip` (پوشهٔ اجرایی). از صفحهٔ اجرای Actions دانلود کن.
- پل رابط↔هسته: `window.__JUCE__.backend.emitEvent("ui", …)` از رابط به C++، و `emitEventIfBrowserIsVisible("host", …)` از C++ به رابط (`ui/js/host.js` و `ui/js/audio/engine-native.js`).
- در حال حاضر هستهٔ C++ پروژه را با `OfflineRenderer` رندر می‌کند و پخش سمپل‌دقیق (با لوپ و گین مستر) را انجام می‌دهد؛ فیدر/پن/میوت/سولو زنده اعمال می‌شوند. موتور بلادرنگ کامل، ضبط نیتیو و میزبانی پلاگین در میلی‌استون‌های بعدی نقشهٔ راه است.

```bash
cmake -S . -B build-desktop -DCMAKE_BUILD_TYPE=Release -DTUNE_BUILD_DESKTOP=ON
cmake --build build-desktop --config Release --parallel
```

## وضعیت فعلی (فاز ۰ + فاز ۱)

| بخش | وضعیت |
|---|---|
| مدل پروژه (`Project`, `Track`, `Clip`, `PluginSlot`) و ذخیره/بازکردن JSON | ✅ |
| تاریخچهٔ Undo درختی | ✅ |
| رندر آفلاین با دقت سمپل، گین/پن، Solo/Mute، جبران تأخیر (PDC) | ✅ |
| خواندن/نوشتن WAV (float32، PCM16/24/32) | ✅ |
| ابزار خط فرمان `tune_render` برای رندر پروژهٔ نمونه | ✅ |
| تست‌های واحد + CI روی مک و ویندوز | ✅ |
| رابط کاربری کامل (چیدمان Studio One، ظاهر LUNA) | ✅ در `index.html` + `ui/` |
| پخش/ضبط realtime با پورت صوتی، متر LUFS و True Peak، اتوماسیون | ✅ در رابط وب |
| میکسر، اینسرت‌های داخلی (EQ/Comp)، سند رورب | ✅ |
| ذخیره/بازکردن بستهٔ پروژه، Autosave و بازیابی | ✅ |
| اپ دسکتاپ مک/ویندوز: موتور بلادرنگ C++، دستگاه صدا، ضبط، VST3/AU | ✅ `apps/tune_studio/` |
| سازهای داخلی (سینت/سمپلر) و ویرایشگر MIDI | ✅ |
| Comping/لین‌ها، Envelope، Pitch، پردازش مدیا (Stretch/DeClick/Normalize/Trim) | ✅ |
| Snapshot، Cue Mix، ژورنال، بستهٔ تحویل و صفحهٔ ریویو | ✅ (دیالوگ Session) |
| AAF/OMF، Atmos، نت‌نویسی، شبکهٔ صدا، کنترلر سخت‌افزاری | بعدی |

## رابط کاربری (وب) و هستهٔ نیتیو

رابط کاربری به‌صورت یک اپ وب بدون مرحلهٔ بیلد در `ui/` نوشته شده تا هم روی مک/ویندوز از طریق پوستهٔ نیتیو اجرا شود و هم همین حالا در پیش‌نمایش/مرورگر قابل استفاده باشد:

```
index.html            پوستهٔ صفحه
ui/styles/            توکن‌های طراحی و کامپوننت‌ها (تم گرم LUNA)
ui/js/store.js        مدل پروژه، Undo درختی، Store
ui/js/actions.js      دستورهای ویرایش (همه از Undo عبور می‌کنند)
ui/js/media.js        کتابخانهٔ صداهای داخلی (سینتِ درون‌کدی)، ورود فایل، IndexedDB
ui/js/projectfile.js  بستهٔ .tune.zip، Autosave و بازیابی
ui/js/audio/mixer.js  میکسر بلوکی (هم‌ارز OfflineRenderer.cpp) — مشترک بین العمل و اکسپورت
ui/js/audio/worklet.js پردازنده‌های AudioWorklet: ترنسپورت و ضبط ورودی
ui/js/audio/lufs.js   LUFS (BS.1770) و True Peak
ui/js/audio/engine.js موتور realtime، مانیتور ورودی و ضبط
ui/js/audio/export.js رندر آفلاین و خروجی WAV + گزارش بلندی
ui/js/ui/*.js         ترنسپورت/تولبار، مرورگر، تایم‌لاین، اینسپکتور، میکسر، ادیتور، تاریخچه
```

قاعدهٔ معماری: `ui/js/audio/mixer.js` باید آینهٔ `engine/src/audio/OfflineRenderer.cpp` بماند (شروع کلیپ سمپل‌دقیق، گین کلیپ و فیدها، ولوم، پن equal-power، Mute/Solo، PDC). هر تغییر در یکی باید در دیگری هم بیاید تا صدای نسخهٔ وب و نسخهٔ نیتیو یکی باشد. در نسخهٔ نیتیو، همین رابط در WebView اجرا می‌شود و پردازش به هستهٔ C++/JUCE سپرده می‌شود؛ در نسخهٔ وب همین پردازش در AudioWorklet انجام می‌شود.

## ساختار مخزن

```
engine/        هستهٔ صوتی و مدل داده (بدون هیچ وابستگی بیرونی)
  include/tune/core/      انواع پایه و زمان/تمپو
  include/tune/audio/     بافر، خط تأخیر، رندر آفلاین، WAV
  include/tune/model/     پروژه، ترک، کلیپ، Undo
  include/tune/json/      JSON داخلی (خواندن/نوشتن)
  src/                    پیاده‌سازی‌ها
apps/tune_render/          ابزار خط فرمان: رندر یک پروژهٔ نمونه به WAV
tests/                     تست‌های واحد (بدون وابستگی بیرونی)
docs/                      سند بنیاد، معماری، نقشهٔ راه، طراحی رابط
.github/workflows/ci.yml   بیلد و تست روی macOS و Windows
```

## بیلد و تست

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --parallel
ctest --test-dir build -C Release --output-on-failure
./build/bin/tune_render --out tune_demo.wav
```

هیچ وابستگی بیرونی لازم نیست (نه JUCE، نه کتابخانهٔ JSON): هستهٔ فاز ۰ فقط C++20 استاندارد است تا بیلد روی هر دو سیستم‌عامل سریع و قابل‌اعتماد باشد. لایهٔ JUCE (دستگاه صدا، میزبانی پلاگین) در فاز ۱ اضافه می‌شود.

## مستندات

- [سند بنیاد و پژوهش بازار](docs/00-foundation-research.md)
- [معماری](docs/01-architecture.md)
- [نقشهٔ راه](docs/02-roadmap.md)
- [طراحی رابط کاربری](docs/03-ui.md)
