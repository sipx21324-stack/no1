import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  gameSessions,
  invoices,
  payments,
} from "@/db/schema";
import { and, asc, eq, gt, ne } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
} from "@/lib/accounting";
import { createNotification } from "@/lib/notifications";
import { parseTomanInt } from "@/lib/jalali";

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("customer_debts", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const customerId = Number(body.customerId);
    const amount = parseTomanInt(body.amount, {
      allowZero: false,
      fieldName: "مبلغ پرداخت بدهی",
    });
    const paymentMethod = String(body.paymentMethod ?? "cash");
    if (!["cash", "pos", "card_to_card"].includes(paymentMethod)) {
      return NextResponse.json({ error: "روش پرداخت معتبر نیست" }, { status: 400 });
    }
    const cashAccountId = body.cashAccountId ? Number(body.cashAccountId) : null;
    const allocationMode = String(body.allocationMode ?? "auto"); // auto | specific
    const targetType = body.targetType ? String(body.targetType) : null; // invoice | game_session
    const targetId = body.targetId ? Number(body.targetId) : null;
    const allowOverpayAsCredit = Boolean(body.allowOverpayAsCredit);
    const notes = body.notes ? String(body.notes).trim() : null;
    const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : null;

    if (idempotencyKey) {
      const dup = await db
        .select()
        .from(payments)
        .where(eq(payments.idempotencyKey, idempotencyKey))
        .limit(1);
      if (dup.length > 0) {
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          payment: dup[0],
          message: "این پرداخت قبلاً ثبت شده است",
        });
      }
    }

    const meta = await getRequestMeta(req);

    const result = await db.transaction(async (tx) => {
      const [cust] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1);
      if (!cust) throw new Error("مشتری یافت نشد");

      const [bal] = await tx
        .select()
        .from(customerBalances)
        .where(eq(customerBalances.customerId, customerId))
        .limit(1);

      const totalDebt = bal?.currentDebt ?? 0;
      if (totalDebt <= 0 && !allowOverpayAsCredit) {
        throw new Error("این مشتری در حال حاضر بدهی تسویه‌نشده‌ای ندارد");
      }
      if (amount > totalDebt && !allowOverpayAsCredit) {
        throw new Error(
          `مبلغ پرداختی (${amount.toLocaleString("en-US")}) نمی‌تواند بیشتر از بدهی فعلی مشتری (${totalDebt.toLocaleString("en-US")}) باشد مگر به عنوان اعتبار مشتری ثبت شود.`
        );
      }

      const cashAcct = await getCashAccountByMethodOrId(tx, paymentMethod, cashAccountId);
      const now = new Date();
      let remainingToAllocate = amount;
      let appliedToDebt = 0;

      // Determine targets to allocate
      if (allocationMode === "specific" && targetType && targetId) {
        if (targetType === "invoice") {
          const [inv] = await tx
            .select()
            .from(invoices)
            .where(and(eq(invoices.id, targetId), eq(invoices.customerId, customerId)))
            .limit(1);
          if (!inv || inv.status === "cancelled") {
            throw new Error("فاکتور انتخاب‌شده یافت نشد");
          }
          if (amount > inv.remainingDebt && !allowOverpayAsCredit) {
            throw new Error("مبلغ پرداختی بیشتر از مانده بدهی این فاکتور است");
          }
          const apply = Math.min(remainingToAllocate, inv.remainingDebt);
          const newPaid = inv.paidAmount + apply;
          const newRem = inv.remainingDebt - apply;
          await tx
            .update(invoices)
            .set({
              paidAmount: newPaid,
              remainingDebt: newRem,
              status: newRem === 0 ? "settled" : "partial",
            })
            .where(eq(invoices.id, inv.id));
          appliedToDebt += apply;
          remainingToAllocate -= apply;
        } else if (targetType === "game_session") {
          const [gs] = await tx
            .select()
            .from(gameSessions)
            .where(and(eq(gameSessions.id, targetId), eq(gameSessions.customerId, customerId)))
            .limit(1);
          if (!gs || gs.status === "cancelled") {
            throw new Error("سرویس بازی انتخاب‌شده یافت نشد");
          }
          if (amount > gs.remainingAmount && !allowOverpayAsCredit) {
            throw new Error("مبلغ پرداختی بیشتر از مانده بدهی این بازی است");
          }
          const apply = Math.min(remainingToAllocate, gs.remainingAmount);
          const newPaid = gs.paidAmount + apply;
          const newRem = gs.remainingAmount - apply;
          await tx
            .update(gameSessions)
            .set({
              paidAmount: newPaid,
              remainingAmount: newRem,
              status: newRem === 0 ? "settled" : "partial",
            })
            .where(eq(gameSessions.id, gs.id));
          appliedToDebt += apply;
          remainingToAllocate -= apply;
        }
      } else {
        // FIFO oldest unpaid across gameSessions & invoices
        const openGames = await tx
          .select()
          .from(gameSessions)
          .where(
            and(
              eq(gameSessions.customerId, customerId),
              gt(gameSessions.remainingAmount, 0),
              ne(gameSessions.status, "cancelled")
            )
          )
          .orderBy(asc(gameSessions.sessionDate), asc(gameSessions.id));

        const openInvs = await tx
          .select()
          .from(invoices)
          .where(
            and(
              eq(invoices.customerId, customerId),
              gt(invoices.remainingDebt, 0),
              ne(invoices.status, "cancelled")
            )
          )
          .orderBy(asc(invoices.invoiceDate), asc(invoices.id));

        type OpenItem =
          | { kind: "game"; date: Date; id: number; rem: number; paid: number }
          | { kind: "invoice"; date: Date; id: number; rem: number; paid: number };

        const queue: OpenItem[] = [
          ...openGames.map((g) => ({
            kind: "game" as const,
            date: g.sessionDate,
            id: g.id,
            rem: g.remainingAmount,
            paid: g.paidAmount,
          })),
          ...openInvs.map((inv) => ({
            kind: "invoice" as const,
            date: inv.invoiceDate,
            id: inv.id,
            rem: inv.remainingDebt,
            paid: inv.paidAmount,
          })),
        ].sort((a, b) => a.date.getTime() - b.date.getTime());

        for (const item of queue) {
          if (remainingToAllocate <= 0) break;
          const apply = Math.min(remainingToAllocate, item.rem);
          if (item.kind === "game") {
            const newRem = item.rem - apply;
            await tx
              .update(gameSessions)
              .set({
                paidAmount: item.paid + apply,
                remainingAmount: newRem,
                status: newRem === 0 ? "settled" : "partial",
              })
              .where(eq(gameSessions.id, item.id));
          } else {
            const newRem = item.rem - apply;
            await tx
              .update(invoices)
              .set({
                paidAmount: item.paid + apply,
                remainingDebt: newRem,
                status: newRem === 0 ? "settled" : "partial",
              })
              .where(eq(invoices.id, item.id));
          }
          appliedToDebt += apply;
          remainingToAllocate -= apply;
        }
      }

      const creditExcess = remainingToAllocate;

      const [payRow] = await tx
        .insert(payments)
        .values({
          paymentNumber: makeDocNumber("PAY"),
          customerId,
          targetType: creditExcess > 0 && appliedToDebt === 0 ? "customer_credit" : "debt_settlement",
          gameSessionId: targetType === "game_session" ? targetId : null,
          invoiceId: targetType === "invoice" ? targetId : null,
          paymentMethod,
          cashAccountId: cashAcct.id,
          amount,
          notes:
            notes ??
            (creditExcess > 0
              ? `تسویه بدهی (${appliedToDebt}) + ثبت بستانکاری (${creditExcess})`
              : "تسویه بدهی مشتری"),
          idempotencyKey,
          paidAt: now,
          createdBy: auth.user.id,
        })
        .returning();

      await recordCashMovement(tx, {
        cashAccountId: cashAcct.id,
        direction: "in",
        txType: "debt_settlement",
        amount,
        referenceType: "payment",
        referenceId: payRow.id,
        description: `دریافت تسویه بدهی از ${cust.firstName} ${cust.lastName} (${payRow.paymentNumber})`,
        txDate: now,
        createdBy: auth.user.id,
      });

      const ledgerRes = await appendCustomerLedger(tx, {
        customerId,
        txType: "debt_settlement",
        direction: "credit",
        amount,
        paymentMethod,
        gameSessionId: targetType === "game_session" ? targetId : null,
        invoiceId: targetType === "invoice" ? targetId : null,
        paymentId: payRow.id,
        description: `پرداخت بدهی (${payRow.paymentNumber})${notes ? ` - ${notes}` : ""}`,
        txDate: now,
        createdBy: auth.user.id,
        chargeKind: "payment",
      });

      // Balanced Accounting Journal: NEVER records new revenue!
      // Debit 1010 Cash/Bank = amount
      // Credit 1020 Accounts Receivable = appliedToDebt
      // Credit 2020 Customer Credit Balance = creditExcess (if any)
      await createBalancedJournal(tx, {
        journalDate: now,
        description: `دریافت تسویه بدهی از ${cust.firstName} ${cust.lastName} (${payRow.paymentNumber})`,
        referenceType: "debt_settlement",
        referenceId: payRow.id,
        createdBy: auth.user.id,
        lines: [
          { accountCode: "1010", debit: amount, memo: "ورود وجه تسویه بدهی" },
          { accountCode: "1020", credit: appliedToDebt, memo: "کاهش مطالبات مشتری" },
          { accountCode: "2020", credit: creditExcess, memo: "ایجاد بستانکاری/پیش‌دریافت مشتری" },
        ],
      });

      await createNotification(tx, {
        type: "payment_received",
        title: ledgerRes.newDebt === 0 ? "تسویه کامل بدهی مشتری" : "ثبت پرداخت بدهی",
        message: `مبلغ ${amount.toLocaleString("en-US")} تومان از «${cust.firstName} ${cust.lastName}» دریافت شد. ${
          ledgerRes.newDebt === 0
            ? "وضعیت حساب: تسویه‌شده."
            : `مانده بدهی: ${ledgerRes.newDebt.toLocaleString("en-US")} تومان.`
        }`,
        severity: "info",
        entityType: "customer",
        entityId: customerId,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "settle_customer_debt",
        module: "customer_debts",
        entityType: "payment",
        entityId: payRow.id,
        afterData: {
          amount,
          appliedToDebt,
          creditExcess,
          newDebt: ledgerRes.newDebt,
          paymentMethod,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت پرداخت بدهی ${amount} تومان برای «${cust.firstName} ${cust.lastName}»`,
      });

      return {
        payment: payRow,
        newDebt: ledgerRes.newDebt,
        newCredit: ledgerRes.newCredit,
        status: ledgerRes.newDebt === 0 ? "تسویه‌شده" : "بدهکار",
      };
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message:
        result.newDebt === 0
          ? "بدهی مشتری به صورت کامل تسویه شد"
          : "پرداخت بخشی از بدهی با موفقیت ثبت شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت پرداخت بدهی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
