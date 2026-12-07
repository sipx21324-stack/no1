import { NextResponse } from "next/server";
import { db } from "@/db";
import { suppliers, purchases, supplierPayments, users } from "@/db/schema";
import { desc, eq, isNull } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { toEnglishDigits } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("suppliers", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

    const rows = await db
      .select()
      .from(suppliers)
      .where(isNull(suppliers.deletedAt))
      .orderBy(desc(suppliers.createdAt));

    const allPurchases = await db
      .select({
        id: purchases.id,
        purchaseNumber: purchases.purchaseNumber,
        supplierId: purchases.supplierId,
        supplierInvoiceNo: purchases.supplierInvoiceNo,
        purchaseDate: purchases.purchaseDate,
        finalAmount: purchases.finalAmount,
        paidAmount: purchases.paidAmount,
        remainingDebt: purchases.remainingDebt,
        status: purchases.status,
      })
      .from(purchases)
      .where(isNull(purchases.deletedAt))
      .orderBy(desc(purchases.purchaseDate));

    const allSupplierPayments = await db
      .select({
        id: supplierPayments.id,
        paymentNumber: supplierPayments.paymentNumber,
        supplierId: supplierPayments.supplierId,
        purchaseId: supplierPayments.purchaseId,
        paymentMethod: supplierPayments.paymentMethod,
        amount: supplierPayments.amount,
        paidAt: supplierPayments.paidAt,
        notes: supplierPayments.notes,
        staffName: users.username,
      })
      .from(supplierPayments)
      .innerJoin(users, eq(supplierPayments.createdBy, users.id))
      .orderBy(desc(supplierPayments.paidAt));

    const enriched = rows
      .map((s) => ({
        ...s,
        remainingDebt: Math.max(0, s.totalPurchased - s.totalPaid),
        purchases: allPurchases.filter((p) => p.supplierId === s.id),
        payments: allSupplierPayments.filter((p) => p.supplierId === s.id),
      }))
      .filter((s) => {
        if (!q) return true;
        return `${s.name} ${s.phone} ${s.address ?? ""}`.toLowerCase().includes(q);
      });

    return NextResponse.json({ suppliers: enriched });
  } catch (error) {
    console.error("GET /api/suppliers error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست تأمین‌کنندگان" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("suppliers", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const phone = toEnglishDigits(String(body.phone ?? "")).replace(/[^\d]/g, "");
    const address = body.address ? String(body.address).trim() : null;
    const notes = body.notes ? String(body.notes).trim() : null;

    if (!name || !phone) {
      return NextResponse.json(
        { error: "نام تأمین‌کننده و شماره تماس الزامی است" },
        { status: 400 }
      );
    }

    const meta = await getRequestMeta(req);

    const created = await db.transaction(async (tx) => {
      const [sup] = await tx
        .insert(suppliers)
        .values({
          name,
          phone,
          address,
          notes,
          createdBy: auth.user.id,
        })
        .returning();

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_supplier",
        module: "suppliers",
        entityType: "supplier",
        entityId: sup.id,
        afterData: sup,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت تأمین‌کننده جدید «${name}»`,
      });

      return sup;
    });

    return NextResponse.json({
      ok: true,
      supplier: created,
      message: "تأمین‌کننده با موفقیت ثبت شد",
    });
  } catch (error) {
    console.error("POST /api/suppliers error:", error);
    return NextResponse.json({ error: "خطا در ثبت تأمین‌کننده" }, { status: 500 });
  }
}
