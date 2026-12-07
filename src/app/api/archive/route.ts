import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  expenses,
  gameSessions,
  gameTypes,
  invoiceItems,
  invoices,
  manualIncomes,
  payments,
  productCategories,
  products,
  purchaseItems,
  purchases,
  smsTemplates,
  stockBalances,
  suppliers,
  users,
  warehouses,
} from "@/db/schema";
import { eq, inArray, isNotNull } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { parseFlexibleDate } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export interface ArchivedItemDto {
  uid: string;
  entityType:
    | "invoice"
    | "game_session"
    | "product"
    | "product_category"
    | "customer"
    | "expense"
    | "purchase"
    | "supplier"
    | "manual_income"
    | "sms_template";
  entityTypeFa: string;
  entityId: number;
  codeOrNumber: string;
  title: string;
  subtitle: string;
  amount: number | null;
  deletedAt: string;
  deletedBy: number | null;
  deletedByName: string;
  deleteReason: string;
  canRestore: boolean;
  details: Record<string, unknown>;
}

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("archive", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const entityTypeFilter = url.searchParams.get("entityType") ?? "";
    const deletedByFilter = url.searchParams.get("deletedBy")
      ? Number(url.searchParams.get("deletedBy"))
      : null;
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

    const allUsers = await db
      .select({ id: users.id, username: users.username, fullName: users.fullName })
      .from(users);
    const userMap = new Map<number, string>();
    for (const u of allUsers) {
      userMap.set(u.id, u.fullName ? `${u.fullName} (${u.username})` : u.username);
    }
    const getUserName = (id: number | null | undefined) =>
      id ? userMap.get(id) ?? `کاربر #${id}` : "سیستم / نامشخص";

    const items: ArchivedItemDto[] = [];

    // 1. Deleted / Cancelled Invoices
    const delInvoices = await db
      .select({
        inv: invoices,
        customerFirstName: customers.firstName,
        customerLastName: customers.lastName,
        customerPhone: customers.phone,
        customerCode: customers.customerCode,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(isNotNull(invoices.deletedAt));

    const delInvIds = delInvoices.map((r) => r.inv.id);
    const delInvItems =
      delInvIds.length > 0
        ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, delInvIds))
        : [];
    const delInvPays =
      delInvIds.length > 0
        ? await db.select().from(payments).where(inArray(payments.invoiceId, delInvIds))
        : [];

    for (const r of delInvoices) {
      const inv = r.inv;
      const dAt = inv.deletedAt ?? inv.cancelledAt ?? inv.createdAt;
      const lineItems = delInvItems.filter((i) => i.invoiceId === inv.id);
      const pays = delInvPays.filter((p) => p.invoiceId === inv.id);
      items.push({
        uid: `invoice-${inv.id}`,
        entityType: "invoice",
        entityTypeFa: "فاکتور فروش",
        entityId: inv.id,
        codeOrNumber: inv.invoiceNumber,
        title: `فاکتور ${inv.invoiceNumber} — ${r.customerFirstName ?? ""} ${r.customerLastName ?? ""}`,
        subtitle: `تلفن: ${r.customerPhone ?? "—"} | فروشنده: ${getUserName(inv.sellerId)} | اقلام: ${lineItems.length}`,
        amount: inv.finalAmount,
        deletedAt: dAt.toISOString(),
        deletedBy: inv.deletedBy ?? inv.cancelledBy ?? null,
        deletedByName: getUserName(inv.deletedBy ?? inv.cancelledBy),
        deleteReason: inv.deleteReason ?? inv.cancelReason ?? "—",
        canRestore: false,
        details: {
          شماره_فاکتور: inv.invoiceNumber,
          مشتری: `${r.customerFirstName ?? ""} ${r.customerLastName ?? ""} (${r.customerCode ?? ""})`,
          شماره_تماس: r.customerPhone,
          تعرفه_پرسنلی: inv.isStaffSale ? "بله" : "خیر",
          جمع_کل: inv.subtotal,
          تخفیف: inv.discountAmount,
          مبلغ_نهایی: inv.finalAmount,
          مبلغ_پرداختی: inv.paidAmount,
          بدهی_اولیه: inv.remainingDebt,
          بهای_تمام_شده: inv.totalCogs,
          فروشنده: getUserName(inv.sellerId),
          تاریخ_صدور: inv.invoiceDate,
          توضیحات: inv.notes,
          اقلام_فاکتور: lineItems.map((li) => ({
            نام_محصول: li.productNameSnapshot,
            تعداد: li.quantity,
            قیمت_واحد: li.unitPriceSnapshot,
            جمع_ردیف: li.lineTotal,
          })),
          تراکنش‌های_پرداخت_و_استرداد: pays.map((p) => ({
            شماره: p.paymentNumber,
            روش: p.paymentMethod,
            مبلغ: p.amount,
            نوع: p.isRefund ? "استرداد" : "پرداخت",
          })),
        },
      });
    }

    // 2. Deleted / Cancelled Game Sessions
    const delGames = await db
      .select({
        gs: gameSessions,
        gameName: gameTypes.nameFa,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
      })
      .from(gameSessions)
      .leftJoin(gameTypes, eq(gameSessions.gameTypeId, gameTypes.id))
      .leftJoin(customers, eq(gameSessions.customerId, customers.id))
      .where(isNotNull(gameSessions.deletedAt));

    for (const r of delGames) {
      const gs = r.gs;
      const dAt = gs.deletedAt ?? gs.cancelledAt ?? gs.createdAt;
      items.push({
        uid: `game_session-${gs.id}`,
        entityType: "game_session",
        entityTypeFa: "سرویس بازی",
        entityId: gs.id,
        codeOrNumber: gs.sessionNumber,
        title: `بازی ${r.gameName ?? gs.gameCode} (${gs.sessionNumber}) — ${r.firstName ?? ""} ${r.lastName ?? ""}`,
        subtitle: `مدت: ${gs.durationMinutes} دقیقه (${gs.startTime} تا ${gs.endTime}) | ثبت‌کننده: ${getUserName(gs.createdBy)}`,
        amount: gs.finalAmount,
        deletedAt: dAt.toISOString(),
        deletedBy: gs.deletedBy ?? gs.cancelledBy ?? null,
        deletedByName: getUserName(gs.deletedBy ?? gs.cancelledBy),
        deleteReason: gs.deleteReason ?? gs.cancelReason ?? "—",
        canRestore: false,
        details: {
          شماره_سرویس: gs.sessionNumber,
          نوع_بازی: r.gameName ?? gs.gameCode,
          مشتری: `${r.firstName ?? ""} ${r.lastName ?? ""}`,
          شماره_تماس: r.phone,
          تاریخ_بازی: gs.sessionDate,
          ساعت_شروع: gs.startTime,
          ساعت_پایان: gs.endTime,
          مدت_دقیقه: gs.durationMinutes,
          تعداد_نفرات: gs.playerCount,
          قیمت_پایه: gs.basePrice,
          تخفیف: gs.discountAmount,
          مبلغ_نهایی: gs.finalAmount,
          مبلغ_پرداختی: gs.paidAmount,
          مانده_قبلی: gs.remainingAmount,
          ثبت_کننده: getUserName(gs.createdBy),
          توضیحات: gs.notes,
        },
      });
    }

    // 3. Deleted Products
    const delProducts = await db
      .select({
        prod: products,
        catName: productCategories.nameFa,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
      .where(isNotNull(products.deletedAt));

    const whs = await db.select().from(warehouses);
    const centralWhId = whs.find((w) => w.code === "central")?.id;
    const clubWhId = whs.find((w) => w.code === "game_club")?.id;
    const allStock = await db.select().from(stockBalances);

    for (const r of delProducts) {
      const p = r.prod;
      const cQty =
        allStock.find((b) => b.productId === p.id && b.warehouseId === centralWhId)
          ?.quantity ?? 0;
      const gQty =
        allStock.find((b) => b.productId === p.id && b.warehouseId === clubWhId)
          ?.quantity ?? 0;

      items.push({
        uid: `product-${p.id}`,
        entityType: "product",
        entityTypeFa: "محصول",
        entityId: p.id,
        codeOrNumber: p.sku,
        title: `${p.nameFa} (${p.sku})`,
        subtitle: `دسته: ${r.catName ?? "—"} | موجودی کل: ${cQty + gQty} ${p.unit} | فروش عادی: ${p.regularSellPrice.toLocaleString("en-US")}`,
        amount: p.regularSellPrice,
        deletedAt: p.deletedAt!.toISOString(),
        deletedBy: p.deletedBy ?? null,
        deletedByName: getUserName(p.deletedBy),
        deleteReason: p.deleteReason ?? "—",
        canRestore: true,
        details: {
          کد_محصول: p.sku,
          بارکد: p.barcode,
          نام_محصول: p.nameFa,
          دسته‌بندی: r.catName ?? "بدون دسته‌بندی",
          واحد: p.unit,
          قیمت_خرید: p.purchasePrice,
          قیمت_فروش_عادی: p.regularSellPrice,
          قیمت_فروش_پرسنلی: p.staffSellPrice,
          موجودی_انبار_مرکزی: cQty,
          موجودی_گیم_کلاب: gQty,
          حداقل_هشدار: p.minStockAlert,
          تاریخ_انقضا: p.nearestExpiryDate,
          توضیحات: p.description,
        },
      });
    }

    // 4. Deleted Product Categories
    const delCats = await db
      .select()
      .from(productCategories)
      .where(isNotNull(productCategories.deletedAt));

    for (const c of delCats) {
      items.push({
        uid: `product_category-${c.id}`,
        entityType: "product_category",
        entityTypeFa: "دسته‌بندی محصول",
        entityId: c.id,
        codeOrNumber: `CAT-${c.id}`,
        title: c.nameFa,
        subtitle: c.description ?? "دسته‌بندی محصولات فروشگاه",
        amount: null,
        deletedAt: c.deletedAt!.toISOString(),
        deletedBy: c.deletedBy ?? null,
        deletedByName: getUserName(c.deletedBy),
        deleteReason: c.deleteReason ?? "—",
        canRestore: true,
        details: {
          شناسه: c.id,
          نام_دسته‌بندی: c.nameFa,
          توضیحات: c.description,
          تاریخ_ایجاد: c.createdAt,
        },
      });
    }

    // 5. Deleted Customers
    const delCustomers = await db
      .select({
        cust: customers,
        bal: customerBalances,
      })
      .from(customers)
      .leftJoin(customerBalances, eq(customers.id, customerBalances.customerId))
      .where(isNotNull(customers.deletedAt));

    for (const r of delCustomers) {
      const c = r.cust;
      items.push({
        uid: `customer-${c.id}`,
        entityType: "customer",
        entityTypeFa: "مشتری باشگاه",
        entityId: c.id,
        codeOrNumber: c.customerCode,
        title: `${c.firstName} ${c.lastName} (${c.customerCode})`,
        subtitle: `تلفن: ${c.phone} | مراجعه: ${r.bal?.visitCount ?? 0} | بدهی: ${(r.bal?.currentDebt ?? 0).toLocaleString("en-US")}`,
        amount: r.bal?.currentDebt ?? 0,
        deletedAt: c.deletedAt!.toISOString(),
        deletedBy: c.deletedBy ?? null,
        deletedByName: getUserName(c.deletedBy),
        deleteReason: c.deleteReason ?? "—",
        canRestore: true,
        details: {
          کد_مشتری: c.customerCode,
          نام: c.firstName,
          نام_خانوادگی: c.lastName,
          شماره_تماس: c.phone,
          تاریخ_عضویت: c.membershipDate,
          تعداد_مراجعه: r.bal?.visitCount ?? 0,
          مجموع_هزینه_بازی: r.bal?.totalGameCharges ?? 0,
          مجموع_خرید_فروشگاه: r.bal?.totalStoreCharges ?? 0,
          مجموع_پرداخت‌ها: r.bal?.totalPayments ?? 0,
          بدهی_فعلی: r.bal?.currentDebt ?? 0,
          اعتبار_بستانکاری: r.bal?.creditBalance ?? 0,
          منبع_آشنایی: c.referralSource,
          پرسنل: c.isStaff ? "بله" : "خیر",
          توضیحات: c.notes,
        },
      });
    }

    // 6. Deleted Expenses
    const delExpenses = await db
      .select()
      .from(expenses)
      .where(isNotNull(expenses.deletedAt));

    for (const e of delExpenses) {
      items.push({
        uid: `expense-${e.id}`,
        entityType: "expense",
        entityTypeFa: "هزینه",
        entityId: e.id,
        codeOrNumber: e.expenseNumber,
        title: `${e.title} (${e.expenseNumber})`,
        subtitle: `دسته‌بندی: ${e.category} | پرداخت‌کننده: ${e.payerName}`,
        amount: e.amount,
        deletedAt: e.deletedAt!.toISOString(),
        deletedBy: e.deletedBy ?? null,
        deletedByName: getUserName(e.deletedBy),
        deleteReason: e.deleteReason ?? "—",
        canRestore: false,
        details: {
          شماره_هزینه: e.expenseNumber,
          عنوان: e.title,
          دسته‌بندی: e.category,
          مبلغ: e.amount,
          روش_پرداخت: e.paymentMethod,
          پرداخت_کننده: e.payerName,
          تاریخ_هزینه: e.expenseDate,
          ثبت_کننده: getUserName(e.createdBy),
          توضیحات: e.description,
        },
      });
    }

    // 7. Deleted Purchases
    const delPurchases = await db
      .select({
        pur: purchases,
        supplierName: suppliers.name,
      })
      .from(purchases)
      .leftJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .where(isNotNull(purchases.deletedAt));

    const delPurIds = delPurchases.map((r) => r.pur.id);
    const delPurItems =
      delPurIds.length > 0
        ? await db
            .select({
              item: purchaseItems,
              productName: products.nameFa,
            })
            .from(purchaseItems)
            .leftJoin(products, eq(purchaseItems.productId, products.id))
            .where(inArray(purchaseItems.purchaseId, delPurIds))
        : [];

    for (const r of delPurchases) {
      const p = r.pur;
      const pItems = delPurItems.filter((pi) => pi.item.purchaseId === p.id);
      items.push({
        uid: `purchase-${p.id}`,
        entityType: "purchase",
        entityTypeFa: "فاکتور خرید کالا",
        entityId: p.id,
        codeOrNumber: p.purchaseNumber,
        title: `خرید ${p.purchaseNumber} — ${r.supplierName ?? ""}`,
        subtitle: `اقلام: ${pItems.length} | ثبت‌کننده: ${getUserName(p.createdBy)}`,
        amount: p.finalAmount,
        deletedAt: p.deletedAt!.toISOString(),
        deletedBy: p.deletedBy ?? null,
        deletedByName: getUserName(p.deletedBy),
        deleteReason: p.deleteReason ?? "—",
        canRestore: false,
        details: {
          شماره_خرید: p.purchaseNumber,
          تأمین_کننده: r.supplierName,
          شماره_فاکتور_تأمین_کننده: p.supplierInvoiceNo,
          جمع_کل: p.subtotal,
          تخفیف: p.discountAmount,
          هزینه_حمل: p.shippingCost,
          مبلغ_نهایی: p.finalAmount,
          پرداخت_شده: p.paidAmount,
          بدهی_قبلی: p.remainingDebt,
          تاریخ_خرید: p.purchaseDate,
          اقلام: pItems.map((pi) => ({
            محصول: pi.productName ?? pi.item.productId,
            تعداد: pi.item.quantity,
            قیمت_واحد: pi.item.unitCost,
            جمع: pi.item.lineTotal,
          })),
        },
      });
    }

    // 8. Deleted Suppliers
    const delSuppliers = await db
      .select()
      .from(suppliers)
      .where(isNotNull(suppliers.deletedAt));

    for (const s of delSuppliers) {
      items.push({
        uid: `supplier-${s.id}`,
        entityType: "supplier",
        entityTypeFa: "تأمین‌کننده",
        entityId: s.id,
        codeOrNumber: `SUP-${s.id}`,
        title: s.name,
        subtitle: `تلفن: ${s.phone} | کل خرید: ${s.totalPurchased.toLocaleString("en-US")}`,
        amount: s.totalPurchased,
        deletedAt: s.deletedAt!.toISOString(),
        deletedBy: s.deletedBy ?? null,
        deletedByName: getUserName(s.deletedBy),
        deleteReason: s.deleteReason ?? "—",
        canRestore: true,
        details: {
          شناسه: s.id,
          نام: s.name,
          شماره_تماس: s.phone,
          آدرس: s.address,
          کل_خرید: s.totalPurchased,
          کل_پرداختی: s.totalPaid,
          توضیحات: s.notes,
        },
      });
    }

    // 9. Deleted Manual Incomes
    const delIncomes = await db
      .select()
      .from(manualIncomes)
      .where(isNotNull(manualIncomes.deletedAt));

    for (const inc of delIncomes) {
      items.push({
        uid: `manual_income-${inc.id}`,
        entityType: "manual_income",
        entityTypeFa: "درآمد متفرقه",
        entityId: inc.id,
        codeOrNumber: inc.incomeNumber,
        title: `${inc.title} (${inc.incomeNumber})`,
        subtitle: `دسته‌بندی: ${inc.category} | روش: ${inc.paymentMethod}`,
        amount: inc.amount,
        deletedAt: inc.deletedAt!.toISOString(),
        deletedBy: inc.deletedBy ?? null,
        deletedByName: getUserName(inc.deletedBy),
        deleteReason: inc.deleteReason ?? "—",
        canRestore: false,
        details: {
          شماره_درآمد: inc.incomeNumber,
          عنوان: inc.title,
          دسته‌بندی: inc.category,
          مبلغ: inc.amount,
          روش_دریافت: inc.paymentMethod,
          تاریخ: inc.incomeDate,
          توضیحات: inc.description,
        },
      });
    }

    // 10. Deleted SMS Templates
    const delTpls = await db
      .select()
      .from(smsTemplates)
      .where(isNotNull(smsTemplates.deletedAt));

    for (const t of delTpls) {
      items.push({
        uid: `sms_template-${t.id}`,
        entityType: "sms_template",
        entityTypeFa: "الگوی پیامک",
        entityId: t.id,
        codeOrNumber: `TPL-${t.id}`,
        title: t.title,
        subtitle: t.body.slice(0, 80),
        amount: null,
        deletedAt: t.deletedAt!.toISOString(),
        deletedBy: t.deletedBy ?? null,
        deletedByName: getUserName(t.deletedBy),
        deleteReason: t.deleteReason ?? "—",
        canRestore: true,
        details: {
          عنوان: t.title,
          دسته‌بندی: t.category,
          متن_پیامک: t.body,
        },
      });
    }

    // Compute counts before filtering
    const countsByType: Record<string, number> = {};
    for (const it of items) {
      countsByType[it.entityType] = (countsByType[it.entityType] ?? 0) + 1;
    }

    // Apply filters
    const filtered = items
      .filter((it) => {
        if (entityTypeFilter && it.entityType !== entityTypeFilter) return false;
        if (deletedByFilter && it.deletedBy !== deletedByFilter) return false;
        const d = new Date(it.deletedAt);
        if (startDate && d < startDate) return false;
        if (endDate && d > endDate) return false;
        if (q) {
          const hay = `${it.codeOrNumber} ${it.title} ${it.subtitle} ${it.deleteReason} ${it.deletedByName} ${JSON.stringify(it.details)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime());

    return NextResponse.json({
      items: filtered,
      totalCount: items.length,
      countsByType,
      staffUsers: allUsers,
    });
  } catch (error) {
    console.error("GET /api/archive error:", error);
    return NextResponse.json({ error: "خطا در دریافت بایگانی حذف‌شده‌ها" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("archive", "edit");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const entityType = String(body.entityType ?? "");
    const entityId = Number(body.entityId);
    const meta = await getRequestMeta(req);

    if (!Number.isInteger(entityId) || entityId <= 0) {
      return NextResponse.json({ error: "شناسه مورد نامعتبر است" }, { status: 400 });
    }

    await db.transaction(async (tx) => {
      if (entityType === "product") {
        await tx
          .update(products)
          .set({
            isActive: true,
            deletedAt: null,
            deletedBy: null,
            deleteReason: null,
            updatedAt: new Date(),
          })
          .where(eq(products.id, entityId));
      } else if (entityType === "product_category") {
        await tx
          .update(productCategories)
          .set({
            isActive: true,
            deletedAt: null,
            deletedBy: null,
            deleteReason: null,
          })
          .where(eq(productCategories.id, entityId));
      } else if (entityType === "customer") {
        await tx
          .update(customers)
          .set({
            deletedAt: null,
            deletedBy: null,
            deleteReason: null,
            updatedAt: new Date(),
          })
          .where(eq(customers.id, entityId));
      } else if (entityType === "supplier") {
        await tx
          .update(suppliers)
          .set({
            deletedAt: null,
            deletedBy: null,
            deleteReason: null,
          })
          .where(eq(suppliers.id, entityId));
      } else if (entityType === "sms_template") {
        await tx
          .update(smsTemplates)
          .set({
            isActive: true,
            deletedAt: null,
            deletedBy: null,
            deleteReason: null,
          })
          .where(eq(smsTemplates.id, entityId));
      } else {
        throw new Error(
          "اسناد مالی و فاکتورهای برگشت‌خورده جهت حفظ تراز حسابداری قابل بازیابی مستقیم نیستند و به‌صورت سند بایگانی نگهداری می‌شوند"
        );
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "restore_from_archive",
        module: "archive",
        entityType,
        entityId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `بازیابی ${entityType} شماره ${entityId} از بایگانی حذف‌شده‌ها`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "مورد انتخاب‌شده با موفقیت از بایگانی بازیابی شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در بازیابی از بایگانی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
