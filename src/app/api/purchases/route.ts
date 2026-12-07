import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  purchases,
  purchaseItems,
  suppliers,
  products,
  supplierPayments,
  users,
} from "@/db/schema";
import { desc, eq, isNull, sql } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
} from "@/lib/accounting";
import { receivePurchaseToCentral } from "@/lib/inventory";
import { parseFlexibleDate, parseTomanInt, toEnglishDigits } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("purchases", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const supplierId = url.searchParams.get("supplierId")
      ? Number(url.searchParams.get("supplierId"))
      : null;
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);

    const rows = await db
      .select({
        purchase: purchases,
        supplierName: suppliers.name,
        supplierPhone: suppliers.phone,
        staffName: users.username,
      })
      .from(purchases)
      .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .innerJoin(users, eq(purchases.createdBy, users.id))
      .where(isNull(purchases.deletedAt))
      .orderBy(desc(purchases.purchaseDate), desc(purchases.id));

    const itemsRows = await db
      .select({
        item: purchaseItems,
        productName: products.nameFa,
        productSku: products.sku,
        productUnit: products.unit,
      })
      .from(purchaseItems)
      .innerJoin(products, eq(purchaseItems.productId, products.id));

    const filtered = rows
      .filter((r) => {
        if (supplierId && r.purchase.supplierId !== supplierId) return false;
        if (startDate && r.purchase.purchaseDate < startDate) return false;
        if (endDate && r.purchase.purchaseDate > endDate) return false;
        if (q) {
          const text = `${r.purchase.purchaseNumber} ${r.purchase.supplierInvoiceNo ?? ""} ${r.supplierName} ${r.supplierPhone}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .map((r) => ({
        ...r.purchase,
        supplierName: r.supplierName,
        supplierPhone: r.supplierPhone,
        staffName: r.staffName,
        items: itemsRows
          .filter((ir) => ir.item.purchaseId === r.purchase.id)
          .map((ir) => ({
            ...ir.item,
            productName: ir.productName,
            productSku: ir.productSku,
            productUnit: ir.productUnit,
          })),
      }));

    return NextResponse.json({ purchases: filtered });
  } catch (error) {
    console.error("GET /api/purchases error:", error);
    return NextResponse.json({ error: "خطا در دریافت سوابق خرید" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("purchases", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const purchaseDate = parseFlexibleDate(body.purchaseDate, false) ?? new Date();
    const supplierInvoiceNo = body.supplierInvoiceNo
      ? String(body.supplierInvoiceNo).trim()
      : null;
    const discountAmount = parseTomanInt(body.discountAmount ?? 0, { fieldName: "تخفیف" });
    const shippingCost = parseTomanInt(body.shippingCost ?? 0, { fieldName: "هزینه حمل" });
    const paidAmount = parseTomanInt(body.paidAmount ?? 0, { fieldName: "مبلغ پرداخت‌شده" });
    const paymentMethod = String(body.paymentMethod ?? (paidAmount > 0 ? "cash" : "credit"));
    const cashAccountId = body.cashAccountId ? Number(body.cashAccountId) : null;
    const notes = body.notes ? String(body.notes).trim() : null;
    const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : null;

    if (idempotencyKey) {
      const dup = await db
        .select()
        .from(purchases)
        .where(eq(purchases.idempotencyKey, idempotencyKey))
        .limit(1);
      if (dup.length > 0) {
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          purchase: dup[0],
          message: "این فاکتور خرید قبلاً ثبت شده است",
        });
      }
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "حداقل یک محصول باید در فاکتور خرید ثبت شود" },
        { status: 400 }
      );
    }

    const meta = await getRequestMeta(req);

    const created = await db.transaction(async (tx) => {
      // Either select existing supplier or create inline supplier
      let supplierId = body.supplierId ? Number(body.supplierId) : 0;
      let supplierName = "";

      if (!supplierId && body.newSupplierName) {
        const name = String(body.newSupplierName).trim();
        const phone = toEnglishDigits(String(body.newSupplierPhone ?? "")).replace(/[^\d]/g, "");
        if (!name || !phone) {
          throw new Error("نام و شماره تماس تأمین‌کننده جدید الزامی است");
        }
        const [newSup] = await tx
          .insert(suppliers)
          .values({
            name,
            phone,
            createdBy: auth.user.id,
          })
          .returning();
        supplierId = newSup.id;
        supplierName = newSup.name;
      } else {
        const [sup] = await tx
          .select()
          .from(suppliers)
          .where(eq(suppliers.id, supplierId))
          .limit(1);
        if (!sup) throw new Error("تأمین‌کننده انتخاب‌شده یافت نشد");
        supplierName = sup.name;
      }

      let subtotal = 0;
      const parsedItems: Array<{
        productId: number;
        quantity: number;
        unitCost: number;
        lineTotal: number;
        expiryDate: Date | null;
      }> = [];

      for (const it of rawItems) {
        const productId = Number(it.productId);
        const quantity = Math.floor(Number(it.quantity));
        const unitCost = parseTomanInt(it.unitCost, {
          allowZero: false,
          fieldName: "قیمت واحد خرید",
        });
        const expiryDate = parseFlexibleDate(it.expiryDate, false);
        if (!Number.isInteger(productId) || quantity <= 0) {
          throw new Error("محصول و تعداد معتبر برای تمام ردیف‌ها الزامی است");
        }
        const lineTotal = quantity * unitCost;
        subtotal += lineTotal;
        parsedItems.push({ productId, quantity, unitCost, lineTotal, expiryDate });
      }

      if (discountAmount > subtotal) {
        throw new Error("تخفیف خرید نمی‌تواند بیشتر از جمع کل خرید باشد");
      }

      const finalAmount = subtotal - discountAmount + shippingCost;
      if (paidAmount > finalAmount) {
        throw new Error("مبلغ پرداخت‌شده نمی‌تواند بیشتر از مبلغ نهایی فاکتور خرید باشد");
      }

      const remainingDebt = finalAmount - paidAmount;
      const status =
        remainingDebt === 0 ? "settled" : paidAmount > 0 ? "partial" : "unpaid";

      const purchaseNumber = makeDocNumber("PUR");

      const [purchaseRow] = await tx
        .insert(purchases)
        .values({
          purchaseNumber,
          supplierId,
          supplierInvoiceNo,
          purchaseDate,
          subtotal,
          discountAmount,
          shippingCost,
          finalAmount,
          paidAmount,
          remainingDebt,
          paymentMethod,
          status,
          notes,
          idempotencyKey,
          createdBy: auth.user.id,
        })
        .returning();

      for (const it of parsedItems) {
        const [pItem] = await tx
          .insert(purchaseItems)
          .values({
            purchaseId: purchaseRow.id,
            productId: it.productId,
            quantity: it.quantity,
            unitCost: it.unitCost,
            lineTotal: it.lineTotal,
            expiryDate: it.expiryDate,
          })
          .returning();

        // Update product's latest purchasePrice reference (does NOT alter past invoices/batches)
        await tx
          .update(products)
          .set({ purchasePrice: it.unitCost, updatedAt: new Date() })
          .where(eq(products.id, it.productId));

        // Strictly enter Central Warehouse ONLY
        await receivePurchaseToCentral(tx, {
          productId: it.productId,
          quantity: it.quantity,
          unitCost: it.unitCost,
          purchaseId: purchaseRow.id,
          purchaseItemId: pItem.id,
          expiryDate: it.expiryDate,
          movementDate: purchaseDate,
          notes: `خرید از ${supplierName} - فاکتور ${purchaseNumber}`,
          createdBy: auth.user.id,
        });
      }

      // Update supplier totals
      await tx
        .update(suppliers)
        .set({
          totalPurchased: sql`${suppliers.totalPurchased} + ${finalAmount}`,
          totalPaid: sql`${suppliers.totalPaid} + ${paidAmount}`,
        })
        .where(eq(suppliers.id, supplierId));

      // Record cash outflow if paidAmount > 0
      if (paidAmount > 0) {
        const payMethod = paymentMethod === "credit" ? "cash" : paymentMethod;
        const cashAcct = await getCashAccountByMethodOrId(tx, payMethod, cashAccountId);
        const [supPay] = await tx
          .insert(supplierPayments)
          .values({
            paymentNumber: makeDocNumber("SPY"),
            supplierId,
            purchaseId: purchaseRow.id,
            paymentMethod: payMethod,
            cashAccountId: cashAcct.id,
            amount: paidAmount,
            notes: `پرداخت اولیه خرید ${purchaseNumber}`,
            paidAt: purchaseDate,
            createdBy: auth.user.id,
          })
          .returning();

        await recordCashMovement(tx, {
          cashAccountId: cashAcct.id,
          direction: "out",
          txType: "supplier_payment",
          amount: paidAmount,
          referenceType: "supplier_payment",
          referenceId: supPay.id,
          description: `پرداخت خرید کالا به «${supplierName}» (${purchaseNumber})`,
          txDate: purchaseDate,
          createdBy: auth.user.id,
        });
      }

      // Balanced Accounting Journal:
      // Debit 1030 Inventory Asset = finalAmount (NOT COGS / NOT expense!)
      // Credit 1010 Cash/Bank = paidAmount
      // Credit 2010 Supplier Accounts Payable = remainingDebt
      await createBalancedJournal(tx, {
        journalDate: purchaseDate,
        description: `خرید کالا به انبار مرکزی از «${supplierName}» (${purchaseNumber})`,
        referenceType: "purchase",
        referenceId: purchaseRow.id,
        createdBy: auth.user.id,
        lines: [
          { accountCode: "1030", debit: finalAmount, memo: "افزایش موجودی انبار مرکزی" },
          { accountCode: "1010", credit: paidAmount, memo: "پرداخت نقد/بانکی خرید کالا" },
          { accountCode: "2010", credit: remainingDebt, memo: "بدهی به تأمین‌کننده" },
        ],
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_purchase",
        module: "purchases",
        entityType: "purchase",
        entityId: purchaseRow.id,
        afterData: {
          purchaseNumber,
          supplierId,
          finalAmount,
          paidAmount,
          remainingDebt,
          itemCount: parsedItems.length,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت خرید کالا ${purchaseNumber} از «${supplierName}» به مبلغ ${finalAmount} تومان (ورود به انبار مرکزی)`,
      });

      return purchaseRow;
    });

    return NextResponse.json({
      ok: true,
      purchase: created,
      message: "خرید با موفقیت ثبت شد و موجودی انبار مرکزی افزایش یافت",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت خرید کالا";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
