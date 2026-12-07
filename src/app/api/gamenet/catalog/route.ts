import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import {
  assertStationType,
  createGameCategory,
  createLauncherGame,
  listCatalog,
} from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;
    const type = assertStationType(new URL(req.url).searchParams.get("type") ?? "");
    return NextResponse.json(await listCatalog(type));
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در خواندن بازی‌ها";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("games", "create");
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const kind = String(body.kind ?? "");
    if (kind === "category") {
      const created = await createGameCategory({
        stationType: assertStationType(String(body.stationType ?? "")),
        nameFa: String(body.nameFa ?? ""),
      });
      return NextResponse.json(created, { status: 201 });
    }
    if (kind === "game") {
      const created = await createLauncherGame({
        categoryId: Number(body.categoryId),
        name: String(body.name ?? ""),
      });
      return NextResponse.json(created, { status: 201 });
    }
    return NextResponse.json({ error: "نوع ثبت نامعتبر است" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در ثبت";
    const duplicate = message.includes("unique") || message.includes("duplicate");
    return NextResponse.json(
      { error: duplicate ? "این مورد قبلاً ثبت شده است" : message },
      { status: duplicate ? 409 : 400 }
    );
  }
}
