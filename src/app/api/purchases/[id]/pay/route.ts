import { NextResponse } from "next/server";
import { db } from "@/db";
import { purchases, suppliers, supplierPayments } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
} from "@/lib/accounting";
import { parseTomanInt } from "@/lib/jalali";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("purchases", "edit");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const purchaseId = Number(id);
    const body = await req.json();
    const amount = parseTomanInt(body.amount, {
      allowZero: false,
      fieldName: "مبلغ پرداخت به تأمین‌کننده",
    });
    const paymentMethod = String(body.paymentMethod ?? "cash");
    const cashAccountId = body.cashAccountId ? Number(body.cashAccountId) : null;
    const notes = body.notes ? String(body.notes).trim() : null;
    const meta = await getRequestMeta(req);

    const result = await db.transaction(async (tx) => {
      const [pur] = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.id, purchaseId))
        .limit(1);
      if (!pur) throw new Error("فاکتور خرید یافت نشد");
      if (amount > pur.remainingDebt) {
        throw new Error("مبلغ پرداختی بیشتر از بدهی باقی‌مانده این فاکتور خرید است");
      }

      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(eq(suppliers.id, pur.supplierId))
        .limit(1);

      const cashAcct = await getCashAccountByMethodOrId(tx, paymentMethod, cashAccountId);
      const now = new Date();

      const [supPay] = await tx
        .insert(supplierPayments)
        .values({
          paymentNumber: makeDocNumber("SPY"),
          supplierId: pur.supplierId,
          purchaseId: pur.id,
          paymentMethod,
          cashAccountId: cashAcct.id,
          amount,
          notes: notes ?? `تسویه بدهی فاکتور خرید ${pur.purchaseNumber}`,
          paidAt: now,
          createdBy: auth.user.id,
        })
        .returning();

      const newPaid = pur.paidAmount + amount;
      const newRem = pur.remainingDebt - amount;

      await tx
        .update(purchases)
        .set({
          paidAmount: newPaid,
          remainingDebt: newRem,
          status: newRem === 0 ? "settled" : "partial",
        })
        .where(eq(purchases.id, pur.id));

      await tx
        .update(suppliers)
        .set({
          totalPaid: sql`${suppliers.totalPaid} + ${amount}`,
        })
        .where(eq(suppliers.id, pur.supplierId));

      await recordCashMovement(tx, {
        cashAccountId: cashAcct.id,
        direction: "out",
        txType: "supplier_payment",
        amount,
        referenceType: "supplier_payment",
        referenceId: supPay.id,
        description: `پرداخت بدهی تأمین‌کننده «${sup?.name ?? ""}» (${pur.purchaseNumber})`,
        txDate: now,
        createdBy: auth.user.id,
      });

      await createBalancedJournal(tx, {
        journalDate: now,
        description: `پرداخت بدهی خرید ${pur.purchaseNumber} به «${sup?.name ?? ""}»`,
        referenceType: "supplier_payment",
        referenceId: supPay.id,
        createdBy: auth.user.id,
        lines: [
          { accountCode: "2010", debit: amount, memo: "کاهش حساب‌های پرداختنی تأمین‌کنندگان" },
          { accountCode: "1010", credit: amount, memo: "پرداخت وجه از صندوق/بانک" },
        ],
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "pay_supplier_debt",
        module: "purchases",
        entityType: "purchase",
        entityId: pur.id,
        afterData: { amount, newRem, paymentMethod },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `پرداخت ${amount} تومان بابت بدهی خرید ${pur.purchaseNumber}`,
      });

      return { newPaid, newRem };
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message: "پرداخت به تأمین‌کننده با موفقیت ثبت شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت پرداخت به تأمین‌کننده";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
