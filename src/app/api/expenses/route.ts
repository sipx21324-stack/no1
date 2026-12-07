import { NextResponse } from "next/server";
import { db } from "@/db";
import { cashAccounts, expenses, users } from "@/db/schema";
import { desc, eq, isNull } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
  reverseJournalsForReference,
} from "@/lib/accounting";
import { createNotification } from "@/lib/notifications";
import { parseFlexibleDate, parseTomanInt } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("expenses", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const category = url.searchParams.get("category") ?? "";
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const includeDeleted = url.searchParams.get("includeDeleted") === "1";

    const rows = await db
      .select({
        expense: expenses,
        cashAccountName: cashAccounts.nameFa,
        staffName: users.username,
      })
      .from(expenses)
      .innerJoin(cashAccounts, eq(expenses.cashAccountId, cashAccounts.id))
      .innerJoin(users, eq(expenses.createdBy, users.id))
      .where(includeDeleted ? undefined : isNull(expenses.deletedAt))
      .orderBy(desc(expenses.expenseDate), desc(expenses.id));

    const filtered = rows
      .map((r) => ({
        ...r.expense,
        cashAccountName: r.cashAccountName,
        staffName: r.staffName,
      }))
      .filter((e) => {
        if (category && e.category !== category) return false;
        if (startDate && e.expenseDate < startDate) return false;
        if (endDate && e.expenseDate > endDate) return false;
        if (q) {
          const text = `${e.expenseNumber} ${e.title} ${e.payerName} ${e.description ?? ""}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });

    return NextResponse.json({ expenses: filtered });
  } catch (error) {
    console.error("GET /api/expenses error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست هزینه‌ها" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("expenses", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const title = String(body.title ?? "").trim();
    const category = String(body.category ?? "operational").trim();
    const amount = parseTomanInt(body.amount, {
      allowZero: false,
      fieldName: "مبلغ هزینه",
    });
    const expenseDate = parseFlexibleDate(body.expenseDate, false) ?? new Date();
    const paymentMethod = String(body.paymentMethod ?? "cash");
    const cashAccountId = body.cashAccountId ? Number(body.cashAccountId) : null;
    const payerName = String(body.payerName ?? auth.user.fullName ?? auth.user.username).trim();
    const receiptImageUrl = body.receiptImageUrl ? String(body.receiptImageUrl).trim() : null;
    const description = body.description ? String(body.description).trim() : null;

    if (!title || !payerName) {
      return NextResponse.json(
        { error: "عنوان هزینه و نام پرداخت‌کننده الزامی است" },
        { status: 400 }
      );
    }

    const meta = await getRequestMeta(req);

    const created = await db.transaction(async (tx) => {
      const cashAcct = await getCashAccountByMethodOrId(tx, paymentMethod, cashAccountId);
      const expenseNumber = makeDocNumber("EXP");

      const [exp] = await tx
        .insert(expenses)
        .values({
          expenseNumber,
          title,
          category,
          amount,
          expenseDate,
          paymentMethod,
          cashAccountId: cashAcct.id,
          payerName,
          receiptImageUrl,
          description,
          status: "active",
          createdBy: auth.user.id,
        })
        .returning();

      await recordCashMovement(tx, {
        cashAccountId: cashAcct.id,
        direction: "out",
        txType: "expense",
        amount,
        referenceType: "expense",
        referenceId: exp.id,
        description: `هزینه ${title} (${expenseNumber})`,
        txDate: expenseDate,
        createdBy: auth.user.id,
      });

      await createBalancedJournal(tx, {
        journalDate: expenseDate,
        description: `ثبت هزینه «${title}» (${expenseNumber})`,
        referenceType: "expense",
        referenceId: exp.id,
        createdBy: auth.user.id,
        lines: [
          { accountCode: "5020", debit: amount, memo: `هزینه: ${title}` },
          { accountCode: "1010", credit: amount, memo: `پرداخت از ${cashAcct.nameFa}` },
        ],
      });

      await createNotification(tx, {
        type: "new_expense",
        title: "ثبت هزینه جدید",
        message: `هزینه «${title}» به مبلغ ${amount.toLocaleString("en-US")} تومان توسط ${auth.user.username} ثبت شد.`,
        severity: "info",
        entityType: "expense",
        entityId: exp.id,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_expense",
        module: "expenses",
        entityType: "expense",
        entityId: exp.id,
        afterData: exp,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت هزینه «${title}» به مبلغ ${amount} تومان`,
      });

      return exp;
    });

    return NextResponse.json({
      ok: true,
      expense: created,
      message: "هزینه با موفقیت ثبت شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت هزینه";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

async function reverseAndArchiveExpense(req: Request) {
  try {
    const auth = await requirePermission("expenses", "delete");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const expenseId = Number(body.expenseId);
    const reason = String(body.reason ?? "حذف و برگشت سند هزینه").trim() || "حذف و برگشت سند هزینه";
    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      const [exp] = await tx
        .select()
        .from(expenses)
        .where(eq(expenses.id, expenseId))
        .limit(1);
      if (!exp) throw new Error("هزینه یافت نشد");
      if (exp.status === "reversed" || exp.deletedAt) {
        throw new Error("این هزینه قبلاً برگشت و بایگانی شده است");
      }

      await tx
        .update(expenses)
        .set({
          status: "reversed",
          deletedAt: new Date(),
          deletedBy: auth.user.id,
          deleteReason: reason,
        })
        .where(eq(expenses.id, expenseId));

      await recordCashMovement(tx, {
        cashAccountId: exp.cashAccountId,
        direction: "in",
        txType: "reversal",
        amount: exp.amount,
        referenceType: "expense",
        referenceId: exp.id,
        description: `برگشت هزینه ${exp.expenseNumber}: ${reason}`,
        createdBy: auth.user.id,
      });

      await reverseJournalsForReference(tx, {
        referenceType: "expense",
        referenceId: exp.id,
        reason,
        createdBy: auth.user.id,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "reverse_expense",
        module: "expenses",
        entityType: "expense",
        entityId: exp.id,
        beforeData: exp,
        afterData: { status: "reversed", reason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `برگشت هزینه ${exp.expenseNumber}: ${reason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "هزینه حذف، سند اصلاحی صادر و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در برگشت هزینه";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  return reverseAndArchiveExpense(req);
}

export async function DELETE(req: Request) {
  return reverseAndArchiveExpense(req);
}
