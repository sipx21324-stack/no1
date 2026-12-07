import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  auditLogs,
  customers,
  expenses,
  gameSessions,
  inventoryMovements,
  invoices,
  payments,
  roles,
  smsMessages,
  users,
} from "@/db/schema";
import { eq, ne } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";
import {
  getThisMonthJalaliRange,
  getTodayJalaliRange,
  parseFlexibleDate,
} from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("staff_performance", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const period = url.searchParams.get("period") ?? "monthly"; // daily | monthly | all | custom
    const customStart = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const customEnd = parseFlexibleDate(url.searchParams.get("endDate"), true);

    let startDate: Date | null = null;
    let endDate: Date | null = null;

    if (period === "daily") {
      const r = getTodayJalaliRange();
      startDate = r.start;
      endDate = r.end;
    } else if (period === "monthly") {
      const r = getThisMonthJalaliRange();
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

    const userList = await db
      .select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        roleNameFa: roles.nameFa,
        status: users.status,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id));

    const [
      allCustomers,
      allInvoices,
      allGames,
      allPayments,
      allMovements,
      allExpenses,
      allAuditLogs,
      allSms,
    ] = await Promise.all([
      db.select().from(customers),
      db.select().from(invoices).where(ne(invoices.status, "cancelled")),
      db.select().from(gameSessions).where(ne(gameSessions.status, "cancelled")),
      db.select().from(payments),
      db.select().from(inventoryMovements),
      db.select().from(expenses),
      db.select().from(auditLogs),
      db.select().from(smsMessages),
    ]);

    const performance = userList.map((u) => {
      const customersRegistered = allCustomers.filter(
        (c) => c.createdBy === u.id && inRange(c.createdAt)
      ).length;
      const userInvoices = allInvoices.filter(
        (i) => i.sellerId === u.id && inRange(i.invoiceDate)
      );
      const userGames = allGames.filter(
        (g) => g.createdBy === u.id && inRange(g.sessionDate)
      );
      const totalStoreSales = userInvoices.reduce((s, i) => s + i.finalAmount, 0);
      const totalGameSales = userGames.reduce((s, g) => s + g.finalAmount, 0);

      const userPays = allPayments.filter(
        (p) => p.createdBy === u.id && !p.isRefund && inRange(p.paidAt)
      );
      const cashCollected = userPays
        .filter((p) => p.paymentMethod === "cash")
        .reduce((s, p) => s + p.amount, 0);
      const posCollected = userPays
        .filter((p) => p.paymentMethod === "pos")
        .reduce((s, p) => s + p.amount, 0);
      const cardCollected = userPays
        .filter((p) => p.paymentMethod === "card_to_card")
        .reduce((s, p) => s + p.amount, 0);

      const transfersCount = allMovements.filter(
        (m) =>
          m.createdBy === u.id &&
          m.referenceType === "transfer" &&
          m.quantity > 0 &&
          inRange(m.movementDate)
      ).length;

      const expensesCount = allExpenses.filter(
        (e) => e.createdBy === u.id && inRange(e.expenseDate)
      ).length;

      const modifiedTransactions = allAuditLogs.filter(
        (a) =>
          a.userId === u.id &&
          (a.action.includes("cancel") ||
            a.action.includes("reverse") ||
            a.action.includes("update")) &&
          inRange(a.createdAt)
      ).length;

      const smsSentCount = allSms.filter(
        (s) => s.sentBy === u.id && inRange(s.sentAt)
      ).length;

      return {
        userId: u.id,
        username: u.username,
        fullName: u.fullName ?? u.username,
        roleNameFa: u.roleNameFa,
        status: u.status,
        customersRegistered,
        invoicesCount: userInvoices.length,
        gameSessionsCount: userGames.length,
        totalSales: totalStoreSales + totalGameSales,
        totalStoreSales,
        totalGameSales,
        cashCollected,
        posCollected,
        cardCollected,
        transfersCount,
        expensesCount,
        modifiedTransactions,
        smsSentCount,
      };
    });

    return NextResponse.json({ performance });
  } catch (error) {
    console.error("GET /api/staff-performance error:", error);
    return NextResponse.json({ error: "خطا در دریافت عملکرد پرسنل" }, { status: 500 });
  }
}
