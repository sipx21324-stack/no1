import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  gameSessions,
  invoices,
  payments,
  users,
} from "@/db/schema";
import { desc, eq, isNull, sql } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { parseFlexibleDate, toEnglishDigits } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("customers", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const phoneFilter = toEnglishDigits(url.searchParams.get("phone") ?? "").trim();
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const gameCode = url.searchParams.get("gameCode") ?? "";
    const debtStatus = url.searchParams.get("debtStatus") ?? ""; // all | debtor | settled | creditor
    const minPaid = url.searchParams.get("minPaid") ? Number(url.searchParams.get("minPaid")) : null;
    const maxPaid = url.searchParams.get("maxPaid") ? Number(url.searchParams.get("maxPaid")) : null;
    const minDebt = url.searchParams.get("minDebt") ? Number(url.searchParams.get("minDebt")) : null;
    const maxDebt = url.searchParams.get("maxDebt") ? Number(url.searchParams.get("maxDebt")) : null;
    const staffId = url.searchParams.get("staffId") ? Number(url.searchParams.get("staffId")) : null;
    const paymentMethod = url.searchParams.get("paymentMethod") ?? "";
    const sortBy = url.searchParams.get("sortBy") ?? "newest"; // newest | highest_paid | highest_debt | most_visits

    const rows = await db
      .select({
        id: customers.id,
        customerCode: customers.customerCode,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
        birthDate: customers.birthDate,
        membershipDate: customers.membershipDate,
        referralSource: customers.referralSource,
        isStaff: customers.isStaff,
        notes: customers.notes,
        createdBy: customers.createdBy,
        createdByName: users.username,
        totalGameCharges: sql<number>`COALESCE(${customerBalances.totalGameCharges}, 0)`,
        totalStoreCharges: sql<number>`COALESCE(${customerBalances.totalStoreCharges}, 0)`,
        totalPayments: sql<number>`COALESCE(${customerBalances.totalPayments}, 0)`,
        currentDebt: sql<number>`COALESCE(${customerBalances.currentDebt}, 0)`,
        creditBalance: sql<number>`COALESCE(${customerBalances.creditBalance}, 0)`,
        visitCount: sql<number>`COALESCE(${customerBalances.visitCount}, 0)`,
        lastVisitAt: customerBalances.lastVisitAt,
        lastPaymentAt: customerBalances.lastPaymentAt,
      })
      .from(customers)
      .leftJoin(customerBalances, eq(customers.id, customerBalances.customerId))
      .leftJoin(users, eq(customers.createdBy, users.id))
      .where(isNull(customers.deletedAt))
      .orderBy(desc(customers.createdAt));

    // Optional relational sub-filters (gameCode, paymentMethod, staffId in sessions/invoices)
    let allowedCustomerIdsByGame: Set<number> | null = null;
    if (gameCode) {
      const gs = await db
        .select({ customerId: gameSessions.customerId })
        .from(gameSessions)
        .where(eq(gameSessions.gameCode, gameCode));
      allowedCustomerIdsByGame = new Set(gs.map((r) => r.customerId));
    }

    let allowedCustomerIdsByMethod: Set<number> | null = null;
    if (paymentMethod) {
      const pays = await db
        .select({ customerId: payments.customerId })
        .from(payments)
        .where(eq(payments.paymentMethod, paymentMethod));
      allowedCustomerIdsByMethod = new Set(pays.map((r) => r.customerId));
    }

    let allowedCustomerIdsByStaff: Set<number> | null = null;
    if (staffId) {
      const gsStaff = await db
        .select({ customerId: gameSessions.customerId })
        .from(gameSessions)
        .where(eq(gameSessions.createdBy, staffId));
      const invStaff = await db
        .select({ customerId: invoices.customerId })
        .from(invoices)
        .where(eq(invoices.sellerId, staffId));
      allowedCustomerIdsByStaff = new Set([
        ...gsStaff.map((r) => r.customerId),
        ...invStaff.map((r) => r.customerId),
      ]);
    }

    const filtered = rows.filter((r) => {
      if (q) {
        const full = `${r.firstName} ${r.lastName} ${r.customerCode} ${r.phone}`.toLowerCase();
        if (!full.includes(q)) return false;
      }
      if (phoneFilter && !r.phone.includes(phoneFilter)) return false;
      if (startDate && r.membershipDate < startDate) return false;
      if (endDate && r.membershipDate > endDate) return false;
      if (debtStatus === "debtor" && r.currentDebt <= 0) return false;
      if (debtStatus === "settled" && r.currentDebt > 0) return false;
      if (debtStatus === "creditor" && r.creditBalance <= 0) return false;
      if (minPaid !== null && r.totalPayments < minPaid) return false;
      if (maxPaid !== null && r.totalPayments > maxPaid) return false;
      if (minDebt !== null && r.currentDebt < minDebt) return false;
      if (maxDebt !== null && r.currentDebt > maxDebt) return false;
      if (allowedCustomerIdsByGame && !allowedCustomerIdsByGame.has(r.id)) return false;
      if (allowedCustomerIdsByMethod && !allowedCustomerIdsByMethod.has(r.id)) return false;
      if (
        allowedCustomerIdsByStaff &&
        !allowedCustomerIdsByStaff.has(r.id) &&
        r.createdBy !== staffId
      ) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === "highest_paid") return b.totalPayments - a.totalPayments;
      if (sortBy === "highest_debt") return b.currentDebt - a.currentDebt;
      if (sortBy === "most_visits") return b.visitCount - a.visitCount;
      return new Date(b.membershipDate).getTime() - new Date(a.membershipDate).getTime();
    });

    return NextResponse.json({ customers: filtered });
  } catch (error) {
    console.error("GET /api/customers error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست مشتریان" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("customers", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const firstName = String(body.firstName ?? "").trim();
    const lastName = String(body.lastName ?? "").trim();
    const phone = toEnglishDigits(String(body.phone ?? "")).replace(/[^\d]/g, "");
    const birthDate = body.birthDate ? String(body.birthDate).trim() : null;
    const referralSource = body.referralSource ? String(body.referralSource).trim() : null;
    const isStaff = Boolean(body.isStaff);
    const notes = body.notes ? String(body.notes).trim() : null;
    const membershipDate =
      parseFlexibleDate(body.membershipDate, false) ?? new Date();

    if (!firstName || !lastName) {
      return NextResponse.json(
        { error: "نام و نام خانوادگی مشتری الزامی است" },
        { status: 400 }
      );
    }
    if (!phone || phone.length < 10) {
      return NextResponse.json(
        { error: "شماره تماس معتبر الزامی است" },
        { status: 400 }
      );
    }

    const existingPhone = await db
      .select({ id: customers.id, firstName: customers.firstName, lastName: customers.lastName })
      .from(customers)
      .where(eq(customers.phone, phone))
      .limit(1);

    if (existingPhone.length > 0) {
      return NextResponse.json(
        {
          error: `شماره تماس ${phone} قبلاً برای مشتری «${existingPhone[0].firstName} ${existingPhone[0].lastName}» ثبت شده است.`,
        },
        { status: 409 }
      );
    }

    const meta = await getRequestMeta(req);

    const created = await db.transaction(async (tx) => {
      const [maxRow] = await tx
        .select({ maxId: sql<number>`COALESCE(MAX(${customers.id}), 0)` })
        .from(customers);
      const nextNum = 1001 + (maxRow?.maxId ?? 0);
      const customerCode = `N1-${nextNum}`;

      const [cust] = await tx
        .insert(customers)
        .values({
          customerCode,
          firstName,
          lastName,
          phone,
          birthDate,
          membershipDate,
          referralSource,
          isStaff,
          notes,
          createdBy: auth.user.id,
        })
        .returning();

      await tx.insert(customerBalances).values({
        customerId: cust.id,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_customer",
        module: "customers",
        entityType: "customer",
        entityId: cust.id,
        afterData: cust,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت مشتری جدید «${firstName} ${lastName}» (${customerCode})`,
      });

      return cust;
    });

    return NextResponse.json({
      ok: true,
      customer: created,
      message: "مشتری با موفقیت ثبت شد",
    });
  } catch (error) {
    console.error("POST /api/customers error:", error);
    return NextResponse.json({ error: "خطا در ثبت مشتری" }, { status: 500 });
  }
}
