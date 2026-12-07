import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  customerBalances,
  invoiceItems,
  invoices,
  productCategories,
  products,
  stockBalances,
  warehouses,
} from "@/db/schema";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  createBalancedJournal,
} from "@/lib/accounting";
import { deductSaleFromGameClub } from "@/lib/inventory";
import { createNotification } from "@/lib/notifications";
import { ensureOnlineStoreSellerId, type PortalCustomer } from "@/lib/customer-auth";

export async function listStoreCatalog() {
  const clubWh = await db
    .select()
    .from(warehouses)
    .where(eq(warehouses.code, "game_club"))
    .limit(1);
  const warehouseId = clubWh[0]?.id ?? null;

  const rows = await db
    .select({
      id: products.id,
      sku: products.sku,
      nameFa: products.nameFa,
      imageUrl: products.imageUrl,
      unit: products.unit,
      price: products.regularSellPrice,
      staffPrice: products.staffSellPrice,
      description: products.description,
      categoryId: products.categoryId,
      categoryName: productCategories.nameFa,
      stockQty: warehouseId
        ? sql<number>`COALESCE((
            SELECT ${stockBalances.quantity}
            FROM ${stockBalances}
            WHERE ${stockBalances.productId} = ${products.id}
              AND ${stockBalances.warehouseId} = ${warehouseId}
            LIMIT 1
          ), 0)`
        : sql<number>`0`,
    })
    .from(products)
    .leftJoin(productCategories, eq(productCategories.id, products.categoryId))
    .where(and(eq(products.isActive, true), isNull(products.deletedAt)))
    .orderBy(productCategories.sortOrder, products.nameFa);

  return rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    nameFa: row.nameFa,
    imageUrl: row.imageUrl,
    unit: row.unit,
    price: Number(row.price),
    staffPrice: Number(row.staffPrice),
    description: row.description,
    categoryId: row.categoryId,
    categoryName: row.categoryName || "عمومی",
    stockQty: Number(row.stockQty || 0),
  }));
}

export async function placeStoreOrder(input: {
  customer: PortalCustomer;
  items: Array<{ productId: number; quantity: number }>;
  notes?: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  if (!input.items.length) throw new Error("سبد خرید خالی است");
  const sellerId = await ensureOnlineStoreSellerId();
  const invoiceDate = new Date();

  const created = await db.transaction(async (tx) => {
    const [prevBal] = await tx
      .select()
      .from(customerBalances)
      .where(eq(customerBalances.customerId, input.customer.id))
      .limit(1);
    const hadDebtBefore = (prevBal?.currentDebt ?? 0) > 0;

    let subtotal = 0;
    const pricedLines: Array<{
      productId: number;
      nameFa: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }> = [];

    for (const item of input.items) {
      const productId = Number(item.productId);
      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isInteger(productId) || quantity <= 0) {
        throw new Error("تعداد محصول نامعتبر است");
      }
      const [prod] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.isActive, true), isNull(products.deletedAt)))
        .limit(1);
      if (!prod) throw new Error("محصول یافت نشد یا غیرفعال است");

      const unitPrice = input.customer.isStaff
        ? Number(prod.staffSellPrice)
        : Number(prod.regularSellPrice);
      const lineTotal = unitPrice * quantity;
      subtotal += lineTotal;
      pricedLines.push({
        productId: prod.id,
        nameFa: prod.nameFa,
        quantity,
        unitPrice,
        lineTotal,
      });
    }

    const finalAmount = subtotal;
    const invoiceNumber = makeDocNumber("INV");
    const notes =
      input.notes?.trim() ||
      `سفارش آنلاین اپلیکیشن مشتری - ${input.customer.fullName}`;

    const [invRow] = await tx
      .insert(invoices)
      .values({
        invoiceNumber,
        customerId: input.customer.id,
        isStaffSale: input.customer.isStaff,
        subtotal,
        discountAmount: 0,
        finalAmount,
        paidAmount: 0,
        remainingDebt: finalAmount,
        totalCogs: 0,
        status: "unpaid",
        notes,
        sellerId,
        invoiceDate,
        idempotencyKey: `store-${input.customer.id}-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}`,
      })
      .returning();

    let totalCogs = 0;
    for (const pl of pricedLines) {
      const { totalCogs: lineCogs, avgUnitCost } = await deductSaleFromGameClub(tx, {
        productId: pl.productId,
        quantity: pl.quantity,
        invoiceId: invRow.id,
        invoiceNumber,
        saleDate: invoiceDate,
        createdBy: sellerId,
      });
      totalCogs += lineCogs;
      await tx.insert(invoiceItems).values({
        invoiceId: invRow.id,
        productId: pl.productId,
        productNameSnapshot: pl.nameFa,
        quantity: pl.quantity,
        unitPriceSnapshot: pl.unitPrice,
        unitCostSnapshot: avgUnitCost,
        lineTotal: pl.lineTotal,
        lineCogs,
        lineProfit: pl.lineTotal - lineCogs,
      });
    }

    await tx.update(invoices).set({ totalCogs }).where(eq(invoices.id, invRow.id));

    await appendCustomerLedger(tx, {
      customerId: input.customer.id,
      txType: "invoice_charge",
      direction: "debit",
      amount: finalAmount,
      invoiceId: invRow.id,
      description: `سفارش آنلاین - فاکتور ${invoiceNumber}`,
      txDate: invoiceDate,
      createdBy: sellerId,
      incrementVisit: true,
      chargeKind: "store",
    });

    await createBalancedJournal(tx, {
      journalDate: invoiceDate,
      description: `سفارش آنلاین فاکتور ${invoiceNumber} - ${input.customer.fullName}`,
      referenceType: "invoice",
      referenceId: invRow.id,
      createdBy: sellerId,
      lines: [
        { accountCode: "1020", debit: finalAmount, memo: "بدهی سفارش آنلاین" },
        { accountCode: "4020", credit: subtotal, memo: "درآمد فروش آنلاین" },
      ],
    });

    if (totalCogs > 0) {
      await createBalancedJournal(tx, {
        journalDate: invoiceDate,
        description: `بهای تمام‌شده سفارش آنلاین ${invoiceNumber}`,
        referenceType: "invoice_cogs",
        referenceId: invRow.id,
        createdBy: sellerId,
        lines: [
          { accountCode: "5010", debit: totalCogs, memo: "بهای تمام‌شده کالا" },
          { accountCode: "1030", credit: totalCogs, memo: "کاهش موجودی گیم‌کلاب" },
        ],
      });
    }

    await createNotification(tx, {
      type: hadDebtBefore ? "debt_increased" : "new_debt",
      title: "سفارش آنلاین جدید",
      message: `سفارش آنلاین ${invoiceNumber} به مبلغ ${finalAmount.toLocaleString("fa-IR")} تومان برای «${input.customer.fullName}» ثبت و از انبار گیم‌کلاب کسر شد.`,
      severity: "info",
      entityType: "invoice",
      entityId: invRow.id,
    });

    await recordAuditLog(tx, {
      userId: sellerId,
      username: "online_store",
      action: "create_online_order",
      module: "invoices",
      entityType: "invoice",
      entityId: invRow.id,
      afterData: {
        invoiceNumber,
        customerId: input.customer.id,
        finalAmount,
        totalCogs,
        channel: "customer_app",
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      description: `ثبت سفارش آنلاین ${invoiceNumber}`,
    });

    return {
      id: invRow.id,
      invoiceNumber,
      finalAmount,
      status: invRow.status,
      invoiceDate: invRow.invoiceDate,
      itemCount: pricedLines.length,
    };
  });

  return created;
}

export async function listCustomerOrders(customerId: number) {
  const rows = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.customerId, customerId), isNull(invoices.deletedAt)))
    .orderBy(desc(invoices.invoiceDate), desc(invoices.id))
    .limit(50);

  const ids = rows.map((r) => r.id);
  const items =
    ids.length === 0
      ? []
      : await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, ids));

  return rows.map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    finalAmount: Number(inv.finalAmount),
    paidAmount: Number(inv.paidAmount),
    remainingDebt: Number(inv.remainingDebt),
    status: inv.status,
    notes: inv.notes,
    invoiceDate: inv.invoiceDate,
    items: items
      .filter((it) => it.invoiceId === inv.id)
      .map((it) => ({
        productName: it.productNameSnapshot,
        quantity: it.quantity,
        unitPrice: Number(it.unitPriceSnapshot),
        lineTotal: Number(it.lineTotal),
      })),
  }));
}
