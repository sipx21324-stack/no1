import { NextResponse } from "next/server";
import { db } from "@/db";
import { productCategories } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("products", "edit");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const catId = Number(id);
    const body = await req.json();
    const meta = await getRequestMeta(req);

    const [existing] = await db
      .select()
      .from(productCategories)
      .where(eq(productCategories.id, catId))
      .limit(1);
    if (!existing || existing.deletedAt) {
      return NextResponse.json({ error: "دسته‌بندی یافت نشد" }, { status: 404 });
    }

    const nameFa = body.nameFa ? String(body.nameFa).trim() : existing.nameFa;
    const description =
      body.description !== undefined
        ? body.description
          ? String(body.description).trim()
          : null
        : existing.description;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(productCategories)
        .set({ nameFa, description })
        .where(eq(productCategories.id, catId))
        .returning();

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "update_category",
        module: "products",
        entityType: "product_category",
        entityId: catId,
        beforeData: existing,
        afterData: row,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ویرایش دسته‌بندی محصول «${row.nameFa}»`,
      });

      return row;
    });

    return NextResponse.json({
      ok: true,
      category: updated,
      message: "دسته‌بندی با موفقیت ویرایش شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ویرایش دسته‌بندی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("products", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const catId = Number(id);
    let deleteReason = "حذف دسته‌بندی توسط کاربر";
    try {
      const body = await req.json();
      if (body?.reason && String(body.reason).trim()) {
        deleteReason = String(body.reason).trim();
      }
    } catch {
      // optional
    }

    const [existing] = await db
      .select()
      .from(productCategories)
      .where(eq(productCategories.id, catId))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "دسته‌بندی یافت نشد" }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ error: "این دسته‌بندی قبلاً حذف شده است" }, { status: 400 });
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      await tx
        .update(productCategories)
        .set({
          isActive: false,
          deletedAt: new Date(),
          deletedBy: auth.user.id,
          deleteReason,
        })
        .where(eq(productCategories.id, catId));

      await createNotification(tx, {
        type: "category_deleted",
        title: "حذف و بایگانی دسته‌بندی",
        message: `دسته‌بندی «${existing.nameFa}» توسط ${auth.user.username} حذف و به بایگانی منتقل شد. دلیل: ${deleteReason}`,
        severity: "info",
        entityType: "product_category",
        entityId: catId,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "delete_category",
        module: "products",
        entityType: "product_category",
        entityId: catId,
        beforeData: existing,
        afterData: { deletedAt: new Date(), deleteReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `حذف دسته‌بندی «${existing.nameFa}» و انتقال به بایگانی حذف‌شده‌ها: ${deleteReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "دسته‌بندی حذف و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در حذف دسته‌بندی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
