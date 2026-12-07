import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  customerTransactions,
  gameSessions,
  gameTypes,
  invoices,
  invoiceItems,
  payments,
  users,
} from "@/db/schema";
import { desc, eq, inArray } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { parseFlexibleDate, toEnglishDigits } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("customers", "view");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const customerId = Number(id);
    if (!Number.isInteger(customerId)) {
      return NextResponse.json({ error: "شناسه مشتری نامعتبر است" }, { status: 400 });
    }

    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!customer) {
      return NextResponse.json({ error: "مشتری یافت نشد" }, { status: 404 });
    }

    const [balance] = await db
      .select()
      .from(customerBalances)
      .where(eq(customerBalances.customerId, customerId))
      .limit(1);

    const sessions = await db
      .select({
        id: gameSessions.id,
        sessionNumber: gameSessions.sessionNumber,
        gameCode: gameSessions.gameCode,
        gameNameFa: gameTypes.nameFa,
        sessionDate: gameSessions.sessionDate,
        startTime: gameSessions.startTime,
        endTime: gameSessions.endTime,
        durationMinutes: gameSessions.durationMinutes,
        playerCount: gameSessions.playerCount,
        basePrice: gameSessions.basePrice,
        discountAmount: gameSessions.discountAmount,
        finalAmount: gameSessions.finalAmount,
        paidAmount: gameSessions.paidAmount,
        remainingAmount: gameSessions.remainingAmount,
        status: gameSessions.status,
        notes: gameSessions.notes,
        createdBy: gameSessions.createdBy,
        staffName: users.username,
      })
      .from(gameSessions)
      .innerJoin(gameTypes, eq(gameSessions.gameTypeId, gameTypes.id))
      .innerJoin(users, eq(gameSessions.createdBy, users.id))
      .where(eq(gameSessions.customerId, customerId))
      .orderBy(desc(gameSessions.sessionDate), desc(gameSessions.id));

    const custInvoices = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        isStaffSale: invoices.isStaffSale,
        subtotal: invoices.subtotal,
        discountAmount: invoices.discountAmount,
        finalAmount: invoices.finalAmount,
        paidAmount: invoices.paidAmount,
        remainingDebt: invoices.remainingDebt,
        status: invoices.status,
        invoiceDate: invoices.invoiceDate,
        sellerName: users.username,
      })
      .from(invoices)
      .innerJoin(users, eq(invoices.sellerId, users.id))
      .where(eq(invoices.customerId, customerId))
      .orderBy(desc(invoices.invoiceDate), desc(invoices.id));

    const invoiceIds = custInvoices.map((inv) => inv.id);
    const allInvoiceItems =
      invoiceIds.length > 0
        ? await db
            .select()
            .from(invoiceItems)
            .where(inArray(invoiceItems.invoiceId, invoiceIds))
        : [];

    const custPayments = await db
      .select({
        id: payments.id,
        paymentNumber: payments.paymentNumber,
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
      .where(eq(payments.customerId, customerId))
      .orderBy(desc(payments.paidAt), desc(payments.id));

    const ledger = await db
      .select({
        id: customerTransactions.id,
        txType: customerTransactions.txType,
        direction: customerTransactions.direction,
        amount: customerTransactions.amount,
        paymentMethod: customerTransactions.paymentMethod,
        gameSessionId: customerTransactions.gameSessionId,
        invoiceId: customerTransactions.invoiceId,
        paymentId: customerTransactions.paymentId,
        balanceAfter: customerTransactions.balanceAfter,
        description: customerTransactions.description,
        txDate: customerTransactions.txDate,
        staffName: users.username,
      })
      .from(customerTransactions)
      .innerJoin(users, eq(customerTransactions.createdBy, users.id))
      .where(eq(customerTransactions.customerId, customerId))
      .orderBy(desc(customerTransactions.txDate), desc(customerTransactions.id));

    return NextResponse.json({
      customer,
      balance: balance ?? {
        customerId,
        totalGameCharges: 0,
        totalStoreCharges: 0,
        totalPayments: 0,
        totalRefunds: 0,
        currentDebt: 0,
        creditBalance: 0,
        visitCount: 0,
        lastVisitAt: null,
        lastPaymentAt: null,
        debtStartedAt: null,
      },
      gameSessions: sessions,
      invoices: custInvoices.map((inv) => ({
        ...inv,
        items: allInvoiceItems.filter((it) => it.invoiceId === inv.id),
      })),
      payments: custPayments,
      ledger,
    });
  } catch (error) {
    console.error("GET /api/customers/[id] error:", error);
    return NextResponse.json({ error: "خطا در دریافت پرونده مشتری" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("customers", "edit");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const customerId = Number(id);
    const body = await req.json();
    const meta = await getRequestMeta(req);

    const [existing] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "مشتری یافت نشد" }, { status: 404 });
    }

    const firstName =
      body.firstName !== undefined ? String(body.firstName).trim() : existing.firstName;
    const lastName =
      body.lastName !== undefined ? String(body.lastName).trim() : existing.lastName;
    const phone =
      body.phone !== undefined
        ? toEnglishDigits(String(body.phone)).replace(/[^\d]/g, "")
        : existing.phone;
    const birthDate =
      body.birthDate !== undefined
        ? body.birthDate
          ? String(body.birthDate).trim()
          : null
        : existing.birthDate;
    const referralSource =
      body.referralSource !== undefined
        ? body.referralSource
          ? String(body.referralSource).trim()
          : null
        : existing.referralSource;
    const isStaff =
      body.isStaff !== undefined ? Boolean(body.isStaff) : existing.isStaff;
    const notes =
      body.notes !== undefined ? (body.notes ? String(body.notes).trim() : null) : existing.notes;
    const membershipDate = body.membershipDate
      ? parseFlexibleDate(body.membershipDate, false) ?? existing.membershipDate
      : existing.membershipDate;

    if (!firstName || !lastName || !phone || phone.length < 10) {
      return NextResponse.json(
        { error: "نام، نام خانوادگی و شماره تماس معتبر الزامی است" },
        { status: 400 }
      );
    }

    if (phone !== existing.phone) {
      const dup = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.phone, phone))
        .limit(1);
      if (dup.length > 0) {
        return NextResponse.json(
          { error: "این شماره تماس قبلاً برای مشتری دیگری ثبت شده است" },
          { status: 409 }
        );
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(customers)
        .set({
          firstName,
          lastName,
          phone,
          birthDate,
          referralSource,
          isStaff,
          notes,
          membershipDate,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, customerId))
        .returning();

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "update_customer",
        module: "customers",
        entityType: "customer",
        entityId: customerId,
        beforeData: existing,
        afterData: row,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ویرایش اطلاعات مشتری «${firstName} ${lastName}»`,
      });

      return row;
    });

    return NextResponse.json({
      ok: true,
      customer: updated,
      message: "اطلاعات مشتری با موفقیت ویرایش شد",
    });
  } catch (error) {
    console.error("PATCH /api/customers/[id] error:", error);
    return NextResponse.json({ error: "خطا در ویرایش مشتری" }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("customers", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const customerId = Number(id);
    if (!Number.isInteger(customerId)) {
      return NextResponse.json({ error: "شناسه مشتری نامعتبر است" }, { status: 400 });
    }

    let deleteReason = "حذف مشتری توسط کاربر";
    try {
      const body = await req.json();
      if (body?.reason && String(body.reason).trim()) {
        deleteReason = String(body.reason).trim();
      }
    } catch {
      // optional
    }

    const [existing] = await db
      .select()
      .from(customers)
      .where(eq(customers.id, customerId))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "مشتری یافت نشد" }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ error: "این مشتری قبلاً حذف و بایگانی شده است" }, { status: 400 });
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      await tx
        .update(customers)
        .set({
          deletedAt: new Date(),
          deletedBy: auth.user.id,
          deleteReason,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, customerId));

      await createNotification(tx, {
        type: "customer_deleted",
        title: "حذف و بایگانی مشتری",
        message: `مشتری «${existing.firstName} ${existing.lastName}» (${existing.customerCode}) توسط ${auth.user.username} به بایگانی حذف‌شده‌ها منتقل شد. دلیل: ${deleteReason}`,
        severity: "info",
        entityType: "customer",
        entityId: customerId,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "delete_customer",
        module: "customers",
        entityType: "customer",
        entityId: customerId,
        beforeData: existing,
        afterData: { deletedAt: new Date(), deleteReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `حذف مشتری «${existing.firstName} ${existing.lastName}» (${existing.customerCode}): ${deleteReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "مشتری حذف و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    console.error("DELETE /api/customers/[id] error:", error);
    return NextResponse.json({ error: "خطا در حذف مشتری" }, { status: 500 });
  }
}
