import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertStationType, previewLauncherLogin } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const result = await previewLauncherLogin({
      stationType: assertStationType(String(body.stationType ?? "pc")),
      username: String(body.username ?? ""),
      password: String(body.password ?? ""),
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در شبیه‌ساز لانچر";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
