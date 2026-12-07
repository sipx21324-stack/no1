import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  customers,
  customerBalances,
  gameSessions,
  smsMessages,
  smsTemplates,
  users,
} from "@/db/schema";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import {
  estimateSmsParts,
  fetchRayganGroupStatus,
  getRayganServerConfig,
  makeSmsDedupHash,
  normalizeIranMobile,
  sendRayganSms,
  testRayganConnection,
} from "@/lib/smsraygan";
import { parseFlexibleDate } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("sms", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const checkConn = url.searchParams.get("checkConnection") === "1";
    const previewMode = url.searchParams.get("previewAudience");

    // Audience filter builder
    if (previewMode) {
      const gameCode = url.searchParams.get("gameCode") ?? "";
      const days = url.searchParams.get("days") ? Number(url.searchParams.get("days")) : null;
      const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
      const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
      const minPaid = url.searchParams.get("minPaid")
        ? Number(url.searchParams.get("minPaid"))
        : null;
      const maxPaid = url.searchParams.get("maxPaid")
        ? Number(url.searchParams.get("maxPaid"))
        : null;

      const allCust = await db
        .select({
          id: customers.id,
          customerCode: customers.customerCode,
          firstName: customers.firstName,
          lastName: customers.lastName,
          phone: customers.phone,
          currentDebt: customerBalances.currentDebt,
          totalPayments: customerBalances.totalPayments,
          lastVisitAt: customerBalances.lastVisitAt,
        })
        .from(customers)
        .leftJoin(customerBalances, eq(customers.id, customerBalances.customerId))
        .where(isNull(customers.deletedAt));

      let gameCustIds: Set<number> | null = null;
      if (previewMode === "by_game" && gameCode) {
        const cutoff = days ? new Date(Date.now() - days * 86400000) : null;
        const gs = await db
          .select({
            customerId: gameSessions.customerId,
            sessionDate: gameSessions.sessionDate,
            status: gameSessions.status,
          })
          .from(gameSessions)
          .where(eq(gameSessions.gameCode, gameCode));
        gameCustIds = new Set(
          gs
            .filter(
              (r) =>
                r.status !== "cancelled" &&
                (!cutoff || r.sessionDate >= cutoff) &&
                (!startDate || r.sessionDate >= startDate) &&
                (!endDate || r.sessionDate <= endDate)
            )
            .map((r) => r.customerId)
        );
      }

      const matched = allCust.filter((c) => {
        if (previewMode === "debtors") return (c.currentDebt ?? 0) > 0;
        if (previewMode === "by_game") {
          return gameCustIds ? gameCustIds.has(c.id) : false;
        }
        if (previewMode === "by_visit_date") {
          if (!c.lastVisitAt) return false;
          if (startDate && c.lastVisitAt < startDate) return false;
          if (endDate && c.lastVisitAt > endDate) return false;
          return true;
        }
        if (previewMode === "by_payment") {
          const paid = c.totalPayments ?? 0;
          if (minPaid !== null && paid < minPaid) return false;
          if (maxPaid !== null && paid > maxPaid) return false;
          return true;
        }
        return true; // "all"
      });

      return NextResponse.json({ recipients: matched });
    }

    const templates = await db
      .select()
      .from(smsTemplates)
      .where(isNull(smsTemplates.deletedAt))
      .orderBy(smsTemplates.id);

    const history = await db
      .select({
        id: smsMessages.id,
        recipientPhone: smsMessages.recipientPhone,
        customerId: smsMessages.customerId,
        customerFirstName: customers.firstName,
        customerLastName: customers.lastName,
        messageBody: smsMessages.messageBody,
        userGroupId: smsMessages.userGroupId,
        providerGroupId: smsMessages.providerGroupId,
        providerMessageId: smsMessages.providerMessageId,
        smsParts: smsMessages.smsParts,
        estimatedCost: smsMessages.estimatedCost,
        status: smsMessages.status,
        statusTextFa: smsMessages.statusTextFa,
        errorMessage: smsMessages.errorMessage,
        sentAt: smsMessages.sentAt,
        senderName: users.username,
      })
      .from(smsMessages)
      .leftJoin(customers, eq(smsMessages.customerId, customers.id))
      .innerJoin(users, eq(smsMessages.sentBy, users.id))
      .orderBy(desc(smsMessages.sentAt), desc(smsMessages.id))
      .limit(200);

    const cfg = await getRayganServerConfig();
    const connection = checkConn
      ? await testRayganConnection()
      : {
          connected: null,
          configured: Boolean(cfg.username && cfg.password && cfg.senderNumber),
          enabled: cfg.enabled,
          senderNumber: cfg.senderNumber,
          baseUrl: cfg.baseUrl,
          message: cfg.username
            ? "تنظیمات اتصال ثبت شده است (برای استعلام اعتبار بررسی اتصال را بزنید)"
            : "اطلاعات وب‌سرویس SMSRaygan هنوز در تنظیمات وارد نشده است",
          credit: null,
          tariff: null,
        };

    return NextResponse.json({
      templates,
      history,
      connection,
    });
  } catch (error) {
    console.error("GET /api/sms error:", error);
    return NextResponse.json({ error: "خطا در دریافت اطلاعات پنل پیامکی" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("sms", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const action = String(body.action ?? "send");
    const meta = await getRequestMeta(req);

    if (action === "save_template") {
      const title = String(body.title ?? "").trim();
      const category = String(body.category ?? "custom").trim();
      const tplBody = String(body.body ?? "").trim();
      if (!title || !tplBody) {
        return NextResponse.json(
          { error: "عنوان و متن الگوی پیامک الزامی است" },
          { status: 400 }
        );
      }
      const [created] = await db
        .insert(smsTemplates)
        .values({
          title,
          category,
          body: tplBody,
          createdBy: auth.user.id,
        })
        .returning();
      return NextResponse.json({
        ok: true,
        template: created,
        message: "متن آماده پیامک ذخیره شد",
      });
    }

    if (action === "delete_template") {
      const id = Number(body.templateId);
      const reason = body.reason ? String(body.reason).trim() : "حذف الگوی پیامک توسط کاربر";
      const [tpl] = await db
        .select()
        .from(smsTemplates)
        .where(eq(smsTemplates.id, id))
        .limit(1);
      if (tpl && !tpl.deletedAt) {
        await db.transaction(async (tx) => {
          await tx
            .update(smsTemplates)
            .set({
              isActive: false,
              deletedAt: new Date(),
              deletedBy: auth.user.id,
              deleteReason: reason,
            })
            .where(eq(smsTemplates.id, id));
          await recordAuditLog(tx, {
            userId: auth.user.id,
            username: auth.user.username,
            action: "delete_sms_template",
            module: "sms",
            entityType: "sms_template",
            entityId: id,
            beforeData: tpl,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            description: `حذف الگوی پیامک «${tpl.title}» و انتقال به بایگانی`,
          });
        });
      }
      return NextResponse.json({ ok: true, message: "الگو حذف و به بایگانی حذف‌شده‌ها منتقل شد" });
    }

    if (action === "sync_status") {
      const providerGroupId = String(body.providerGroupId ?? "").trim();
      if (!providerGroupId) {
        return NextResponse.json({ error: "شناسه گروه پیام نامعتبر است" }, { status: 400 });
      }
      const statusRes = await fetchRayganGroupStatus(providerGroupId);
      if (!statusRes.ok) {
        return NextResponse.json({ error: statusRes.message }, { status: 400 });
      }
      for (const item of statusRes.items) {
        await db
          .update(smsMessages)
          .set({
            status: item.status,
            statusTextFa: item.statusTextFa,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(smsMessages.providerGroupId, providerGroupId),
              eq(smsMessages.recipientPhone, item.mobile)
            )
          );
      }
      return NextResponse.json({
        ok: true,
        updatedCount: statusRes.items.length,
        message: statusRes.message,
      });
    }

    // Default action: send SMS
    const messageBody = String(body.messageBody ?? "").trim();
    const templateId = body.templateId ? Number(body.templateId) : null;
    const customerIds: number[] = Array.isArray(body.customerIds)
      ? body.customerIds.map(Number)
      : [];
    const customPhones: string[] = Array.isArray(body.phones)
      ? body.phones.map((p: unknown) => normalizeIranMobile(String(p)))
      : [];

    if (!messageBody) {
      return NextResponse.json({ error: "متن پیامک نمی‌تواند خالی باشد" }, { status: 400 });
    }

    const recipientsMap = new Map<string, { phone: string; customerId: number | null }>();
    if (customerIds.length > 0) {
      const custRows = await db
        .select({ id: customers.id, phone: customers.phone })
        .from(customers)
        .where(inArray(customers.id, customerIds));
      for (const c of custRows) {
        const clean = normalizeIranMobile(c.phone);
        if (clean.length >= 10) {
          recipientsMap.set(clean, { phone: clean, customerId: c.id });
        }
      }
    }
    for (const p of customPhones) {
      if (p.length >= 10 && !recipientsMap.has(p)) {
        recipientsMap.set(p, { phone: p, customerId: null });
      }
    }

    const recipients = Array.from(recipientsMap.values());
    if (recipients.length === 0) {
      return NextResponse.json(
        { error: "هیچ شماره موبایل معتبری انتخاب نشده است" },
        { status: 400 }
      );
    }

    // Prevent accidental duplicate sends within 2 minutes
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const recentDupCheck = await db
      .select({ dedupHash: smsMessages.dedupHash })
      .from(smsMessages)
      .where(gte(smsMessages.sentAt, twoMinutesAgo));
    const recentHashes = new Set(recentDupCheck.map((r) => r.dedupHash).filter(Boolean));

    const toSend = recipients.filter(
      (r) => !recentHashes.has(makeSmsDedupHash(r.phone, messageBody))
    );

    if (toSend.length === 0) {
      return NextResponse.json(
        { error: "برای جلوگیری از ارسال تکراری، این پیامک اخیراً به همین شماره‌ها ارسال شده است" },
        { status: 409 }
      );
    }

    const { parts } = estimateSmsParts(messageBody);
    const estimatedPerSmsCost = parts * 180; // approx Toman estimate if tariff not returned
    const userGroupId = `${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const dispatchRes = await sendRayganSms({
      mobiles: toSend.map((r) => r.phone),
      message: messageBody,
      userGroupId,
    });

    await db.transaction(async (tx) => {
      for (const r of toSend) {
        const perMobile = dispatchRes.perMobileResult.find((m) => m.mobile === r.phone);
        await tx.insert(smsMessages).values({
          recipientPhone: r.phone,
          customerId: r.customerId,
          messageBody,
          templateId,
          userGroupId,
          providerGroupId: dispatchRes.providerGroupId,
          providerMessageId: perMobile?.providerId ?? null,
          smsParts: parts,
          estimatedCost: estimatedPerSmsCost,
          status: dispatchRes.ok ? "queued" : "failed",
          statusTextFa: dispatchRes.ok ? "ارسال شد / در صف گزارش" : "ناموفق",
          errorMessage: dispatchRes.errorMessage,
          dedupHash: makeSmsDedupHash(r.phone, messageBody),
          sentBy: auth.user.id,
        });
      }

      if (!dispatchRes.ok) {
        await createNotification(tx, {
          type: "sms_error",
          title: "خطای ارسال پیامک (SMSRaygan)",
          message: dispatchRes.errorMessage ?? "خطا در برقراری ارتباط با سامانه پیامکی",
          severity: "critical",
        });
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "send_sms",
        module: "sms",
        entityType: "sms_group",
        entityId: userGroupId,
        afterData: {
          recipientCount: toSend.length,
          parts,
          ok: dispatchRes.ok,
          error: dispatchRes.errorMessage,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ارسال پیامک گروهی به ${toSend.length} شماره (${dispatchRes.ok ? "موفق" : "ناموفق"})`,
      });
    });

    if (!dispatchRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: dispatchRes.errorMessage ?? "خطا در ارسال پیامک از طریق SMSRaygan",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      sentCount: toSend.length,
      parts,
      providerGroupId: dispatchRes.providerGroupId,
      message: `پیامک با موفقیت برای ${toSend.length} شماره ارسال شد`,
    });
  } catch (error) {
    console.error("POST /api/sms error:", error);
    return NextResponse.json({ error: "خطا در ارسال پیامک" }, { status: 500 });
  }
}
