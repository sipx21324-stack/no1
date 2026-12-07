import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  gameSessions,
  gameTypes,
  invoices,
  payments,
  users,
} from "@/db/schema";
import { asc, desc, eq, gt } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("customer_debts", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const scope = url.searchParams.get("scope") ?? "all"; // all | game | store | settled
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const customerIdParam = url.searchParams.get("customerId")
      ? Number(url.searchParams.get("customerId"))
      : null;

    const custRows = await db
      .select({
        customer: customers,
        balance: customerBalances,
      })
      .from(customers)
      .leftJoin(customerBalances, eq(customers.id, customerBalances.customerId));

    const openSessions = await db
      .select({
        id: gameSessions.id,
        sessionNumber: gameSessions.sessionNumber,
        customerId: gameSessions.customerId,
        gameNameFa: gameTypes.nameFa,
        sessionDate: gameSessions.sessionDate,
        finalAmount: gameSessions.finalAmount,
        paidAmount: gameSessions.paidAmount,
        remainingAmount: gameSessions.remainingAmount,
        status: gameSessions.status,
      })
      .from(gameSessions)
      .innerJoin(gameTypes, eq(gameSessions.gameTypeId, gameTypes.id))
      .where(gt(gameSessions.remainingAmount, 0))
      .orderBy(asc(gameSessions.sessionDate), asc(gameSessions.id));

    const openInvoices = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        customerId: invoices.customerId,
        invoiceDate: invoices.invoiceDate,
        finalAmount: invoices.finalAmount,
        paidAmount: invoices.paidAmount,
        remainingDebt: invoices.remainingDebt,
        status: invoices.status,
      })
      .from(invoices)
      .where(gt(invoices.remainingDebt, 0))
      .orderBy(asc(invoices.invoiceDate), asc(invoices.id));

    const allPayments = await db
      .select({
        id: payments.id,
        paymentNumber: payments.paymentNumber,
        customerId: payments.customerId,
        targetType: payments.targetType,
        gameSessionId: payments.gameSessionId,
        invoiceId: payments.invoiceId,
        paymentMethod: payments.paymentMethod,
        amount: payments.amount,
        isRefund: payments.isRefund,
        notes: payments.notes,
        paidAt: payments.paidAt,
        staffName: users.username,
      })
      .from(payments)
      .innerJoin(users, eq(payments.createdBy, users.id))
      .orderBy(desc(payments.paidAt), desc(payments.id));

    const result = custRows
      .map(({ customer, balance }) => {
        const custSessions = openSessions.filter(
          (s) => s.customerId === customer.id && s.status !== "cancelled"
        );
        const custInvoices = openInvoices.filter(
          (inv) => inv.customerId === customer.id && inv.status !== "cancelled"
        );
        const gameDebt = custSessions.reduce((acc, s) => acc + s.remainingAmount, 0);
        const storeDebt = custInvoices.reduce((acc, inv) => acc + inv.remainingDebt, 0);
        const totalDebt = balance?.currentDebt ?? gameDebt + storeDebt;
        const custPays = allPayments.filter((p) => p.customerId === customer.id);

        return {
          customerId: customer.id,
          customerCode: customer.customerCode,
          firstName: customer.firstName,
          lastName: customer.lastName,
          phone: customer.phone,
          isStaff: customer.isStaff,
          totalDebt,
          gameDebt,
          storeDebt,
          creditBalance: balance?.creditBalance ?? 0,
          totalPayments: balance?.totalPayments ?? 0,
          debtStartedAt: balance?.debtStartedAt ?? null,
          lastPaymentAt: balance?.lastPaymentAt ?? null,
          lastStorePurchaseAt: custInvoices[custInvoices.length - 1]?.invoiceDate ?? null,
          unsettledCount: custSessions.length + custInvoices.length,
          unsettledGameCount: custSessions.length,
          unsettledInvoiceCount: custInvoices.length,
          status: totalDebt === 0 ? "تسویه‌شده" : "بدهکار",
          unsettledGameSessions: custSessions,
          unsettledInvoices: custInvoices,
          payments: custPays,
        };
      })
      .filter((r) => {
        if (customerIdParam && r.customerId !== customerIdParam) return false;
        if (q) {
          const text = `${r.firstName} ${r.lastName} ${r.phone} ${r.customerCode}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        if (scope === "game" && r.gameDebt <= 0) return false;
        if (scope === "store" && r.storeDebt <= 0) return false;
        if (scope === "settled" && r.totalDebt > 0) return false;
        if (scope === "all" && !customerIdParam && r.totalDebt <= 0) return false;
        return true;
      })
      .sort((a, b) => b.totalDebt - a.totalDebt);

    return NextResponse.json({ debtors: result });
  } catch (error) {
    console.error("GET /api/debts error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست بدهی مشتریان" }, { status: 500 });
  }
}
