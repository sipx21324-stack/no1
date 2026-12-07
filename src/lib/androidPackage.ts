import fs from "fs";
import path from "path";
import { reissueStationToken } from "@/lib/gamenet";
import { zipStore } from "@/lib/zipStore";

const apkPath = path.join(
  process.cwd(),
  "agents",
  "android-tv",
  "dist",
  "NO1-tv-launcher.apk"
);

function readStaffPin(): string {
  const localConfig = "/root/no1-launcher/station.json";
  if (!fs.existsSync(localConfig)) return "919763";
  try {
    const current = JSON.parse(fs.readFileSync(localConfig, "utf8")) as { staffPin?: string };
    return current.staffPin ? String(current.staffPin) : "919763";
  } catch {
    return "919763";
  }
}

export async function buildStationAndroidPackage(code: string, server: string) {
  if (!fs.existsSync(apkPath)) {
    throw new Error("فایل APK اندروید تی‌وی روی سرور پیدا نشد");
  }
  const issued = await reissueStationToken(code);
  const staffPin = readStaffPin();
  const station = {
    server,
    lanServer: "",
    stationCode: issued.code,
    token: issued.agentToken,
    staffPin,
  };
  const readme = [
    "NO1 Android TV launcher for PS5 stations",
    "",
    "1. Install NO1-tv-launcher.apk on the Android TV box",
    "2. Copy station.json to Download as NO1-station.json",
    "   USB path example: /sdcard/Download/NO1-station.json",
    "3. Open the app from the Android TV home row",
    "4. Locked = TV sleep. Login = wake TV for PS5 play",
    "",
    `Station: ${issued.code}`,
    `Server: ${server}`,
    "Staff exit button + PIN closes the app for maintenance",
    `Staff password: ${staffPin}`,
    "",
    "Downloading again replaces the previous station token.",
    "",
  ].join("\r\n");

  return {
    filename: `NO1-${issued.code}-android-tv.zip`,
    staffPin,
    zip: zipStore([
      { name: "NO1-tv-launcher.apk", data: fs.readFileSync(apkPath) },
      { name: "station.json", data: Buffer.from(JSON.stringify(station, null, 2) + "\n", "utf8") },
      {
        name: "NO1-station.json",
        data: Buffer.from(JSON.stringify(station, null, 2) + "\n", "utf8"),
      },
      { name: "README.txt", data: Buffer.from(readme, "utf8") },
    ]),
  };
}
