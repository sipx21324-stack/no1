import { NextResponse } from "next/server";
import { db } from "@/db";
import { productCategories, products } from "@/db/schema";
import { eq, isNull, sql } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requirePermission("products", "view");
    if ("error" in auth) return auth.error;

    const cats = await db
      .select()
      .from(productCategories)
      .where(isNull(productCategories.deletedAt))
      .orderBy(productCategories.sortOrder, productCategories.id);

    const prodCounts = await db
      .select({
        categoryId: products.categoryId,
        count: sql<number>`count(*)::int`,
      })
      .from(products)
      .where(isNull(products.deletedAt))
      .groupBy(products.categoryId);

    const countMap = new Map<number, number>();
    for (const row of prodCounts) {
      if (row.categoryId !== null) countMap.set(row.categoryId, row.count);
    }

    return NextResponse.json({
      categories: cats.map((c) => ({
        ...c,
        productCount: countMap.get(c.id) ?? 0,
      })),
    });
  } catch (error) {
    console.error("GET /api/categories error:", error);
    return NextResponse.json({ error: "خطا در دریافت دسته‌بندی‌ها" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("products", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const nameFa = String(body.nameFa ?? "").trim();
    const description = body.description ? String(body.description).trim() : null;
    if (!nameFa) {
      return NextResponse.json({ error: "نام دسته‌بندی الزامی است" }, { status: 400 });
    }

    const existing = await db
      .select()
      .from(productCategories)
      .where(eq(productCategories.nameFa, nameFa))
      .limit(1);
    if (existing.length > 0) {
      if (existing[0].deletedAt) {
        return NextResponse.json(
          {
            error:
              "دسته‌بندی با این نام قبلاً حذف شده و در «بایگانی حذف‌شده‌ها» موجود است؛ می‌توانید آن را بازیابی کنید.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "دسته‌بندی با این نام قبلاً ثبت شده است" },
        { status: 409 }
      );
    }

    const meta = await getRequestMeta(req);

    const created = await db.transaction(async (tx) => {
      const [cat] = await tx
        .insert(productCategories)
        .values({
          nameFa,
          description,
          isActive: true,
        })
        .returning();

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_category",
        module: "products",
        entityType: "product_category",
        entityId: cat.id,
        afterData: cat,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت دسته‌بندی محصول جدید «${nameFa}»`,
      });

      return cat;
    });

    return NextResponse.json({
      ok: true,
      category: created,
      message: "دسته‌بندی جدید با موفقیت ثبت شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت دسته‌بندی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
