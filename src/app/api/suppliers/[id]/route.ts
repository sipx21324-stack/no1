import { NextResponse } from "next/server";
import { db } from "@/db";
import { suppliers } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("suppliers", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const supplierId = Number(id);
    if (!Number.isInteger(supplierId)) {
      return NextResponse.json({ error: "شناسه تأمین‌کننده نامعتبر است" }, { status: 400 });
    }

    let deleteReason = "حذف تأمین‌کننده توسط کاربر";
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
      .from(suppliers)
      .where(eq(suppliers.id, supplierId))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "تأمین‌کننده یافت نشد" }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ error: "این تأمین‌کننده قبلاً حذف شده است" }, { status: 400 });
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      await tx
        .update(suppliers)
        .set({
          deletedAt: new Date(),
          deletedBy: auth.user.id,
          deleteReason,
        })
        .where(eq(suppliers.id, supplierId));

      await createNotification(tx, {
        type: "supplier_deleted",
        title: "حذف و بایگانی تأمین‌کننده",
        message: `تأمین‌کننده «${existing.name}» توسط ${auth.user.username} به بایگانی حذف‌شده‌ها منتقل شد. دلیل: ${deleteReason}`,
        severity: "info",
        entityType: "supplier",
        entityId: supplierId,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "delete_supplier",
        module: "suppliers",
        entityType: "supplier",
        entityId: supplierId,
        beforeData: existing,
        afterData: { deletedAt: new Date(), deleteReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `حذف تأمین‌کننده «${existing.name}»: ${deleteReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "تأمین‌کننده حذف و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    console.error("DELETE /api/suppliers/[id] error:", error);
    return NextResponse.json({ error: "خطا در حذف تأمین‌کننده" }, { status: 500 });
  }
}
