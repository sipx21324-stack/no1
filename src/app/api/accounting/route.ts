import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  accountingAccounts,
  accountingJournals,
  accountingJournalEntries,
  cashAccounts,
  cashTransactions,
  customers,
  customerBalances,
  expenses,
  gameSessions,
  gameTypes,
  invoices,
  manualIncomes,
  stockBalances,
  stockBatches,
  suppliers,
  users,
} from "@/db/schema";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
  reverseJournalsForReference,
} from "@/lib/accounting";
import {
  getThisMonthJalaliRange,
  getThisWeekJalaliRange,
  getThisYearJalaliRange,
  getTodayJalaliRange,
  parseFlexibleDate,
  parseTomanInt,
} from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("accounting", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const period = url.searchParams.get("period") ?? "monthly"; // daily | weekly | monthly | yearly | all | custom
    const customStart = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const customEnd = parseFlexibleDate(url.searchParams.get("endDate"), true);

    let startDate: Date | null = null;
    let endDate: Date | null = null;

    if (period === "daily") {
      const r = getTodayJalaliRange();
      startDate = r.start;
      endDate = r.end;
    } else if (period === "weekly") {
      const r = getThisWeekJalaliRange();
      startDate = r.start;
      endDate = r.end;
    } else if (period === "monthly") {
      const r = getThisMonthJalaliRange();
      startDate = r.start;
      endDate = r.end;
    } else if (period === "yearly") {
      const r = getThisYearJalaliRange();
      startDate = r.start;
      endDate = r.end;
    } else if (period === "custom") {
      startDate = customStart;
      endDate = customEnd;
    }

    const inRange = (d: Date) => {
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    const cashAccts = await db
      .select()
      .from(cashAccounts)
      .orderBy(cashAccounts.sortOrder);

    const allCashTx = await db
      .select({
        tx: cashTransactions,
        accountName: cashAccounts.nameFa,
        staffName: users.username,
      })
      .from(cashTransactions)
      .innerJoin(cashAccounts, eq(cashTransactions.cashAccountId, cashAccounts.id))
      .innerJoin(users, eq(cashTransactions.createdBy, users.id))
      .orderBy(desc(cashTransactions.txDate), desc(cashTransactions.id));

    const filteredCashTx = allCashTx
      .filter((r) => inRange(r.tx.txDate))
      .map((r) => ({
        ...r.tx,
        accountName: r.accountName,
        staffName: r.staffName,
      }));

    // Revenue segmentation across all 7 games + store + manual income
    const gTypes = await db.select().from(gameTypes).orderBy(gameTypes.sortOrder);
    const allGameSessions = await db
      .select()
      .from(gameSessions)
      .where(ne(gameSessions.status, "cancelled"));

    const gameRevMap = new Map<string, number>();
    for (const gt of gTypes) gameRevMap.set(gt.code, 0);
    let totalGameRevenue = 0;
    let totalGameDiscounts = 0;

    for (const gs of allGameSessions) {
      if (!inRange(gs.sessionDate)) continue;
      totalGameRevenue += gs.finalAmount;
      totalGameDiscounts += gs.discountAmount;
      gameRevMap.set(gs.gameCode, (gameRevMap.get(gs.gameCode) ?? 0) + gs.finalAmount);
    }

    const allInvoices = await db
      .select()
      .from(invoices)
      .where(ne(invoices.status, "cancelled"));

    let totalStoreRevenue = 0;
    let totalStoreDiscounts = 0;
    let totalCogs = 0;

    for (const inv of allInvoices) {
      if (!inRange(inv.invoiceDate)) continue;
      totalStoreRevenue += inv.finalAmount;
      totalStoreDiscounts += inv.discountAmount;
      totalCogs += inv.totalCogs;
    }

    const allManualIncomes = await db
      .select({
        income: manualIncomes,
        staffName: users.username,
      })
      .from(manualIncomes)
      .innerJoin(users, eq(manualIncomes.createdBy, users.id))
      .where(and(eq(manualIncomes.status, "active"), isNull(manualIncomes.deletedAt)))
      .orderBy(desc(manualIncomes.incomeDate));

    const filteredManualIncomes = allManualIncomes.filter((m) => inRange(m.income.incomeDate));
    const totalOtherIncome = filteredManualIncomes.reduce(
      (s, m) => s + m.income.amount,
      0
    );

    const allExpenses = await db
      .select()
      .from(expenses)
      .where(eq(expenses.status, "active"));
    const filteredExpenses = allExpenses.filter((e) => inRange(e.expenseDate));
    const totalOperatingExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);

    const totalRevenue = totalGameRevenue + totalStoreRevenue + totalOtherIncome;
    const grossProfit = totalRevenue - totalCogs;
    const netProfit = grossProfit - totalOperatingExpenses;

    // Journals & Entries (for Journal Book, General Ledger, Trial Balance)
    const accountsList = await db
      .select()
      .from(accountingAccounts)
      .orderBy(accountingAccounts.code);

    const journalsRaw = await db
      .select({
        journal: accountingJournals,
        staffName: users.username,
      })
      .from(accountingJournals)
      .innerJoin(users, eq(accountingJournals.createdBy, users.id))
      .orderBy(desc(accountingJournals.journalDate), desc(accountingJournals.id));

    const entriesRaw = await db
      .select({
        entry: accountingJournalEntries,
        accountCode: accountingAccounts.code,
        accountName: accountingAccounts.nameFa,
        accountType: accountingAccounts.accountType,
        normalBalance: accountingAccounts.normalBalance,
      })
      .from(accountingJournalEntries)
      .innerJoin(
        accountingAccounts,
        eq(accountingJournalEntries.accountId, accountingAccounts.id)
      );

    const filteredJournals = journalsRaw
      .filter((j) => inRange(j.journal.journalDate))
      .map((j) => ({
        ...j.journal,
        staffName: j.staffName,
        entries: entriesRaw
          .filter((e) => e.entry.journalId === j.journal.id)
          .map((e) => ({
            ...e.entry,
            accountCode: e.accountCode,
            accountName: e.accountName,
          })),
      }));

    // Trial Balance (across selected period or all)
    const trialMap = new Map<
      number,
      {
        accountId: number;
        code: string;
        nameFa: string;
        accountType: string;
        normalBalance: string;
        totalDebit: number;
        totalCredit: number;
        balance: number;
      }
    >();
    for (const a of accountsList) {
      trialMap.set(a.id, {
        accountId: a.id,
        code: a.code,
        nameFa: a.nameFa,
        accountType: a.accountType,
        normalBalance: a.normalBalance,
        totalDebit: 0,
        totalCredit: 0,
        balance: 0,
      });
    }

    const validJournalIds = new Set(filteredJournals.map((j) => j.id));
    for (const e of entriesRaw) {
      if (!validJournalIds.has(e.entry.journalId)) continue;
      const row = trialMap.get(e.entry.accountId);
      if (!row) continue;
      row.totalDebit += e.entry.debit;
      row.totalCredit += e.entry.credit;
      row.balance =
        row.normalBalance === "debit"
          ? row.totalDebit - row.totalCredit
          : row.totalCredit - row.totalDebit;
    }

    // Real-time Balance Sheet (Point in time from actual balances)
    const totalCashBalance = cashAccts.reduce((s, c) => s + c.currentBalance, 0);
    const custBals = await db
      .select({
        customerId: customerBalances.customerId,
        currentDebt: customerBalances.currentDebt,
        creditBalance: customerBalances.creditBalance,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
      })
      .from(customerBalances)
      .innerJoin(customers, eq(customerBalances.customerId, customers.id));

    const totalReceivables = custBals.reduce((s, b) => s + b.currentDebt, 0);
    const totalCustomerCredits = custBals.reduce((s, b) => s + b.creditBalance, 0);

    const batches = await db.select().from(stockBatches);
    const totalInventoryValue = batches.reduce(
      (s, b) => s + (b.remainingQty > 0 ? b.remainingQty * b.unitCost : 0),
      0
    );
    await db.select().from(stockBalances); // ensure table ref

    const sups = await db.select().from(suppliers);
    const totalSupplierPayables = sups.reduce(
      (s, sp) => s + Math.max(0, sp.totalPurchased - sp.totalPaid),
      0
    );

    const totalAssets = totalCashBalance + totalReceivables + totalInventoryValue;
    const totalLiabilities = totalSupplierPayables + totalCustomerCredits;
    const equity = totalAssets - totalLiabilities;

    // Cash Flow summary
    let cashInflowOperating = 0;
    let cashOutflowOperating = 0;
    let internalTransfers = 0;
    for (const ct of filteredCashTx) {
      if (ct.txType === "transfer_in" || ct.txType === "transfer_out") {
        internalTransfers += ct.amount;
      } else if (ct.direction === "in") {
        cashInflowOperating += ct.amount;
      } else {
        cashOutflowOperating += ct.amount;
      }
    }

    return NextResponse.json({
      cashAccounts: cashAccts,
      cashTransactions: filteredCashTx.slice(0, 200),
      manualIncomes: filteredManualIncomes.map((m) => ({
        ...m.income,
        staffName: m.staffName,
      })),
      revenueBreakdown: {
        games: gTypes.map((gt) => ({
          code: gt.code,
          nameFa: gt.nameFa,
          amount: gameRevMap.get(gt.code) ?? 0,
        })),
        totalGameRevenue,
        totalStoreRevenue,
        totalOtherIncome,
      },
      profitAndLoss: {
        gameRevenue: totalGameRevenue,
        productSalesRevenue: totalStoreRevenue,
        otherIncome: totalOtherIncome,
        totalRevenue,
        totalDiscounts: totalGameDiscounts + totalStoreDiscounts,
        cogs: totalCogs,
        grossProfit,
        operatingExpenses: totalOperatingExpenses,
        netProfit,
      },
      journals: filteredJournals.slice(0, 150),
      trialBalance: Array.from(trialMap.values()),
      balanceSheet: {
        assets: {
          cashAndBank: totalCashBalance,
          accountsReceivable: totalReceivables,
          inventory: totalInventoryValue,
          totalAssets,
        },
        liabilities: {
          supplierPayables: totalSupplierPayables,
          customerCredits: totalCustomerCredits,
          totalLiabilities,
        },
        equity,
      },
      cashFlow: {
        operatingInflow: cashInflowOperating,
        operatingOutflow: cashOutflowOperating,
        netOperatingCashFlow: cashInflowOperating - cashOutflowOperating,
        internalTransfersTotal: Math.round(internalTransfers / 2),
      },
      debtors: custBals.filter((c) => c.currentDebt > 0),
      creditors: {
        suppliers: sups
          .map((s) => ({
            id: s.id,
            name: s.name,
            phone: s.phone,
            payable: Math.max(0, s.totalPurchased - s.totalPaid),
          }))
          .filter((s) => s.payable > 0),
        customers: custBals.filter((c) => c.creditBalance > 0),
      },
    });
  } catch (error) {
    console.error("GET /api/accounting error:", error);
    return NextResponse.json({ error: "خطا در دریافت اطلاعات حسابداری" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("accounting", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const action = String(body.action ?? "");
    const meta = await getRequestMeta(req);

    if (action === "transfer_funds") {
      const fromAccountId = Number(body.fromAccountId);
      const toAccountId = Number(body.toAccountId);
      const amount = parseTomanInt(body.amount, {
        allowZero: false,
        fieldName: "مبلغ انتقال وجه",
      });
      const notes = body.notes ? String(body.notes).trim() : "انتقال وجه بین صندوق‌ها";
      const txDate = parseFlexibleDate(body.txDate, false) ?? new Date();

      if (fromAccountId === toAccountId) {
        return NextResponse.json(
          { error: "صندوق مبدا و مقصد نمی‌توانند یکسان باشند" },
          { status: 400 }
        );
      }

      await db.transaction(async (tx) => {
        const [fromAcct] = await tx
          .select()
          .from(cashAccounts)
          .where(eq(cashAccounts.id, fromAccountId))
          .limit(1);
        const [toAcct] = await tx
          .select()
          .from(cashAccounts)
          .where(eq(cashAccounts.id, toAccountId))
          .limit(1);

        if (!fromAcct || !toAcct) {
          throw new Error("صندوق مبدا یا مقصد یافت نشد");
        }
        if (fromAcct.currentBalance < amount) {
          throw new Error(
            `موجودی ${fromAcct.nameFa} کافی نیست (موجودی فعلی: ${fromAcct.currentBalance.toLocaleString("en-US")})`
          );
        }

        // Neither income nor expense! Pure inter-account transfer.
        await recordCashMovement(tx, {
          cashAccountId: fromAccountId,
          direction: "out",
          txType: "transfer_out",
          amount,
          referenceType: "cash_transfer",
          description: `انتقال وجه به ${toAcct.nameFa}: ${notes}`,
          txDate,
          createdBy: auth.user.id,
        });

        await recordCashMovement(tx, {
          cashAccountId: toAccountId,
          direction: "in",
          txType: "transfer_in",
          amount,
          referenceType: "cash_transfer",
          description: `دریافت انتقال وجه از ${fromAcct.nameFa}: ${notes}`,
          txDate,
          createdBy: auth.user.id,
        });

        await createBalancedJournal(tx, {
          journalDate: txDate,
          description: `انتقال وجه بین صندوق‌ها از ${fromAcct.nameFa} به ${toAcct.nameFa}`,
          referenceType: "cash_transfer",
          createdBy: auth.user.id,
          lines: [
            { accountCode: "1010", debit: amount, memo: `واریز به ${toAcct.nameFa}` },
            { accountCode: "1010", credit: amount, memo: `برداشت از ${fromAcct.nameFa}` },
          ],
        });

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: "transfer_funds",
          module: "accounting",
          entityType: "cash_account",
          entityId: fromAccountId,
          afterData: { fromAccountId, toAccountId, amount, notes },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `انتقال وجه ${amount} تومان از ${fromAcct.nameFa} به ${toAcct.nameFa}`,
        });
      });

      return NextResponse.json({
        ok: true,
        message: "انتقال وجه با موفقیت انجام شد (بدون تأثیر بر درآمد و هزینه)",
      });
    }

    if (action === "manual_income") {
      const title = String(body.title ?? "").trim();
      const category = String(body.category ?? "other").trim();
      const amount = parseTomanInt(body.amount, {
        allowZero: false,
        fieldName: "مبلغ درآمد",
      });
      const paymentMethod = String(body.paymentMethod ?? "cash");
      const cashAccountId = body.cashAccountId ? Number(body.cashAccountId) : null;
      const incomeDate = parseFlexibleDate(body.incomeDate, false) ?? new Date();
      const description = body.description ? String(body.description).trim() : null;

      if (!title) {
        return NextResponse.json({ error: "عنوان درآمد الزامی است" }, { status: 400 });
      }

      const incomeRow = await db.transaction(async (tx) => {
        const cashAcct = await getCashAccountByMethodOrId(
          tx,
          paymentMethod,
          cashAccountId
        );

        const [inc] = await tx
          .insert(manualIncomes)
          .values({
            incomeNumber: makeDocNumber("INC"),
            title,
            category,
            amount,
            incomeDate,
            paymentMethod,
            cashAccountId: cashAcct.id,
            description,
            createdBy: auth.user.id,
          })
          .returning();

        await recordCashMovement(tx, {
          cashAccountId: cashAcct.id,
          direction: "in",
          txType: "manual_income",
          amount,
          referenceType: "manual_income",
          referenceId: inc.id,
          description: `ثبت سایر درآمدها: ${title}`,
          txDate: incomeDate,
          createdBy: auth.user.id,
        });

        await createBalancedJournal(tx, {
          journalDate: incomeDate,
          description: `سایر درآمدها (${inc.incomeNumber}): ${title}`,
          referenceType: "manual_income",
          referenceId: inc.id,
          createdBy: auth.user.id,
          lines: [
            { accountCode: "1010", debit: amount, memo: `واریز به ${cashAcct.nameFa}` },
            { accountCode: "4030", credit: amount, memo: title },
          ],
        });

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: "create_manual_income",
          module: "accounting",
          entityType: "manual_income",
          entityId: inc.id,
          afterData: inc,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `ثبت درآمد متفرقه «${title}» به مبلغ ${amount} تومان`,
        });

        return inc;
      });

      return NextResponse.json({
        ok: true,
        income: incomeRow,
        message: "درآمد متفرقه با موفقیت ثبت شد",
      });
    }

    if (action === "delete_manual_income") {
      const incomeId = Number(body.incomeId);
      const reason = String(body.reason ?? "حذف درآمد متفرقه").trim() || "حذف درآمد متفرقه";

      await db.transaction(async (tx) => {
        const [inc] = await tx
          .select()
          .from(manualIncomes)
          .where(eq(manualIncomes.id, incomeId))
          .limit(1);
        if (!inc) throw new Error("درآمد مورد نظر یافت نشد");
        if (inc.deletedAt || inc.status === "reversed") {
          throw new Error("این درآمد قبلاً حذف و بایگانی شده است");
        }

        await tx
          .update(manualIncomes)
          .set({
            status: "reversed",
            deletedAt: new Date(),
            deletedBy: auth.user.id,
            deleteReason: reason,
          })
          .where(eq(manualIncomes.id, incomeId));

        await recordCashMovement(tx, {
          cashAccountId: inc.cashAccountId,
          direction: "out",
          txType: "reversal",
          amount: inc.amount,
          referenceType: "manual_income",
          referenceId: inc.id,
          description: `برگشت درآمد متفرقه ${inc.incomeNumber}: ${reason}`,
          createdBy: auth.user.id,
        });

        await reverseJournalsForReference(tx, {
          referenceType: "manual_income",
          referenceId: inc.id,
          reason,
          createdBy: auth.user.id,
        });

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: "delete_manual_income",
          module: "accounting",
          entityType: "manual_income",
          entityId: inc.id,
          beforeData: inc,
          afterData: { status: "reversed", deletedAt: new Date(), deleteReason: reason },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `حذف درآمد متفرقه ${inc.incomeNumber}: ${reason}`,
        });
      });

      return NextResponse.json({
        ok: true,
        message: "درآمد حذف، سند اصلاحی صادر و به بایگانی حذف‌شده‌ها منتقل شد",
      });
    }

    return NextResponse.json({ error: "عملیات نامعتبر" }, { status: 400 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت عملیات مالی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
