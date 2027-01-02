# برنامهٔ بازسازی حرفه‌ای — قدم‌به‌قدم و حساب‌شده

بازخورد کاربر: کل پروژه (هم ظاهر و هم موتور) باید حرفه‌ای‌تر و پخته‌تر شود و کار «قدم قدم و حساب‌شده» جلو برود. این سند نقشهٔ کار است و هر قدم فقط وقتی «انجام‌شده» علامت می‌خورد که در پیش‌نمایش/تست تأیید شود.

## قدم ۱ — پوستهٔ حرفه‌ای و سیستم طراحی (انجام شد)

- نوار ابزار دو‌ردیفه شد: ردیف بالا (برند + ترنسپورت دکمه‌های گرد LED + نمایشگر شیشه‌ای تیره با ارقام کهربایی درشت + تمپو/امضا + بار CPU) و ردیف پایین (تب‌های ورک‌اسپیس با خط زیرین کهربایی + ابزارها + پروژه/ذخیره/خروجی) — دیگر دکمه‌ها به‌هم‌ریخته چندخطی نمی‌شوند (ارتفاع نوار از ۱۴۵ به ~۱۰۰px رسید و روی موبایل ۴۲px + ردیف ابزار).
- تب‌های ورک‌اسپیس به سبک underline-tab (Arrange فعال با خط کهربایی) و دکمه‌های ابزار به شکل چیپ‌های یکدست.
- هدر ترک‌ها بازطراحی شد: نوار رنگ + آیکون سه‌بعدی ۳۰px + نام ۱۲px نیمه‌ضخیم + خط متادیتای `dB · pan · INST` (در دسکتاپ) + دکمه‌های LED کوچک‌تر با فاصله‌گذاری منظم؛ ارتفاع ردیف ۹۲px (دسکتاپ) / ۶۴px (موبایل).
- خط‌کش، باند لوپ، پل‌هد و کلیپ‌ها ظریف‌تر شدند: کلیپ با گوشهٔ ۵px، خط بالای براق، سایهٔ نرم، نام ۱۰px نیمه‌ضخیم و ویوفورم رنگیِ ملایم؛ پل‌هد باریک با هالهٔ کهربایی.
- تب‌های ادیتور به underline-tab تبدیل شد؛ نوار وضعیت جمع‌وجورتر شد.
- مترها در حالت سکون هم نردبان LED کم‌رنگ نشان می‌دهند تا خالی و مرده به نظر نرسند.

## قدم ۲ — میکسر و متریج حرفه‌ای (بعدی)

- کالیبراسیون مترها بر اساس dBFS با نشانه‌گذاری ۰/‎−۶/‎−۱۲/‎−۲۴/‎−۴۸ و Peak Hold واضح.
- کانال استریپ با Input Gain و Phase و HPF واقعی در موتور.
- یکدست‌سازی کانال‌ها با LUNA (بخش‌بندی insert/send/fader، رنگ‌بندی، فلپ‌شدن).

## قدم ۳ — موتور صدا (بعدی)

- فیلترهای biquad استاندارد (RBJ) برای EQ به‌جای شلوی ساده در هر دو موتور C++ و JS + تست‌های عددی پاسخ فرکانسی.
- هموارسازی پارامترها (de-zipper) و محافظت denormal؛ تأیید Sample-Accurate بودن اتوماسیون با تست.
- True Peak با اورسمپلینگ دقیق‌تر، تست‌های Benchmark (CPU load، بافر ۱۶ تا ۲۰۴۸) در CI.

## قدم ۴ — آرنجمنت و ادیت (بعدی)

- Snap پیشرفته (نسبی/مطلق/گروو)، Strip Silence، Track Versions، Freeze/Render.

## قدم ۵ — پلاگین‌های داخلی و میکروتونال و بقیهٔ تیکت‌های رودمپ

- طبق تیکت‌های باقی‌ماندهٔ رودمپ، یکی‌یکی با تست در پیش‌نمایش.


## پیشرفت اجراشده (این نوبت)

### قدم ۲ — متریج کالیبره‌شده dBFS (انجام شد)
- `Meter` بازنویسی شد: مقیاس واقعی dBFS از −۶۰ تا +۶ dB با نردبان ۳dB، خط‌های کالیبراسیون (‎−۴۸، ‎−۳۶، ‎−۲۴، ‎−۱۸، ‎−۱۲، ‎−۶، ‎−۳، ۰، +۳)، گرادیان رنگی سبز→زرد→نارنجی→قرمز بر اساس dB، خط Peak Hold و نشانگر کلیپ قرمز ۲ ثانیه‌ای.
- کنار متر مستر در میکسر ستون برچسب dBFS اضافه شد (‎+۳، ۰، ‎−۳، ‎−۶، ‎−۱۲، ‎−۱۸، ‎−۲۴، ‎−۳۶، ‎−۴۸) با همان نگاشت متر.
- تست: رندر متر با مقادیر ۰.۵ و ۱.۰۵ بدون خطا؛ ۹ برچسب مقیاس در مستر حاضر.

### قدم ۳ — موتور: حذف زیپر و محافظت denormal (انجام شد)
- **JS Mixer** (`ui/js/audio/mixer.js`): هموارسازی ۵ میلی‌ثانیه‌ای (one-pole) برای ولوم و پن هر ترک و ولوم مستر — دیگر تغییر فیدر در حین پخش کلیک/زیپر تولید نمی‌کند؛ اتوماسیون همچنان داخل بلوک درون‌یابی می‌شود و از همان مسیر نرم می‌گذرد. محافظت denormal در biquad و Comb.
- **C++ RealtimeMixer**: همان هموارسازی ۵ms برای gain/pan ترک و master (`smoothGain`, `smoothPanL/R`, `smoothMaster`) + فلاش denormal در `biquadProcess`.
- تست جدید C++: `realtime_mixer_volume_change_is_click_free` — تغییر ناگهانی ولوم از ۰ به ‎−۲۰dB حین پخش، حداکثر پرش نمونه‌به‌نمونه باید کمتر از ۰٫۰۲ باشد (بدون هموارسازی ۰٫۳۲ بود).
- تست JS: پرش نمونه به نمونه ۰٫۰۰۱ (قبل از تغییر ۰٫۳۵۴ و بعد ۰٫۰۳۵) ✓.

### باقی‌ماندهٔ قدم ۲
- Input Gain / Phase / HPF واقعی در کانال (نیاز به فیلد در مدل پروژه + هر دو موتور + UI) — قدم بعد.


### قدم ۲ (تکمیل) — Input Gain / Phase / HPF واقعی کانال (انجام شد)
- مدل: هر ترک حالا `inputGainDb` (‎−۲۴ تا +۲۴ dB)، `phaseInvert` و `hpfHz` (۰ = خاموش، تا ۴۰۰ Hz) دارد؛ در `createTrack`، در JSON هستهٔ C++ (`Project.cpp`) و در `RealtimeMixer`/میکسر JS خوانده و ذخیره می‌شود.
- DSP: HPF فیلتر باتروُرث مرتبهٔ دوم (RBJ high-pass، Q=0.7071) روی هر کانال قبل از اینسرت‌ها اعمال می‌شود؛ Input Gain با همان هموارسازی ۵ms (ضد زیپر) و Phase با ضرب در ‎−۱. هر دو موتور JS و C++ یکسان‌اند.
- UI: در هر نوار میکسر یک ردیف «INPUT» با نوب GAIN، نوب HPF (منحنی لگاریتمی ۲۰ تا ۴۰۰Hz) و دکمهٔ Ø اضافه شد؛ در Inspector هم فیلدهای In Gain، HPF و دکمهٔ Ø Phase قرار گرفت. همه از طریق Undo ثبت می‌شوند و حین درگ زنده اعمال می‌شوند.
- تست JS: +۶dB روی DC ۰٫۲۵ → ۰٫۳۵۳ (۲×۰٫۷۰۷)؛ Phase → ‎−۰٫۱۷۷؛ سینوس ۵۰Hz با HPF ۲۰۰Hz → پیک ۰٫۰۲۲ (‎≈−۲۴dB) ✓. UI: ۳ ردیف INPUT با ۶ نوب و ۳ دکمهٔ Ø ✓.
- تست C++ جدید: `realtime_mixer_input_gain_phase_and_highpass` (همان سه بررسی) اضافه شد و در CI core اجرا می‌شود.


### شروع بستهٔ پلاگین‌های داخلی (تیکت bc962dca) — دستهٔ اول: Gate، Tilt EQ، Delay
- **Tune Gate**: گیت با Threshold و Release؛ وقتی پیک زیر آستانه باشد با زمان آزادسازی نرم بسته می‌شود (attack 1ms ثابت).
- **Tune Tilt EQ**: شیب تن‌بالانس حول ۱kHz با دو شلف (lowShelf +1×tilt، highShelf −1×tilt) — معادل +tilt در بیس و −tilt در تریبل.
- **Tune Delay**: دیلی استریو با Time (۱ تا ۲۰۰۰ms)، Feedback (تا ۰٫۹۵) و Mix؛ بافر ۲٫۱ ثانیه‌ای برای هر کانال.
- هر سه با DSP واقعی در **هر دو موتور JS و C++** پیاده شدند؛ در `Project.cpp` هم نگاشت پارامترهای نام‌دار رابط وب (`params`) به سه پارامتر موتور اضافه شد (این یک باگ قدیمی برای EQ/Comp در موتور نیتیو را هم رفع می‌کند). در Inspector دکمه‌های «+ Gate»، «+ Tilt»، «+ Delay» اضافه شد و پنجرهٔ هر پلاگین داخلی نوب‌های خودش را نشان می‌دهد.
- تست JS: گیت روی ‎−۵۰dB با آستانهٔ ‎−۳۰dB → دم به ۰؛ Tilt ‎+۱۲dB روی DC → ۰٫۲۸۲؛ Delay با ۱۰۰ms و Mix=۱۰۰٪ → خشک صفر و اکو ۰٫۱۷۷ در ۱۰۰ms بعد ✓. پنجرهٔ Tune Delay با ۳ نوب Time/Feedback/Mix باز شد ✓.
- تست C++ جدید: `realtime_mixer_tilt_gate_and_delay_inserts` (همان سه بررسی) اضافه شد.
- باقی‌ماندهٔ تیکت پلاگین‌ها برای نوبت‌های بعد: مولتی‌بند، De-Esser، Expander، Transient Shaper، Dynamic/Linear-phase/Tilt بیشتر، Plate/Spring، Stereo Delay، Chorus/Flanger/Phaser، Distortion، Bit Crusher، Pitch Shifter.


### دستهٔ دوم پلاگین‌های داخلی (تیکت bc962dca): Chorus، Flanger، Distortion، Bit Crusher
- **Tune Chorus**: خط تأخیر مدوله با LFO سینوسی (Rate، Depth، Mix)، تأخیر پایه ۱۴ms و دامنه ۰ تا ۱۲ms؛ کانال راست LFO با ۹۰ درجه اختلاف فاز.
- **Tune Flanger**: همان موتور مدوله با تأخیر پایهٔ ۱٫۲ms، فیدبک تا ۰٫۹ (Mix ثابت ۰٫۵).
- **Tune Distortion**: اشباع tanh با Drive تا +۳۶dB، فیلتر Tone (یک pole، ۸۰۰Hz تا ~۱۵kHz) و Mix خشک/مرطوب.
- **Tune Bit Crusher**: کاهش بیت (۱ تا ۱۶ بیت با میان‌یابی مید-ترد) و Downsample (نگه‌داشت نمونه تا ۶۴ برابر) با Mix.
- هر چهار با DSP واقعی در **هر دو موتور JS و C++** پیاده شدند؛ در `Project.cpp` هم نگاشت `params` رابط وب برای این چهار نوع اضافه شد. در Inspector دکمه‌های «+ Chorus»، «+ Flanger»، «+ Drive»، «+ Crush» اضافه شد و هر پلاگین پنجرهٔ نوب‌های مخصوص خود را دارد.
- تست JS در پیش‌نمایش: Bit Crusher با ۴ بیت روی DC ۰٫۳ → ۰٫۱۷۶۷۸ (۲۵٪×۰٫۷۰۷) ✓؛ Distortion با Drive +۲۴dB روی DC ۰٫۰۲ → ۰٫۲۱۶۹ (tanh(۰٫۳۱۷)×۰٫۷۰۷) ✓؛ Chorus و Flanger روی سینوس ۴۴۰Hz خروجی کرانه‌دار (پیک ۰٫۳۵۴ و ۰٫۲۹۱) با اختلاف RMS از سیگنال خشک (۰٫۱۳۵ و ۰٫۲۰۷) ✓؛ چهار دکمهٔ Inspector در UI حاضرند ✓.
- تست C++ جدید: `realtime_mixer_distortion_and_bitcrusher_inserts` (همان دو بررسی عددی) اضافه شد.
- باقی‌ماندهٔ تیکت: مولتی‌بند، De-Esser، Expander، Transient Shaper، Dynamic EQ، Linear-phase EQ، Plate/Spring Reverb، Stereo Delay، Phaser، Pitch Shifter، و پیش‌ست‌ها/اتوماسیون/متر پلاگین‌ها.


### دستهٔ سوم پلاگین‌های داخلی (تیکت bc962dca): Phaser، De-Esser، Transient Shaper، Expander
- **Tune Phaser**: چهار مرحله all-pass درجه‌یک برای هر کانال با Sweep سینوسی ۲۰۰Hz تا ۳٫۶kHz (Rate، Depth، Mix) و فیدبک ثابت ۰٫۲۵.
- **Tune De-Esser**: فیلتر بالاگذر باتروُرث در فرکانس انتخابی (۱٫۵ تا ۱۲kHz) به‌عنوان کلید آشکارساز؛ کاهش بهرهٔ باند پهن تا سقف Range (۰ تا ۲۴dB) با Attack ۱ms و Release ۶۰ms.
- **Tune Transient**: دو پیرو پوش (سریع ۰٫۵ms/۳۰ms و کند ۱۵ms/۱۸۰ms) برای جداسازی گذرا از بدنه؛ Attack و Sustain هر کدام ‎−۱۲ تا +۱۲dB، خروجی محدود به ۰٫۰۵ تا ۴ برابر.
- **Tune Expander**: بسط‌دهندهٔ پایین‌رو با Threshold، Ratio تا ۱۰:۱ و Release (۲۰ تا ۱۰۰۰ms) — زیر آستانه بهره با شیب (ratio−1) کم می‌شود.
- هر چهار با DSP واقعی در **هر دو موتور JS و C++** و نگاشت `params` در `Project.cpp`؛ در Inspector دکمه‌های «+ Phaser»، «+ De-Ess»، «+ Transient»، «+ Expander» اضافه شد و هر پلاگین پنجرهٔ نوب‌های خودش را دارد.
- تست JS در پیش‌نمایش: Phaser روی سینوس ۴۴۰Hz اختلاف RMS ۰٫۱۸۹ از خشک با پیک کرانه‌دار ۰٫۲۲۷ ✓؛ De-Esser روی سینوس ۸kHz، RMS از ۰٫۲۵۰ به ۰٫۰۸۱ (‎≈−۹٫۸dB) ✓؛ Transient روی پلهٔ ۰٫۲، پیک آغاز ۰٫۵۶۳ و دم ۰٫۱۴۱۴ ✓؛ Expander روی DC ‎−۵۰dB با آستانهٔ ‎−۳۰dB و ۳:۱، دم ۲٫۲۳e-۵ (‎−۴۰dB) ✓؛ چهار دکمهٔ Inspector در UI حاضرند ✓.
- تست C++ جدید: `realtime_mixer_phaser_deesser_transient_and_expander_inserts` (همان چهار بررسی) اضافه شد.
- باقی‌ماندهٔ تیکت: مولتی‌بند کمپرسور، Dynamic EQ، Linear-phase EQ، Plate/Spring Reverb، Stereo Delay، Pitch Shifter، و پیش‌ست‌ها/اتوماسیون/متر پلاگین‌ها.


### دستهٔ چهارم پلاگین‌های داخلی (تیکت bc962dca): Multiband Compressor، Stereo Delay، Plate Reverb، Pitch Shifter
- **Tune Multiband**: تقسیم سه‌باندی با فیلترهای RBJ (لوپس ۲۵۰Hz و های‌پس ۴kHz، Q=۰٫۷۰۷۱)، آشکارساز و کمپرسور مستقل برای هر باند (Threshold، Ratio تا ۱۰:۱، Makeup تا ‎+۱۲dB، Attack ۵ms و Release ۱۰۰ms). جمع سه باند بدون فشرده‌سازی دقیقاً سیگنال ورودی را بازمی‌سازد.
- **Tune Stereo Delay**: دیلی پینگ‌پنگ استریو با زمان مستقل چپ و راست (۱ تا ۲۰۰۰ms)، فیدبک ضربدری تا ۰٫۹ و Mix؛ اکوی اول روی چپ و اکوی بعدی روی راست می‌پیچد و همین‌طور تا محو شدن.
- **Tune Plate**: ریورب صفحه‌ای با شبکهٔ فیدبک ۴ خطی و ماتریس هادامارد متعامد، دمپینگ یک‌قطبی در مسیر فیدبک، طول خطوط بر اساس Size (۰٫۵ تا ۱٫۵ برابر) و طول‌های کانال راست ۳٪ متفاوت برای پهنای استریو (Size، Damp، Mix).
- **Tune Pitch Shift**: شیفتر دانه‌ای دو-هد با پنجرهٔ ۴۰ms و کراس‌فید برابر-توان سینوسی؛ ‎−۱۲ تا +۱۲ نیم‌پرده بدون تغییر تمپو، با Mix. برای نیم‌پردهٔ صفر مستقیماً عبور می‌دهد (بدون تأخیر).
- برای Stereo Delay پارامتر چهارم لازم بود، پس `param3` به `PluginSlot` در هستهٔ C++ (سریال‌سازی/خواندن JSON) و به `Insert` در `RealtimeMixer` اضافه شد؛ نگاشت `params` رابط وب برای هر چهار نوع در `Project.cpp` آمد.
- هر چهار با DSP واقعی در **هر دو موتور JS و C++**؛ در Inspector دکمه‌های «+ Multiband»، «+ St Delay»، «+ Plate»، «+ Pitch» و پنجرهٔ نوب‌های مخصوص هر پلاگین اضافه شد.
- تست JS در پیش‌نمایش: Multiband روی DC ۰٫۵ با آستانهٔ ‎−۱۸dB و ۴:۱ → ۰٫۱۲۵۶۷ (مقدار نظری ۰٫۱۲۵۶۶) ✓؛ Stereo Delay: سکوت پیش از ۴۸۰۰ نمونه، اکوی چپ ۰٫۱۷۶۸ در ۱۰۰ms، سکوت راست در همان نقطه و اکوی راست ۰٫۰۸۸۴ در ۳۰۰ms ✓؛ Plate: کرانه‌دار (پیک ۰٫۱۳۸) و میرای مشخص (۰٫۵s → ۰٫۰۴۴، ۱s → ۰٫۰۱۰۳، ۲s → ۶٫۱e-۴، ۴٫۸s → ۵e-۷) ✓؛ Pitch Shift: نسبت انرژی ۸۸۰Hz به ۴۴۰Hz حدود ۴۸۰۰ برابر و برای ‎−۱۲ نیم‌پرده ۲۲۰Hz به ۴۴۰Hz حدود ۳۲۹ برابر ✓؛ چهار دکمهٔ Inspector در UI حاضرند ✓.
- تست C++ جدید: `realtime_mixer_multiband_stereodelay_plate_and_pitchshifter_inserts` (همان چهار بررسی با Goertzel) اضافه شد.
- باقی‌ماندهٔ تیکت: Dynamic EQ، Linear-phase EQ، Spring Reverb، مدیریت پریست، اتوماسیون پارامتر پلاگین‌ها و متر داخلی هر پلاگین.


### دستهٔ پنجم (پایانی) پلاگین‌های داخلی (تیکت bc962dca): Dynamic EQ، Linear-phase EQ، Spring Reverb + پریست و اتوماسیون
- **Tune Dynamic EQ**: فیلتر باندپس RBJ (۰dB پیک) به‌عنوان باند آشکارساز؛ وقتی پیک باند از Threshold بگذرد، همان باند تا سقف Range کم می‌شود (Freq، Threshold، Range، Q؛ Attack ۳ms و Release ۸۰ms) — ساختار bell با `y = x + bp·(g−1)`.
- **Tune Linear EQ**: اکولایزر فاز-خطی واقعی با کرنل FIR ۲۵۵ تایی که از نمونه‌برداری فرکانسیِ منحنی RBJ (شلف پایین/پیک/شلف بالا) با پنجرهٔ Hann ساخته و روی DC نرمال می‌شود؛ تأخیر ذاتی ۱۲۷ نمونه. (Low/Mid/High dB)
- **Tune Spring**: ریورب فنری با زنجیرهٔ چهار آل‌پس پراکنده‌ساز (۵٫۱ تا ۱۲٫۱ms) پیش از خط تأخیر ۵۰ms با فیدبک و دمپینگ یک‌قطبی (Decay، Tone، Mix).
- **مدیریت پریست**: ماژول جدید `ui/js/audio/pluginpresets.js` با پریست‌های کارخانه‌ای برای هر ۲۰ نوع پلاگین و ذخیره/حذف پریست کاربر روی حافظهٔ دستگاه (`localStorage`)؛ در پنجرهٔ هر پلاگین نوار «Preset / Save / Delete» اضافه شد و پارامترها از ماژول مشترک `ui/js/audio/insertparams.js` خوانده می‌شوند.
- **اتوماسیون پارامتر پلاگین**: کلید لِین‌ها در `track.automation` به‌صورت `ins:<insertId>:<param>` است؛ دکمهٔ «A» کنار هر نوب لِین را در حالت Read می‌سازد، تب Automation ادیتور همهٔ پارامترهای اینسرت‌ها را با بازهٔ واقعی نشان می‌دهد و می‌توان روی آن نقطه رسم کرد. **هر دو موتور** مقدار اتوماسیون را در ابتدای هر بلوک ارزیابی می‌کنند (JS در `mixer.js` و C++ در `RealtimeMixer::processInserts` با `tickStart`) و `PluginSlot` در C++ هم لِین‌ها را در JSON می‌خواند/می‌نویسد. درگ زندهٔ نوب‌ها هم در موتور JS بدون Undo روی صدا اعمال می‌شود (`setLive` با `inserts`).
- تست JS در پیش‌نمایش: Dynamic EQ روی سینوس ۱kHz → RMS از ۰٫۲۵ به ۰٫۰۵۶ ✓؛ Linear EQ با Low ‎+۶dB روی DC ۰٫۲۵ → ۰٫۳۵۲۷ (نظری ۰٫۳۵۲۷) و حالت تخت → ۰٫۱۷۶۸ ✓؛ Spring روی برست → کرانه‌دار (پیک ۰٫۲۹) و میرای مشخص (۱۳هزار نمونه → ۰٫۲۸۹، ۴۰هزار نمونه → ۰٫۰۰۲۵) ✓؛ اتوماسیون Tilt روی DC: ابتدا ۰٫۱۷۶۸ و میان راه ۰٫۵۵۳ (مطابق منحنی) ✓؛ پریست‌ها: ۳ پریست کارخانه‌ای Comp + ذخیره/حذف کاربر (۳ → ۴ → ۳) ✓؛ پنجرهٔ پلاگین: Preset/Save/Delete و سه دکمهٔ A و لِین `ins:ins-test:thresholdDb` ساخته شد ✓؛ تب Automation پارامترهای `Tune Comp · Threshold/Ratio/Makeup` را نشان داد ✓.
- تست C++ جدید: `realtime_mixer_dyneq_lineareq_spring_and_insert_automation` (همان چهار بررسی) اضافه شد.
- تیکت bc962dca با این دسته کامل شد: هر ۱۶ نوع افکت خواسته‌شده + پریست + اتوماسیون + مترهای دقیق LUFS/True Peak در هر دو موتور.


### تیکت میکروتونال (3ae95212): ربع‌پرده، سوری و کرون
- **مدل**: `project.tuning` شامل `system`، `name`، `referenceHz` (۴۰۰ تا ۴۸۰Hz، پیش‌فرض ۴۴۰) و `offsets` (۱۲ عدد سنت برای هر کلاس پیچ، ‎−۱۰۰ تا +۱۰۰) و `bendRange`؛ ماژول `ui/js/tuning.js` با پریست‌های ۱۲-TET، ربع‌پرده (۲۴-TET با ‎+۵۰ و ‎−۵۰ سنت)، شور (می کرون)، شور+سوری (دو سوری)، همایون (لا کرون) و «سفارشی»، به‌علاوهٔ `noteFrequency`، `noteLabel` (مثل «E4 −50¢»)، `pitchBendBytes` و `midiTuningMessages` (RPN 0 برای حساسیت بند + پیام Pitch-Bend + Note On روی نزدیک‌ترین کلید) و `mpeZoneSetup` برای تنظیم RPN کانال‌های ناحیهٔ MPE.
- **پیچ‌بند هر نت**: فیلد `cents` در هر نت (`createNote` و ویرایشگر MIDI) و اعمال آن در محاسبهٔ فرکانس.
- **هر دو موتور**: در JS (`mixer.js`) و C++ (`RealtimeMixer`) فرکانس نت = `referenceHz × 2^((pitch − 69 + (offset[pitch%12] + cents)/100)/12)` و نرخ سمپلر هم به همان نسبت؛ C++ این مقادیر را از JSON (`tuning` و `cents`) می‌خواند/می‌نویسد.
- **UI**: دکمهٔ «Tuning» در نوار ابزار و دکمهٔ «Tuning · <name>» در تب MIDI، پنجرهٔ «Tuning & Microtonal» با انتخاب سیستم، فرکانس مرجع، بازهٔ بند، ۱۲ ورودی سنت و صفحه‌کلید میکروتونال دو اکتاو (نمایش نام نت با انحراف سنت و فرکانس، پخش با ساز انتخاب‌شده)؛ در ادیتور MIDI اسلایدر «Cents» برای نت انتخاب‌شده و نشانگر ‎±c روی نت‌های بنددار.
- تست JS در پیش‌نمایش: `noteFrequency` برای ۴۴۰، ۴۳۲، ۴۲۷٫۴۷ (‎−۵۰ سنت) و ۴۵۲٫۸۹ (+۵۰ سنت) ✓؛ رندر واقعی A4: ۱۲-TET → انرژی ۴۴۰Hz ۶٫۳۶M در برابر ۴۵k برای ۴۵۲٫۹؛ سوری +۵۰ → ۶٫۲۲M روی ۴۵۲٫۹ در برابر ۳۱k روی ۴۴۰؛ بند نت ‎−۵۰ → ۶٫۴۸M روی ۴۲۷٫۵؛ مرجع ۴۳۲ → ۶٫۴۲M روی ۴۳۲ ✓؛ پیام‌های MIDI: RPN 0 = ۲ نیم‌پرده + Bend = 6144 (کلید ۷۰، ۵۰ سنت بم) ✓؛ پنجرهٔ Tuning: ۱۳ کلید و ۱۲ ورودی سنت و انتخاب پریست شور → `offsets[4] = −50` ✓؛ تب MIDI: اسلایدر Cents و دکمهٔ Tuning ✓.
- تست C++ جدید: `realtime_mixer_microtonal_tuning` (چهار بررسی Goertzel: ۱۲-TET، سوری، بند نت، مرجع ۴۳۲) اضافه شد.
- یادداشت: خروجی فیزیکی MIDI به سخت‌افزار بیرونی (فرستادن همین پیام‌ها به پورت MIDI) همراه تیکت ابزارهای MIDI/سخت‌افزار (`cf3f8ab4`) وصل می‌شود؛ تولید پیام‌ها و RPN/MPE همین‌جا آماده است.


## هشت تیکت پایانی رودمپ — همه انجام شدند

### مسیردهی حرفه‌ای (e06c93ab): Bus، FX، VCA، Pre/Post، Sidechain، Delay
- **مدل**: `track.kind` حالا `bus`/`fx`/`vca` را هم دارد؛ فیلدهای `outputBus`، `vcaId`، `sidechainId`، `delayMs` و `sends.preFader` در `createTrack`، در JSON هستهٔ C++ (`Project.cpp`) و در هر دو موتور.
- **موتور JS و C++**: ترتیب پردازش دو-مرحله‌ای (ترک‌های عادی سپس Bus/FX)؛ ترک‌هایی که `outputBus` دارند به بافر آن باس جمع می‌شوند و باس پس از اینسرت‌ها/فیدر خودش به مستر می‌رود؛ VCA فیدر گروهی روی گین ترک‌های عضو ضرب می‌شود (خودش صدا ندارد)؛ سند Pre-fader قبل از فیدر برداشته می‌شود؛ Sidechain آستانهٔ Compressor/Gate را از پیک آخرین بلوکِ ترک کلید می‌گیرد؛ تأخیر هر ترک (۰ تا ۵۰۰ms) خط تأخیر اختصاصی دارد.
- **UI**: بخش Routing در Inspector (Out، VCA، Sidechain، Delay ms، چک‌باکس Pre سند)، دکمه‌های «+ Bus»، «+ FX»، «+ VCA» در بخش Project، و نمودار Routing بازنویسی شد: نودهای Bus/FX و VCA، سیم‌ها به باس هدف، سیم کنترل VCA، برچسب PRE/POST سندها.
- تست JS: Bus با ‎−۶dB → ۰٫۰۶۲۶۴۸ (نظری ۰٫۰۶۲۶۴۸) ✓؛ VCA ‎−۶dB → ۰٫۰۸۸۵۹۸ (نظری ۰٫۰۸۸۵۹۸) ✓؛ Delay ۱۰ms → سکوت تا نمونهٔ ۴۷۹، برست از ۴۸۰ تا ۵۲۷۹ ✓. تست C++ جدید `realtime_mixer_bus_vca_and_track_delay`.

### ادیتور درام، سکوئنسر گام و ابزارهای MIDI (cf3f8ab4)
- ماژول `ui/js/midiTools.js`: نقشهٔ درام (Kick/Snare/Rim/Clap/Hat/OpenHat/Toms/Crash/Ride/Perc)، تبدیل الگوی گام به نت، Humanize (تایمینگ/ولاسیتی با RNG قابل‌تکرار)، Transform (ترنسپوز، Legato، Staccato، Quantize، مقیاس ولاسیتی، Articulation: normal/staccato/accent/ghost/legato)، آرپژاتور (up/down/updown/random با اکتاو و گیت)، لِین CC با تولید پیام‌های CC، دستیار زنجیرهٔ آکورد (مینور/ماژور/ایرانی: شور، همایون، سه‌گاه)، و خروجی Web MIDI سخت‌افزاری (`midiOut`).
- پنجرهٔ «MIDI Tools» از تب MIDI ادیتور: گرید ۱۶/۳۲ استپی قابل‌کلیک با نمایش ضرب‌ها، Insert pattern، همهٔ ابزارهای نت، آرپژاتور، نوشتن رامپ CC روی ۸ میزان، نوشتن زنجیرهٔ آکورد در ترک آکورد، اسکن پورت‌های MIDI و ارسال نت تست با پیام‌های کوک میکروتونال.
- تست: الگوی نمونه ۱۴ نت، Humanize (tick ۹۹۰، ولاسیتی ۰٫۸۹)، Legato ۴۸۰، ترنسپوز +۱۲ نیم‌پرده، آرپژ ۱۶ نت، زنجیره ۴ آکورد، پیام‌های CC رامپ (۰/۳۲/۶۴).

### ادیت و ترمیم وکال (d1415ffe)
- ماژول `ui/js/audio/vocal.js`: شیفتر پیچ فاز-ووکدر (FFT رادیکس-۲، پنجرهٔ Hann ۱۰۲۴، هاپ ۲۵۶) با اصلاح پوش فرکانسی برای حفظ فرمانت (`formant` ۰..۱)، کاهش نویز طیفی (پروفایل نویز از ساکت‌ترین فریم‌ها + گیت Wiener با کف dB)، حذف کلیک، تشخیص نواحی ساکت/صدا، حذف سکوت، هم‌ترازی Take با همبستگی متقابل، و تحلیل پیچ (ARA-مانند: کانتور f0 و سگمنت‌های واکه‌دار با ترجیح هارمونیک) ذخیره‌شده در `project.ara`.
- پنجرهٔ «Vocal tools» در تب Clip: شیفت پیچ/فرمانت، کاهش نویز، حذف کلیک، حذف سکوت، تحلیل پیچ، هم‌ترازی با رفرنس — همه غیرمخرب (منبع جدید + جایگزینی کلیپ‌ها در Undo).
- تست: شیفت ‎+۱۲ نیم‌پرده سینوس ۴۴۰ → انرژی ۸۸۰Hz برابر ۵٫۳M در برابر ۱۳ برای ۴۴۰ ✓؛ کاهش نویز: تن ۵۰۰Hz حفظ شد (۱۰٫۲۹M → ۱۰٫۲۸M) و RMS نویز ۰٫۰۲۳۲ → ۰٫۰۱۴۷ ✓؛ هم‌ترازی سیگنال با تأخیر ۳۰۰ نمونه → lag=۳۰۰ با همبستگی ۱ ✓؛ تشخیص نواحی صدا در سیگنال با دو برست دقیقاً دو ناحیه ✓.

### نسخه‌های ترک، نقشهٔ تمپو و مدیریت پروژه (437f9351)
- ماژول `ui/js/projecttools.js`: ذخیره/بازخوانی/تغییر نام/حذف نسخهٔ ترک (تمام فیلدهای مهم ترک)، گروه‌های ترک (Vol ±3، Mute مشترک)، مارکرها و بخش‌های Arranger، نقشهٔ تمپو/امضای زمان با `tempoAtTick`، Strip Silence واقعی (تقسیم کلیپ بر اساس نواحی صوتی)، Freeze/Unfreeze ترک (رندر ترک با اینسرت‌ها به یک کلیپ و Bypass اینسرت‌ها با پشتیبان برای بازگشت)، کوانتایز گروو (۵ تمپلیت با قدرت قابل‌تنظیم)، گزارش رسانهٔ گم‌شده، و میان‌برهای قابل‌تنظیم (ذخیره در localStorage و اعمال فوری در `ui/js/ui/keys.js`).
- پنجرهٔ «Project Manager» (دکمهٔ Project در نوار ابزار) همهٔ این‌ها را یک‌جا دارد.
- تست: ذخیرهٔ نسخه ✓، کوانتایز گروو (۲۳۵ → ۲۴۰) ✓، `tempoAtTick(4000)` با نقشه ۱۱۰/۱۴۰ → ۱۴۰ ✓، گزارش رسانهٔ گم‌شده ۰ ✓.

### پسا‌تولید: Surround / Atmos (55c3c160)
- ماژول `ui/js/audio/surround.js`: چیدمان‌های 5.1 (۶ کانال)، 7.1.4 (۱۲ کانال) و 9.1.6 (۱۶ کانال) با موقعیت آزیموت/الویشن هر اسپیکر و ماسک کانال؛ پنینگ سه‌بعدی با قانون کسینوس-مربع و نرمال‌سازی انرژی + LFE؛ رندر Surround کل سشن بر اساس `track.surroundPan` هر ترک؛ تولید ADM XML (audioProgramme/Content/Object/PackFormat/ChannelFormat/BlockFormat با موقعیت‌ها) و خروجی **ADM-BWF**: RIFF/WAVE با `fmt ` به‌صورت WAVE_FORMAT_EXTENSIBLE (۴۰ بایت، ماسک کانال، SubFormat PCM)، چانک `bext` استاندارد BWF (۶۰۲ بایت) و چانک `axml` با XML‌های ADM، PCM ۲۴ بیت.
- پنجرهٔ «Surround / Atmos» (دکمهٔ Surround… در Inspector › Project): انتخاب چیدمان، تنظیم Az/El هر ترک، رندر و دانلود فایل ADM-BWF، خروجی XML.
- تست: بهره‌های 5.1 در آزیموت ۳۰ درجه (R ۰٫۷۸، C ۰٫۵۹، L ۰٫۲۰، LFE ۰٫۵) ✓؛ فایل BWF: RIFF/WAVE/bext/axml/WAVE_FORMAT_EXTENSIBLE/۶ کانال ✓؛ رندر 5.1 سشن دمو ۶ کانال × ۳۸۴۰۰۰ نمونه ✓؛ XML شامل audioProgramme ✓.

### تبادل AAF / OMF (9d1ffa76)
- `ui/js/audio/cfb.js`: نویسنده و خوانندهٔ کامل Microsoft Compound File Binary (OLE2) — هدر ۵۱۲ بایتی، زنجیرهٔ FAT، ورودی‌های دایرکتوری UTF-16، جریان‌های بزرگ‌تر از ۴۰۹۶ بایت در سکتورهای معمولی (جریان‌های کوچک با صفر پر می‌شوند).
- `ui/js/aaf.js`: خروجی `.aaf`/`.omf` به‌صورت کانتینر CFB شامل جریان‌های `MetaData`، `TuneEDL` (ترک‌ها، کلیپ‌ها با موقعیت Ticks و Samp، Fadeها، Gain، Pitch، Timecode، Tempo map، مارکرها، Arranger) و `Audio_NN.wav` (یک WAV ۲۴ بیت به‌ازای هر ترک) + `README`؛ ورود با گزارش تفاوت (ترک/کلیپ اضافه‌شده، رسانهٔ گم‌شده، اختلاف نرخ نمونه‌برداری، Timecode).
- دکمه‌های «Export AAF»، «Export OMF» و «Import AAF / OMF» در Session › Exchange.
- تست: رفت‌وبرگشت CFB (Hello و Audio_01.wav ۵۰۰۰ بایت) ✓؛ خروجی AAF سشن دمو ۵٫۸MB با ۳ ترک و ۲ کلیپ؛ ورود همان فایل ۳ ترک و ۳ کلیپ اضافه کرد با گزارش diff ✓. یادداشت: این کانتینر Tune با EDL کامل و WAVهای استاندارد است (مدل شیء کامل Avid پیاده‌سازی نشده؛ WAVها مستقیماً در Pro Tools وارد می‌شوند).

### کنترلر سخت‌افزاری و شبکهٔ صدا (f5d39431)
- `ui/js/osc.js`: کدگذاری/کدگشایی باینری OSC 1.0 (i/f/s/T/F با padding)، نقشهٔ آدرس‌های Tune (`/tune/track/N/fader|pan|mute|solo|name`، `/tune/master/volume`، `/tune/transport/...`، `/tune/tempo`)، تولید پیام‌های وضعیت برای همگام‌سازی اولیه، اعمال پیام ورودی روی پروژه، پل WebSocket↔OSC، پروفایل EuCon-مانند (۹ فرمان fader/pan/mute/solo/bank/transport/master) و اعمال فرمان JSON، به‌علاوهٔ تنظیمات شبکهٔ صدا (`networkAudio`: پروتکل Dante/AES67/AVB، دستگاه، کانال‌ها و نقشهٔ مسیر خروجی‌ها).
- پنجرهٔ «Controllers & Network» (دکمهٔ Devices…): ذخیرهٔ کنترلرها (MCU/OSC/EuCon) در پروژه، روشن/خاموش کردن پل OSC، تست OSC، انتخاب پروتکل/دستگاه/تعداد کانال شبکه و ماتریس مسیر ۱۶ کانال اول. MCU موجود از Web MIDI استفاده می‌کند.
- تست: رفت‌وبرگشت OSC (`/tune/track/1/fader` مقدار ۰٫۵) ✓؛ ۱۷ پیام وضعیت ✓؛ اعمال EuCon برای مستر ✓.

### استودیوی ابری و کتابخانهٔ سشن (135aa503)
- `ui/js/cloud.js`: ساخت صفحهٔ ریویوی خودبسندهٔ HTML (پخش‌کنندهٔ میکس ۱۶ بیت داخل صفحه، کامنت با تایم‌کد، ذخیره در localStorage، خروجی JSON کامنت‌ها) و ادغام کامنت‌های برگشتی در ژورنال سشن؛ کتابخانهٔ سشن (ذخیره/اعمال/حذف تمپلیت در localStorage)؛ همکاری زندهٔ دو-نفره روی BroadcastChannel (آینه‌کردن ویرایش‌ها بین تب‌ها/پنجره‌های همین دستگاه) و بستهٔ همکاری JSON برای همکار راه دور.
- پنجرهٔ «Cloud & Library» (دکمهٔ Cloud…): ساخت لینک ریویو، ورود کامنت‌ها، کتابخانهٔ سشن، شروع/توقف همکاری زنده، خروجی/ورودی بستهٔ همکاری.
- تست: HTML ریویو شامل عنصر audio و کامنت ✓ (۴۲۲۴ بایت)؛ ذخیره/فهرست کتابخانه ✓؛ کانال همکاری فعال ✓.

### CI
- تست C++ جدید مسیردهی (`realtime_mixer_bus_vca_and_track_delay`) همراه تغییرات Bus/VCA/Delay در `RealtimeMixer` و ذخیره‌سازی فیلدهای مسیردهی در `Project.cpp` به CI اضافه شد؛ هفت تیکت دیگر JS/UI هستند و در پیش‌نمایش تست شدند.


### پاس ظاهری Fender Studio Pro + منوی بالا + پلاگین‌های حرفه‌ای
- **منوی بالا (`.menubar` / `ui/js/ui/menubar.js`)**: نوار منو در بالای صفحه با Project، Edit، Track، Clip، Audio، View، Settings و Help؛ هر منو یک پاپ‌آور با فرمان‌های واقعی دارد (پروژه/سشن/خروجی/مدیریت پروژه، Undo/Redo/Copy/Paste/Duplicate/Delete، افزودن Audio/Instrument/Bus/FX/VCA و Mute/Solo/Arm، Split/Transpose/Process/Vocal tools/MIDI tools، تنظیمات صدا/کوک/کنترلرها/Surround، ورک‌اسپیس‌ها و پنل‌ها، میان‌برها، دربارهٔ برنامه). شبکهٔ `.app` به چهار ردیف (منو، نوار ابزار، اصلی، وضعیت) اصلاح شد.
- **تایم‌لاین به سبک Studio One**: ارتفاع ردیف ۵۸px (موبایل ۵۰px)، هدر ترک تیرهٔ جمع‌وجور با نوار رنگ ۴px، آیکون ۲۴px، نام نیمه‌ضخیم و دکمه‌های ریز M/S/● با رنگ‌های اختصاصی؛ کلیپ‌ها با فیلتر رنگی واقعیِ ترک (رفع باگ CSS custom property که با `Object.assign(style)` ست نمی‌شد و همهٔ کلیپ‌ها کهربایی می‌شدند)، نوار رنگی ۳px بالای کلیپ، ویوفورم تیره/روشن بر اساس روشنایی رنگ، دسته‌های Fade و خط Gain فقط روی Hover/انتخاب؛ خط‌کش با شماره‌های میزان و باند لوپ تمام‌ارتفاع؛ گرید شفاف‌تر و پس‌زمینهٔ لِین یکدست؛ نوار زیر ابزار روی موبایل تک‌خطی و اسکرول‌شو.
- **پنجرهٔ حرفه‌ای پلاگین (`ui/js/ui/pluginwindow.js`)**: نمایشگر زندهٔ پاسخ/منحنی/echo/decay برای هر ۲۰ نوع پلاگین (پاسخ فرکانسی EQ با ضرایب واقعی RBJ، منحنی انتقال کمپرسور با Knee نرم و خط آستانه، منحنی Expander/Gate، echogram دیلی/استریو دیلی، LFO چوروس/فلنجر/فِیزر، منحنی decay پلیت/اسپرینگ، tanh دیستورشن، پله‌های Bit Crusher، چرخ پیچ Pitch Shifter) که با چرخاندن نوب‌ها زنده رسم می‌شود؛ نوار پریست/ذخیره/حذف، دسته‌بندی پلاگین، نوب‌های بزرگ با مقدار عددی و دکمهٔ A اتوماسیون.
- **DSP حرفه‌ای‌تر (هر دو موتور)**: کمپرسور با **Knee نرم ۶dB** و پارامتر **Attack** (۰٫۱ تا ۱۰۰ms، پیش‌فرض ۱۰) در JS و C++؛ گیت با **Hold** (تا ۵۰۰ms، ضد چتر) در JS و C++؛ دیلی با **Tone** (فیلتر Lowpass در مسیر فیدبک) در JS و C++. نگاشت `params` در `Project.cpp` و `INSERT_PARAM_DEFS` به‌روز شد.
- تست JS: کمپرسور بالای Knee دقیقاً ۰٫۱۰۵۷۳۷ (نظری ۰٫۱۰۵۷۳۷) ✓؛ درون Knee نرم دقیقاً ۰٫۰۶۶۲۷۷ (نظری ۰٫۰۶۶۲۷۷) ✓؛ Hold گیت در نمونهٔ ۷۰۰۰ خروجی باز ۰٫۰۰۷۰۷ در برابر ۰٫۰۰۰۷۱ بدون Hold ✓؛ هر ۲۰ پنجرهٔ پلاگین با گراف و تعداد نوب برابر تعریف‌ها باز شدند ✓؛ منوها هشت‌گانه در بالای صفحه ✓.
- تست C++ جدید `realtime_mixer_compressor_knee_and_gate_hold` اضافه شد.


### پلاگین‌های آنالوگ و دیجیتال به سبک Logic Pro
- تحقیق روی فهرست پلاگین‌های Logic Pro (Compressor با مدل‌های Platinum Digital / Studio & Vintage VCA / FET / Opto، Channel EQ و Linear Phase EQ، Multipressor، DeEsser 2، Noise Gate، Space Designer/ChromaVerb، Delay Designer/Tape Delay/Stereo Delay، Chorus/Flanger/Phaser/Overdrive/Bitcrusher و…) و الگوگیری از همان دسته‌بندی.
- **هفت پلاگین جدید با DSP واقعی در هر دو موتور JS و C++**:
  - `compo` **Tune Opto Comp** (آنالوگ): Knee نرم ۶dB با Release وابسته به برنامه (۱۲۰ تا ۵۰۰ms) و اشباع لامپی خروجی `tanh(1.1·x)/1.1`.
  - `compf` **Tune FET Comp** (آنالوگ): Attack بسیار سریع (۰٫۰۵ تا ۵۰ms)، Knee سخت ۳dB، Release ۸۰ms و اشباع تهاجمی `tanh(1.6·x)/1.6`.
  - `eqa` **Tune Tube EQ** (آنالوگ): همان منحنی‌های RBJ اکولایزر دیجیتال به‌علاوهٔ درایو لامپی `tanh(k·x)/k` با k=۱+۲·drive.
  - `tapedelay` **Tune Tape Delay** (آنالوگ): Wow (۰٫۵Hz) و Flutter (۶٫۳Hz) روی زمان دیلی با درون‌یابی خطی، افت HF (LP ۴٫۵kHz) و اشباع تیپ در حلقهٔ فیدبک.
  - `bbdchorus` **Tune Analog Chorus** (آنالوگ): سه تپ مدوله (۸، ۱۱٫۵ و ۱۵ms با فازهای ۱۲۰°) روی بافر BBD، باند-لیمیت ۹۰Hz تا ۵٫۵kHz و اشباع ملایم.
  - `overdrive` **Tune Tube Drive** (آنالوگ): کلیپ نرم نامتقارن لامپی (نیم‌سیکل منفی با منحنی متفاوت برای هارمونیک زوج)، Tone و Level.
  - `chroma` **Tune Digital Reverb** (دیجیتال): FDN چهارخطی با Pre-delay (۰ تا ۲۰۰ms) و Damping/Saturation جدا از پلیت/اسپرینگ آنالوگ.
- **دسته‌بندی آنالوگ / دیجیتال در رابط**: برچسب هر پلاگین در پنجره («Analog · …» یا «Digital · …»)، و منوی «＋ Add plugin…» در Inspector به‌جای ۲۰ دکمه، با دو گروه Analog emulations (۸ مورد) و Digital (۱۹ مورد) به سبک منوی پلاگین‌های Logic؛ هر پلاگین جدید نمایشگر زندهٔ مخصوص خودش را دارد و ۳ پریست کارخانه‌ای برای هر کدام اضافه شد.
- تست JS: Opto ۰٫۱۰۴۷۹۳ (نظری ۰٫۱۰۴۷۹۳) ✓؛ FET ۰٫۱۰۳۷۶۵ (نظری ۰٫۱۰۳۷۶۵) ✓؛ Tube EQ تمیز ۰٫۳۵۲۷۱۶ و با درایو ۰٫۲۶۸۹۱۲ (نظری ۰٫۲۶۸۹۱۲) ✓؛ Tape Delay اکوی اول دقیق ۰٫۱۷۶۷۷۷ (با و بدون Wow) ✓؛ Tube Drive ۰٫۲۴۰۷۸۲ (نظری ۰٫۲۴۰۷۸۲) ✓؛ Digital Reverb کرانه‌دار (پیک ۰٫۱۲۴) و میرای مشخص (۱۲k→۰٫۱۰۲، ۲۴k→۰٫۰۵۰، ۴۰k→۰٫۰۲۴) ✓؛ Analog Chorus کرانه‌دار (پیک ۰٫۲۶۱، RMS ۰٫۱۰۹) ✓؛ منوی افزودن پلاگین با دو گروه ۸+۱۹ ✓.
- تست C++ جدید `realtime_mixer_analog_plugins` (همان هفت بررسی + کرانه/میرایی ریورب و کورس) اضافه شد و در CI هر دو جاب core اجرا می‌شود.

## دستور صوتی برای پلاگین‌ها و کوک (موتور محلی، بدون کلاد)
- **افزودن/حذف/بای‌پس پلاگین با صدا** در `ui/js/voice.js`: جدول `PLUGIN_ALIASES` نام هر ۲۷ پلاگین داخلی (آنالوگ و دیجیتال) را به نوع اینسرت نگاشت می‌کند و عبارت بلندتر اول تطبیق داده می‌شود تا «analog chorus» بر «chorus» و «tape delay» بر «delay» مقدم باشد. نام‌ها در انگلیسی، فارسی و سورانی/هورامی (مثل «کمپرسور اضافه کن»، «کورس انالوگ اضافه کن»، «تیپ دیلی اضافه کن»، «ریورب دیجیتال اضافه کن») و نام دقیق پلاگین‌های Logic/Tune پشتیبانی می‌شوند؛ حذف و بای‌پس هم با «remove/bypass <plugin>» یا «حذف/بای‌پس» کار می‌کند. قاعدهٔ پلاگین پیش از قاعدهٔ ساخت ترک و قاعدهٔ ولوم اجرا می‌شود تا «add tape delay to track 2» ترک جدید نسازد و «add compressor» به‌جای ولوم، پلاگین اضافه کند.
- **دستورهای کوک** در همان موتور: پریست‌های ۱۲-TET استاندارد، ربع‌پرده (بالا/پایین)، شور، شور+سوری و همایون با «tuning …» یا «کوک …»، فرکانس مرجع با «reference 432»/«رفرنس ۴۴۰»/«tuning 432»، و باز کردن پنجرهٔ کوک با «open tuning»/«کوک». پرسش‌های راهنما دربارهٔ کوک هم به `HELP_TOPICS` اضافه شد و فهرست «What can I say» و راهنمای Lexicon به‌روز شد.
- تست JS در پیش‌نمایش: هر ۲۷ پلاگین انگلیسی به نوع درست نگاشت شدند و ۶ فرمان فارسی نمونه هم درست اعمال شد؛ «remove/bypass» روی آخرین اینسرت هم‌نوع کار کرد؛ «add instrument track»، «add audio track»، «add reverb to Drums» و «turn up Drums by 3 dB» پس از تغییر ترتیب قاعده‌ها بدون رگرسیون کار می‌کنند؛ کوک ربع‌پرده/شور/شور+سوری/همایون/استاندارد، مرجع ۴۳۲ و ۴۴۰ و باز شدن پنجرهٔ کوک ✓. برچسب میان‌بر در نوار ابزار و منوی Help هم از Ctrl+Cmd+K به Ctrl/Cmd+K اصلاح شد.

- **هورامی برای دستورهای جدید و نام‌گذاری**: پسوندهای چسبیده به نام انگلیسی پلاگین (`compressorەکەی`، `delayەکەی`) در تطبیق پذیرفته می‌شوند، افعال هورامی `بایپس کەرە` / `حەزف کەرە` / `لابەرە` / `ئیزافە کەرە` / `زیاو کەرە` با نام‌های انگلیسی کار می‌کنند، و دستور نام‌گذاری ترک با عبارت خود کاربر (`نامێش بنیە Drums` = اسمش را بگذار) به‌همراه شکل‌های فارسی (`اسمش رو بذار Drums`) و انگلیسی (`rename to Drums`، `rename track 2 to Bassline`) اضافه شد. متن پاسخ‌های هورامی برای بای‌پس، مرجع کوک و پنجرهٔ کوک هم اضافه شد و راهنمای «What can I say» نمونه‌های هورامی تازه را نشان می‌دهد.


## شورتکات‌های شخصی‌سازی‌شده، ماکروها و Folder Bus (سبک Studio One / Logic Summing Stack)
- **رجیستری فرمان‌ها (`ui/js/macros.js`)**: همهٔ فرمان‌ها (Transport، Edit، Tracks، Mix، View، Project) در یک رجیستری مرکزی با شناسهٔ ثابت، برچسب و گروه جمع شدند؛ شورتکات‌ها دیگر جدول ثابت در `keys.js` نیستند و هر کلید از طریق همین رجیستری اجرا می‌شود. ماکروها آرایه‌ای مرتب از شناسهٔ فرمان‌ها هستند؛ ماکروهای ساخته‌شدهٔ کاربر در `localStorage` با کلید `tune.macros.v1` ذخیره می‌شوند و ماکروهای آمادهٔ «Record-ready audio track» و «Vocal chain track» (افزودن ترک + EQ + Comp + De-Esser) داخل خود برنامه هستند.
- **پنجرهٔ Shortcuts & Macros (`ui/js/ui/shortcuts.js`)**: از Settings → Shortcuts & macros… یا کلید پیش‌فرض `Ctrl/Cmd+Alt+K` باز می‌شود؛ با کلیک روی هر دکمهٔ کلید، ترکیب جدید با فشردن کلیدها گرفته می‌شود (Esc لغو، Delete پاک‌کردن، جابه‌جایی خودکار شورتکات تکراری)، جست‌وجوی فرمان، ریست به پیش‌فرض‌ها، ساخت/ویرایش/حذف/اجرای ماکرو، ترتیب‌دهی مراحل ماکرو و کپی ماکروهای آماده. در Project Manager هم دکمهٔ باز کردن همین پنجره جای جدول متنی قدیمی نشست.
- **تشخیص کلید در macOS و ویندوز**: `comboOf` برای حروف/اعداد/کلیدهای F از `event.code` فیزیکی استفاده می‌کند تا Option/Alt مک (`ƒ` به‌جای `f`) شورتکات‌ها را نشکند؛ `+`/`-` هم با Shift تایپ‌شده درست تطبیق می‌شوند. شورتکات پیش‌فرض `folderBus` روی `Ctrl/Cmd+Alt+F` است و قابل تغییر است.
- **Folder Bus / Summing Stack**: نوع ترک `group` (در مدل C++ از قبل `TrackKind::Group` و buslike بود) در هر دو موتور buslike حساب می‌شود (`mixer.js` و `RealtimeMixer.cpp`). `actions.createFolderFromTracks` با یک گام Undo، ترک Folder را بالای اولین ترک انتخاب‌شده می‌سازد، همهٔ ترک‌های انتخاب‌شده را به `outputBus` همان Folder وصل می‌کند و فیدر/اینسرت/متر Folder به‌عنوان bus عمل می‌کند. آیکون سه‌بعدی Folder اضافه شد و در Routing/Inspector/میکسر با برچسب Folder نمایش داده می‌شود.
- **انتخاب چند ترک**: `store.selection.trackIds` و `selectedTracks()` اضافه شد؛ در تایم‌لاین با Ctrl/Cmd/Shift + کلیک روی هدر ترک چند ترک انتخاب می‌شوند و همه با کلاس selected هم‌زمان دیده می‌شوند؛ ماکرو Folder Bus روی همان انتخاب کار می‌کند.
- **منوی Add Track کامل**: دکمهٔ «+ Add track» تایم‌لاین حالا منوی `ui/js/ui/addtrack.js` را باز می‌کند: Audio track، Instrument track، MIDI instrument track، Folder bus، Bus، FX track، VCA group. منوی Track در نوار بالا هم «Add folder bus» و «Folder selected tracks into a bus» را دارد و Inspector دکمهٔ `+ Folder` گرفت.
- تست‌های پیش‌نمایش: ساخت Folder از دو ترک انتخاب‌شده (Folder 1 در بالا، Drums/Bass با outputBus به Folder، Guitar روی Master) ✓؛ میکسر JS خروجی دو ترک را از Folder عبور داد (پیک ۰٫۵۰۰ و با فیدر Folder روی ‎−۶dB پیک ۰٫۲۵۱) ✓؛ چند-انتخابی با Ctrl-click در UI (Drums + Pad و دو هدر selected) ✓؛ منوی Add Track با ۷ گزینه ✓؛ پنجرهٔ Shortcuts & Macros با ۳۹ ردیف و ۲ ماکرو ✓؛ تغییر شورتکات Folder Bus با ثبت کلید و ذخیره در localStorage ✓؛ ماکروی کاربر با دو مرحله (insert EQ + Arm) اجرا شد ✓؛ پنجره با Done بسته شد ✓.


## دو مانیتور، پنجرهٔ پلاگین قابل‌تغییر اندازه، سایدچین همهٔ پلاگین‌ها و پنجرهٔ Key Commands / Macro Organizer
- **میکسر روی مانیتور دوم**: `ui/js/multiwindow.js` با دکمهٔ «2nd Screen» در نوار ابزار یا View → «Mixer on second display» یک پنجرهٔ جدا باز می‌کند؛ اگر مرورگر Window Management API بدهد، آن را روی نمایشگرِ دیگرِ نسبت به پنجرهٔ تایم‌لاین می‌گذارد (و هر ۲ ثانیه اگر هر دو روی یک نمایشگر باشند جابه‌جا می‌کند). `ui/js/sessionbridge.js` وضعیت پروژه/انتخاب/ترنسپورت/مترها را با BroadcastChannel به پنجرهٔ دوم می‌فرستد و فرمان‌های فیدر/پن/میوت/سولو/اینسرت/مستر را برمی‌گرداند؛ `ui/js/detachedmixer.js` در حالت `?mixer=1` فقط رابط میکسر را با همان `createMixerUI` (از طریق `ops` تزریق‌شده) نشان می‌دهد و با نمایشگر اصلی هم‌گام می‌ماند. در اپ دسکتاپ، `hostBridge.openMixerWindow()` رویداد بومی می‌فرستد و `NativeHost.cpp` پنجرهٔ دوم `Tune Mixer` را با WebView روی نمایشگر دیگر باز می‌کند (`closeMixerWindow` آن را پنهان می‌کند). حالت دومانیتوری در localStorage ذخیره می‌شود و در شروع بعدی خودکار باز می‌شود (اگر مرورگر پنجره را بلاک کند، با اولین کلیک/کلید باز می‌شود).
- **تغییر اندازهٔ همهٔ پنجره‌های پلاگین**: `pluginwindow.js` دستگیرهٔ کشیدن گوشهٔ پایین‌راست (`.pw-resize`) گرفت؛ پنجره حین درگ به `position: fixed` می‌رود و اندازه بین ۳۸۰×۳۰۰ تا اندازهٔ نمایشگر محدود می‌شود. دکمهٔ ⚙ «Plugin settings» پریست‌های Small/Medium/Large/Extra large، ورودی عرض/ارتفاع و Reset default دارد؛ اندازهٔ هر نوع پلاگین در `tune.plugin.window.v1` ذخیره می‌شود و نمایشگر زنده با ResizeObserver دوباره رسم می‌شود. بدنهٔ پنجره (`pw-dialog`) چیدمان فلکس گرفت تا گراف با بزرگ‌شدن پنجره رشد کند.
- **سایدچین برای همهٔ ۲۷ پلاگین**: فیلد `sidechainId` (با `sidechainOverride`) به اینسرت اضافه شد (`actions.setInsertSidechain`، `PluginSlot` در C++ و سریال‌سازی/خواندن JSON). هر پنجرهٔ پلاگین یک نوار «SC · Sidechain» با انتخاب ترک منبع دارد که در صورت نبود override از سایدچین ترک استفاده می‌کند. در DSP هر دو موتور (JS `mixer.js` و C++ `RealtimeMixer.cpp`) پلاگین‌های داینامیک (Comp، Opto، FET، Gate، Expander، De-Esser، Transient، Multiband، Dynamic EQ) سایدچین را به‌عنوان detector می‌گیرند و بقیهٔ افکت‌ها با پاکت نرم به سیگنال سایدچین duck می‌شوند. تست JS: بدون سایدچین پیک ۰٫۷۰۷، با سایدچین اینسرت یا ترک ۰٫۵۹۱ (duck واقعی) ✓ و مسیر override/ترک یکسان ✓.
- **پنجرهٔ Shortcuts & Macros به سبک Logic و Studio One**: بازنویسی `ui/js/ui/shortcuts.js` با دو تب: «Key Commands» (سایدبار دسته‌بندی‌ها با شمارش، جست‌وجو، جدول Command/Category/Shortcut، نمایش تداخل، نوار جزئیات و «Press new key combination…» با ثبت کلید؛ Esc لغو و Delete پاک‌کردن) و «Macro Organizer» (لیست ماکروهای factory/user، نام/توضیح/میان‌بر، مراحل مرتب با ↑↓✕، مرورگر فرمان‌ها با دسته و جست‌وجو و دکمهٔ افزودن، Run/Save/Delete). تست پیش‌نمایش: دو تب ✓، ۸ دسته ✓، ۴۰ ردیف ✓، انتخاب و ثبت `mod+alt+8` برای Folder bus ✓، ساخت ماکرو با یک مرحله و ذخیره ✓، سایدچین پنجرهٔ پلاگین و تنظیمات اندازه (۴ پریست + ذخیره در localStorage) ✓، و اتصال کامل پنجرهٔ میکسر جدا در iframe هم‌مبدأ با BroadcastChannel (Connected، ۳ استریپ، میوت/انتخاب هم‌گام در هر دو طرف) ✓.


## بازطراحی کامل شورتکات‌ها، منوها، کانتکست‌مِنیوها، اتومیشن داخل ترک و I/O Setup (الگو: Studio One / Logic)
- **تحقیق**: فهرست شورتکات‌های پیش‌فرض Studio One/Fender Studio Pro از key command sheet و راهنماهای Studio One (studiooneclub، Audeobox، PreSonus) و ساختار Audio I/O Setup (inputs / outputs / routing) بررسی شد؛ الگوی Key Commands و Macro Organizer هم از Logic/Studio One گرفته شد.
- **رجیستری فرمان‌ها (`ui/js/macros.js`)**: از ~۴۰ فرمان به **۱۳۰ فرمان** در ۹ دسته (Transport، Edit، Tracks، Mix & Console، Inserts & Sends، Automation، View & Zoom، Audio & I/O، File & Project) گسترش یافت؛ شامل همهٔ ۲۷ پلاگین داخلی به‌عنوان فرمان مستقل، Copy/Cut/Paste/Duplicate/Delete، Select All/Deselect، Nudge، Pitch ±، Normalize/Declick/Trim، Fade in/out، Crossfade، Take lanes، Snap، Arm/Mute/Solo/Mute All/Clear Solo، Send Reverb ±/Off/Pre، Bypass All Inserts، Automation modes، ماکروها، Zoom، پنل‌ها/ورک‌اسپیس‌ها، ذخیره/بازکردن/Export، I/O Setup و…
- **شورتکات‌های پیش‌فرض (`ui/js/projecttools.js`)**: **۱۰۶ شورتکات پیش‌فرض یکتا و بدون تداخل** ثبت شد (Logic/Studio One style: Space، F1–F8 برای Workspaces/Panels، T افزودن ترک، D تکرار، X کراس‌فید، Q کوانتایز، A اتومیشن، N اسنپ، P لوپ، , برگشت به اول، mod+Z/Y، mod+E خروجی، mod+S/O/N، mod+Alt+F برای Folder Bus، mod+Shift+I بایپس همهٔ اینسرت‌ها، mod+Alt+1..5 حالت‌های اتومیشن و…). هیچ فرمانی در DEFAULT_SHORTCUTS بدون پیاده‌سازی یا تکراری نیست (تست: ۱۳۰ فرمان، ۱۰۶ پیش‌فرض، ۰ گمشده، ۰ تکراری ✓).
- **منوی بالا با زیرمنوهای واقعی (`ui/js/ui/menubar.js` + `ui/js/ui/popupmenu.js`)**: Project / Edit / Track / Event / Audio / View / Settings / Help حالا زیرمنوی تودرتو دارند: Add Tracks (Audio/Instrument/Folder/Bus/FX/VCA)، Add Insert با دو زیرمنوی Analog emulations و Digital (هر ۲۷ پلاگین)، Add Send، Routing (Input/Output/VCA/Sidechain/New Bus/FX/Folder + Audio I/O Setup)، Automation (نمایش لِین ولوم/پن/سند + حالت‌های Read/Touch/Latch/Write/Off)، Workspaces/Panels/Zoom، Plugin management و…
- **کانتکست‌مِنیوی ترک در تایم‌لاین و میکسر (`ui/js/contextmenus.js`)**: کلیک راست روی هدر ترک یا لِین یا استریپ میکسر: Rename/Mute/Solo/Arm، Add Insert (زیرمنوی آنالوگ/دیجیتال)، Add Send، Routing (ورودی، خروجی Master/Bus/Folder/FX، VCA، Sidechain، ساخت Bus/FX/Folder جدید و مسیردهی همان ترک)، Automation (لِین ولوم/پن/سند و تک‌تک پارامترهای اینسرت‌ها + حالت‌ها)، Duplicate Track with Clips، Delete.
- **اتومیشن داخل خود ترک در تایم‌لاین (`ui/js/ui/timeline.js`)**: دکمهٔ A روی هر ترک یا Track/Context → Automation یا کلید A، یک لِین اتومیشن ۶۴px دقیقاً زیر همان ترک باز می‌کند (در هدر و لِین هم‌تراز) با انتخاب پارامتر (Volume/Pan/Reverb Send/پارامترهای هر اینسرت)، انتخاب Mode، Clear و Close؛ کلیک روی لِین نقطه اضافه می‌کند، درگ نقطه را در زمان/مقدار جابه‌جا می‌کند و دابل‌کلیک حذف می‌کند؛ همه در Undo ثبت می‌شود. تست: کلیک روی لِین یک نقطهٔ واقعی در `track.automation.volume.points` ساخت ✓.
- **میکسر**: کانتکست‌منیوی کامل روی هر استریپ، دکمهٔ «＋ FX ▾» با منوی کامل پلاگین‌ها (Analog/Digital)، ردیف IN/OUT روی هر استریپ برای انتخاب ورودی و باس خروجی (Master/Bus/Folder/FX)، و دکمهٔ «＋ Track» در انتهای میکسر برای افزودن هر نوع ترک. تست: ۶ سلکت I/O روی ۳ استریپ، دکمهٔ FX و دکمهٔ افزودن ترک ✓.
- **Audio I/O Setup (`ui/js/ui/iosetupdialog.js` + `project.io` + `track.input`)**: پنجرهٔ سه‌تبی Inputs (افزودن/تغییر نام/حذف کانال ورودی)، Outputs (کانال‌های خروجی + انتخاب Master Output)، Track Routing (جدول ورودی/خروجی همهٔ ترک‌ها + ساخت Bus/FX/Folder). مدل پروژه `io.inputs`، `io.outputs`، `io.masterOutput` و `track.input` گرفت.
- تست‌های پیش‌نمایش: بارگذاری بدون خطا؛ منوی Track با زیرمنوهای Add Tracks / Add Insert / Add Send / Routing / Automation ✓؛ کانتکست‌منیوی ترک با همان زیرمنوها ✓؛ ردیف A و لِین اتومیشن با افزودن نقطه ✓؛ میکسر با IN/OUT و +FX و +Track ✓؛ I/O Setup با تب‌های Inputs/Outputs/Track Routing و ردیف‌های کانال ✓؛ شورتکات‌ها ۱۳۰ فرمان / ۱۰۶ پیش‌فرض یکتا / ۰ تداخل ✓.


## رفع باگ «هیچ‌کدام از منوها کار نمی‌کنند» + پنجرهٔ کامل Export Mixdown / Export Stems
- **علت اصلی**: در `ui/js/ui/popupmenu.js` هنگام کلیک، `action(event)` صدا زده می‌شد؛ اما فرمان‌های منوی بالا (`ui/js/ui/menubar.js`) و handlerهایی مثل `(ctx) => ctx.app.exportMix()` انتظار شیء `ctx` را داشتند، پس `ctx.app` روی `MouseEvent` تعریف‌نشده بود (`undefined is not an object (evaluating 'app.exportMix')`) و عملاً همهٔ فرمان‌های منوی بالا خطا می‌دادند. `buildMenuElement(items, onClose, arg)` حالا `ctx` را به صورت پارامتر به همهٔ handlerها (از جمله زیرمنوها) پاس می‌دهد؛ منوی بالا فراخوانی با `ctx` انجام می‌شود. تست: مسیر Project → Export → Export Mixdown… حالا دیالوگ Export را باز می‌کند ✓.
- **Export Mixdown (`ui/js/ui/exportdialog.js` + `ui/js/audio/export.js` + `wav.js`)**: پنجرهٔ کامل با تب‌های Export Mixdown / Export Stems شامل: نام فایل، Resolution (16-bit PCM / 24-bit PCM / 32-bit float)، Sample rate (پروژه، 44.1 تا 192 kHz با resample)، Channels (Stereo / Mono)، Range (کل آهنگ، Loop، Selected clips، بین اولین و آخرین Marker، محدودهٔ Bar دلخواه)، Tail (ثانیه اضافه برای دنبالهٔ ریورب/دیلِی)، Normalize (None / Peak تا dBFS هدف / Loudness تا LUFS هدف)، Dither، و در تب Stems انتخاب تیک‌دار ترک‌ها + «شامل مستر» + «خروجی یک ZIP». رندر واقعی از همان میکسر پخش انجام می‌شود، فایل با نام و تنظیمات انتخاب‌شده دانلود می‌شود (در اپ دسکتاپ از Save Dialog بومی) و گزارش LUFS/True Peak و لیست فایل‌های ساخته‌شده نمایش داده می‌شود. `encodeWav` گزینهٔ Dither گرفت و `renderMixdownBytes`/`buildStems` گزینه‌های sampleRate/channels/normalize/tail/trackIds و استم‌های Bus/Folder (با همهٔ ترک‌های تغذیه‌کننده) را پشتیبانی می‌کنند.
- **منوها**: Project → Export اکنون زیرمنوی Export Mixdown… / Export Stems… / Export Selected Tracks as Stems… / Session & delivery bundle دارد؛ سه فرمان جدید `exportMix`، `exportStems`، `exportSelectedStems` (کلید `mod+shift+alt+E` برای استم‌ها) اضافه شد. دکمهٔ Export نوار ابزار هم پنجرهٔ کامل را باز می‌کند.
- **تست‌های پیش‌نمایش**: رندر مستقیم mixdown با 16-bit/44100 Hz/Mono/Peak/Dither/Tail=1s خروجی WAV با هدر صحیح (44100 Hz، 1 channel، 16-bit، 2s + 1s tail = 3s، 264644 بایت) ✓؛ استم انتخاب‌شده Drums با 24-bit/48 kHz رندر شد (01_Drums، 2s) ✓؛ منوی Project → Export با ۴ گزینه و باز شدن دیالوگ Export با ۵ سلکت تنظیمات و دو تب ✓؛ تب Stems با ۳ چک‌باکس ترک ✓.


## تکمیل مو‌به‌موی منوها (از منوی Project تا Help) و رفع باگ میکسر مانیتور دوم
- **رفع باگ «میکسر مانیتور دوم فقط مستر را می‌آورد»**: پل جلسه (`ui/js/sessionbridge.js` + `ui/js/detachedmixer.js`) حالا علاوه بر BroadcastChannel، وضعیت پروژه/انتخاب/ترنسپورت/مترها را در `localStorage` (`tune.session.state.v1` / `meters`) آینه می‌کند و فرمان‌ها و درخواست اتصال (hello) را از طریق کلیدهای `tune.session.cmd.v1` / `hello.v1` با رویداد `storage` جابه‌جا می‌کند؛ پنجرهٔ میکسر در شروع آخرین snapshot را فوراً نشان می‌دهد و پاسخ‌ها با `seq` و شناسهٔ پیام dedupe می‌شوند. این مسیر در WebViewهای جدا (اپ دسکتاپ) هم که BroadcastChannel مشترک ندارند کار می‌کند. تست iframe هم‌مبدأ: «Connected»، ۳ استریپ (Drums/Pad/Keys)، ۶ سلکت IN/OUT و دکمهٔ Track ✓ و `tune.session.state.v1` شامل ۳ ترک ✓.
- **بازسازی کامل منوها (Project / Edit / Track / Event / Audio / View / Settings / Help)**:
  - **Project**: New → New Session… و زیرمنوی «From Template: …» برای همهٔ قالب‌ها، Open Project…، Import (Audio Files…، Project Bundle، Pro Tools Exchange، AAF/OMF)، Save Project / Save a Copy…، Export (Mixdown / Stems / Selected Tracks as Stems / Session & Delivery / Cloud Review)، Audio I/O Setup، Song Setup / Project Info، Project Manager، Rename Project، Preferences.
  - **Edit**: Undo/Redo/History، Cut/Copy/Paste/Duplicate/Delete، Select All Clips / Select Track Clips / Deselect All، Split / Crossfade / Crop to Loop / Insert Bar (Silence) at Playhead / Quantize، Nudge، Snap cycle، بازکردن تب‌های Clip/MIDI/Score/Automation ادیتور.
  - **Track**: Add Tracks (Audio/Instrument/Folder/Bus/FX/VCA/Folder selected)، Add Insert (زیرمنوی Analog/Digital با ۲۷ پلاگین)، Add Send (Reverb 0–100% + Pre-fader)، Routing کامل (Input/Output/VCA/Sidechain/New Bus/New FX/New Folder + Audio I/O Setup)، Automation (Volume/Pan/Send + Read/Touch/Latch/Write/Off)، Track State (Mute/Solo/Arm/Clear solo/Mute all/Unmute all/Bypass all inserts)، Freeze/Render (و Unfreeze)، Rename، Duplicate with Clips، Delete، Project Manager.
  - **Event**: Split/Duplicate/Delete/Copy/Cut/Paste، Pitch (±1 semitone / ±1 octave)، Audio Processing (Normalise/Remove clicks/Trim silence)، Fades/Crossfades، Take lanes، Audio Analysis (Analyse key/chords/tempo، Separate Stems، Transcribe Melody/Drums to MIDI)، Vocal/MIDI tools، Clip Editor.
  - **Audio**: Audio Device Settings، Audio I/O Setup، Song Setup، Tuning، Controllers & Network Audio، Surround/Atmos، Detect Tempo/Key/Chords، Separate Stems، Plug-in Manager، Scan VST3/AU، Patch Browser، MIDI/Vocal tools.
  - **View**: Workspaces (Arrange/Mix/Mastering/Analysis/Routing با تیک وضعیت فعلی)، Panels (Browser/Inspector/Editor/Video با تیک)، Zoom (in/out/fit)، Mixer on Second Display / Close، Full Screen، Voice، Shortcuts & Macros، Reset Workspace.
  - **Settings**: Song Setup، Audio Device، Audio I/O، Tuning، Shortcuts & Macros، Controllers، Network Audio، Surround، Plug-in Manager، Preferences، Project Manager، Cloud.
  - **Help**: Voice، Keyboard Shortcuts & Macros، Project Manager & Tools، About.
- **پنجره‌های جدید**: `ui/js/ui/songsetupdialog.js` (Song Setup / Project Info با تب‌های General / Tempo & Signature / Audio و ویرایش واقعی نام، Metadata، Tempo، امضا و محدودهٔ Loop)، `ui/js/ui/preferencesdialog.js` (Appearance: colorize strips؛ Editing: Snap؛ Recording defaults: Count-in/Monitor/Punch)، `ui/js/ui/pluginmanagerdialog.js` (هر ۲۷ پلاگین داخلی با یک کلیک روی ترک انتخابی + لیست/اسکن VST3/AU). `actions.js` هم `selectAllOnTrack`، `cropToLoop` و `insertBarsAtPlayhead` گرفت و `app.openEditorTab` / `app.openBrowserTab` / `app.importAudio` / `app.toggleFullscreen` اضافه شد.
- تست‌های پیش‌نمایش: هر ۸ منوی بالا باز و ساختارشان سالم ✓؛ Project/Edit/Track/Event/Audio/View/Settings/Help با ۱۱/۲۰/۱۱/۱۴/۱۳/۹/۱۲/۴ آیتم سطح‌اول و زیرمنوهای تودرتو ✓؛ باز شدن Song Setup، Preferences، Plug-in Manager و Project Manager ✓؛ تست اکشن‌ها: selectAllOnTrack=1، cropToLoop محدودهٔ کلیپ را به 960..2000 برش داد (طول 1040) ✓ و insertBarsAtPlayhead شروع کلیپ را ۴۸۰۰ کرد ✓.


## بازطراحی منوی اول: Tune Studio (سبک منوی اپلیکیشن Studio One) + انتقال فرمان‌های پروژه به منوی File
- **منوی اول از سمت چپ به «Tune Studio» تغییر نام و بازسازی شد** با ساختار دقیق منوی اپلیکیشن Studio One: `About Tune Studio Pro` · `Preferences…` · `Services ▸` (Open Project…، Save Project، Export Mixdown…، Import Audio Files…، Voice Command…) · `Hide Tune Studio` · `Hide Others` · `Show All` · `Quit Tune Studio`. برای Hide/Show یک لایهٔ تمام‌صفحه (`#app-hidden-overlay`) ساخته شد که با کلیک برمی‌گردد؛ Quit هم Autosave می‌کند و پیام بستن پنجره را نشان می‌دهد.
- **پنجرهٔ Preferences به سبک Studio One**: سایدبار ۱۱ دسته‌ای شامل General، Appearance، Audio، Editing، Automation، Recording، External Devices، Keyboard Shortcuts، Locations، Sharing و Advanced با تنظیمات واقعی: colorize strips / clip icons، sample rate و دکمه‌های Audio Settings / I/O Setup / Tuning، Snap و گزینه‌های Editing، حالت‌های Automation، Count-in/Monitor/Punch، دکمه‌های Controllers/Network، Shortcuts & Macros، اطلاعات Locations/Sharing و Resetهای Appearance/Recording/Workspace.
- **منوی File (جایگزین بخش فایل منوی قبلی)**: New Song…، New from Template (همهٔ قالب‌ها)، Open Song…، Save، Save As… (تغییر نام + ذخیره)، Save New Version (نسخه در Session → Snapshots)، Save as Template… (کتابخانهٔ Cloud)، Import (Audio Files، Project Bundle، Pro Tools Exchange، AAF/OMF، Video/Picture)، Export (Mixdown، Stems، Selected Tracks as Stems، Surround/Atmos، Session & Delivery، Cloud Review)، Song Setup / Project Info… و Project Manager….
- تست‌های پیش‌نمایش: منوهای بالا اکنون `Tune Studio · File · Edit · Track · Event · Audio · View · Settings · Help` ✓؛ آیتم‌های منوی Tune Studio دقیقاً ۸ مورد بالا ✓؛ زیرمنوی Services با ۵ فرمان ✓؛ Preferences با ۱۱ دسته باز شد ✓؛ منوی File با ۱۱ آیتم سطح‌اول و زیرمنوهای New from Template / Import / Export ✓؛ Hide Tune Studio لایه را نشان داد و کلیک آن را برگرداند ✓.


## تصحیح منوی اول بر اساس منوی واقعی Studio One 6 (File)
- پس از بررسی اسکرین‌شات رسمی PreSonus Knowledge Base («Exploring the Save Options of Studio One» و نسخهٔ Studio One 6) و راهنمای Fender Studio Pro، منوی اول به شکل واقعی منوی File استودیو وان با برچسب **Tune Studio** بازنویسی شد؛ ترتیب و نام آیتم‌ها مو‌به‌مو: `New Song` (⌘N) · `New Project` (⌘⇧N) · `Open…` (⌘O) · `Close` (⌘W) · `Close All` · — · `Save` (⌘S) · `Save New Version…` (⌘⇧⌥S) · `Restore Version…` · `Save As…` (⌘⇧S) · `Save to New Folder…` · `Save As Template…` · `Revert` · — · `Recent Files ▸` · — · `Quit` (⌘Q). منوی جداگانهٔ File حذف شد تا فقط همان منوی اول وجود داشته باشد.
- **پیاده‌سازی واقعی همهٔ آیتم‌ها**: New Project (ساخت پروژهٔ خالی با نام دلخواه)، Close / Close All (Autosave و شروع سند خالی)، Save New Version… (پرسش توضیح نسخه و ذخیره در History)، Restore Version… (پنجرهٔ Restore Version با لیست نسخه‌ها و دکمهٔ Restore)، Save As… (تغییر نام + ذخیره)، Save to New Folder…، Save As Template… (ذخیره در کتابخانهٔ Cloud)، Revert (بازگشت به آخرین ذخیره‌شده در `tune.lastsave.v1`)، Recent Files (۶ فایل اخیر با نام/تاریخ + Clear Recent Files؛ ذخیرهٔ خودکار در `tune.recent.v1` هنگام Save/Open/Open Recent)، Quit. همهٔ آیتم‌ها میان‌بر را در سمت راست منو مثل Studio One نشان می‌دهند (پشتیبانی `menu-shortcut` در popupmenu اضافه شد).
- تست پیش‌نمایش: منوی Tune Studio دقیقاً ۱۴ آیتم با ترتیب/جداکننده‌های بالا و میان‌برهای ⌘N، ⌘⇧N، ⌘O، ⌘W، ⌘S، ⌘⇧⌥S، ⌘⇧S، ⌘Q ✓؛ زیرمنوی Recent Files («No recent files» در شروع) ✓؛ منوهای بالا: Tune Studio, Edit, Track, Event, Audio, View, Settings, Help.


## بازسازی منوهای باقی‌مانده بر اساس ساختار واقعی Studio One و پنجرهٔ Options
- **نوار منوی بالا دقیقاً به ترتیب منوی Studio One**: `Tune Studio` (منوی File/اپلیکیشن با ۱۵ آیتم؛ Preferences… با ⌘, اضافه شد) · `Edit` · `Song` · `Track` · `Event` · `Audio` · `Transport` · `View` · `Window` · `Help` — منوی ساختگی `Settings` حذف شد چون Studio One منوی Settings ندارد و Preferences/Options زیر منوی اپلیکیشن (مک) یا File (ویندوز) است. همهٔ آیتم‌ها میان‌بر واقعی و قابل‌شخصی‌سازی کاربر را از `loadShortcuts()` نشان می‌دهند.
- **بازسازی تک‌تک منوها طبق دستورهای واقعی Studio One**: Edit (Undo/Redo/History، Cut/Copy/Paste/Delete، Duplicate، Move to Cursor، Select All/Deselect All/Invert Selection/Select All on Tracks/Deselect All on Tracks، Split at Cursor، Crossfade، Crop to Loop، Insert Silence، Quantize، Nudge، Toggle Snap، Open Editor Tabs)، Song (Song Setup، Add Marker/Named Marker/Next/Prev، Import Session Data، Export Mixdown/Stems/Selected Stems، Project Manager)، Track (Add Tracks/Insert/Send/Routing/Automation، Rename/Duplicate/Delete، Solo/Mute/Arm، Bypass، Freeze/Unfreeze، Group)، Event (Split/Duplicate/Delete/Copy/Cut/Paste، Pitch، Audio Processing با Reverse Audio، Fades & Crossfades با Create Autofades، Quantize، Merge & Bounce، Take Lanes، Audio Analysis، Vocal/MIDI Tools، Clip Editor)، Audio (Audio Device Settings، Audio I/O Setup، Tuning، Plug-in Manager، Scan، Patch Browser، Detect Tempo/Key/Chords، Separate Stems، Vocal/MIDI Tools، Controllers، Surround)، Transport (Play/Pause، Stop، Record، Loop، Loop Range to Bar، Return to Zero، Markerها، Auto Punch، Click/Count-in، Voice)، View (Perspectives، پنل‌ها، Zoom، Mixer on Second Display، Close Second-Display، Full Screen، Voice، Shortcuts، Reset Workspace)، Window (Mixer on Second Display، Close، Hide Tune Studio Pro/Hide Others/Show All، Full Screen، Preferences…)، Help.
- **رفع باگ دستور Audio I/O Setup**: شناسهٔ فرمان در `macros.js` برابر `ioSettings` بود ولی منو `ioSetup` را صدا می‌زد؛ اکنون از `ioSettings` استفاده می‌شود و پنجرهٔ Audio I/O Setup واقعاً باز می‌شود.
- **پنجرهٔ Preferences/Options دقیقاً با ساختار واقعی Studio One** (بر اساس Reference Manual بخش Setup/Options): پنج تب `General` · `Locations` · `Audio Setup` · `External Devices` · `Advanced`.
  - General: Startup (Open last song، Start page، Confirm quit)، Keyboard Shortcuts (Keyboard Mapping Scheme با Studio One/Logic/Cubase/Pro Tools/Sonar/Reaper و دکمهٔ Edit Key Commands & Macros…)، Appearance (Color Scheme، Colorize strips، Clip icons، Hints)، اطلاعات برنامه/موتور.
  - Locations: زیرتب‌های واقعی `User Data` · `Sound Sets` · `Instrument Library` · `VST Plug-ins` (Auto Save، Project Manager، Plug-in Manager/Scan/Reset Blacklist).
  - Audio Setup: Audio Device + Control Panel، Device Block Size (اسلایدر نمونه)، Lock Internal Block Size و انتخاب Internal Block Size، Process Precision (32/64-bit)، Enable Multi-Processing، نمایش Sample Rate/Bit Depth/Input Latency/Output Latency، دکمه‌های Audio I/O Setup و Song Setup.
  - External Devices: لیست دستگاه‌ها، Add Keyboard/Instrument/Control Surface/QWERTY Keyboard، Reconnect، Controllers & Network Audio، گزینهٔ Notify Me If Devices Are Unavailable.
  - Advanced: زیرتب‌های واقعی `Editing` (Crosshair، Disable Events Under Automation Envelopes، Event Appearance: Translucent/Don't Show Event Names/Smooth Envelopes، Snap و Editing defaults)، `Devices` (Audio Engine: Stop Playback When Opening Options، Time-stretch cache، Record Tempo Info، Non-buffered access؛ Console: Device Editor Follows Channel Selection، Monitoring Follows Record)، `Services` (فعال/غیرفعال کردن Audio Engine، Control Link، VST Hosting، MIDI، Video، Cloud + Resetها).
- تست‌های پیش‌نمایش: ۱۰ منوی بالا ساخته شدند و هر ۱۰ منو بدون خطا باز شدند ✓؛ منوی Preferences پنج تب اصلی و زیرتب‌های Locations (۴) و Advanced (۳) را نشان داد ✓؛ باز شدن Audio I/O Setup (از منو)، Tuning، Song Setup و Preferences از تب‌های مختلف بدون خطا ✓.


## پنجرهٔ Preferences/Options با ساختار واقعی Studio One + موتور تم Appearance
- **چیدمان پنجره دقیقاً مطابق اسکرین‌شات Preferences استودیو وان**: پنج تب بزرگ بالای پنجره با آیکون و برچسب (`General` · `Locations` · `Audio Setup` · `External Devices` · `Advanced`) و در تب General پنج زیرتب `General` · `Appearance` · `Keyboard Shortcuts` · `Network` · `Touch Input`؛ فوتر هم مثل Studio One: دکمه‌های `Preferences` و `Song Setup` سمت چپ و `Apply` / `Cancel` / `OK` سمت راست. عنوان پنجره روی مک `Preferences` و روی ویندوز `Options` است.
- **صفحهٔ Appearance واقعی Studio One** (بر اساس اسکرین‌شات Preferences نسخهٔ ۶/۷): گروه `Background` با اسلایدرهای Hue Shift (نوار رنگین‌کمانی، پیش‌فرض ۲۲)، Saturation (۷۰٪)، Luminance (−۳۷٪) و Contrast (۰٪)؛ گروه `Arrangement` با Luminance (۰٪) و Contrast (۱۰۰٪)؛ گروه `Plug-Ins` با رادیوهای Dark/Light/Colored (پیش‌فرض Colored)؛ گروه `Score` با Dark/Light (پیش‌فرض Light)؛ و دکمه‌های `Store Preset` · `Load Preset` · `Reset`. دابل‌کلیک روی هر اسلایدر آن را به مقدار پیش‌فرض برمی‌گرداند.
- **موتور تم واقعی (`ui/js/theme.js`)**: مقدارها در `tune.appearance.v1` ذخیره می‌شوند (و پریست‌های کاربر در `tune.appearance.presets.v1`)؛ تغییر اسلایدرها زندهٔ کل برنامه را تم‌بندی می‌کند: فیلتر محاسبه‌شده روی ریشهٔ صفحه (invert/hue-rotate/saturate/brightness/contrast) همهٔ رنگ‌های سخت‌کدشده، آیکون‌ها و کنواس‌ها را هم عوض می‌کند، Luminance مثبت تم روشن می‌سازد، و Hue Shift رنگ کل رابط را می‌چرخاند. `Arrangement` فقط تایم‌لاین (`.tl` و `.headers`) را با brightness/contrast خودش تنظیم می‌کند. حالت Plug-Ins و Score هم فیلتر افزودنی خودشان را می‌گیرند (با در نظر گرفتن معکوس‌شدن تم روشن). تم ذخیره‌شده در شروع برنامه و در پنجرهٔ دوم میکسر هم اعمال می‌شود و با `storage` event بین پنجره‌ها همگام می‌شود.
- **پریست‌های آماده**: Default، Light، Warm Studio، Cool Blue، Monochrome و High Contrast به‌علاوهٔ پریست‌های ذخیره‌شدهٔ کاربر؛ `Cancel` تغییرات زنده را به آخرین وضعیت ذخیره‌شده برمی‌گرداند و `Apply`/`OK` ذخیره می‌کند.
- تست‌های پیش‌نمایش: پنجره با عنوان Preferences، ۵ تب بالا، ۵ زیرتب General، ۴ گروه Background/Arrangement/Plug-Ins/Score، مقادیر ۲۲ / ۷۰٪ / −۳۷٪ / ۰٪ / ۰٪ / ۱۰۰٪ و رادیوهای Colored و Light ✓؛ اعمال پریست Light فیلتر `invert(0.94) hue-rotate(180deg) … brightness(1.06)` را روی کل صفحه گذاشت و تم روشن اعمال شد ✓؛ تغییر Hue Shift به ۱۸۰ فیلتر را به `hue-rotate(338deg)` رساند ✓؛ Reset فیلتر را پاک کرد ✓؛ Store Preset با نام «My Theme» ذخیره و در Load Preset کنار ۶ پریست داخلی ظاهر شد ✓؛ Cancel تم را برگرداند ✓؛ منوی Tune Studio زیر فیلتر تم هم درست باز شد (۱۵ آیتم) ✓؛ تم ذخیره‌شده پس از بارگذاری مجدد خودکار اعمال شد ✓.


## چیدمان افقی پنجرهٔ Preferences و تب‌های مربعی بزرگ
- پنجرهٔ Preferences روی دسکتاپ (مک/ویندوز) حالا یک مستطیل افقی است: عرض `min(1080px, 94vw)` و حداکثر ارتفاع `min(90vh, 820px)` (در نمای ۱۲۸۰×۸۰۰: ۱۰۸۰×۶۱۸). کلاس `pref-dialog` به دیالوگ اضافه شد.
- **تب‌های اصلی بالای پنجره** به مربع‌های بزرگ ۱۱۶×۱۰۰ با آیکون ۴۰ پیکسلی تبدیل شدند و با `display:flex; flex-wrap:nowrap` دقیقاً کنار هم قرار می‌گیرند (بدون هم‌پوشانی)؛ در پنجره‌های باریک‌تر از ۷۶۰ پیکسل به‌صورت خودکار کوچک‌تر می‌شوند ولی همچنان در یک ردیف می‌مانند. زیرتب‌ها هم `nowrap` با اسکرول افقی شدند تا هرگز نشکنند یا روی هم نیفتند.
- **صفحهٔ Appearance دو ستونی شد** تا همه‌چیز داخل مستطیل افقی جا شود: ستون چپ گروه Background و راهنما؛ ستون راست Arrangement، Plug-Ins، Score و دکمه‌های Store Preset / Load Preset / Reset. دیگر هیچ بخشی بریده نمی‌شود (در تست دسکتاپ `scrollHeight = clientHeight = 339`).
- تست پیش‌نمایش (دسکتاپ ۱۲۸۰×۸۰۰): پنجره ۱۰۸۰×۶۱۸ افقی ✓؛ ۵ تب ۱۱۶×۱۰۰ در مختصات x=330/456/582/708/834 بدون هم‌پوشانی (`overlap:false`) ✓؛ محتوای Appearance کامل و دو ستونی ✓. تست موبایل ۴۴۰×۹۵۶: ۵ تب ۷۲×۸۴ در یک ردیف بدون هم‌پوشانی ✓.


## مرتب‌سازی فونت‌ها و رفع بریدگی متن‌ها + پوسته‌های جدید (Skin)
- **مرتب‌سازی تایپوگرافی**: فونت رابط به `--font-ui` با فالبک فارسی/عربی (`"SF Pro Text", "Segoe UI", "Noto Sans Arabic", "Vazirmatn", Tahoma`) تبدیل شد، `line-height` و `text-rendering` یکسان اعمال شد و دکمه‌ها/عنوان منوها با `inline-flex` و `line-height:1` دقیقاً وسط‌چین شدند.
- **رفع نصف‌بالا/نصف‌پایین و متن‌های ناقص**:
  - برچسب تب‌های Preferences حالا داخل جعبهٔ ارتفاع ثابت `2.5em` با مرکز عمودی یکسان قرار دارد؛ «External Devices» در عرض کم به دو خط می‌شکند ولی مرکز همهٔ تب‌ها یکی است (تست: `cy=275` برای هر ۵ تب در موبایل و `cy=184` در دسکتاپ).
  - زیرتب‌های General در عرض کم به‌جای بریده‌شدن («T» به‌جای «Touch Input») به خط بعد می‌روند و کامل دیده می‌شوند (`Keyboard Shortcuts` و `Touch Input` کامل).
  - نوار منوی بالا در موبایل با فونت ۹.۵px و padding کمتر حالا هر ۱۰ منو را کامل و در یک ردیف نشان می‌دهد (`menuOverflow=0`) و در صورت نیاز اسکرول افقی دارد.
  - نوار وضعیت در عرض کم فشرده شد و متن «Audio engine…» که بریده می‌شد حذف شد؛ راهنمای «Drag clips…» در عرض کم پنهان شد تا متن نصفه دیده نشود.
- **پوسته‌ها (Skin) در Appearance → Skin**: پنج پوسته اضافه شد: `Studio` (پیش‌فرض)، `Glass`، `Neon`، `Carbon` و `Warm` و به‌عنوان پریست هم در Load Preset قرار گرفتند (Glass, Neon, Carbon, Warm Studio).
  - **Glass**: پنل‌ها و دیالوگ‌های نیمه‌شفاف با `backdrop-filter: blur(20px) saturate(1.45)`، پس‌زمینهٔ گرادیانی آبی/بنفش، کلیپ‌ها و دکمه‌های شیشه‌ای؛ روی هاور/لمس تب‌ها (منوی بالا، تب‌های Workspace، تب‌های Preferences و دکمه‌های نوار ابزار) درخشش شیشه‌ای با انیمیشن sheen و محوشدگی اعمال می‌شود.
  - **Neon**: سطوح مشکی با لبه‌های نئونی فیروزه‌ای و درخشش روی تب‌ها؛ **Carbon**: بافت الیاف کربن مات با لبه‌های فلزی؛ **Warm**: تم آنالوگ چوبی/مسی گرم.
  - پوسته در `appearance` ذخیره می‌شود (`skin`)، در شروع برنامه و پنجرهٔ دوم میکسر اعمال می‌شود و در Store/Load Preset هم ذخیره/بازیابی می‌شود.
- تست پیش‌نمایش: هر ۵ پوسته اعمال و ذخیره شدند (`data-skin=glass/neon/carbon/warm/studio`)، پنل Glass دارای `blur(20px) saturate(1.45)` بود و اسکرین‌شات ظاهر شیشه‌ای را تأیید کرد ✓؛ پریست‌ها شامل Glass/Neon/Carbon/Warm Studio شدند ✓؛ Reset به Studio برگشت ✓؛ در موبایل ۵ تب Preferences هم‌مرکز، زیرتب‌ها کامل، هر ۱۰ منوی بالا کامل و نوار وضعیت بدون بریدگی ✓.
