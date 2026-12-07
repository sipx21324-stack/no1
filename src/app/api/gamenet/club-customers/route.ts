import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { listClubCustomersForPlay, quickCreateClubCustomer } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return NextResponse.json({ customers: await listClubCustomersForPlay(q) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در خواندن مشتریان";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function POST(req: Request) {
  try {
    let userId: number | undefined;
    const customersAuth = await requirePermission("customers", "create");
    if (!("error" in customersAuth)) {
      userId = customersAuth.user.id;
    } else {
      const gamesAuth = await requirePermission("games", "create");
      if ("error" in gamesAuth) return gamesAuth.error;
      userId = gamesAuth.user.id;
    }
    const body = await req.json();
    const created = await quickCreateClubCustomer({
      firstName: String(body.firstName ?? ""),
      lastName: String(body.lastName ?? ""),
      phone: String(body.phone ?? ""),
      password: body.password ? String(body.password) : undefined,
      openingCredit: body.openingCredit ? Number(body.openingCredit) : 0,
      createdBy: userId,
    });
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ثبت مشتری انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
