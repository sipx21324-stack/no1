import { db } from "@/db";
import {
  accountingAccounts,
  accountingJournals,
  accountingJournalEntries,
  cashAccounts,
  cashTransactions,
  customerBalances,
  customerTransactions,
} from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { makeDocNumber } from "./audit";

export type TxOrDb = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export const METHOD_TO_CASH_CODE: Record<string, string> = {
  cash: "cash_register",
  pos: "pos_terminal",
  card_to_card: "card_to_card",
  bank: "bank_main",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "نقدی",
  pos: "کارتخوان",
  card_to_card: "کارت به کارت",
  bank: "حساب بانکی",
  credit: "بدهی / نسیه",
  credit_use: "استفاده از اعتبار مشتری",
};

export async function getCashAccountByMethodOrId(
  tx: TxOrDb,
  paymentMethod: string,
  cashAccountId?: number | null
) {
  if (cashAccountId) {
    const [acct] = await tx
      .select()
      .from(cashAccounts)
      .where(eq(cashAccounts.id, cashAccountId))
      .limit(1);
    if (!acct) throw new Error("صندوق یا حساب انتخاب‌شده یافت نشد");
    return acct;
  }
  const code = METHOD_TO_CASH_CODE[paymentMethod] ?? "cash_register";
  const [acct] = await tx
    .select()
    .from(cashAccounts)
    .where(eq(cashAccounts.code, code))
    .limit(1);
  if (!acct) throw new Error(`حساب پیش‌فرض برای روش ${paymentMethod} یافت نشد`);
  return acct;
}

export async function recordCashMovement(
  tx: TxOrDb,
  params: {
    cashAccountId: number;
    direction: "in" | "out";
    txType: string;
    amount: number;
    referenceType: string;
    referenceId?: number | null;
    description: string;
    txDate?: Date;
    createdBy: number;
  }
) {
  if (params.amount <= 0) return null;

  const [acct] = await tx
    .select()
    .from(cashAccounts)
    .where(eq(cashAccounts.id, params.cashAccountId))
    .limit(1);
  if (!acct) throw new Error("صندوق مالی یافت نشد");

  const delta = params.direction === "in" ? params.amount : -params.amount;
  const [updated] = await tx
    .update(cashAccounts)
    .set({
      currentBalance: sql`${cashAccounts.currentBalance} + ${delta}`,
    })
    .where(eq(cashAccounts.id, params.cashAccountId))
    .returning();

  const [cashTx] = await tx
    .insert(cashTransactions)
    .values({
      transactionNumber: makeDocNumber("CSH"),
      cashAccountId: params.cashAccountId,
      direction: params.direction,
      txType: params.txType,
      amount: params.amount,
      balanceAfter: updated.currentBalance,
      referenceType: params.referenceType,
      referenceId: params.referenceId ?? null,
      description: params.description,
      txDate: params.txDate ?? new Date(),
      createdBy: params.createdBy,
    })
    .returning();

  return cashTx;
}

export interface JournalLineInput {
  accountCode: string; // 1010, 1020, 1030, 2010, 2020, 3010, 4010, 4020, 4030, 5010, 5020, 5030
  debit?: number;
  credit?: number;
  memo?: string;
}

export async function createBalancedJournal(
  tx: TxOrDb,
  params: {
    journalDate?: Date;
    description: string;
    referenceType: string;
    referenceId?: number | null;
    createdBy: number;
    isReversal?: boolean;
    reversedJournalId?: number | null;
    lines: JournalLineInput[];
  }
) {
  const activeLines = params.lines.filter(
    (l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0
  );
  if (activeLines.length === 0) return null;

  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of activeLines) {
    const d = l.debit ?? 0;
    const c = l.credit ?? 0;
    if (d < 0 || c < 0) throw new Error("مبلغ بدهکار یا بستانکار سند نمی‌تواند منفی باشد");
    totalDebit += d;
    totalCredit += c;
  }

  if (totalDebit !== totalCredit) {
    throw new Error(
      `سند حسابداری تراز نیست! جمع بدهکار (${totalDebit}) با جمع بستانکار (${totalCredit}) برابر نیست.`
    );
  }

  const allAccounts = await tx.select().from(accountingAccounts);
  const codeToId = new Map<string, number>();
  for (const a of allAccounts) codeToId.set(a.code, a.id);

  const [journal] = await tx
    .insert(accountingJournals)
    .values({
      journalNumber: makeDocNumber("JRN"),
      journalDate: params.journalDate ?? new Date(),
      description: params.description,
      referenceType: params.referenceType,
      referenceId: params.referenceId ?? null,
      isReversal: params.isReversal ?? false,
      reversedJournalId: params.reversedJournalId ?? null,
      status: "posted",
      createdBy: params.createdBy,
    })
    .returning();

  for (const l of activeLines) {
    const accountId = codeToId.get(l.accountCode);
    if (!accountId) {
      throw new Error(`کد حسابداری ${l.accountCode} یافت نشد`);
    }
    await tx.insert(accountingJournalEntries).values({
      journalId: journal.id,
      accountId,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      memo: l.memo ?? params.description,
    });
  }

  return journal;
}

export async function reverseJournalsForReference(
  tx: TxOrDb,
  params: {
    referenceType: string;
    referenceId: number;
    reason: string;
    createdBy: number;
  }
) {
  const originals = await tx
    .select()
    .from(accountingJournals)
    .where(eq(accountingJournals.referenceId, params.referenceId));

  const matching = originals.filter(
    (j) => j.referenceType === params.referenceType && j.status === "posted" && !j.isReversal
  );

  for (const orig of matching) {
    const entries = await tx
      .select({
        accountCode: accountingAccounts.code,
        debit: accountingJournalEntries.debit,
        credit: accountingJournalEntries.credit,
        memo: accountingJournalEntries.memo,
      })
      .from(accountingJournalEntries)
      .innerJoin(
        accountingAccounts,
        eq(accountingJournalEntries.accountId, accountingAccounts.id)
      )
      .where(eq(accountingJournalEntries.journalId, orig.id));

    await createBalancedJournal(tx, {
      description: `سند اصلاحی / برگشت بابت ${orig.journalNumber}: ${params.reason}`,
      referenceType: `${params.referenceType}_reversal`,
      referenceId: params.referenceId,
      isReversal: true,
      reversedJournalId: orig.id,
      createdBy: params.createdBy,
      lines: entries.map((e) => ({
        accountCode: e.accountCode,
        debit: e.credit,
        credit: e.debit,
        memo: `برگشت: ${e.memo ?? ""}`,
      })),
    });

    await tx
      .update(accountingJournals)
      .set({ status: "reversed" })
      .where(eq(accountingJournals.id, orig.id));
  }
}

export async function ensureCustomerBalanceRow(tx: TxOrDb, customerId: number) {
  const [existing] = await tx
    .select()
    .from(customerBalances)
    .where(eq(customerBalances.customerId, customerId))
    .limit(1);
  if (existing) return existing;

  const [created] = await tx
    .insert(customerBalances)
    .values({ customerId })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [fetched] = await tx
    .select()
    .from(customerBalances)
    .where(eq(customerBalances.customerId, customerId))
    .limit(1);
  return fetched;
}

export async function appendCustomerLedger(
  tx: TxOrDb,
  params: {
    customerId: number;
    txType: string;
    direction: "debit" | "credit";
    amount: number;
    paymentMethod?: string | null;
    gameSessionId?: number | null;
    invoiceId?: number | null;
    paymentId?: number | null;
    description: string;
    txDate?: Date;
    createdBy: number;
    incrementVisit?: boolean;
    chargeKind?: "game" | "store" | "payment" | "refund";
  }
) {
  const bal = await ensureCustomerBalanceRow(tx, params.customerId);

  // Net signed debt = currentDebt - creditBalance
  const prevNet = bal.currentDebt - bal.creditBalance;
  const delta = params.direction === "debit" ? params.amount : -params.amount;
  const newNet = prevNet + delta;

  const newDebt = newNet > 0 ? newNet : 0;
  const newCredit = newNet < 0 ? Math.abs(newNet) : 0;

  let debtStartedAt = bal.debtStartedAt;
  if (newDebt > 0 && bal.currentDebt === 0) {
    debtStartedAt = params.txDate ?? new Date();
  } else if (newDebt === 0) {
    debtStartedAt = null;
  }

  const updateFields: Record<string, unknown> = {
    currentDebt: newDebt,
    creditBalance: newCredit,
    debtStartedAt,
    updatedAt: new Date(),
  };

  if (params.chargeKind === "game") {
    updateFields.totalGameCharges = bal.totalGameCharges + params.amount;
  } else if (params.chargeKind === "store") {
    updateFields.totalStoreCharges = bal.totalStoreCharges + params.amount;
  } else if (params.chargeKind === "payment") {
    updateFields.totalPayments = bal.totalPayments + params.amount;
    updateFields.lastPaymentAt = params.txDate ?? new Date();
  } else if (params.chargeKind === "refund") {
    updateFields.totalRefunds = bal.totalRefunds + params.amount;
  }

  if (params.incrementVisit) {
    updateFields.visitCount = bal.visitCount + 1;
    updateFields.lastVisitAt = params.txDate ?? new Date();
  }

  await tx
    .update(customerBalances)
    .set(updateFields)
    .where(eq(customerBalances.customerId, params.customerId));

  const [ledgerRow] = await tx
    .insert(customerTransactions)
    .values({
      customerId: params.customerId,
      txType: params.txType,
      direction: params.direction,
      amount: params.amount,
      paymentMethod: params.paymentMethod ?? null,
      gameSessionId: params.gameSessionId ?? null,
      invoiceId: params.invoiceId ?? null,
      paymentId: params.paymentId ?? null,
      balanceAfter: newNet,
      description: params.description,
      txDate: params.txDate ?? new Date(),
      createdBy: params.createdBy,
    })
    .returning();

  return { ledgerRow, newDebt, newCredit };
}
