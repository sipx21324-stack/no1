import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  invoices,
  invoiceItems,
  payments,
  users,
  systemSettings,
} from "@/db/schema";
import { eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  getCashAccountByMethodOrId,
  recordCashMovement,
  reverseJournalsForReference,
} from "@/lib/accounting";
import { returnSaleToGameClub } from "@/lib/inventory";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("invoices", "view");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const invoiceId = Number(id);
    if (!Number.isInteger(invoiceId)) {
      return NextResponse.json({ error: "شناسه فاکتور نامعتبر است" }, { status: 400 });
    }

    const [row] = await db
      .select({
        invoice: invoices,
        customer: customers,
        sellerUsername: users.username,
        sellerFullName: users.fullName,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .innerJoin(users, eq(invoices.sellerId, users.id))
      .where(eq(invoices.id, invoiceId))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: "فاکتور یافت نشد" }, { status: 404 });
    }

    const items = await db
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, invoiceId));

    const payList = await db
      .select({
        id: payments.id,
        paymentNumber: payments.paymentNumber,
        paymentMethod: payments.paymentMethod,
        amount: payments.amount,
        isRefund: payments.isRefund,
        notes: payments.notes,
        paidAt: payments.paidAt,
        staffName: users.username,
      })
      .from(payments)
      .innerJoin(users, eq(payments.createdBy, users.id))
      .where(eq(payments.invoiceId, invoiceId));

    const settings = await db.select().from(systemSettings);
    const clubInfo: Record<string, string> = {};
    for (const s of settings) {
      if (s.category === "club" || s.category === "currency") {
        clubInfo[s.key] = s.value;
      }
    }

    return NextResponse.json({
      invoice: {
        ...row.invoice,
        sellerName: row.sellerFullName || row.sellerUsername,
      },
      customer: row.customer,
      items,
      payments: payList,
      clubInfo,
    });
  } catch (error) {
    console.error("GET /api/invoices/[id] error:", error);
    return NextResponse.json({ error: "خطا در دریافت فاکتور" }, { status: 500 });
  }
}

async function cancelAndArchiveInvoice(
  req: Request,
  params: Promise<{ id: string }>
) {
  try {
    const auth = await requirePermission("invoices", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const invoiceId = Number(id);
    let cancelReason = "حذف و لغو فاکتور توسط کاربر";
    try {
      const body = await req.json();
      const r = String(body?.cancelReason ?? body?.reason ?? "").trim();
      if (r) cancelReason = r;
    } catch {
      // optional body
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .limit(1);
      if (!inv) throw new Error("فاکتور یافت نشد");
      if (inv.status === "cancelled" || inv.deletedAt) {
        throw new Error("این فاکتور قبلاً لغو و بایگانی شده است");
      }

      const [cust] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, inv.customerId))
        .limit(1);

      const items = await tx
        .select()
        .from(invoiceItems)
        .where(eq(invoiceItems.invoiceId, inv.id));

      const now = new Date();
      // 1. Mark invoice cancelled & soft-deleted (never physically delete financial records!)
      await tx
        .update(invoices)
        .set({
          status: "cancelled",
          cancelReason,
          cancelledBy: auth.user.id,
          cancelledAt: now,
          deletedAt: now,
          deletedBy: auth.user.id,
          deleteReason: cancelReason,
        })
        .where(eq(invoices.id, inv.id));

      // 2. Return stock to Game Club warehouse
      for (const it of items) {
        await returnSaleToGameClub(tx, {
          productId: it.productId,
          quantity: it.quantity,
          unitCost: it.unitCostSnapshot,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          reason: cancelReason,
          createdBy: auth.user.id,
        });
      }

      // 3. Reverse customer ledger charge & refund any payments made
      await appendCustomerLedger(tx, {
        customerId: inv.customerId,
        txType: "reversal",
        direction: "credit",
        amount: inv.finalAmount,
        invoiceId: inv.id,
        description: `برگشت مبلغ فاکتور لغوشده ${inv.invoiceNumber}: ${cancelReason}`,
        createdBy: auth.user.id,
      });

      const invPayments = await tx
        .select()
        .from(payments)
        .where(eq(payments.invoiceId, inv.id));

      for (const p of invPayments) {
        if (p.isRefund) continue;
        const cashAcct = await getCashAccountByMethodOrId(
          tx,
          p.paymentMethod,
          p.cashAccountId
        );
        await tx.insert(payments).values({
          paymentNumber: makeDocNumber("REF"),
          customerId: inv.customerId,
          targetType: "refund",
          invoiceId: inv.id,
          paymentMethod: p.paymentMethod,
          cashAccountId: cashAcct.id,
          amount: p.amount,
          isRefund: true,
          notes: `استرداد وجه لغو فاکتور ${inv.invoiceNumber}: ${cancelReason}`,
          createdBy: auth.user.id,
        });

        await recordCashMovement(tx, {
          cashAccountId: cashAcct.id,
          direction: "out",
          txType: "refund",
          amount: p.amount,
          referenceType: "invoice",
          referenceId: inv.id,
          description: `استرداد وجه لغو فاکتور ${inv.invoiceNumber} - ${cust?.firstName ?? ""} ${cust?.lastName ?? ""}`,
          createdBy: auth.user.id,
        });

        await appendCustomerLedger(tx, {
          customerId: inv.customerId,
          txType: "refund",
          direction: "debit",
          amount: p.amount,
          paymentMethod: p.paymentMethod,
          invoiceId: inv.id,
          description: `استرداد وجه لغو فاکتور ${inv.invoiceNumber}`,
          createdBy: auth.user.id,
          chargeKind: "refund",
        });
      }

      // 4. Reverse both Revenue & COGS accounting journals
      await reverseJournalsForReference(tx, {
        referenceType: "invoice",
        referenceId: inv.id,
        reason: cancelReason,
        createdBy: auth.user.id,
      });
      await reverseJournalsForReference(tx, {
        referenceType: "invoice_cogs",
        referenceId: inv.id,
        reason: cancelReason,
        createdBy: auth.user.id,
      });

      await createNotification(tx, {
        type: "invoice_cancelled",
        title: "لغو فاکتور فروش",
        message: `فاکتور ${inv.invoiceNumber} به مبلغ ${inv.finalAmount.toLocaleString("en-US")} تومان توسط ${auth.user.username} لغو شد. دلیل: ${cancelReason}`,
        severity: "warning",
        entityType: "invoice",
        entityId: inv.id,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "cancel_invoice",
        module: "invoices",
        entityType: "invoice",
        entityId: inv.id,
        beforeData: inv,
        afterData: { status: "cancelled", cancelReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `لغو فاکتور ${inv.invoiceNumber} به دلیل: ${cancelReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "فاکتور حذف و به بایگانی حذف‌شده‌ها منتقل شد (موجودی برگشت خورد و سند اصلاحی صادر شد)",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در لغو فاکتور";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return cancelAndArchiveInvoice(req, context.params);
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return cancelAndArchiveInvoice(req, context.params);
}
