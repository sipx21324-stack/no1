import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  cashAccounts,
  cashTransactions,
  customers,
  expenses,
  gameSessions,
  gameTypes,
  inventoryMovements,
  invoices,
  manualIncomes,
  payments,
  products,
  shifts,
  users,
} from "@/db/schema";
import { and, desc, eq, gte } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { parseTomanInt } from "@/lib/jalali";

export const dynamic = "force-dynamic";

async function computeShiftLiveTotals(shift: typeof shifts.$inferSelect) {
  const since = shift.openedAt;
  const end = shift.closedAt ?? new Date();

  const [
    pays,
    exps,
    cashTxs,
    games,
    invs,
    incomes,
    custs,
    invMovs,
  ] = await Promise.all([
    db
      .select({
        pay: payments,
        custFirst: customers.firstName,
        custLast: customers.lastName,
        staffName: users.username,
      })
      .from(payments)
      .leftJoin(customers, eq(payments.customerId, customers.id))
      .leftJoin(users, eq(payments.createdBy, users.id))
      .where(gte(payments.paidAt, since)),
    db
      .select({
        exp: expenses,
        cashName: cashAccounts.nameFa,
        staffName: users.username,
      })
      .from(expenses)
      .leftJoin(cashAccounts, eq(expenses.cashAccountId, cashAccounts.id))
      .leftJoin(users, eq(expenses.createdBy, users.id))
      .where(and(eq(expenses.status, "active"), gte(expenses.expenseDate, since))),
    db
      .select()
      .from(cashTransactions)
      .where(
        and(
          eq(cashTransactions.cashAccountId, shift.cashAccountId),
          gte(cashTransactions.txDate, since)
        )
      ),
    db
      .select({
        gs: gameSessions,
        gameName: gameTypes.nameFa,
        custFirst: customers.firstName,
        custLast: customers.lastName,
        staffName: users.username,
      })
      .from(gameSessions)
      .leftJoin(gameTypes, eq(gameSessions.gameTypeId, gameTypes.id))
      .leftJoin(customers, eq(gameSessions.customerId, customers.id))
      .leftJoin(users, eq(gameSessions.createdBy, users.id))
      .where(gte(gameSessions.sessionDate, since)),
    db
      .select({
        inv: invoices,
        custFirst: customers.firstName,
        custLast: customers.lastName,
        staffName: users.username,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(users, eq(invoices.sellerId, users.id))
      .where(gte(invoices.invoiceDate, since)),
    db
      .select()
      .from(manualIncomes)
      .where(and(eq(manualIncomes.status, "active"), gte(manualIncomes.incomeDate, since))),
    db.select().from(customers).where(gte(customers.createdAt, since)),
    db
      .select({
        mov: inventoryMovements,
        prodName: products.nameFa,
        staffName: users.username,
      })
      .from(inventoryMovements)
      .leftJoin(products, eq(inventoryMovements.productId, products.id))
      .leftJoin(users, eq(inventoryMovements.createdBy, users.id))
      .where(gte(inventoryMovements.movementDate, since)),
  ]);

  const validPays = pays.filter((p) => p.pay.paidAt <= end);
  const validExps = exps.filter((e) => e.exp.expenseDate <= end);
  const validCashTxs = cashTxs.filter((c) => c.txDate <= end);
  const validGames = games.filter((g) => g.gs.sessionDate <= end && g.gs.status !== "cancelled");
  const validInvs = invs.filter((i) => i.inv.invoiceDate <= end && i.inv.status !== "cancelled");
  const validIncomes = incomes.filter((m) => m.incomeDate <= end);
  const validCusts = custs.filter((c) => c.createdAt <= end);
  const validMovs = invMovs.filter(
    (m) => m.mov.movementDate <= end && m.mov.referenceType === "transfer" && m.mov.quantity > 0
  );

  let cashInTotal = 0;
  let posInTotal = 0;
  let cardInTotal = 0;
  let refundsOutCash = 0;
  let refundsTotal = 0;
  let debtSettlementsTotal = 0;

  let cashFromGames = 0;
  let cashFromStore = 0;
  let cashFromDebts = 0;
  let cashFromManualIncome = 0;

  for (const row of validPays) {
    const p = row.pay;
    if (p.isRefund) {
      refundsTotal += p.amount;
      if (p.paymentMethod === "cash") refundsOutCash += p.amount;
      continue;
    }
    if (p.targetType === "debt_settlement") {
      debtSettlementsTotal += p.amount;
    }
    if (p.paymentMethod === "cash") {
      cashInTotal += p.amount;
      if (p.targetType === "game_session") cashFromGames += p.amount;
      else if (p.targetType === "invoice") cashFromStore += p.amount;
      else if (p.targetType === "debt_settlement") cashFromDebts += p.amount;
    } else if (p.paymentMethod === "pos") {
      posInTotal += p.amount;
    } else if (p.paymentMethod === "card_to_card") {
      cardInTotal += p.amount;
    }
  }

  for (const inc of validIncomes) {
    if (inc.cashAccountId === shift.cashAccountId || inc.paymentMethod === "cash") {
      cashInTotal += inc.amount;
      cashFromManualIncome += inc.amount;
    } else if (inc.paymentMethod === "pos") {
      posInTotal += inc.amount;
    } else if (inc.paymentMethod === "card_to_card") {
      cardInTotal += inc.amount;
    }
  }

  const cashExpenses = validExps
    .filter((e) => e.exp.cashAccountId === shift.cashAccountId)
    .reduce((s, e) => s + e.exp.amount, 0);
  const allExpensesTotal = validExps.reduce((s, e) => s + e.exp.amount, 0);

  let supplierCashOut = 0;
  let transfersNet = 0;
  for (const ct of validCashTxs) {
    if (ct.txType === "supplier_payment") {
      supplierCashOut += ct.amount;
    } else if (ct.txType === "transfer_in") {
      transfersNet += ct.amount;
    } else if (ct.txType === "transfer_out") {
      transfersNet -= ct.amount;
    }
  }

  const paymentsOutTotal = refundsOutCash + supplierCashOut;

  const gameSalesTotal = validGames.reduce((s, g) => s + g.gs.finalAmount, 0);
  const storeSalesTotal = validInvs.reduce((s, i) => s + i.inv.finalAmount, 0);
  const discountsTotal =
    validGames.reduce((s, g) => s + g.gs.discountAmount, 0) +
    validInvs.reduce((s, i) => s + i.inv.discountAmount, 0);
  const debtsCreatedTotal =
    validGames.reduce((s, g) => s + g.gs.remainingAmount, 0) +
    validInvs.reduce((s, i) => s + i.inv.remainingDebt, 0);

  const expectedClosingBalance =
    shift.openingBalance +
    cashInTotal -
    paymentsOutTotal -
    cashExpenses +
    transfersNet;

  const summarySnapshot = {
    counts: {
      gameSessions: validGames.length,
      invoices: validInvs.length,
      payments: validPays.filter((p) => !p.pay.isRefund).length,
      refunds: validPays.filter((p) => p.pay.isRefund).length,
      expenses: validExps.length,
      newCustomers: validCusts.length,
      transfers: validMovs.length,
    },
    cashBreakdown: {
      fromGames: cashFromGames,
      fromStore: cashFromStore,
      fromDebts: cashFromDebts,
      fromManualIncome: cashFromManualIncome,
      cashExpenses,
      supplierCashOut,
      refundsOutCash,
      transfersNet,
    },
    totals: {
      allExpensesTotal,
      manualIncomeTotal: validIncomes.reduce((s, m) => s + m.amount, 0),
      totalSales: gameSalesTotal + storeSalesTotal,
      totalCollected: cashInTotal + posInTotal + cardInTotal,
    },
    recentItems: {
      games: validGames.slice(0, 30).map((g) => ({
        number: g.gs.sessionNumber,
        gameName: g.gameName ?? g.gs.gameCode,
        customer: `${g.custFirst ?? ""} ${g.custLast ?? ""}`.trim(),
        finalAmount: g.gs.finalAmount,
        paidAmount: g.gs.paidAmount,
        remainingAmount: g.gs.remainingAmount,
        staff: g.staffName,
      })),
      invoices: validInvs.slice(0, 30).map((i) => ({
        number: i.inv.invoiceNumber,
        customer: `${i.custFirst ?? ""} ${i.custLast ?? ""}`.trim(),
        finalAmount: i.inv.finalAmount,
        paidAmount: i.inv.paidAmount,
        remainingDebt: i.inv.remainingDebt,
        staff: i.staffName,
      })),
      expenses: validExps.slice(0, 30).map((e) => ({
        number: e.exp.expenseNumber,
        title: e.exp.title,
        amount: e.exp.amount,
        account: e.cashName,
        staff: e.staffName,
      })),
      payments: validPays.slice(0, 40).map((p) => ({
        number: p.pay.paymentNumber,
        customer: `${p.custFirst ?? ""} ${p.custLast ?? ""}`.trim(),
        method: p.pay.paymentMethod,
        targetType: p.pay.targetType,
        amount: p.pay.amount,
        isRefund: p.pay.isRefund,
        staff: p.staffName,
      })),
      transfers: validMovs.slice(0, 20).map((m) => ({
        number: m.mov.movementNumber,
        product: m.prodName,
        quantity: m.mov.quantity,
        staff: m.staffName,
      })),
    },
  };

  return {
    cashInTotal,
    posInTotal,
    cardInTotal,
    gameSalesTotal,
    storeSalesTotal,
    discountsTotal,
    debtsCreatedTotal,
    debtSettlementsTotal,
    refundsTotal,
    paymentsOutTotal,
    expensesOutTotal: cashExpenses,
    transfersNet,
    expectedClosingBalance,
    summarySnapshot,
  };
}

export async function GET() {
  try {
    const auth = await requirePermission("shifts", "view");
    if ("error" in auth) return auth.error;

    const [allShifts, allUsers, mainCashRows] = await Promise.all([
      db
        .select({
          shift: shifts,
          cashAccountName: cashAccounts.nameFa,
          openedByName: users.username,
        })
        .from(shifts)
        .innerJoin(cashAccounts, eq(shifts.cashAccountId, cashAccounts.id))
        .innerJoin(users, eq(shifts.openedBy, users.id))
        .orderBy(desc(shifts.openedAt)),
      db
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          status: users.status,
        })
        .from(users)
        .where(eq(users.status, "active")),
      db
        .select()
        .from(cashAccounts)
        .where(eq(cashAccounts.code, "cash_register"))
        .limit(1),
    ]);

    const userMap = new Map<number, string>();
    for (const u of allUsers) {
      userMap.set(u.id, u.fullName ? `${u.fullName} (${u.username})` : u.username);
    }

    const openShiftRow = allShifts.find((s) => s.shift.status === "open");
    let openShiftSummary = null;
    if (openShiftRow) {
      const totals = await computeShiftLiveTotals(openShiftRow.shift);
      openShiftSummary = {
        ...openShiftRow.shift,
        cashAccountName: openShiftRow.cashAccountName,
        openedByName: openShiftRow.openedByName,
        ...totals,
      };
    }

    return NextResponse.json({
      openShift: openShiftSummary,
      defaultCashAccount: mainCashRows[0] ?? null,
      staffUsers: allUsers,
      shifts: allShifts.map((s) => ({
        ...s.shift,
        cashAccountName: s.cashAccountName,
        openedByName: s.openedByName,
        closedByName: s.shift.closedBy ? userMap.get(s.shift.closedBy) ?? "—" : null,
      })),
    });
  } catch (error) {
    console.error("GET /api/shifts error:", error);
    return NextResponse.json({ error: "خطا در دریافت اطلاعات شیفت و صندوق" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("shifts", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const action = String(body.action ?? "close"); // open | close | handover
    const meta = await getRequestMeta(req);

    if (action === "open") {
      const existingOpen = await db
        .select()
        .from(shifts)
        .where(eq(shifts.status, "open"))
        .limit(1);
      if (existingOpen.length > 0) {
        return NextResponse.json(
          { error: "یک شیفت باز در سیستم وجود دارد. ابتدا شیفت فعلی را ببندید." },
          { status: 409 }
        );
      }

      const [cashAcct] = await db
        .select()
        .from(cashAccounts)
        .where(eq(cashAccounts.code, "cash_register"))
        .limit(1);
      if (!cashAcct) {
        return NextResponse.json({ error: "صندوق نقدی یافت نشد" }, { status: 404 });
      }

      const openingBalance =
        body.openingBalance !== undefined
          ? parseTomanInt(body.openingBalance, { fieldName: "موجودی اولیه صندوق" })
          : cashAcct.currentBalance;

      const created = await db.transaction(async (tx) => {
        const [sh] = await tx
          .insert(shifts)
          .values({
            shiftNumber: makeDocNumber("SHF"),
            cashAccountId: cashAcct.id,
            openedBy: auth.user.id,
            openingBalance,
            expectedClosingBalance: openingBalance,
            status: "open",
            notes: body.notes ? String(body.notes).trim() : null,
          })
          .returning();

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: "open_shift",
          module: "shifts",
          entityType: "shift",
          entityId: sh.id,
          afterData: sh,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `باز کردن شیفت صندوق ${sh.shiftNumber} با موجودی اولیه ${openingBalance} تومان`,
        });

        return sh;
      });

      return NextResponse.json({
        ok: true,
        shift: created,
        message: "شیفت جدید صندوق با موفقیت باز شد",
      });
    }

    // Close shift or Shift Handover (تغییر شیفت)
    const actualClosingBalance = parseTomanInt(body.actualClosingBalance, {
      fieldName: "موجودی واقعی شمارش‌شده صندوق",
    });
    const discrepancyReason = body.discrepancyReason
      ? String(body.discrepancyReason).trim()
      : "";
    const notes = body.notes ? String(body.notes).trim() : null;
    const handedOverToUserId = body.handedOverToUserId
      ? Number(body.handedOverToUserId)
      : null;
    const openNextShift = Boolean(body.openNextShift || action === "handover");

    const result = await db.transaction(async (tx) => {
      let [openSh] = await tx
        .select()
        .from(shifts)
        .where(eq(shifts.status, "open"))
        .limit(1);

      if (!openSh) {
        const [cashAcct] = await tx
          .select()
          .from(cashAccounts)
          .where(eq(cashAccounts.code, "cash_register"))
          .limit(1);
        if (!cashAcct) throw new Error("صندوق نقدی یافت نشد");
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        const [created] = await tx
          .insert(shifts)
          .values({
            shiftNumber: makeDocNumber("SHF"),
            cashAccountId: cashAcct.id,
            openedBy: auth.user.id,
            openedAt: startOfDay,
            openingBalance: 0,
            status: "open",
          })
          .returning();
        openSh = created;
      }

      const totals = await computeShiftLiveTotals(openSh);
      const discrepancy = actualClosingBalance - totals.expectedClosingBalance;

      if (discrepancy !== 0 && !discrepancyReason) {
        throw new Error(
          `اختلاف صندوق (${discrepancy.toLocaleString("en-US")} تومان) وجود دارد؛ ثبت توضیحات کسری/مازاد الزامی است.`
        );
      }

      let handedOverToName: string | null = null;
      if (handedOverToUserId) {
        const [nextUser] = await tx
          .select({ username: users.username, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, handedOverToUserId))
          .limit(1);
        if (nextUser) {
          handedOverToName = nextUser.fullName
            ? `${nextUser.fullName} (${nextUser.username})`
            : nextUser.username;
        }
      }

      const closedAt = new Date();
      const [updated] = await tx
        .update(shifts)
        .set({
          closedBy: auth.user.id,
          closedAt,
          handedOverToUserId,
          handedOverToName,
          cashInTotal: totals.cashInTotal,
          posInTotal: totals.posInTotal,
          cardInTotal: totals.cardInTotal,
          gameSalesTotal: totals.gameSalesTotal,
          storeSalesTotal: totals.storeSalesTotal,
          discountsTotal: totals.discountsTotal,
          debtsCreatedTotal: totals.debtsCreatedTotal,
          debtSettlementsTotal: totals.debtSettlementsTotal,
          refundsTotal: totals.refundsTotal,
          paymentsOutTotal: totals.paymentsOutTotal,
          expensesOutTotal: totals.expensesOutTotal,
          transfersNet: totals.transfersNet,
          expectedClosingBalance: totals.expectedClosingBalance,
          actualClosingBalance,
          discrepancy,
          discrepancyReason: discrepancy !== 0 ? discrepancyReason : null,
          summarySnapshot: totals.summarySnapshot,
          status: "closed",
          notes: notes ?? openSh.notes,
        })
        .where(eq(shifts.id, openSh.id))
        .returning();

      let nextShift = null;
      if (openNextShift) {
        const [ns] = await tx
          .insert(shifts)
          .values({
            shiftNumber: makeDocNumber("SHF"),
            cashAccountId: openSh.cashAccountId,
            openedBy: handedOverToUserId ?? auth.user.id,
            openedAt: new Date(closedAt.getTime() + 1000),
            openingBalance: actualClosingBalance,
            expectedClosingBalance: actualClosingBalance,
            status: "open",
            notes: `تحویل‌گرفته‌شده از شیفت ${updated.shiftNumber}`,
          })
          .returning();
        nextShift = ns;
      }

      const handoverText = handedOverToName ? ` | تحویل به: ${handedOverToName}` : "";

      if (discrepancy !== 0) {
        const kindLabel = discrepancy < 0 ? "کسری صندوق" : "مازاد صندوق";
        await createNotification(tx, {
          type: "shift_discrepancy",
          title: `مغایرت (${kindLabel}) در بستن/تغییر شیفت`,
          message: `شیفت ${updated.shiftNumber} توسط ${auth.user.username} بسته شد. جمع نقدی: ${totals.cashInTotal.toLocaleString("en-US")} | اختلاف (${kindLabel}): ${discrepancy.toLocaleString("en-US")} تومان${handoverText}. توضیح: ${discrepancyReason}`,
          severity: "critical",
          entityType: "shift",
          entityId: updated.id,
        });
      } else {
        await createNotification(tx, {
          type: "shift_discrepancy",
          title: "گزارش پایان/تغییر شیفت بدون مغایرت",
          message: `شیفت ${updated.shiftNumber} توسط ${auth.user.username} با تراز کامل (${actualClosingBalance.toLocaleString("en-US")} تومان) و جمع دریافتی نقدی ${totals.cashInTotal.toLocaleString("en-US")} تومان ثبت شد${handoverText}.`,
          severity: "info",
          entityType: "shift",
          entityId: updated.id,
        });
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: openNextShift ? "handover_shift" : "close_shift",
        module: "shifts",
        entityType: "shift",
        entityId: updated.id,
        afterData: {
          shiftNumber: updated.shiftNumber,
          cashInTotal: updated.cashInTotal,
          posInTotal: updated.posInTotal,
          cardInTotal: updated.cardInTotal,
          gameSalesTotal: updated.gameSalesTotal,
          storeSalesTotal: updated.storeSalesTotal,
          expectedClosingBalance: updated.expectedClosingBalance,
          actualClosingBalance: updated.actualClosingBalance,
          discrepancy: updated.discrepancy,
          handedOverToName,
          nextShiftNumber: nextShift?.shiftNumber ?? null,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `${openNextShift ? "تغییر شیفت و تحویل صندوق" : "بستن صندوق شیفت"} ${updated.shiftNumber} (جمع نقدی: ${totals.cashInTotal}، اختلاف: ${discrepancy} تومان)${handoverText}`,
      });

      return { closedShift: updated, nextShift };
    });

    return NextResponse.json({
      ok: true,
      shift: result.closedShift,
      nextShift: result.nextShift,
      message: result.nextShift
        ? "تغییر شیفت انجام شد؛ تمام جزئیات مالی و کسری/تراز ثبت و شیفت بعدی با موفقیت باز شد"
        : "گزارش جامع پایان شیفت با تمام جزئیات ثبت و برای مدیر اصلی ارسال شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در عملیات شیفت";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
