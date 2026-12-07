import fs from "fs";
import path from "path";
import { reissueStationToken } from "@/lib/gamenet";
import { zipStore } from "@/lib/zipStore";

const windowsDir = path.join(process.cwd(), "agents", "windows");

function readStaffPin(code: string, token: string): string {
  const localConfig = "/root/no1-launcher/station.json";
  let staffPin = "919763";
  if (!fs.existsSync(localConfig)) return staffPin;
  try {
    const current = JSON.parse(fs.readFileSync(localConfig, "utf8")) as {
      staffPin?: string;
      stationCode?: string;
      token?: string;
      lanServer?: string;
    };
    if (current.staffPin) staffPin = String(current.staffPin);
    if (current.stationCode === code) {
      current.token = token;
      current.lanServer = current.lanServer ?? "";
      fs.writeFileSync(localConfig, JSON.stringify(current, null, 2) + "\n");
    }
  } catch {
    return staffPin;
  }
  return staffPin;
}

export async function buildStationWindowsPackage(code: string, server: string) {
  const issued = await reissueStationToken(code);
  const staffPin = readStaffPin(issued.code, issued.agentToken);
  const station = {
    server,
    lanServer: "",
    stationCode: issued.code,
    token: issued.agentToken,
    staffPin,
  };
  const ps1 = fs.readFileSync(path.join(windowsDir, "NO1Launcher.ps1"));
  const ps1Bom = ps1[0] === 0xef ? ps1 : Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ps1]);
  const readme = [
    "NO1 Windows launcher",
    "",
    "Flutter and Python are not required. Windows PowerShell runs this.",
    "1. Copy this folder to the gaming PC, for example C:\\NO1",
    "2. Double-click start-launcher.bat",
    "3. The screen locks and syncs games from the ERP.",
    "",
    `Station: ${issued.code}`,
    `Server: ${server}`,
    "Intranet: set lanServer in station.json to http://SERVER-LAN-IP:3000",
    "The launcher tries the intranet address first, then the server address.",
    "If both are unreachable it stays locked and shows the last synced game list.",
    "",
    "Staff exit: Ctrl+Shift+Q or F12",
    `Staff password: ${staffPin}`,
    "",
    "Downloading this package again replaces the previous station token.",
    "",
  ].join("\r\n");

  return {
    filename: `NO1-${issued.code}-windows.zip`,
    staffPin,
    zip: zipStore([
      { name: "start-launcher.bat", data: fs.readFileSync(path.join(windowsDir, "start-launcher.bat")) },
      { name: "NO1Launcher.ps1", data: ps1Bom },
      { name: "station.json", data: Buffer.from(JSON.stringify(station, null, 2) + "\n", "utf8") },
      { name: "README.txt", data: Buffer.from(readme, "utf8") },
    ]),
  };
}
