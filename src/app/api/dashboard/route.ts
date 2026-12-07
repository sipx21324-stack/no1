import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  cashAccounts,
  customers,
  customerBalances,
  expenses,
  gameSessions,
  gameTypes,
  invoices,
  invoiceItems,
  manualIncomes,
  payments,
  products,
  stockBalances,
  stockBatches,
  warehouses,
} from "@/db/schema";
import { and, eq, isNull, ne } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";
import {
  dateToJalali,
  formatJalaliDate,
  getThisMonthJalaliRange,
  getTodayJalaliRange,
  JALALI_MONTHS,
  parseFlexibleDate,
} from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("dashboard", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const range = url.searchParams.get("range") ?? "30d"; // 7d | 30d | 90d | this_month | this_year | custom
    const customStart = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const customEnd = parseFlexibleDate(url.searchParams.get("endDate"), true);

    const now = new Date();
    const todayRange = getTodayJalaliRange();
    const monthRange = getThisMonthJalaliRange();

    let chartEnd = customEnd ?? now;
    let chartStart: Date;
    if (range === "custom" && customStart) {
      chartStart = customStart;
    } else if (range === "7d") {
      chartStart = new Date(now.getTime() - 6 * 86400000);
      chartStart.setHours(0, 0, 0, 0);
    } else if (range === "90d") {
      chartStart = new Date(now.getTime() - 89 * 86400000);
      chartStart.setHours(0, 0, 0, 0);
    } else if (range === "this_month") {
      chartStart = monthRange.start;
      chartEnd = monthRange.end;
    } else if (range === "this_year") {
      chartStart = new Date(now.getTime() - 364 * 86400000);
    } else {
      chartStart = new Date(now.getTime() - 29 * 86400000);
      chartStart.setHours(0, 0, 0, 0);
    }

    const spanMs = Math.max(86400000, chartEnd.getTime() - chartStart.getTime());
    const prevStart = new Date(chartStart.getTime() - spanMs);
    const prevEnd = new Date(chartStart.getTime() - 1);

    // Fetch core data
    const allCustomers = await db
      .select()
      .from(customers)
      .where(isNull(customers.deletedAt));
    const allCustBalances = await db.select().from(customerBalances);
    const gTypes = await db.select().from(gameTypes).orderBy(gameTypes.sortOrder);
    const allGames = await db
      .select()
      .from(gameSessions)
      .where(ne(gameSessions.status, "cancelled"));
    const allInvoices = await db
      .select()
      .from(invoices)
      .where(ne(invoices.status, "cancelled"));
    const allInvItems = await db.select().from(invoiceItems);
    const allPays = await db.select().from(payments);
    const allExps = await db
      .select()
      .from(expenses)
      .where(eq(expenses.status, "active"));
    const allManualIncs = await db
      .select()
      .from(manualIncomes)
      .where(and(eq(manualIncomes.status, "active"), isNull(manualIncomes.deletedAt)));
    const allCashAccts = await db.select().from(cashAccounts);
    const allProds = await db
      .select()
      .from(products)
      .where(isNull(products.deletedAt));
    const allWhs = await db.select().from(warehouses);
    const allStockBals = await db.select().from(stockBalances);
    const allBatches = await db.select().from(stockBatches);

    // 1. CRM Metrics
    const totalCustomers = allCustomers.length;
    const newCustomersToday = allCustomers.filter(
      (c) => c.membershipDate >= todayRange.start && c.membershipDate <= todayRange.end
    ).length;
    const newCustomersThisMonth = allCustomers.filter(
      (c) => c.membershipDate >= monthRange.start && c.membershipDate <= monthRange.end
    ).length;

    const debtorCustomers = allCustBalances.filter((b) => b.currentDebt > 0);
    const debtorCustomersCount = debtorCustomers.length;
    const totalCustomerDebt = debtorCustomers.reduce((s, b) => s + b.currentDebt, 0);
    const totalCustomerPaid = allCustBalances.reduce((s, b) => s + b.totalPayments, 0);

    const totalGameSales = allGames.reduce((s, g) => s + g.finalAmount, 0);
    const dailyGameIncome = allGames
      .filter((g) => g.sessionDate >= todayRange.start && g.sessionDate <= todayRange.end)
      .reduce((s, g) => s + g.finalAmount, 0);
    const monthlyGameIncome = allGames
      .filter((g) => g.sessionDate >= monthRange.start && g.sessionDate <= monthRange.end)
      .reduce((s, g) => s + g.finalAmount, 0);

    // 2. Store & Inventory Metrics
    const activeProds = allProds.filter((p) => p.isActive);
    const centralWhId = allWhs.find((w) => w.code === "central")?.id;
    const clubWhId = allWhs.find((w) => w.code === "game_club")?.id;

    let centralInventoryValue = 0;
    let clubInventoryValue = 0;
    for (const b of allBatches) {
      if (b.remainingQty > 0) {
        if (b.warehouseId === centralWhId) centralInventoryValue += b.remainingQty * b.unitCost;
        else if (b.warehouseId === clubWhId) clubInventoryValue += b.remainingQty * b.unitCost;
      }
    }

    const expiryCutoff = new Date(now.getTime() + 14 * 86400000);
    let lowStockCount = 0;
    let expiringSoonCount = 0;
    for (const p of activeProds) {
      const cQty =
        allStockBals.find((b) => b.productId === p.id && b.warehouseId === centralWhId)
          ?.quantity ?? 0;
      const gQty =
        allStockBals.find((b) => b.productId === p.id && b.warehouseId === clubWhId)
          ?.quantity ?? 0;
      if (cQty + gQty <= p.minStockAlert || gQty <= p.minStockAlert) lowStockCount++;
      if (p.nearestExpiryDate && p.nearestExpiryDate <= expiryCutoff) expiringSoonCount++;
    }

    const storeSalesToday = allInvoices
      .filter((i) => i.invoiceDate >= todayRange.start && i.invoiceDate <= todayRange.end)
      .reduce((s, i) => s + i.finalAmount, 0);
    const storeSalesThisMonth = allInvoices
      .filter((i) => i.invoiceDate >= monthRange.start && i.invoiceDate <= monthRange.end)
      .reduce((s, i) => s + i.finalAmount, 0);
    const storeTotalSales = allInvoices.reduce((s, i) => s + i.finalAmount, 0);
    const storeTotalCogs = allInvoices.reduce((s, i) => s + i.totalCogs, 0);
    const storeGrossProfit = storeTotalSales - storeTotalCogs;
    const storeBuyersDebt = allInvoices.reduce((s, i) => s + i.remainingDebt, 0);

    // 3. Central Financial Metrics
    const totalOtherIncome = allManualIncs.reduce((s, m) => s + m.amount, 0);
    const totalRevenue = totalGameSales + storeTotalSales + totalOtherIncome;
    const totalOperatingExpenses = allExps.reduce((s, e) => s + e.amount, 0);
    const netProfit = totalRevenue - storeTotalCogs - totalOperatingExpenses;

    const cashRegisterBalance =
      allCashAccts.find((c) => c.code === "cash_register")?.currentBalance ?? 0;
    const posReceipts = allPays
      .filter((p) => !p.isRefund && p.paymentMethod === "pos")
      .reduce((s, p) => s + p.amount, 0);
    const cardToCardReceipts = allPays
      .filter((p) => !p.isRefund && p.paymentMethod === "card_to_card")
      .reduce((s, p) => s + p.amount, 0);
    const debtSettlementPayments = allPays
      .filter((p) => !p.isRefund && p.targetType === "debt_settlement")
      .reduce((s, p) => s + p.amount, 0);

    // 4. Charts Data within Selected Time Range
    const inChartRange = (d: Date) => d >= chartStart && d <= chartEnd;
    const inPrevRange = (d: Date) => d >= prevStart && d <= prevEnd;

    // Chart 1: Daily Revenue
    const dailyMap = new Map<string, { label: string; game: number; store: number; total: number }>();
    for (const g of allGames) {
      if (!inChartRange(g.sessionDate)) continue;
      const key = g.sessionDate.toISOString().slice(0, 10);
      const prev = dailyMap.get(key) ?? {
        label: formatJalaliDate(g.sessionDate),
        game: 0,
        store: 0,
        total: 0,
      };
      prev.game += g.finalAmount;
      prev.total += g.finalAmount;
      dailyMap.set(key, prev);
    }
    for (const inv of allInvoices) {
      if (!inChartRange(inv.invoiceDate)) continue;
      const key = inv.invoiceDate.toISOString().slice(0, 10);
      const prev = dailyMap.get(key) ?? {
        label: formatJalaliDate(inv.invoiceDate),
        game: 0,
        store: 0,
        total: 0,
      };
      prev.store += inv.finalAmount;
      prev.total += inv.finalAmount;
      dailyMap.set(key, prev);
    }
    const dailyRevenueChart = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => val);

    // Chart 2: Monthly Revenue (Jalali months)
    const monthlyMap = new Map<string, { label: string; game: number; store: number; total: number }>();
    for (const g of allGames) {
      if (!inChartRange(g.sessionDate)) continue;
      const j = dateToJalali(g.sessionDate);
      const key = `${j.jy}-${String(j.jm).padStart(2, "0")}`;
      const prev = monthlyMap.get(key) ?? {
        label: `${JALALI_MONTHS[j.jm - 1]} ${j.jy}`,
        game: 0,
        store: 0,
        total: 0,
      };
      prev.game += g.finalAmount;
      prev.total += g.finalAmount;
      monthlyMap.set(key, prev);
    }
    for (const inv of allInvoices) {
      if (!inChartRange(inv.invoiceDate)) continue;
      const j = dateToJalali(inv.invoiceDate);
      const key = `${j.jy}-${String(j.jm).padStart(2, "0")}`;
      const prev = monthlyMap.get(key) ?? {
        label: `${JALALI_MONTHS[j.jm - 1]} ${j.jy}`,
        game: 0,
        store: 0,
        total: 0,
      };
      prev.store += inv.finalAmount;
      prev.total += inv.finalAmount;
      monthlyMap.set(key, prev);
    }
    const monthlyRevenueChart = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);

    // Chart 3: Product Sales Chart (top 10 products in range)
    const validRangeInvIds = new Set(
      allInvoices.filter((i) => inChartRange(i.invoiceDate)).map((i) => i.id)
    );
    const prodSalesMap = new Map<
      number,
      { name: string; sales: number; profit: number; qty: number }
    >();
    for (const item of allInvItems) {
      if (!validRangeInvIds.has(item.invoiceId)) continue;
      const prev = prodSalesMap.get(item.productId) ?? {
        name: item.productNameSnapshot,
        sales: 0,
        profit: 0,
        qty: 0,
      };
      prev.sales += item.lineTotal;
      prev.profit += item.lineProfit;
      prev.qty += item.quantity;
      prodSalesMap.set(item.productId, prev);
    }
    const productSalesChart = Array.from(prodSalesMap.values())
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 10);

    // Chart 4: Game Services Sales Chart (all 7 game types)
    const gameSalesChart = gTypes.map((gt) => {
      const matching = allGames.filter(
        (g) => g.gameCode === gt.code && inChartRange(g.sessionDate)
      );
      return {
        code: gt.code,
        name: gt.nameFa,
        sales: matching.reduce((s, g) => s + g.finalAmount, 0),
        count: matching.length,
      };
    });

    // Chart 5: Profit & Loss Breakdown Chart (in range)
    const rangeGameRev = allGames
      .filter((g) => inChartRange(g.sessionDate))
      .reduce((s, g) => s + g.finalAmount, 0);
    const rangeStoreRev = allInvoices
      .filter((i) => inChartRange(i.invoiceDate))
      .reduce((s, i) => s + i.finalAmount, 0);
    const rangeCogs = allInvoices
      .filter((i) => inChartRange(i.invoiceDate))
      .reduce((s, i) => s + i.totalCogs, 0);
    const rangeOtherRev = allManualIncs
      .filter((m) => inChartRange(m.incomeDate))
      .reduce((s, m) => s + m.amount, 0);
    const rangeExps = allExps
      .filter((e) => inChartRange(e.expenseDate))
      .reduce((s, e) => s + e.amount, 0);
    const rangeTotalRev = rangeGameRev + rangeStoreRev + rangeOtherRev;
    const rangeNetProfit = rangeTotalRev - rangeCogs - rangeExps;

    const profitLossChart = [
      { label: "درآمد بازی", value: rangeGameRev, color: "#ef4444" },
      { label: "فروش فروشگاه", value: rangeStoreRev, color: "#f97316" },
      { label: "بهای تمام‌شده (COGS)", value: rangeCogs, color: "#71717a" },
      { label: "هزینه‌های عملیاتی", value: rangeExps, color: "#a855f7" },
      { label: "سود خالص", value: rangeNetProfit, color: "#22c55e" },
    ];

    // Chart 6: Customer Debts Chart (Top 10 debtors)
    const customerDebtChart = debtorCustomers
      .map((b) => {
        const c = allCustomers.find((cu) => cu.id === b.customerId);
        return {
          name: c ? `${c.firstName} ${c.lastName}` : `مشتری ${b.customerId}`,
          debt: b.currentDebt,
        };
      })
      .sort((a, b) => b.debt - a.debt)
      .slice(0, 10);

    // Chart 7: Period Comparison (Current Range vs Previous Equal Range)
    const prevGameRev = allGames
      .filter((g) => inPrevRange(g.sessionDate))
      .reduce((s, g) => s + g.finalAmount, 0);
    const prevStoreRev = allInvoices
      .filter((i) => inPrevRange(i.invoiceDate))
      .reduce((s, i) => s + i.finalAmount, 0);
    const prevOtherRev = allManualIncs
      .filter((m) => inPrevRange(m.incomeDate))
      .reduce((s, m) => s + m.amount, 0);

    const periodComparisonChart = [
      {
        label: "خدمات بازی",
        current: rangeGameRev,
        previous: prevGameRev,
      },
      {
        label: "فروش فروشگاه",
        current: rangeStoreRev,
        previous: prevStoreRev,
      },
      {
        label: "سایر درآمدها",
        current: rangeOtherRev,
        previous: prevOtherRev,
      },
      {
        label: "مجموع درآمد",
        current: rangeTotalRev,
        previous: prevGameRev + prevStoreRev + prevOtherRev,
      },
    ];

    return NextResponse.json({
      crm: {
        totalCustomers,
        newCustomersToday,
        newCustomersThisMonth,
        debtorCustomersCount,
        totalCustomerDebt,
        totalCustomerPaid,
        totalGameSales,
        dailyGameIncome,
        monthlyGameIncome,
      },
      store: {
        activeProductsCount: activeProds.length,
        centralInventoryValue,
        clubInventoryValue,
        storeSalesToday,
        storeSalesThisMonth,
        grossProfit: storeGrossProfit,
        storeBuyersDebt,
        lowStockCount,
        expiringSoonCount,
      },
      finance: {
        totalRevenue,
        totalExpenses: totalOperatingExpenses,
        netProfit,
        cashRegisterBalance,
        posReceipts,
        cardToCardReceipts,
        totalReceivables: totalCustomerDebt,
        debtSettlementPayments,
      },
      charts: {
        dailyRevenueChart,
        monthlyRevenueChart,
        productSalesChart,
        gameSalesChart,
        profitLossChart,
        customerDebtChart,
        periodComparisonChart,
      },
    });
  } catch (error) {
    console.error("GET /api/dashboard error:", error);
    return NextResponse.json({ error: "خطا در دریافت اطلاعات داشبورد" }, { status: 500 });
  }
}
