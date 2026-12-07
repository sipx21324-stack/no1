import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  purchases,
  purchaseItems,
  suppliers,
  supplierPayments,
  products,
  stockBalances,
  stockBatches,
  inventoryMovements,
} from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import { recordCashMovement, reverseJournalsForReference } from "@/lib/accounting";
import { getWarehouseByCode } from "@/lib/inventory";
import { createNotification } from "@/lib/notifications";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("purchases", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const purchaseId = Number(id);
    if (!Number.isInteger(purchaseId)) {
      return NextResponse.json({ error: "شناسه فاکتور خرید نامعتبر است" }, { status: 400 });
    }

    let deleteReason = "حذف فاکتور خرید توسط کاربر";
    try {
      const body = await req.json();
      if (body?.reason && String(body.reason).trim()) {
        deleteReason = String(body.reason).trim();
      }
    } catch {
      // optional
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      const [pur] = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.id, purchaseId))
        .limit(1);
      if (!pur) throw new Error("فاکتور خرید یافت نشد");
      if (pur.deletedAt || pur.status === "cancelled") {
        throw new Error("این فاکتور خرید قبلاً حذف و برگشت خورده است");
      }

      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, pur.supplierId))
        .limit(1);

      const items = await tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, pur.id));

      const centralWh = await getWarehouseByCode(tx, "central");

      // Check and deduct stock from Central Warehouse for each item
      for (const it of items) {
        const [prod] = await tx
          .select()
          .from(products)
          .where(eq(products.id, it.productId))
          .limit(1);
        const [bal] = await tx
          .select()
          .from(stockBalances)
          .where(
            and(
              eq(stockBalances.productId, it.productId),
              eq(stockBalances.warehouseId, centralWh.id)
            )
          )
          .limit(1);

        const available = bal?.quantity ?? 0;
        if (available < it.quantity) {
          throw new Error(
            `موجودی انبار مرکزی برای محصول «${prod?.nameFa ?? it.productId}» (${available}) کمتر از تعداد این خرید (${it.quantity}) است. ابتدا کالای منتقل‌شده را به انبار مرکزی برگردانید.`
          );
        }

        const [updatedBal] = await tx
          .update(stockBalances)
          .set({
            quantity: sql`${stockBalances.quantity} - ${it.quantity}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(stockBalances.productId, it.productId),
              eq(stockBalances.warehouseId, centralWh.id)
            )
          )
          .returning();

        // Zero out matching batch if present
        await tx
          .update(stockBatches)
          .set({ remainingQty: 0 })
          .where(eq(stockBatches.purchaseItemId, it.id));

        await tx.insert(inventoryMovements).values({
          movementNumber: makeDocNumber("MOV"),
          productId: it.productId,
          warehouseId: centralWh.id,
          movementType: "adjustment_out",
          quantity: -it.quantity,
          balanceAfter: updatedBal.quantity,
          unitCost: it.unitCost,
          referenceType: "cancellation",
          referenceId: pur.id,
          notes: `برگشت خرید حذف‌شده ${pur.purchaseNumber}: ${deleteReason}`,
          movementDate: new Date(),
          createdBy: auth.user.id,
        });
      }

      // Refund any supplier payments made on this purchase
      const supPays = await tx
        .select()
        .from(supplierPayments)
        .where(eq(supplierPayments.purchaseId, pur.id));

      for (const sp of supPays) {
        await recordCashMovement(tx, {
          cashAccountId: sp.cashAccountId,
          direction: "in",
          txType: "reversal",
          amount: sp.amount,
          referenceType: "purchase_reversal",
          referenceId: pur.id,
          description: `برگشت وجه بابت حذف فاکتور خرید ${pur.purchaseNumber}`,
          createdBy: auth.user.id,
        });
      }

      // Reverse supplier totals
      await tx
        .update(suppliers)
        .set({
          totalPurchased: sql`GREATEST(0, ${suppliers.totalPurchased} - ${pur.finalAmount})`,
          totalPaid: sql`GREATEST(0, ${suppliers.totalPaid} - ${pur.paidAmount})`,
        })
        .where(eq(suppliers.id, pur.supplierId));

      // Reverse accounting journals
      await reverseJournalsForReference(tx, {
        referenceType: "purchase",
        referenceId: pur.id,
        reason: deleteReason,
        createdBy: auth.user.id,
      });

      await tx
        .update(purchases)
        .set({
          status: "cancelled",
          deletedAt: new Date(),
          deletedBy: auth.user.id,
          deleteReason,
        })
        .where(eq(purchases.id, pur.id));

      await createNotification(tx, {
        type: "purchase_deleted",
        title: "حذف و بایگانی فاکتور خرید",
        message: `فاکتور خرید ${pur.purchaseNumber} (${sup?.name ?? ""}) توسط ${auth.user.username} حذف و به بایگانی منتقل شد. دلیل: ${deleteReason}`,
        severity: "warning",
        entityType: "purchase",
        entityId: pur.id,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "delete_purchase",
        module: "purchases",
        entityType: "purchase",
        entityId: pur.id,
        beforeData: pur,
        afterData: { status: "cancelled", deletedAt: new Date(), deleteReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `حذف فاکتور خرید ${pur.purchaseNumber} و برگشت موجودی انبار مرکزی: ${deleteReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "فاکتور خرید حذف، موجودی و سند مالی اصلاح و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در حذف فاکتور خرید";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
