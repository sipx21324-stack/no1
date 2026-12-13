import { NextResponse } from "next/server";
import { agentHeartbeat, agentLogin, agentLogout, catalogForStationCode } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "127.0.0.1").trim();
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const code = String(body.stationCode ?? "").trim().toLowerCase();
    const token = String(body.token ?? "");
    const action = String(body.action ?? "");
    if (!code || !token) {
      return NextResponse.json({ error: "کد ایستگاه و توکن عامل الزامی است" }, { status: 400 });
    }
    const ip = clientIp(req);
    const linkMode = String(body.linkMode ?? "");
    const network = {
      hostname: String(body.hostname ?? "").slice(0, 80),
      os: String(body.os ?? "").slice(0, 40),
      localIps: Array.isArray(body.localIps) ? body.localIps.map((item: unknown) => String(item)).slice(0, 8) : [],
      linkMode: linkMode === "lan" || linkMode === "wan" || linkMode === "offline" ? linkMode : "",
      launcherVersion: String(body.launcherVersion ?? "").slice(0, 40),
    };
    const perfRaw = body.perf && typeof body.perf === "object" ? (body.perf as Record<string, unknown>) : null;
    const perf = perfRaw
      ? {
          engine: String(perfRaw.engine ?? "").slice(0, 20),
          networkMs: Number.isFinite(Number(perfRaw.networkMs)) ? Number(perfRaw.networkMs) : null,
          networkOk: Boolean(perfRaw.networkOk),
          networkLabel: String(perfRaw.networkLabel ?? "").slice(0, 80),
          gpuName: String(perfRaw.gpuName ?? "").slice(0, 80),
          gpuUtil: Number.isFinite(Number(perfRaw.gpuUtil)) ? Number(perfRaw.gpuUtil) : null,
          gpuTempC: Number.isFinite(Number(perfRaw.gpuTempC)) ? Number(perfRaw.gpuTempC) : null,
          vramUsedMb: Number.isFinite(Number(perfRaw.vramUsedMb)) ? Number(perfRaw.vramUsedMb) : null,
          vramTotalMb: Number.isFinite(Number(perfRaw.vramTotalMb)) ? Number(perfRaw.vramTotalMb) : null,
          gpuLabel: String(perfRaw.gpuLabel ?? "").slice(0, 120),
          summary: String(perfRaw.summary ?? "").slice(0, 200),
        }
      : undefined;
    if (action === "heartbeat" || action === "catalog") {
      const result = await agentHeartbeat({ code, token, ip, network, perf });
      if (result.status === 200) {
        result.body.catalog = await catalogForStationCode(code);
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (action === "login") {
      const result = await agentLogin({
        code,
        token,
        username: String(body.username ?? ""),
        password: String(body.password ?? ""),
        ip,
      });
      if (result.status === 200) {
        result.body.catalog = await catalogForStationCode(code);
      }
      return NextResponse.json(result.body, { status: result.status });
    }
    if (action === "logout") {
      const result = await agentLogout({ code, token, ip });
      return NextResponse.json(result.body, { status: result.status });
    }
    return NextResponse.json({ error: "عملیات عامل نامعتبر است" }, { status: 400 });
  } catch (error) {
    console.error("gamenet agent error:", error);
    return NextResponse.json({ error: "خطا در سرویس ایستگاه" }, { status: 500 });
  }
}
