# وضعیت پرامپت جامع DAW نسل بعد در Tune Studio Pro

این سند نقشهٔ بخش‌های پرامپت جامع (۱۹ بخش) روی کد فعلی است و نشان می‌دهد چه چیزی کار می‌کند و چه چیزی در رودمپ مانده است.

## همین حالا کار می‌کند و تست شده

| بخش پرامپت | وضعیت در پروژه |
|---|---|
| ۱–۳ هویت بصری و UX | تم تیرهٔ گرم به سبک LUNA (زمینه‌های زغالی/گرافیتی، هایلایت کهربایی، کنترل‌های کنسولی) با چیدمان و ناوبری الهام‌گرفته از Studio One/Fender Studio Pro؛ نوار ورک‌اسپیس: **Arrange · Mix · Master · Analysis · Routing** |
| ۴ ورک‌اسپیس‌ها | Arrangement، Mixer، Mastering Suite، Audio Analysis، Routing، Piano Roll/MIDI، Score، Automation، Browser/Media، Plugin Browser (Browser → Plugins)، Project Manager/Session، Hardware/Audio Settings، Preferences (Audio/Session/Voice) |
| ۵ موتور صدا | هستهٔ C++20 بلادرنگ (RealtimeMixer + PDC + متغیرهای LUFS/True Peak) و موتور WebAudio برای پیش‌نمایش؛ نرخ‌های ۴۴.۱ تا ۱۹۲k، بافر و دستگاه در JUCE (CoreAudio/ASIO)، ضبط بومی، Autosave/بازیابی |
| ۶ ضبط و آرنجمنت | ترک Audio/Instrument، ضبط چندترک، Take lane، Punch/Count-in، Loop، Snapshot، Split/Duplicate/Delete، Fades/Envelope، Pitch/Time-stretch، Freeze-like processes، AAF/OMF-style exchange |
| ۷ MIDI و آهنگسازی | Piano Roll، نت‌ها با Undo، کوانتایز، کیبورد، MIDI Capture روی رکورد، ورودی MIDI سخت‌افزاری، Chord Track (Analyze + Realize)، تشخیص گام/آکورد/تمپو. **میکروتونال و Drum Editor در رودمپ** |
| ۸ میکسر | فیدر/پن/Mute/Solo، اینسرت‌ها، EQ/کمپرسور داخلی، سندها، اتوماسیون volume/pan با Read/Touch/Latch/Write، مترهای Peak/RMS/LUFS/TruePeak، Master limiter/ceiling. **Bus/VCA/Folder در رودمپ** |
| ۹ پلاگین‌های داخلی | VST3/AU hosting (اسکن، پنجره، PDC، state، Bypass) + EQ/Compressor/Tune Rev/سینت/سمپلر داخلی. **بستهٔ کامل پلاگین‌ها در رودمپ** |
| ۱۰ وکال/ادیت صدا | Time-stretch، Pitch، Declick، Trim silence، Fade، Envelope، Audio→MIDI (ملودی/درامز)، جداکنندهٔ استم (درام/باس/وکال‌سنتر/ملودیک)، Score/MusicXML. **Pitch correction/طیفی در رودمپ** |
| ۱۱ مسترینگ (تازه) | **Mastering Suite**: زنجیرهٔ مستر (ولوم، لیمیتر Brickwall با سقف قابل‌تنظیم، Dither TPDF)، تحلیل کامل میکس (LUFS-I، Loudness Range مطابق EBU Tech 3342، True Peak، Sample Peak، کلیپینگ، Corr)، مقایسه با ترک مرجع + «Match loudness to reference»، ویرایشگر متادیتا (Title/Artist/Album/Year/ISRC/Comment) در WAV LIST/INFO، خروجی WAV 16/24/32f و AIFF 24، Batch export در ZIP |
| ۱۲ ویژوالیزیشن (تازه) | Spectrum Analyzer (۶۴ باند لگاریتمی، زنده در حین پخش + آنالیز آفلاین)، Spectrogram (۹۶ ستون)، Stereo Vectorscope (زنده/آفلاین)، Phase Correlation، Loudness History، Dynamic Range؛ همه از دادهٔ واقعی موتور/رندر |
| ۱۳ ابزار هوشمند | تشخیص تمپو/گام/آکورد، جداسازی ۴ استم، Audio→MIDI ملودی و درامز، ساخت ترک آکورد — همه محلی بدون AI خارجی |
| ۱۴ مدیریت پروژه | ذخیره/بازکردن `.tune.zip`، Autosave، Undo tree، Snapshot، Templateهای سشن (۸)، Exchange، Session journal، Delivery bundle |
| ۱۵ سخت‌افزار | CoreAudio/ASIO (JUCE)، VST3/AU، Web MIDI، Mackie MCU، MTP/MPE پایه، ورودی/خروجی دستگاه در Audio settings |
| ۱۶–۱۷ معماری | هستهٔ C++ مستقل از UI با تست‌های ctest؛ UI ماژولار ES؛ مسترینگ/تحلیل در `ui/js/audio/mastering.js` و گراف‌ها در `ui/js/ui/visuals.js` |
| ۱۸–۱۹ کیفیت | تست هر بخش در پیش‌نمایش + CI (core/desktop روی macOS و Windows) |

## فایل‌های اضافه‌شده در این مرحله

- `ui/js/audio/mastering.js` — تحلیل میکس (LUFS/LRA/TP/Corr/طیف/اسپکتروگرام/تاریخ بلندی)، Dither، AIFF، WAV متادار، تطبیق بلندی.
- `ui/js/ui/visuals.js` — گراف‌های کنواسی مشترک (طیف، اسپکتروگرام، وکتورسکوپ، کُرلیشن، تاریخ بلندی، باندهای زنده از AnalyserNode).
- `ui/js/ui/mastering.js` — ورک‌اسپیس Mastering Suite.
- `ui/js/ui/analysisview.js` — ورک‌اسپیس Audio Analysis.
- `ui/js/ui/routing.js` — ورک‌اسپیس Routing (دیاگرام SVG از دادهٔ واقعی پروژه).

## تست‌های انجام‌شده روی پیش‌نمایش (همگی PASS)

- آنالیز میکس نمونه: ‎−۱۹.۳ LUFS، LRA ۱۳.۷ LU، True Peak ‎−۷.۵ dBTP، Corr ۰.۹۸، طیف ۶۴ باند، ۹۶ ستون اسپکتروگرام، ۱۴۰۰ نقطهٔ وکتورسکوپ.
- AIFF ۲۴ بیت: هدر `FORM/AIFF/COMM`، طول دقیق ‎= ۵۴ + فریم×کانال×۳، نرخ نمونه ۴۸۰۰۰ درست در فیلد ۸۰ بیتی.
- WAV INFO: شامل `LIST/INFO/INAM/ISRC`.
- Dither TPDF: تغییر در سطح ~۱ LSB و باقی‌ماندن در محدودهٔ مجاز.
- `matchingGain(-14, -9) = +5 dB`.
- UI: نمایش ورک‌اسپیس‌ها، دیاگرام Routing با ۲ ترک واقعی، دکمهٔ Analyze در هر دو ورک‌اسپیس مقادیر را پر می‌کند.

## در رودمپ باقی مانده

1. ترک‌های Bus/Folder/FX و VCA + سند Pre/Post و Track Delay (بخش ۸ و ۶).
2. سیستم میکروتونال کامل: ربع‌پرده، سوری/کرون، کوک سفارشی، MPE و خروجی MIDI میکروتونال (بخش ۷).
3. بستهٔ کامل پلاگین‌های داخلی (مولتی‌بند، دی‌اسر، گیت، دیتون‌ها، مدولاسیون، گرانولار/اسپکترال، پیچ‌شیفتر) (بخش ۹).
4. Drum Editor، Step Sequencer، Humanize، Arpeggiator، MIDI CC و سخت‌افزار MIDI خارجی (بخش ۷).
5. Pitch correction/فرمانت/ادیت طیفی/ARA (بخش ۱۰).
6. Track Versions/Groups، Arranger Track، Tempo Map، Strip Silence، Freeze/Render، Groove Quantize، Project Manager کامل (بخش ۶ و ۱۴).
7. AAF/OMF باینری واقعی، EuCon/OSC/Dante-AES67، Surround/Atmos و استودیوی ابری (تیکت‌های قبلی رودمپ).
8. FLAC/MP3 در Batch export (نیازمند کدک؛ فعلاً WAV/AIFF).
