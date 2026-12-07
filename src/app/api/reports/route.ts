import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  cashAccounts,
  cashTransactions,
  customers,
  customerBalances,
  expenses,
  gameSessions,
  gameTypes,
  inventoryMovements,
  invoices,
  invoiceItems,
  payments,
  products,
  productCategories,
  purchases,
  smsMessages,
  stockBalances,
  stockBatches,
  suppliers,
  users,
  warehouses,
} from "@/db/schema";
import { desc, eq, ne } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";
import { formatJalaliDateTime, parseFlexibleDate } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("reports", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const reportType = url.searchParams.get("type") ?? "customers";
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

    const inRange = (d: Date) => {
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    if (reportType === "customers") {
      const rows = await db
        .select({
          customer: customers,
          bal: customerBalances,
        })
        .from(customers)
        .leftJoin(customerBalances, eq(customers.id, customerBalances.customerId))
        .orderBy(desc(customers.createdAt));

      const data = rows
        .filter((r) => inRange(r.customer.membershipDate))
        .map((r) => ({
          code: r.customer.customerCode,
          fullName: `${r.customer.firstName} ${r.customer.lastName}`,
          phone: r.customer.phone,
          isStaff: r.customer.isStaff ? "پرسنل" : "عادی",
          membershipDate: formatJalaliDateTime(r.customer.membershipDate),
          visits: r.bal?.visitCount ?? 0,
          gameCharges: r.bal?.totalGameCharges ?? 0,
          storeCharges: r.bal?.totalStoreCharges ?? 0,
          totalPayments: r.bal?.totalPayments ?? 0,
          currentDebt: r.bal?.currentDebt ?? 0,
        }))
        .filter((r) => !q || `${r.fullName} ${r.phone} ${r.code}`.toLowerCase().includes(q));

      return NextResponse.json({
        title: "۱. لیست مشتریان باشگاه و فروشگاه",
        columns: [
          { key: "code", label: "شناسه" },
          { key: "fullName", label: "نام مشتری" },
          { key: "phone", label: "شماره تماس" },
          { key: "isStaff", label: "نوع" },
          { key: "membershipDate", label: "تاریخ عضویت" },
          { key: "visits", label: "تعداد مراجعه" },
          { key: "gameCharges", label: "هزینه بازی" },
          { key: "storeCharges", label: "خرید فروشگاه" },
          { key: "totalPayments", label: "مجموع پرداختی" },
          { key: "currentDebt", label: "مانده بدهی" },
        ],
        rows: data,
      });
    }

    if (reportType === "customer_payments" || reportType === "debt_settlements") {
      const rows = await db
        .select({
          pay: payments,
          firstName: customers.firstName,
          lastName: customers.lastName,
          phone: customers.phone,
          staffName: users.username,
        })
        .from(payments)
        .innerJoin(customers, eq(payments.customerId, customers.id))
        .innerJoin(users, eq(payments.createdBy, users.id))
        .orderBy(desc(payments.paidAt));

      const data = rows
        .filter((r) => {
          if (!inRange(r.pay.paidAt)) return false;
          if (reportType === "debt_settlements" && r.pay.targetType !== "debt_settlement") {
            return false;
          }
          return true;
        })
        .map((r) => ({
          paymentNumber: r.pay.paymentNumber,
          customerName: `${r.firstName} ${r.lastName}`,
          phone: r.phone,
          targetType: r.pay.targetType,
          method: r.pay.paymentMethod,
          amount: r.pay.amount,
          paidAt: formatJalaliDateTime(r.pay.paidAt),
          staffName: r.staffName,
          notes: r.pay.notes ?? "",
        }))
        .filter(
          (r) =>
            !q ||
            `${r.paymentNumber} ${r.customerName} ${r.phone}`.toLowerCase().includes(q)
        );

      return NextResponse.json({
        title:
          reportType === "debt_settlements"
            ? "۱۳. گزارش تسویه بدهی‌ها"
            : "۲. گزارش پرداختی مشتریان",
        columns: [
          { key: "paymentNumber", label: "شماره پرداخت" },
          { key: "customerName", label: "نام مشتری" },
          { key: "phone", label: "شماره تماس" },
          { key: "targetType", label: "بابت" },
          { key: "method", label: "روش پرداخت" },
          { key: "amount", label: "مبلغ (تومان)" },
          { key: "paidAt", label: "تاریخ و ساعت" },
          { key: "staffName", label: "ثبت‌کننده" },
          { key: "notes", label: "توضیحات" },
        ],
        rows: data,
      });
    }

    if (reportType === "customer_debts") {
      const rows = await db
        .select({
          cust: customers,
          bal: customerBalances,
        })
        .from(customerBalances)
        .innerJoin(customers, eq(customerBalances.customerId, customers.id));

      const data = rows
        .filter((r) => r.bal.currentDebt > 0)
        .map((r) => ({
          code: r.cust.customerCode,
          customerName: `${r.cust.firstName} ${r.cust.lastName}`,
          phone: r.cust.phone,
          totalDebt: r.bal.currentDebt,
          totalPaid: r.bal.totalPayments,
          debtStartedAt: formatJalaliDateTime(r.bal.debtStartedAt),
          lastPaymentAt: formatJalaliDateTime(r.bal.lastPaymentAt),
        }))
        .filter((r) => !q || `${r.customerName} ${r.phone}`.toLowerCase().includes(q));

      return NextResponse.json({
        title: "۳. گزارش بدهی مشتریان",
        columns: [
          { key: "code", label: "شناسه" },
          { key: "customerName", label: "نام مشتری" },
          { key: "phone", label: "شماره تماس" },
          { key: "totalDebt", label: "مجموع بدهی (تومان)" },
          { key: "totalPaid", label: "مجموع پرداختی قبلی" },
          { key: "debtStartedAt", label: "تاریخ ایجاد بدهی" },
          { key: "lastPaymentAt", label: "آخرین پرداخت" },
        ],
        rows: data,
      });
    }

    if (reportType === "game_sessions") {
      const rows = await db
        .select({
          gs: gameSessions,
          gameName: gameTypes.nameFa,
          firstName: customers.firstName,
          lastName: customers.lastName,
          phone: customers.phone,
          staffName: users.username,
        })
        .from(gameSessions)
        .innerJoin(gameTypes, eq(gameSessions.gameTypeId, gameTypes.id))
        .innerJoin(customers, eq(gameSessions.customerId, customers.id))
        .innerJoin(users, eq(gameSessions.createdBy, users.id))
        .orderBy(desc(gameSessions.sessionDate));

      const data = rows
        .filter((r) => inRange(r.gs.sessionDate))
        .map((r) => ({
          sessionNumber: r.gs.sessionNumber,
          customerName: `${r.firstName} ${r.lastName}`,
          phone: r.phone,
          gameName: r.gameName,
          date: formatJalaliDateTime(r.gs.sessionDate),
          duration: r.gs.durationMinutes,
          finalAmount: r.gs.finalAmount,
          paidAmount: r.gs.paidAmount,
          remainingAmount: r.gs.remainingAmount,
          status: r.gs.status,
          staffName: r.staffName,
        }))
        .filter(
          (r) =>
            !q ||
            `${r.sessionNumber} ${r.customerName} ${r.gameName}`.toLowerCase().includes(q)
        );

      return NextResponse.json({
        title: "۴. گزارش بازی‌ها",
        columns: [
          { key: "sessionNumber", label: "شماره سرویس" },
          { key: "customerName", label: "مشتری" },
          { key: "phone", label: "شماره تماس" },
          { key: "gameName", label: "نوع بازی" },
          { key: "date", label: "تاریخ" },
          { key: "duration", label: "مدت (دقیقه)" },
          { key: "finalAmount", label: "مبلغ نهایی" },
          { key: "paidAmount", label: "پرداختی" },
          { key: "remainingAmount", label: "مانده" },
          { key: "status", label: "وضعیت" },
          { key: "staffName", label: "ثبت‌کننده" },
        ],
        rows: data,
      });
    }

    if (reportType === "game_revenue") {
      const gTypes = await db.select().from(gameTypes).orderBy(gameTypes.sortOrder);
      const gsList = await db
        .select()
        .from(gameSessions)
        .where(ne(gameSessions.status, "cancelled"));

      const data = gTypes.map((gt) => {
        const items = gsList.filter((g) => g.gameCode === gt.code && inRange(g.sessionDate));
        return {
          gameName: gt.nameFa,
          sessionsCount: items.length,
          totalMinutes: items.reduce((s, i) => s + i.durationMinutes, 0),
          grossAmount: items.reduce((s, i) => s + i.basePrice, 0),
          discounts: items.reduce((s, i) => s + i.discountAmount, 0),
          netRevenue: items.reduce((s, i) => s + i.finalAmount, 0),
          paidTotal: items.reduce((s, i) => s + i.paidAmount, 0),
          debtTotal: items.reduce((s, i) => s + i.remainingAmount, 0),
        };
      });

      return NextResponse.json({
        title: "۵. گزارش درآمد خدمات بازی",
        columns: [
          { key: "gameName", label: "خدمت بازی" },
          { key: "sessionsCount", label: "تعداد سانس" },
          { key: "totalMinutes", label: "مجموع دقایق" },
          { key: "grossAmount", label: "جمع مبلغ پایه" },
          { key: "discounts", label: "تخفیف" },
          { key: "netRevenue", label: "درآمد خالص" },
          { key: "paidTotal", label: "دریافتی" },
          { key: "debtTotal", label: "بدهی باقی‌مانده" },
        ],
        rows: data,
      });
    }

    if (reportType === "product_sales" || reportType === "staff_purchases") {
      const rows = await db
        .select({
          inv: invoices,
          firstName: customers.firstName,
          lastName: customers.lastName,
          phone: customers.phone,
          sellerName: users.username,
        })
        .from(invoices)
        .innerJoin(customers, eq(invoices.customerId, customers.id))
        .innerJoin(users, eq(invoices.sellerId, users.id))
        .where(ne(invoices.status, "cancelled"))
        .orderBy(desc(invoices.invoiceDate));

      const data = rows
        .filter((r) => {
          if (!inRange(r.inv.invoiceDate)) return false;
          if (reportType === "staff_purchases" && !r.inv.isStaffSale) return false;
          return true;
        })
        .map((r) => ({
          invoiceNumber: r.inv.invoiceNumber,
          customerName: `${r.firstName} ${r.lastName}`,
          phone: r.phone,
          priceMode: r.inv.isStaffSale ? "پرسنلی" : "عادی",
          date: formatJalaliDateTime(r.inv.invoiceDate),
          subtotal: r.inv.subtotal,
          discount: r.inv.discountAmount,
          finalAmount: r.inv.finalAmount,
          cogs: r.inv.totalCogs,
          profit: r.inv.finalAmount - r.inv.totalCogs,
          paidAmount: r.inv.paidAmount,
          remainingDebt: r.inv.remainingDebt,
          sellerName: r.sellerName,
        }))
        .filter(
          (r) =>
            !q ||
            `${r.invoiceNumber} ${r.customerName} ${r.phone}`.toLowerCase().includes(q)
        );

      return NextResponse.json({
        title:
          reportType === "staff_purchases"
            ? "۱۲. گزارش خرید پرسنل"
            : "۶. گزارش فروش محصولات",
        columns: [
          { key: "invoiceNumber", label: "شماره فاکتور" },
          { key: "customerName", label: "خریدار" },
          { key: "phone", label: "تلفن" },
          { key: "priceMode", label: "تعرفه" },
          { key: "date", label: "تاریخ" },
          { key: "finalAmount", label: "مبلغ نهایی" },
          { key: "cogs", label: "بهای تمام‌شده" },
          { key: "profit", label: "سود ناخالص" },
          { key: "paidAmount", label: "پرداختی" },
          { key: "remainingDebt", label: "بدهی" },
          { key: "sellerName", label: "فروشنده" },
        ],
        rows: data,
      });
    }

    if (reportType === "product_purchases") {
      const rows = await db
        .select({
          pur: purchases,
          supplierName: suppliers.name,
          staffName: users.username,
        })
        .from(purchases)
        .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
        .innerJoin(users, eq(purchases.createdBy, users.id))
        .orderBy(desc(purchases.purchaseDate));

      const data = rows
        .filter((r) => inRange(r.pur.purchaseDate))
        .map((r) => ({
          purchaseNumber: r.pur.purchaseNumber,
          supplierName: r.supplierName,
          supplierInvoiceNo: r.pur.supplierInvoiceNo ?? "—",
          date: formatJalaliDateTime(r.pur.purchaseDate),
          subtotal: r.pur.subtotal,
          discount: r.pur.discountAmount,
          shipping: r.pur.shippingCost,
          finalAmount: r.pur.finalAmount,
          paidAmount: r.pur.paidAmount,
          remainingDebt: r.pur.remainingDebt,
          staffName: r.staffName,
        }))
        .filter(
          (r) =>
            !q ||
            `${r.purchaseNumber} ${r.supplierName}`.toLowerCase().includes(q)
        );

      return NextResponse.json({
        title: "۷. گزارش خرید محصولات",
        columns: [
          { key: "purchaseNumber", label: "شماره خرید" },
          { key: "supplierName", label: "تأمین‌کننده" },
          { key: "supplierInvoiceNo", label: "فاکتور تأمین‌کننده" },
          { key: "date", label: "تاریخ" },
          { key: "finalAmount", label: "مبلغ نهایی" },
          { key: "paidAmount", label: "پرداخت‌شده" },
          { key: "remainingDebt", label: "بدهی باقی‌مانده" },
          { key: "staffName", label: "ثبت‌کننده" },
        ],
        rows: data,
      });
    }

    if (reportType === "central_inventory" || reportType === "club_inventory") {
      const targetCode = reportType === "central_inventory" ? "central" : "game_club";
      const whs = await db.select().from(warehouses);
      const targetWh = whs.find((w) => w.code === targetCode);
      const prods = await db
        .select({
          p: products,
          catName: productCategories.nameFa,
        })
        .from(products)
        .leftJoin(productCategories, eq(products.categoryId, productCategories.id));
      const bals = await db.select().from(stockBalances);
      const batches = await db.select().from(stockBatches);

      const data = prods
        .map((r) => {
          const qty =
            bals.find((b) => b.productId === r.p.id && b.warehouseId === targetWh?.id)
              ?.quantity ?? 0;
          const batchValue = batches
            .filter(
              (bt) =>
                bt.productId === r.p.id &&
                bt.warehouseId === targetWh?.id &&
                bt.remainingQty > 0
            )
            .reduce((s, bt) => s + bt.remainingQty * bt.unitCost, 0);
          return {
            sku: r.p.sku,
            nameFa: r.p.nameFa,
            category: r.catName ?? "عمومی",
            unit: r.p.unit,
            quantity: qty,
            purchasePrice: r.p.purchasePrice,
            regularSellPrice: r.p.regularSellPrice,
            inventoryValue: batchValue > 0 ? batchValue : qty * r.p.purchasePrice,
            sellValue: qty * r.p.regularSellPrice,
          };
        })
        .filter((r) => !q || `${r.nameFa} ${r.sku}`.toLowerCase().includes(q));

      return NextResponse.json({
        title:
          reportType === "central_inventory"
            ? "۸. گزارش موجودی انبار مرکزی"
            : "۹. گزارش موجودی گیم‌کلاب",
        columns: [
          { key: "sku", label: "کد محصول" },
          { key: "nameFa", label: "نام محصول" },
          { key: "category", label: "دسته‌بندی" },
          { key: "unit", label: "واحد" },
          { key: "quantity", label: "تعداد موجودی" },
          { key: "purchasePrice", label: "قیمت خرید" },
          { key: "regularSellPrice", label: "قیمت فروش عادی" },
          { key: "inventoryValue", label: "ارزش تمام‌شده موجودی" },
          { key: "sellValue", label: "ارزش فروش موجودی" },
        ],
        rows: data,
      });
    }

    if (reportType === "inventory_transfers") {
      const rows = await db
        .select({
          mov: inventoryMovements,
          productName: products.nameFa,
          sku: products.sku,
          whName: warehouses.nameFa,
          staffName: users.username,
        })
        .from(inventoryMovements)
        .innerJoin(products, eq(inventoryMovements.productId, products.id))
        .innerJoin(warehouses, eq(inventoryMovements.warehouseId, warehouses.id))
        .innerJoin(users, eq(inventoryMovements.createdBy, users.id))
        .orderBy(desc(inventoryMovements.movementDate));

      const data = rows
        .filter(
          (r) =>
            inRange(r.mov.movementDate) &&
            ["transfer_to_club", "transfer_to_central"].includes(r.mov.movementType)
        )
        .map((r) => ({
          movementNumber: r.mov.movementNumber,
          productName: r.productName,
          sku: r.sku,
          warehouse: r.whName,
          type:
            r.mov.movementType === "transfer_to_club"
              ? "انتقال به گیم‌کلاب"
              : "بازگشت به انبار",
          quantity: r.mov.quantity,
          balanceAfter: r.mov.balanceAfter,
          date: formatJalaliDateTime(r.mov.movementDate),
          staffName: r.staffName,
          notes: r.mov.notes ?? "",
        }))
        .filter((r) => !q || `${r.productName} ${r.sku}`.toLowerCase().includes(q));

      return NextResponse.json({
        title: "۱۰. گزارش انتقال کالا",
        columns: [
          { key: "movementNumber", label: "شماره سند" },
          { key: "productName", label: "محصول" },
          { key: "sku", label: "کد" },
          { key: "warehouse", label: "انبار" },
          { key: "type", label: "نوع انتقال" },
          { key: "quantity", label: "تغییر تعداد" },
          { key: "balanceAfter", label: "مانده پس از عملیات" },
          { key: "date", label: "تاریخ و ساعت" },
          { key: "staffName", label: "ثبت‌کننده" },
          { key: "notes", label: "توضیحات" },
        ],
        rows: data,
      });
    }

    if (reportType === "product_profits") {
      const prods = await db.select().from(products);
      const items = await db
        .select({
          item: invoiceItems,
          invoiceDate: invoices.invoiceDate,
          status: invoices.status,
        })
        .from(invoiceItems)
        .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
        .where(ne(invoices.status, "cancelled"));

      const data = prods.map((p) => {
        const sold = items.filter((i) => i.item.productId === p.id && inRange(i.invoiceDate));
        const soldQty = sold.reduce((s, i) => s + i.item.quantity, 0);
        const totalRev = sold.reduce((s, i) => s + i.item.lineTotal, 0);
        const totalCogs = sold.reduce((s, i) => s + i.item.lineCogs, 0);
        const totalProfit = sold.reduce((s, i) => s + i.item.lineProfit, 0);
        const unitProfit = p.regularSellPrice - p.purchasePrice;
        const marginPct =
          p.regularSellPrice > 0
            ? Math.round((unitProfit / p.regularSellPrice) * 1000) / 10
            : 0;
        return {
          sku: p.sku,
          nameFa: p.nameFa,
          purchasePrice: p.purchasePrice,
          regularSellPrice: p.regularSellPrice,
          staffSellPrice: p.staffSellPrice,
          unitProfit,
          marginPct: `${marginPct}%`,
          soldQty,
          totalRev,
          totalCogs,
          totalProfit,
        };
      });

      return NextResponse.json({
        title: "۱۱. گزارش سود محصولات",
        columns: [
          { key: "sku", label: "کد" },
          { key: "nameFa", label: "نام محصول" },
          { key: "purchasePrice", label: "قیمت خرید" },
          { key: "regularSellPrice", label: "فروش عادی" },
          { key: "unitProfit", label: "سود واحد" },
          { key: "marginPct", label: "حاشیه سود" },
          { key: "soldQty", label: "تعداد فروش" },
          { key: "totalRev", label: "مجموع فروش" },
          { key: "totalCogs", label: "بهای تمام‌شده" },
          { key: "totalProfit", label: "سود خالص محصول" },
        ],
        rows: data,
      });
    }

    if (reportType === "expenses") {
      const rows = await db
        .select({
          exp: expenses,
          cashName: cashAccounts.nameFa,
          staffName: users.username,
        })
        .from(expenses)
        .innerJoin(cashAccounts, eq(expenses.cashAccountId, cashAccounts.id))
        .innerJoin(users, eq(expenses.createdBy, users.id))
        .where(eq(expenses.status, "active"))
        .orderBy(desc(expenses.expenseDate));

      const data = rows
        .filter((r) => inRange(r.exp.expenseDate))
        .map((r) => ({
          expenseNumber: r.exp.expenseNumber,
          title: r.exp.title,
          category: r.exp.category,
          amount: r.exp.amount,
          cashAccount: r.cashName,
          payerName: r.exp.payerName,
          date: formatJalaliDateTime(r.exp.expenseDate),
          staffName: r.staffName,
          description: r.exp.description ?? "",
        }))
        .filter((r) => !q || `${r.title} ${r.payerName}`.toLowerCase().includes(q));

      return NextResponse.json({
        title: "۱۴. گزارش هزینه‌ها",
        columns: [
          { key: "expenseNumber", label: "شماره هزینه" },
          { key: "title", label: "عنوان" },
          { key: "category", label: "دسته‌بندی" },
          { key: "amount", label: "مبلغ" },
          { key: "cashAccount", label: "صندوق / حساب" },
          { key: "payerName", label: "پرداخت‌کننده" },
          { key: "date", label: "تاریخ" },
          { key: "staffName", label: "ثبت‌کننده" },
        ],
        rows: data,
      });
    }

    if (reportType === "profit_loss") {
      const gsList = await db
        .select()
        .from(gameSessions)
        .where(ne(gameSessions.status, "cancelled"));
      const invList = await db
        .select()
        .from(invoices)
        .where(ne(invoices.status, "cancelled"));
      const expList = await db
        .select()
        .from(expenses)
        .where(eq(expenses.status, "active"));

      const gameRev = gsList
        .filter((g) => inRange(g.sessionDate))
        .reduce((s, g) => s + g.finalAmount, 0);
      const storeRev = invList
        .filter((i) => inRange(i.invoiceDate))
        .reduce((s, i) => s + i.finalAmount, 0);
      const cogs = invList
        .filter((i) => inRange(i.invoiceDate))
        .reduce((s, i) => s + i.totalCogs, 0);
      const opExp = expList
        .filter((e) => inRange(e.expenseDate))
        .reduce((s, e) => s + e.amount, 0);

      const grossProfit = gameRev + storeRev - cogs;
      const netProfit = grossProfit - opExp;

      return NextResponse.json({
        title: "۱۵. گزارش سود و زیان",
        columns: [
          { key: "item", label: "سرفصل" },
          { key: "amount", label: "مبلغ (تومان)" },
        ],
        rows: [
          { item: "درآمد خدمات بازی", amount: gameRev },
          { item: "درآمد فروش محصولات فروشگاه", amount: storeRev },
          { item: "جمع کل درآمد عملیاتی", amount: gameRev + storeRev },
          { item: "کسر: بهای تمام‌شده کالای فروش‌رفته (COGS)", amount: -cogs },
          { item: "سود ناخالص", amount: grossProfit },
          { item: "کسر: هزینه‌های عملیاتی", amount: -opExp },
          { item: "سود / زیان خالص دوره", amount: netProfit },
        ],
      });
    }

    if (reportType === "staff_performance") {
      const allUsers = await db.select().from(users);
      const allCusts = await db.select().from(customers);
      const allInvs = await db
        .select()
        .from(invoices)
        .where(ne(invoices.status, "cancelled"));
      const allPays = await db.select().from(payments);
      const allMovs = await db.select().from(inventoryMovements);
      const allExps = await db.select().from(expenses);
      const allSms = await db.select().from(smsMessages);

      const data = allUsers.map((u) => {
        const custCount = allCusts.filter(
          (c) => c.createdBy === u.id && inRange(c.createdAt)
        ).length;
        const invs = allInvs.filter((i) => i.sellerId === u.id && inRange(i.invoiceDate));
        const pays = allPays.filter(
          (p) => p.createdBy === u.id && !p.isRefund && inRange(p.paidAt)
        );
        const transfers = allMovs.filter(
          (m) =>
            m.createdBy === u.id &&
            m.referenceType === "transfer" &&
            m.quantity > 0 &&
            inRange(m.movementDate)
        ).length;
        const exps = allExps.filter(
          (e) => e.createdBy === u.id && inRange(e.expenseDate)
        ).length;
        const smsCount = allSms.filter(
          (s) => s.sentBy === u.id && inRange(s.sentAt)
        ).length;
        return {
          username: u.username,
          fullName: u.fullName ?? u.username,
          customersCreated: custCount,
          invoicesCount: invs.length,
          totalSales: invs.reduce((s, i) => s + i.finalAmount, 0),
          cashCollected: pays
            .filter((p) => p.paymentMethod === "cash")
            .reduce((s, p) => s + p.amount, 0),
          posCollected: pays
            .filter((p) => p.paymentMethod === "pos")
            .reduce((s, p) => s + p.amount, 0),
          cardCollected: pays
            .filter((p) => p.paymentMethod === "card_to_card")
            .reduce((s, p) => s + p.amount, 0),
          transfersCount: transfers,
          expensesCount: exps,
          smsSent: smsCount,
        };
      });

      return NextResponse.json({
        title: "۱۶. گزارش عملکرد کاربران و پرسنل",
        columns: [
          { key: "username", label: "نام کاربری" },
          { key: "fullName", label: "نام" },
          { key: "customersCreated", label: "ثبت مشتری" },
          { key: "invoicesCount", label: "تعداد فاکتور" },
          { key: "totalSales", label: "مجموع فروش" },
          { key: "cashCollected", label: "دریافت نقدی" },
          { key: "posCollected", label: "دریافت کارتخوان" },
          { key: "cardCollected", label: "کارت به کارت" },
          { key: "transfersCount", label: "انتقال کالا" },
          { key: "expensesCount", label: "ثبت هزینه" },
          { key: "smsSent", label: "ارسال پیامک" },
        ],
        rows: data,
      });
    }

    if (reportType === "cash_accounts") {
      const accts = await db.select().from(cashAccounts).orderBy(cashAccounts.sortOrder);
      const txs = await db.select().from(cashTransactions);

      const data = accts.map((a) => {
        const acctTxs = txs.filter((t) => t.cashAccountId === a.id && inRange(t.txDate));
        const totalIn = acctTxs
          .filter((t) => t.direction === "in")
          .reduce((s, t) => s + t.amount, 0);
        const totalOut = acctTxs
          .filter((t) => t.direction === "out")
          .reduce((s, t) => s + t.amount, 0);
        return {
          code: a.code,
          nameFa: a.nameFa,
          accountType: a.accountType,
          totalIn,
          totalOut,
          netPeriod: totalIn - totalOut,
          currentBalance: a.currentBalance,
        };
      });

      return NextResponse.json({
        title: "۱۷. گزارش صندوق‌ها و حساب‌های بانکی",
        columns: [
          { key: "code", label: "کد حساب" },
          { key: "nameFa", label: "عنوان صندوق / حساب" },
          { key: "totalIn", label: "ورودی دوره" },
          { key: "totalOut", label: "خروجی دوره" },
          { key: "netPeriod", label: "خالص دوره" },
          { key: "currentBalance", label: "موجودی فعلی" },
        ],
        rows: data,
      });
    }

    return NextResponse.json({ error: "نوع گزارش نامعتبر است" }, { status: 400 });
  } catch (error) {
    console.error("GET /api/reports error:", error);
    return NextResponse.json({ error: "خطا در تولید گزارش" }, { status: 500 });
  }
}
