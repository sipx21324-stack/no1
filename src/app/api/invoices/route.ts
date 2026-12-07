import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  invoices,
  invoiceItems,
  payments,
  products,
  users,
} from "@/db/schema";
import { desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { requirePermission, hasPermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
} from "@/lib/accounting";
import { deductSaleFromGameClub } from "@/lib/inventory";
import { createNotification } from "@/lib/notifications";
import { parseFlexibleDate, parseTomanInt, toEnglishDigits } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("invoices", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const invoiceNumber = (url.searchParams.get("invoiceNumber") ?? "").trim().toLowerCase();
    const status = url.searchParams.get("status") ?? "";
    const sellerId = url.searchParams.get("sellerId")
      ? Number(url.searchParams.get("sellerId"))
      : null;
    const paymentMethod = url.searchParams.get("paymentMethod") ?? "";
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const includeDeleted = url.searchParams.get("includeDeleted") === "1";

    const rows = await db
      .select({
        invoice: invoices,
        customerCode: customers.customerCode,
        customerFirstName: customers.firstName,
        customerLastName: customers.lastName,
        customerPhone: customers.phone,
        sellerUsername: users.username,
        sellerFullName: users.fullName,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .innerJoin(users, eq(invoices.sellerId, users.id))
      .where(includeDeleted || status === "cancelled" ? undefined : isNull(invoices.deletedAt))
      .orderBy(desc(invoices.invoiceDate), desc(invoices.id));

    const invIds = rows.map((r) => r.invoice.id);
    const allItems =
      invIds.length > 0
        ? await db
            .select()
            .from(invoiceItems)
            .where(inArray(invoiceItems.invoiceId, invIds))
        : [];
    const allPayments =
      invIds.length > 0
        ? await db
            .select()
            .from(payments)
            .where(inArray(payments.invoiceId, invIds))
        : [];

    const enriched = rows
      .map((r) => {
        const invPays = allPayments.filter((p) => p.invoiceId === r.invoice.id);
        const methods = Array.from(new Set(invPays.map((p) => p.paymentMethod)));
        if (r.invoice.remainingDebt > 0) methods.push("credit");
        return {
          ...r.invoice,
          customerCode: r.customerCode,
          customerName: `${r.customerFirstName} ${r.customerLastName}`,
          customerPhone: r.customerPhone,
          sellerName: r.sellerFullName || r.sellerUsername,
          sellerUsername: r.sellerUsername,
          paymentMethods: methods,
          items: allItems.filter((it) => it.invoiceId === r.invoice.id),
          payments: invPays,
        };
      })
      .filter((inv) => {
        if (invoiceNumber && !inv.invoiceNumber.toLowerCase().includes(invoiceNumber)) {
          return false;
        }
        if (q) {
          const text = `${inv.invoiceNumber} ${inv.customerName} ${inv.customerPhone} ${inv.customerCode}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        if (status && inv.status !== status) return false;
        if (sellerId && inv.sellerId !== sellerId) return false;
        if (paymentMethod && !inv.paymentMethods.includes(paymentMethod)) return false;
        if (startDate && inv.invoiceDate < startDate) return false;
        if (endDate && inv.invoiceDate > endDate) return false;
        return true;
      });

    return NextResponse.json({ invoices: enriched });
  } catch (error) {
    console.error("GET /api/invoices error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست فاکتورها" }, { status: 500 });
  }
}

interface CartItemInput {
  productId: number;
  quantity: number;
}

interface SplitPaymentInput {
  method: "cash" | "pos" | "card_to_card" | "credit";
  amount: number;
  cashAccountId?: number | null;
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("pos", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const isStaffSale = Boolean(body.isStaffSale);
    const discountAmount = parseTomanInt(body.discountAmount ?? 0, {
      fieldName: "تخفیف",
    });
    const notes = body.notes ? String(body.notes).trim() : null;
    const invoiceDate = parseFlexibleDate(body.invoiceDate, false) ?? new Date();
    const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : null;

    if (idempotencyKey) {
      const dup = await db
        .select()
        .from(invoices)
        .where(eq(invoices.idempotencyKey, idempotencyKey))
        .limit(1);
      if (dup.length > 0) {
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          invoice: dup[0],
          message: "این فاکتور قبلاً ثبت شده است",
        });
      }
    }

    if (discountAmount > 0 && !hasPermission(auth.user, "pos", "edit")) {
      // Staff or POS role with create can give discount only if pos:edit or manager/super_admin, wait:
      // Let's check prompt: "اعمال تخفیف با دسترسی مجاز" -> check pos:edit OR sales_fridge_manager/manager/super_admin
      if (
        !["super_admin", "manager", "sales_fridge_manager"].includes(auth.user.roleSlug)
      ) {
        return NextResponse.json(
          { error: "شما مجوز اعمال تخفیف روی فاکتور را ندارید" },
          { status: 403 }
        );
      }
    }

    const cartItems: CartItemInput[] = Array.isArray(body.items) ? body.items : [];
    if (cartItems.length === 0) {
      return NextResponse.json({ error: "سبد خرید خالی است" }, { status: 400 });
    }

    const splitPayments: SplitPaymentInput[] = Array.isArray(body.payments)
      ? body.payments
      : [];

    const meta = await getRequestMeta(req);

    const createdInvoice = await db.transaction(async (tx) => {
      // 1. Resolve or create customer inline (unified CRM + POS customer)
      let customerId = body.customerId ? Number(body.customerId) : 0;
      let custRow: typeof customers.$inferSelect;

      if (!customerId) {
        const firstName = String(body.newCustomerFirstName ?? "").trim();
        const lastName = String(body.newCustomerLastName ?? "").trim();
        const phone = toEnglishDigits(String(body.newCustomerPhone ?? "")).replace(
          /[^\d]/g,
          ""
        );
        if (!firstName || !lastName || phone.length < 10) {
          throw new Error("انتخاب مشتری یا ثبت نام، نام خانوادگی و شماره تماس معتبر الزامی است");
        }
        // Check if phone already exists in CRM!
        const [existingByPhone] = await tx
          .select()
          .from(customers)
          .where(eq(customers.phone, phone))
          .limit(1);
        if (existingByPhone) {
          custRow = existingByPhone;
          customerId = existingByPhone.id;
        } else {
          const [maxRow] = await tx
            .select({ maxId: sql<number>`COALESCE(MAX(${customers.id}), 0)` })
            .from(customers);
          const customerCode = `N1-${1001 + (maxRow?.maxId ?? 0)}`;
          const [inserted] = await tx
            .insert(customers)
            .values({
              customerCode,
              firstName,
              lastName,
              phone,
              isStaff: isStaffSale,
              createdBy: auth.user.id,
            })
            .returning();
          await tx.insert(customerBalances).values({ customerId: inserted.id });
          custRow = inserted;
          customerId = inserted.id;
        }
      } else {
        const [found] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, customerId))
          .limit(1);
        if (!found) throw new Error("مشتری انتخاب‌شده یافت نشد");
        custRow = found;
      }

      const effectiveStaffPrice = isStaffSale || custRow.isStaff;

      const [prevBal] = await tx
        .select()
        .from(customerBalances)
        .where(eq(customerBalances.customerId, customerId))
        .limit(1);
      const hadDebtBefore = (prevBal?.currentDebt ?? 0) > 0;

      // 2. Price items and compute subtotal
      let subtotal = 0;
      const pricedLines: Array<{
        productId: number;
        nameFa: string;
        quantity: number;
        unitPrice: number;
        lineTotal: number;
      }> = [];

      for (const ci of cartItems) {
        const productId = Number(ci.productId);
        const quantity = Math.floor(Number(ci.quantity));
        if (!Number.isInteger(productId) || quantity <= 0) {
          throw new Error("تعداد محصول در سبد خرید نامعتبر است");
        }
        const [prod] = await tx
          .select()
          .from(products)
          .where(eq(products.id, productId))
          .limit(1);
        if (!prod || !prod.isActive) {
          throw new Error("محصول انتخاب‌شده یافت نشد یا غیرفعال است");
        }
        const unitPrice = effectiveStaffPrice
          ? prod.staffSellPrice
          : prod.regularSellPrice;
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

      if (discountAmount > subtotal) {
        throw new Error("تخفیف نمی‌تواند بیشتر از مبلغ کل فاکتور باشد");
      }
      const finalAmount = subtotal - discountAmount;

      // 3. Validate split payments
      let paidNow = 0;
      let explicitDebtPart = 0;
      const cashPayments: Array<{
        method: "cash" | "pos" | "card_to_card";
        amount: number;
        cashAccountId?: number | null;
      }> = [];

      for (const sp of splitPayments) {
        const amt = parseTomanInt(sp.amount, { fieldName: "مبلغ پرداخت" });
        if (amt <= 0) continue;
        if (sp.method === "credit") {
          explicitDebtPart += amt;
        } else if (["cash", "pos", "card_to_card"].includes(sp.method)) {
          paidNow += amt;
          cashPayments.push({
            method: sp.method,
            amount: amt,
            cashAccountId: sp.cashAccountId,
          });
        } else {
          throw new Error("روش پرداخت نامعتبر است");
        }
      }

      if (paidNow + explicitDebtPart > finalAmount) {
        throw new Error("جمع مبالغ پرداختی و بدهی نمی‌تواند بیشتر از مبلغ نهایی فاکتور باشد");
      }

      const remainingDebt = finalAmount - paidNow;
      const status =
        remainingDebt === 0 ? "settled" : paidNow > 0 ? "partial" : "unpaid";

      const invoiceNumber = makeDocNumber("INV");

      const [invRow] = await tx
        .insert(invoices)
        .values({
          invoiceNumber,
          customerId,
          isStaffSale: effectiveStaffPrice,
          subtotal,
          discountAmount,
          finalAmount,
          paidAmount: paidNow,
          remainingDebt,
          totalCogs: 0,
          status,
          notes,
          idempotencyKey,
          sellerId: auth.user.id,
          invoiceDate,
        })
        .returning();

      // 4. Deduct strictly from Game Club warehouse (FIFO) and store immutable snapshots
      let totalCogs = 0;
      for (const pl of pricedLines) {
        const { totalCogs: lineCogs, avgUnitCost } = await deductSaleFromGameClub(tx, {
          productId: pl.productId,
          quantity: pl.quantity,
          invoiceId: invRow.id,
          invoiceNumber,
          saleDate: invoiceDate,
          createdBy: auth.user.id,
        });

        totalCogs += lineCogs;
        const lineProfit = pl.lineTotal - lineCogs;

        await tx.insert(invoiceItems).values({
          invoiceId: invRow.id,
          productId: pl.productId,
          productNameSnapshot: pl.nameFa,
          quantity: pl.quantity,
          unitPriceSnapshot: pl.unitPrice,
          unitCostSnapshot: avgUnitCost,
          lineTotal: pl.lineTotal,
          lineCogs,
          lineProfit,
        });
      }

      await tx
        .update(invoices)
        .set({ totalCogs })
        .where(eq(invoices.id, invRow.id));

      // 5. Append Customer Store Charge Ledger
      await appendCustomerLedger(tx, {
        customerId,
        txType: "invoice_charge",
        direction: "debit",
        amount: finalAmount,
        invoiceId: invRow.id,
        description: `خرید فروشگاه - فاکتور ${invoiceNumber}${
          effectiveStaffPrice ? " (نرخ پرسنلی)" : ""
        }`,
        txDate: invoiceDate,
        createdBy: auth.user.id,
        incrementVisit: true,
        chargeKind: "store",
      });

      // 6. Record each payment method independently
      for (const cp of cashPayments) {
        const cashAcct = await getCashAccountByMethodOrId(
          tx,
          cp.method,
          cp.cashAccountId
        );
        const [payRow] = await tx
          .insert(payments)
          .values({
            paymentNumber: makeDocNumber("PAY"),
            customerId,
            targetType: "invoice",
            invoiceId: invRow.id,
            paymentMethod: cp.method,
            cashAccountId: cashAcct.id,
            amount: cp.amount,
            notes: `پرداخت بابت فاکتور ${invoiceNumber}`,
            paidAt: invoiceDate,
            createdBy: auth.user.id,
          })
          .returning();

        await recordCashMovement(tx, {
          cashAccountId: cashAcct.id,
          direction: "in",
          txType: "pos_payment",
          amount: cp.amount,
          referenceType: "invoice",
          referenceId: invRow.id,
          description: `فروش فروشگاه فاکتور ${invoiceNumber} - ${custRow.firstName} ${custRow.lastName}`,
          txDate: invoiceDate,
          createdBy: auth.user.id,
        });

        await appendCustomerLedger(tx, {
          customerId,
          txType: "payment",
          direction: "credit",
          amount: cp.amount,
          paymentMethod: cp.method,
          invoiceId: invRow.id,
          paymentId: payRow.id,
          description: `پرداخت فاکتور ${invoiceNumber}`,
          txDate: invoiceDate,
          createdBy: auth.user.id,
          chargeKind: "payment",
        });
      }

      // 7. Balanced Accounting Journals:
      // Journal A: Sales Revenue & Receivables
      await createBalancedJournal(tx, {
        journalDate: invoiceDate,
        description: `فروش کالا فاکتور ${invoiceNumber} - ${custRow.firstName} ${custRow.lastName}`,
        referenceType: "invoice",
        referenceId: invRow.id,
        createdBy: auth.user.id,
        lines: [
          { accountCode: "1010", debit: paidNow, memo: "دریافت نقد/کارتخوان/کارت‌به‌کارت فروش" },
          { accountCode: "1020", debit: remainingDebt, memo: "مانده بدهی فاکتور فروشگاه" },
          { accountCode: "5030", debit: discountAmount, memo: "تخفیف فاکتور فروش" },
          { accountCode: "4020", credit: subtotal, memo: "درآمد فروش کالا" },
        ],
      });

      // Journal B: COGS Recognition (FIFO)
      if (totalCogs > 0) {
        await createBalancedJournal(tx, {
          journalDate: invoiceDate,
          description: `بهای تمام‌شده کالای فروش‌رفته فاکتور ${invoiceNumber}`,
          referenceType: "invoice_cogs",
          referenceId: invRow.id,
          createdBy: auth.user.id,
          lines: [
            { accountCode: "5010", debit: totalCogs, memo: "بهای تمام‌شده کالا (FIFO)" },
            { accountCode: "1030", credit: totalCogs, memo: "کاهش موجودی کالای گیم‌کلاب" },
          ],
        });
      }

      if (remainingDebt > 0) {
        await createNotification(tx, {
          type: hadDebtBefore ? "debt_increased" : "new_debt",
          title: hadDebtBefore ? "افزایش بدهی خرید فروشگاه" : "ثبت بدهی جدید فروشگاه",
          message: `مبلغ ${remainingDebt.toLocaleString("en-US")} تومان از فاکتور ${invoiceNumber} به بدهی «${custRow.firstName} ${custRow.lastName}» اضافه شد.`,
          severity: "warning",
          entityType: "customer",
          entityId: customerId,
        });
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_invoice",
        module: "invoices",
        entityType: "invoice",
        entityId: invRow.id,
        afterData: {
          invoiceNumber,
          customerId,
          isStaffSale: effectiveStaffPrice,
          finalAmount,
          paidNow,
          remainingDebt,
          totalCogs,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `صدور فاکتور فروش ${invoiceNumber} به مبلغ ${finalAmount} تومان (${
          effectiveStaffPrice ? "پرسنلی" : "عادی"
        })`,
      });

      return { ...invRow, totalCogs };
    });

    return NextResponse.json({
      ok: true,
      invoice: createdInvoice,
      message: "فاکتور فروش با موفقیت ثبت و موجودی گیم‌کلاب کسر شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت فاکتور فروش";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
