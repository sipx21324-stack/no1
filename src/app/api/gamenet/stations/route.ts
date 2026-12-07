import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { assertStationType, createStation, listStations } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;
    const type = new URL(req.url).searchParams.get("type");
    const stationType = type ? assertStationType(type) : undefined;
    return NextResponse.json({ stations: await listStations(stationType) });
  } catch (error) {
    console.error("list stations error:", error);
    return NextResponse.json({ error: "خطا در خواندن ایستگاه‌ها" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("games", "create");
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const created = await createStation({
      code: String(body.code ?? ""),
      nameFa: String(body.nameFa ?? ""),
      ratePerMinute: body.ratePerMinute != null ? Number(body.ratePerMinute) : undefined,
      ratePerHour: body.ratePerHour != null ? Number(body.ratePerHour) : undefined,
      minPlayMinutes: body.minPlayMinutes != null ? Number(body.minPlayMinutes) : 30,
      stationType: assertStationType(String(body.stationType ?? "pc")),
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در ساخت ایستگاه";
    const status = message.includes("duplicate") || message.includes("unique") ? 409 : 400;
    return NextResponse.json(
      { error: message.includes("unique") ? "این کد ایستگاه قبلاً ثبت شده است" : message },
      { status }
    );
  }
}
