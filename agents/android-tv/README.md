# NO1 Android TV launcher

لانچر قفل PS5 روی باکس Android TV. با ERP روی `http://SERVER:3000` سینک می‌شود.

## چرا APK سرور کافی نیست

فایل `dist/NO1-tv-launcher.apk` ممکن است قدیمی باشد. روی سیستمی که به تلویزیون وصل است، از همین سورس بساز و با وای‌فای محلی روی باکس نصب کن.

## کلون

```bash
git clone https://github.com/sipx21324-stack/no1.git
cd no1
git checkout work/tv-station
git pull
```

## ساخت APK

نیاز: Android SDK و JDK 17.

```bash
cd agents/android-tv
echo "sdk.dir=PATH_TO_ANDROID_SDK" > local.properties
./gradlew assembleDebug
```

خروجی:

`app/build/outputs/apk/debug/app-debug.apk`

روی سرور همین فایل را به‌عنوان `dist/NO1-tv-launcher.apk` هم می‌توان کپی کرد.

## نصب روی تلویزیون از وای‌فای محلی

روی باکس: Developer options → Network debugging / ADB over network را روشن کن و IP تلویزیون را بردار (مثلاً `10.221.32.11`).

```bash
adb connect 10.221.32.11:5555
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n club.no1.tvlauncher/.MainActivity
```

فقط APK را عوض کن. بستهٔ اندروید را دوباره از ERP دانلود نکن؛ توکن ایستگاه باطل می‌شود.

## تنظیم ایستگاه روی تلویزیون

لانچر این فایل‌ها را به ترتیب می‌خواند:

1. `Android/data/club.no1.tvlauncher/files/station.json`
2. `/sdcard/Download/NO1-station.json`
3. `/sdcard/Download/station.json`
4. در غیر این صورت `assets/station.json` داخل APK (توکن آزمایشی `REPLACE_ME`)

نمونه:

```json
{
  "server": "http://45.146.241.163:3000",
  "lanServer": "",
  "stationCode": "ps5-01",
  "token": "STATION_TOKEN",
  "staffPin": "919763"
}
```

اگر باکس الان با کد `pc-01` به سرور وصل است، باز و بست کارت PS5 در داشبورد به همین باکس می‌رسد (بک‌اند سشن را روی تلویزیون آنلاین آینه می‌کند). برای سینک تمیز، `stationCode` را روی همان ایستگاه PS5 بگذار.

## رفتار با ERP

- قفل: صفحه خاموش می‌شود، وای‌فای قطع نمی‌شود.
- باز شدن سشن از داشبورد یا ورود روی لانچر: صفحه روشن می‌شود.
- ضربان هر ۱۵ ثانیه به `/api/gamenet/agent` می‌رود.
- تا وقتی اپ روی باکس باز نباشد، دکمهٔ ERP صفحه را روشن نمی‌کند.

## بک‌اند مرتبط

در `src/lib/gamenet.ts` وقتی از داشبورد ایستگاه PS5 باز یا Pause می‌شود، همان سشن روی ایستگاه Android TV زنده‌ای که در ۳ دقیقه اخیر heartbeat داشته هم می‌نشیند. بستن سشن هم هر دو را قفل می‌کند.
