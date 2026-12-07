import { and, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  customerBalances,
  customerTransactions,
  customers,
  gamenetAccounts,
  invoices,
  payments,
} from "@/db/schema";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
} from "@/lib/accounting";
import { createNotification } from "@/lib/notifications";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { ensureOnlineStoreSellerId, type PortalCustomer } from "@/lib/customer-auth";
import { parseTomanInt } from "@/lib/jalali";

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfTomorrow() {
  const d = startOfToday();
  d.setDate(d.getDate() + 1);
  return d;
}

export async function getCustomerAccountSnapshot(customerId: number) {
  const [row] = await db
    .select({
      id: customers.id,
      customerCode: customers.customerCode,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
      isStaff: customers.isStaff,
      membershipDate: customers.membershipDate,
      notes: customers.notes,
      currentDebt: customerBalances.currentDebt,
      creditBalance: customerBalances.creditBalance,
      totalGameCharges: customerBalances.totalGameCharges,
      totalStoreCharges: customerBalances.totalStoreCharges,
      totalPayments: customerBalances.totalPayments,
      visitCount: customerBalances.visitCount,
      lastVisitAt: customerBalances.lastVisitAt,
      lastPaymentAt: customerBalances.lastPaymentAt,
    })
    .from(customers)
    .leftJoin(customerBalances, eq(customerBalances.customerId, customers.id))
    .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)))
    .limit(1);

  if (!row) return null;

  const debt = Number(row.currentDebt ?? 0);
  const credit = Number(row.creditBalance ?? 0);
  return {
    id: row.id,
    customerCode: row.customerCode,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    fullName: `${row.firstName} ${row.lastName}`,
    isStaff: row.isStaff,
    membershipDate: row.membershipDate,
    notes: row.notes,
    currentDebt: debt,
    creditBalance: credit,
    netBalance: credit - debt,
    statusLabel: debt > 0 ? "بدهکار" : credit > 0 ? "بستانکار" : "تسویه",
    totalGameCharges: Number(row.totalGameCharges ?? 0),
    totalStoreCharges: Number(row.totalStoreCharges ?? 0),
    totalPayments: Number(row.totalPayments ?? 0),
    visitCount: Number(row.visitCount ?? 0),
    lastVisitAt: row.lastVisitAt,
    lastPaymentAt: row.lastPaymentAt,
  };
}

export async function getTodaySummary(customerId: number) {
  const from = startOfToday();
  const to = startOfTomorrow();

  const todayInvoices = await db
    .select({
      count: sql<number>`count(*)::int`,
      amount: sql<number>`coalesce(sum(${invoices.finalAmount}), 0)`,
      unpaid: sql<number>`coalesce(sum(${invoices.remainingDebt}), 0)`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.customerId, customerId),
        isNull(invoices.deletedAt),
        gte(invoices.invoiceDate, from),
        lt(invoices.invoiceDate, to)
      )
    );

  const todayPayments = await db
    .select({
      count: sql<number>`count(*)::int`,
      amount: sql<number>`coalesce(sum(${payments.amount}), 0)`,
    })
    .from(payments)
    .where(
      and(
        eq(payments.customerId, customerId),
        gte(payments.paidAt, from),
        lt(payments.paidAt, to)
      )
    );

  const todayLedger = await db
    .select({
      debit: sql<number>`coalesce(sum(case when ${customerTransactions.direction} = 'debit' then ${customerTransactions.amount} else 0 end), 0)`,
      credit: sql<number>`coalesce(sum(case when ${customerTransactions.direction} = 'credit' then ${customerTransactions.amount} else 0 end), 0)`,
      count: sql<number>`count(*)::int`,
    })
    .from(customerTransactions)
    .where(
      and(
        eq(customerTransactions.customerId, customerId),
        gte(customerTransactions.txDate, from),
        lt(customerTransactions.txDate, to)
      )
    );

  const account = await getCustomerAccountSnapshot(customerId);

  return {
    date: from.toISOString(),
    ordersCount: Number(todayInvoices[0]?.count ?? 0),
    ordersAmount: Number(todayInvoices[0]?.amount ?? 0),
    unpaidToday: Number(todayInvoices[0]?.unpaid ?? 0),
    paymentsCount: Number(todayPayments[0]?.count ?? 0),
    paymentsAmount: Number(todayPayments[0]?.amount ?? 0),
    ledgerCount: Number(todayLedger[0]?.count ?? 0),
    ledgerDebit: Number(todayLedger[0]?.debit ?? 0),
    ledgerCredit: Number(todayLedger[0]?.credit ?? 0),
    account,
  };
}

export async function listWalletLedger(customerId: number, limit = 80) {
  const rows = await db
    .select({
      id: customerTransactions.id,
      txType: customerTransactions.txType,
      direction: customerTransactions.direction,
      amount: customerTransactions.amount,
      paymentMethod: customerTransactions.paymentMethod,
      balanceAfter: customerTransactions.balanceAfter,
      description: customerTransactions.description,
      txDate: customerTransactions.txDate,
      invoiceId: customerTransactions.invoiceId,
      paymentId: customerTransactions.paymentId,
    })
    .from(customerTransactions)
    .where(eq(customerTransactions.customerId, customerId))
    .orderBy(desc(customerTransactions.txDate), desc(customerTransactions.id))
    .limit(Math.min(200, Math.max(1, limit)));

  return rows.map((row) => ({
    id: row.id,
    txType: row.txType,
    direction: row.direction as "debit" | "credit",
    amount: Number(row.amount),
    paymentMethod: row.paymentMethod,
    balanceAfter: Number(row.balanceAfter),
    description: row.description,
    txDate: row.txDate,
    invoiceId: row.invoiceId,
    paymentId: row.paymentId,
  }));
}

export async function updateCustomerProfile(
  customer: PortalCustomer,
  input: { firstName?: string; lastName?: string }
) {
  const firstName = (input.firstName ?? customer.firstName).trim();
  const lastName = (input.lastName ?? customer.lastName).trim();
  if (!firstName || !lastName) throw new Error("نام و نام خانوادگی الزامی است");

  await db
    .update(customers)
    .set({ firstName, lastName, updatedAt: new Date() })
    .where(eq(customers.id, customer.id));

  await db
    .update(gamenetAccounts)
    .set({ displayName: `${firstName} ${lastName}`, updatedAt: new Date() })
    .where(eq(gamenetAccounts.customerId, customer.id));

  return getCustomerAccountSnapshot(customer.id);
}

export async function changeCustomerPassword(
  customer: PortalCustomer,
  input: { currentPassword: string; newPassword: string }
) {
  const currentPassword = String(input.currentPassword || "");
  const newPassword = String(input.newPassword || "");
  if (newPassword.length < 6) throw new Error("رمز جدید باید حداقل ۶ کاراکتر باشد");

  const [account] = await db
    .select()
    .from(gamenetAccounts)
    .where(eq(gamenetAccounts.customerId, customer.id))
    .limit(1);
  if (!account) throw new Error("حساب ورود پیدا نشد");

  const ok = await verifyPassword(currentPassword, account.passwordHash);
  if (!ok) throw new Error("رمز فعلی اشتباه است");

  const passwordHash = await hashPassword(newPassword);
  await db
    .update(gamenetAccounts)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(gamenetAccounts.id, account.id));

  return { ok: true };
}

/**
 * شارژ / پرداخت آنلاین مشتری:
 * اول بدهی ERP را کم می‌کند، مانده به‌عنوان اعتبار باشگاه ثبت می‌شود.
 */
export async function chargeCustomerAccount(input: {
  customer: PortalCustomer;
  amount: number;
  paymentMethod?: "card_to_card" | "pos" | "cash";
  reference?: string;
  notes?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const amount = parseTomanInt(input.amount, { fieldName: "مبلغ شارژ" });
  if (amount < 1000) throw new Error("حداقل مبلغ شارژ ۱٬۰۰۰ تومان است");
  const paymentMethod = input.paymentMethod || "card_to_card";
  if (!["card_to_card", "pos", "cash"].includes(paymentMethod)) {
    throw new Error("روش پرداخت نامعتبر است");
  }
  const reference = String(input.reference || "").trim();
  if (paymentMethod === "card_to_card" && reference.length < 4) {
    throw new Error("کد پیگیری کارت‌به‌کارت را وارد کنید");
  }

  const sellerId = await ensureOnlineStoreSellerId();
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [bal] = await tx
      .select()
      .from(customerBalances)
      .where(eq(customerBalances.customerId, input.customer.id))
      .limit(1);
    const totalDebt = Number(bal?.currentDebt ?? 0);
    const appliedToDebt = Math.min(amount, totalDebt);
    const creditExcess = amount - appliedToDebt;

    // Allocate to open invoices FIFO if paying debt
    let remainingToAllocate = appliedToDebt;
    if (remainingToAllocate > 0) {
      const openInvs = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.customerId, input.customer.id),
            isNull(invoices.deletedAt),
            sql`${invoices.remainingDebt} > 0`,
            sql`${invoices.status} <> 'cancelled'`
          )
        )
        .orderBy(invoices.invoiceDate, invoices.id);

      for (const inv of openInvs) {
        if (remainingToAllocate <= 0) break;
        const apply = Math.min(remainingToAllocate, Number(inv.remainingDebt));
        const newRem = Number(inv.remainingDebt) - apply;
        await tx
          .update(invoices)
          .set({
            paidAmount: Number(inv.paidAmount) + apply,
            remainingDebt: newRem,
            status: newRem === 0 ? "settled" : "partial",
          })
          .where(eq(invoices.id, inv.id));
        remainingToAllocate -= apply;
      }
    }

    const cashAcct = await getCashAccountByMethodOrId(tx, paymentMethod, null);
    const noteParts = [
      "شارژ/پرداخت از اپلیکیشن مشتری",
      reference ? `پیگیری: ${reference}` : null,
      input.notes?.trim() || null,
    ].filter(Boolean);

    const [payRow] = await tx
      .insert(payments)
      .values({
        paymentNumber: makeDocNumber("PAY"),
        customerId: input.customer.id,
        targetType: creditExcess > 0 && appliedToDebt === 0 ? "customer_credit" : "debt_settlement",
        paymentMethod,
        cashAccountId: cashAcct.id,
        amount,
        notes: noteParts.join(" · "),
        paidAt: now,
        createdBy: sellerId,
        idempotencyKey: `store-charge-${input.customer.id}-${Date.now()}`,
      })
      .returning();

    await recordCashMovement(tx, {
      cashAccountId: cashAcct.id,
      direction: "in",
      txType: appliedToDebt > 0 ? "debt_settlement" : "pos_payment",
      amount,
      referenceType: "payment",
      referenceId: payRow.id,
      description: `شارژ حساب آنلاین ${input.customer.fullName} (${payRow.paymentNumber})`,
      txDate: now,
      createdBy: sellerId,
    });

    const ledgerRes = await appendCustomerLedger(tx, {
      customerId: input.customer.id,
      txType: creditExcess > 0 && appliedToDebt === 0 ? "credit_deposit" : "debt_settlement",
      direction: "credit",
      amount,
      paymentMethod,
      paymentId: payRow.id,
      description: `شارژ/پرداخت اپ مشتری (${payRow.paymentNumber})${reference ? ` - ${reference}` : ""}`,
      txDate: now,
      createdBy: sellerId,
      chargeKind: "payment",
    });

    await createBalancedJournal(tx, {
      journalDate: now,
      description: `شارژ حساب آنلاین ${input.customer.fullName} (${payRow.paymentNumber})`,
      referenceType: "debt_settlement",
      referenceId: payRow.id,
      createdBy: sellerId,
      lines: [
        { accountCode: "1010", debit: amount, memo: "ورود وجه شارژ آنلاین" },
        { accountCode: "1020", credit: appliedToDebt, memo: "کاهش مطالبات مشتری" },
        { accountCode: "2020", credit: creditExcess, memo: "اعتبار/پیش‌دریافت مشتری" },
      ],
    });

    await createNotification(tx, {
      type: "payment_received",
      title: "شارژ حساب از اپ مشتری",
      message: `«${input.customer.fullName}» مبلغ ${amount.toLocaleString("fa-IR")} تومان شارژ/پرداخت کرد.${
        reference ? ` پیگیری: ${reference}.` : ""
      } بدهی جدید: ${ledgerRes.newDebt.toLocaleString("fa-IR")} · اعتبار: ${ledgerRes.newCredit.toLocaleString("fa-IR")}`,
      severity: "info",
      entityType: "customer",
      entityId: input.customer.id,
    });

    await recordAuditLog(tx, {
      userId: sellerId,
      username: "online_store",
      action: "customer_app_charge",
      module: "customer_debts",
      entityType: "payment",
      entityId: payRow.id,
      afterData: {
        customerId: input.customer.id,
        amount,
        appliedToDebt,
        creditExcess,
        paymentMethod,
        reference,
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      description: `شارژ آنلاین حساب مشتری ${input.customer.customerCode}`,
    });

    return {
      paymentNumber: payRow.paymentNumber,
      amount,
      appliedToDebt,
      creditAdded: creditExcess,
      currentDebt: ledgerRes.newDebt,
      creditBalance: ledgerRes.newCredit,
    };
  });

  return result;
}
