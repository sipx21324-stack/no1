import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  gameTypes,
  gameSessions,
  payments,
  users,
} from "@/db/schema";
import { desc, eq, isNull } from "drizzle-orm";
import { requirePermission, hasPermission, getRequestMeta } from "@/lib/auth";
import { makeDocNumber, recordAuditLog } from "@/lib/audit";
import {
  appendCustomerLedger,
  createBalancedJournal,
  getCashAccountByMethodOrId,
  recordCashMovement,
} from "@/lib/accounting";
import { createNotification } from "@/lib/notifications";
import { parseFlexibleDate, parseTomanInt } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const gameCode = url.searchParams.get("gameCode") ?? "";
    const status = url.searchParams.get("status") ?? "";
    const staffId = url.searchParams.get("staffId") ? Number(url.searchParams.get("staffId")) : null;
    const customerId = url.searchParams.get("customerId")
      ? Number(url.searchParams.get("customerId"))
      : null;
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const minAmount = url.searchParams.get("minAmount")
      ? Number(url.searchParams.get("minAmount"))
      : null;
    const maxAmount = url.searchParams.get("maxAmount")
      ? Number(url.searchParams.get("maxAmount"))
      : null;
    const includeDeleted = url.searchParams.get("includeDeleted") === "1";

    const types = await db
      .select()
      .from(gameTypes)
      .orderBy(gameTypes.sortOrder);

    const rows = await db
      .select({
        id: gameSessions.id,
        sessionNumber: gameSessions.sessionNumber,
        customerId: gameSessions.customerId,
        customerCode: customers.customerCode,
        customerName: customers.firstName,
        customerLastName: customers.lastName,
        customerPhone: customers.phone,
        gameTypeId: gameSessions.gameTypeId,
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
        createdAt: gameSessions.createdAt,
        deletedAt: gameSessions.deletedAt,
      })
      .from(gameSessions)
      .innerJoin(customers, eq(gameSessions.customerId, customers.id))
      .innerJoin(gameTypes, eq(gameSessions.gameTypeId, gameTypes.id))
      .innerJoin(users, eq(gameSessions.createdBy, users.id))
      .where(includeDeleted || status === "cancelled" ? undefined : isNull(gameSessions.deletedAt))
      .orderBy(desc(gameSessions.sessionDate), desc(gameSessions.id));

    const filtered = rows.filter((r) => {
      if (q) {
        const text = `${r.sessionNumber} ${r.customerName} ${r.customerLastName} ${r.customerPhone} ${r.gameNameFa}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      if (gameCode && r.gameCode !== gameCode) return false;
      if (status && r.status !== status) return false;
      if (staffId && r.createdBy !== staffId) return false;
      if (customerId && r.customerId !== customerId) return false;
      if (startDate && r.sessionDate < startDate) return false;
      if (endDate && r.sessionDate > endDate) return false;
      if (minAmount !== null && r.finalAmount < minAmount) return false;
      if (maxAmount !== null && r.finalAmount > maxAmount) return false;
      return true;
    });

    return NextResponse.json({ sessions: filtered, gameTypes: types });
  } catch (error) {
    console.error("GET /api/games error:", error);
    return NextResponse.json({ error: "خطا در دریافت خدمات بازی" }, { status: 500 });
  }
}

interface GameItemInput {
  gameTypeId: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  playerCount?: number | null;
  basePrice?: number;
  discountAmount?: number;
  paidAmount?: number;
  paymentMethod?: string;
  cashAccountId?: number | null;
  notes?: string;
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("games", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const customerId = Number(body.customerId);
    if (!Number.isInteger(customerId) || customerId <= 0) {
      return NextResponse.json({ error: "انتخاب مشتری الزامی است" }, { status: 400 });
    }

    const sessionDate = parseFlexibleDate(body.sessionDate, false) ?? new Date();
    const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey).trim() : null;

    if (idempotencyKey) {
      const existing = await db
        .select()
        .from(gameSessions)
        .where(eq(gameSessions.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existing.length > 0) {
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          sessions: existing,
          message: "این تراکنش قبلاً ثبت شده است",
        });
      }
    }

    const items: GameItemInput[] = Array.isArray(body.items)
      ? body.items
      : [
          {
            gameTypeId: Number(body.gameTypeId),
            startTime: String(body.startTime ?? ""),
            endTime: String(body.endTime ?? ""),
            durationMinutes: Number(body.durationMinutes ?? 60),
            playerCount: body.playerCount ? Number(body.playerCount) : null,
            basePrice: body.basePrice !== undefined ? Number(body.basePrice) : undefined,
            discountAmount: body.discountAmount ?? 0,
            paidAmount: body.paidAmount ?? 0,
            paymentMethod: String(body.paymentMethod ?? "cash"),
            cashAccountId: body.cashAccountId ? Number(body.cashAccountId) : null,
            notes: body.notes ? String(body.notes) : undefined,
          },
        ];

    if (items.length === 0) {
      return NextResponse.json({ error: "حداقل یک خدمت بازی باید انتخاب شود" }, { status: 400 });
    }

    const canEditPrice = hasPermission(auth.user, "games", "edit");
    const meta = await getRequestMeta(req);

    const createdSessions = await db.transaction(async (tx) => {
      const [cust] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1);
      if (!cust) throw new Error("مشتری یافت نشد");

      const [prevBal] = await tx
        .select()
        .from(customerBalances)
        .where(eq(customerBalances.customerId, customerId))
        .limit(1);
      const hadDebtBefore = (prevBal?.currentDebt ?? 0) > 0;

      const results = [];

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const [gt] = await tx
          .select()
          .from(gameTypes)
          .where(eq(gameTypes.id, Number(it.gameTypeId)))
          .limit(1);
        if (!gt) throw new Error("نوع بازی انتخاب‌شده معتبر نیست");

        const duration = Number(it.durationMinutes);
        if (!Number.isFinite(duration) || duration <= 0) {
          throw new Error("مدت زمان بازی باید بزرگتر از صفر باشد");
        }

        const players = it.playerCount ? Math.max(1, Number(it.playerCount)) : null;
        const calculatedBase = Math.round(
          (gt.hourlyRate * duration) / 60 +
            (players && players > 2 ? (players - 2) * gt.extraPlayerRate * (duration / 60) : 0)
        );

        let basePrice = calculatedBase;
        if (it.basePrice !== undefined && it.basePrice !== null) {
          const parsedPrice = parseTomanInt(it.basePrice, { fieldName: "قیمت بازی" });
          if (parsedPrice !== calculatedBase && !canEditPrice) {
            throw new Error("شما مجوز تغییر قیمت پایه بازی را ندارید");
          }
          basePrice = parsedPrice;
        }

        const discountAmount = parseTomanInt(it.discountAmount ?? 0, {
          fieldName: "تخفیف",
        });
        if (discountAmount > basePrice) {
          throw new Error("مبلغ تخفیف نمی‌تواند بیشتر از قیمت بازی باشد");
        }

        const finalAmount = basePrice - discountAmount;
        const paidAmount = parseTomanInt(it.paidAmount ?? 0, {
          fieldName: "مبلغ پرداخت‌شده",
        });
        if (paidAmount > finalAmount) {
          throw new Error("مبلغ پرداختی نمی‌تواند بیشتر از مبلغ نهایی فاکتور بازی باشد");
        }

        const remainingAmount = finalAmount - paidAmount;
        const status =
          remainingAmount === 0 ? "settled" : paidAmount > 0 ? "partial" : "unpaid";

        const sessionNumber = makeDocNumber("GM");
        const itemIdemKey = idempotencyKey ? `${idempotencyKey}-${i}` : null;

        const [sessionRow] = await tx
          .insert(gameSessions)
          .values({
            sessionNumber,
            customerId,
            gameTypeId: gt.id,
            gameCode: gt.code,
            sessionDate,
            startTime: String(it.startTime || "00:00"),
            endTime: String(it.endTime || "01:00"),
            durationMinutes: duration,
            playerCount: players,
            basePrice,
            discountAmount,
            finalAmount,
            paidAmount,
            remainingAmount,
            status,
            notes: it.notes ?? null,
            idempotencyKey: itemIdemKey,
            createdBy: auth.user.id,
          })
          .returning();

        // Charge customer ledger for finalAmount
        await appendCustomerLedger(tx, {
          customerId,
          txType: "game_charge",
          direction: "debit",
          amount: finalAmount,
          gameSessionId: sessionRow.id,
          description: `خدمت بازی ${gt.nameFa} (${duration} دقیقه) - شماره ${sessionNumber}`,
          txDate: sessionDate,
          createdBy: auth.user.id,
          incrementVisit: i === 0, // count 1 visit for this submission
          chargeKind: "game",
        });

        // If paid > 0, record Payment + Cash Movement + Customer Credit Ledger
        if (paidAmount > 0) {
          const method = it.paymentMethod || "cash";
          const cashAcct = await getCashAccountByMethodOrId(
            tx,
            method,
            it.cashAccountId
          );

          const [payRow] = await tx
            .insert(payments)
            .values({
              paymentNumber: makeDocNumber("PAY"),
              customerId,
              targetType: "game_session",
              gameSessionId: sessionRow.id,
              paymentMethod: method,
              cashAccountId: cashAcct.id,
              amount: paidAmount,
              notes: `پرداخت اولیه بابت بازی ${sessionNumber}`,
              paidAt: sessionDate,
              createdBy: auth.user.id,
            })
            .returning();

          await recordCashMovement(tx, {
            cashAccountId: cashAcct.id,
            direction: "in",
            txType: "game_payment",
            amount: paidAmount,
            referenceType: "game_session",
            referenceId: sessionRow.id,
            description: `دریافت بابت بازی ${gt.nameFa} - ${cust.firstName} ${cust.lastName} (${sessionNumber})`,
            txDate: sessionDate,
            createdBy: auth.user.id,
          });

          await appendCustomerLedger(tx, {
            customerId,
            txType: "payment",
            direction: "credit",
            amount: paidAmount,
            paymentMethod: method,
            gameSessionId: sessionRow.id,
            paymentId: payRow.id,
            description: `پرداخت بابت بازی ${sessionNumber}`,
            txDate: sessionDate,
            createdBy: auth.user.id,
            chargeKind: "payment",
          });
        }

        // Balanced Accounting Journal:
        // Debit 1010 Cash/Bank = paidAmount
        // Debit 1020 Accounts Receivable = remainingAmount
        // Debit 5030 Sales Discounts = discountAmount
        // Credit 4010 Game Services Revenue = basePrice
        await createBalancedJournal(tx, {
          journalDate: sessionDate,
          description: `ثبت درآمد خدمت بازی ${gt.nameFa} (${sessionNumber}) - ${cust.firstName} ${cust.lastName}`,
          referenceType: "game_session",
          referenceId: sessionRow.id,
          createdBy: auth.user.id,
          lines: [
            { accountCode: "1010", debit: paidAmount, memo: "دریافت نقد/کارت بابت بازی" },
            { accountCode: "1020", debit: remainingAmount, memo: "مطالبه از مشتری بابت بازی" },
            { accountCode: "5030", debit: discountAmount, memo: "تخفیف خدمات بازی" },
            { accountCode: "4010", credit: basePrice, memo: `درآمد ${gt.nameFa}` },
          ],
        });

        if (remainingAmount > 0) {
          await createNotification(tx, {
            type: hadDebtBefore ? "debt_increased" : "new_debt",
            title: hadDebtBefore ? "افزایش بدهی مشتری" : "ثبت بدهی جدید مشتری",
            message: `بدهی ${remainingAmount.toLocaleString("en-US")} تومان بابت بازی ${gt.nameFa} برای مشتری «${cust.firstName} ${cust.lastName}» ثبت شد.`,
            severity: "warning",
            entityType: "customer",
            entityId: customerId,
          });
        }

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: "create_game_session",
          module: "games",
          entityType: "game_session",
          entityId: sessionRow.id,
          afterData: sessionRow,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `ثبت بازی ${gt.nameFa} برای «${cust.firstName} ${cust.lastName}» به مبلغ نهایی ${finalAmount} تومان`,
        });

        results.push(sessionRow);
      }

      return results;
    });

    return NextResponse.json({
      ok: true,
      sessions: createdSessions,
      message: "خدمات بازی با موفقیت ثبت شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت خدمت بازی";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
