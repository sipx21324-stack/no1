import { NextResponse } from "next/server";
import { db } from "@/db";
import { gameSessions, customers, payments } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  getCashAccountByMethodOrId,
  recordCashMovement,
  reverseJournalsForReference,
} from "@/lib/accounting";
import { makeDocNumber } from "@/lib/audit";

async function cancelAndArchiveGameSession(
  req: Request,
  params: Promise<{ id: string }>
) {
  try {
    const auth = await requirePermission("games", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const sessionId = Number(id);
    let cancelReason = "حذف و لغو توسط کاربر";
    try {
      const body = await req.json();
      const r = String(body?.cancelReason ?? body?.reason ?? "").trim();
      if (r) cancelReason = r;
    } catch {
      // optional body
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      const [gs] = await tx
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.id, sessionId))
        .limit(1);
      if (!gs) throw new Error("تراکنش بازی یافت نشد");
      if (gs.status === "cancelled" || gs.deletedAt) {
        throw new Error("این تراکنش قبلاً لغو و بایگانی شده است");
      }

      const [cust] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, gs.customerId))
        .limit(1);

      const now = new Date();
      await tx
        .update(gameSessions)
        .set({
          status: "cancelled",
          cancelledBy: auth.user.id,
          cancelledAt: now,
          cancelReason,
          deletedAt: now,
          deletedBy: auth.user.id,
          deleteReason: cancelReason,
        })
        .where(eq(gameSessions.id, sessionId));

      // Reverse customer charge
      await appendCustomerLedger(tx, {
        customerId: gs.customerId,
        txType: "reversal",
        direction: "credit",
        amount: gs.finalAmount,
        gameSessionId: gs.id,
        description: `برگشت بدهی بابت لغو بازی ${gs.sessionNumber}: ${cancelReason}`,
        createdBy: auth.user.id,
      });

      // Refund any paid amount back to cash/customer
      if (gs.paidAmount > 0) {
        const payList = await tx
          .select()
          .from(payments)
          .where(eq(payments.gameSessionId, gs.id));

        for (const p of payList) {
          if (p.isRefund) continue;
          const cashAcct = await getCashAccountByMethodOrId(
            tx,
            p.paymentMethod,
            p.cashAccountId
          );
          await tx.insert(payments).values({
            paymentNumber: makeDocNumber("REF"),
            customerId: gs.customerId,
            targetType: "refund",
            gameSessionId: gs.id,
            paymentMethod: p.paymentMethod,
            cashAccountId: cashAcct.id,
            amount: p.amount,
            isRefund: true,
            notes: `استرداد وجه لغو بازی ${gs.sessionNumber}: ${cancelReason}`,
            createdBy: auth.user.id,
          });

          await recordCashMovement(tx, {
            cashAccountId: cashAcct.id,
            direction: "out",
            txType: "refund",
            amount: p.amount,
            referenceType: "game_session",
            referenceId: gs.id,
            description: `استرداد لغو بازی ${gs.sessionNumber} - ${cust?.firstName ?? ""} ${cust?.lastName ?? ""}`,
            createdBy: auth.user.id,
          });

          await appendCustomerLedger(tx, {
            customerId: gs.customerId,
            txType: "refund",
            direction: "debit",
            amount: p.amount,
            paymentMethod: p.paymentMethod,
            gameSessionId: gs.id,
            description: `استرداد وجه لغو بازی ${gs.sessionNumber}`,
            createdBy: auth.user.id,
            chargeKind: "refund",
          });
        }
      }

      await reverseJournalsForReference(tx, {
        referenceType: "game_session",
        referenceId: gs.id,
        reason: cancelReason,
        createdBy: auth.user.id,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "cancel_game_session",
        module: "games",
        entityType: "game_session",
        entityId: gs.id,
        beforeData: gs,
        afterData: { status: "cancelled", cancelReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `لغو تراکنش بازی ${gs.sessionNumber} به دلیل: ${cancelReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "تراکنش بازی با سند اصلاحی حذف و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در لغو تراکنش بازی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return cancelAndArchiveGameSession(req, context.params);
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return cancelAndArchiveGameSession(req, context.params);
}
