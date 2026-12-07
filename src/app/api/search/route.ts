import { NextResponse } from "next/server";
import { db } from "@/db";
import { customers, gameSessions, invoices, products } from "@/db/schema";
import { desc, isNull } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { toEnglishDigits } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requireAuth();
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const qRaw = (url.searchParams.get("q") ?? "").trim();
    const q = toEnglishDigits(qRaw).toLowerCase();
    if (!q || q.length < 2) {
      return NextResponse.json({ results: [] });
    }

    const [custRows, prodRows, invRows, gameRows] = await Promise.all([
      db.select().from(customers).where(isNull(customers.deletedAt)).orderBy(desc(customers.id)).limit(200),
      db.select().from(products).where(isNull(products.deletedAt)).orderBy(desc(products.id)).limit(200),
      db.select().from(invoices).where(isNull(invoices.deletedAt)).orderBy(desc(invoices.id)).limit(200),
      db.select().from(gameSessions).where(isNull(gameSessions.deletedAt)).orderBy(desc(gameSessions.id)).limit(200),
    ]);

    const results: Array<{
      type: "customer" | "product" | "invoice" | "game";
      id: number;
      title: string;
      subtitle: string;
      href: string;
    }> = [];

    for (const c of custRows) {
      if (
        `${c.firstName} ${c.lastName} ${c.phone} ${c.customerCode}`
          .toLowerCase()
          .includes(q)
      ) {
        results.push({
          type: "customer",
          id: c.id,
          title: `${c.firstName} ${c.lastName}`,
          subtitle: `مشتری | ${c.customerCode} | ${c.phone}`,
          href: `/customers/${c.id}`,
        });
      }
      if (results.length >= 15) break;
    }

    for (const p of prodRows) {
      if (`${p.nameFa} ${p.sku} ${p.barcode ?? ""}`.toLowerCase().includes(q)) {
        results.push({
          type: "product",
          id: p.id,
          title: p.nameFa,
          subtitle: `محصول | ${p.sku}`,
          href: `/products/${p.id}`,
        });
      }
      if (results.length >= 25) break;
    }

    for (const inv of invRows) {
      if (inv.invoiceNumber.toLowerCase().includes(q)) {
        results.push({
          type: "invoice",
          id: inv.id,
          title: `فاکتور ${inv.invoiceNumber}`,
          subtitle: `فروشگاه | ${inv.finalAmount.toLocaleString("en-US")} تومان`,
          href: `/invoices/${inv.id}`,
        });
      }
    }

    for (const gs of gameRows) {
      if (gs.sessionNumber.toLowerCase().includes(q)) {
        results.push({
          type: "game",
          id: gs.id,
          title: `سرویس بازی ${gs.sessionNumber}`,
          subtitle: `${gs.gameCode} | ${gs.finalAmount.toLocaleString("en-US")} تومان`,
          href: `/games`,
        });
      }
    }

    return NextResponse.json({ results: results.slice(0, 20) });
  } catch (error) {
    console.error("Global search error:", error);
    return NextResponse.json({ results: [] });
  }
}
