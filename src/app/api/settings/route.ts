import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  cashAccounts,
  gameTypes,
  productCategories,
  systemSettings,
  warehouses,
} from "@/db/schema";
import { eq, isNull } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { parseTomanInt } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requirePermission("settings", "view");
    if ("error" in auth) return auth.error;

    const [settingsRows, gTypes, cats, cashAccts, whs] = await Promise.all([
      db.select().from(systemSettings),
      db.select().from(gameTypes).orderBy(gameTypes.sortOrder),
      db.select().from(productCategories).where(isNull(productCategories.deletedAt)).orderBy(productCategories.sortOrder),
      db.select().from(cashAccounts).orderBy(cashAccounts.sortOrder),
      db.select().from(warehouses).orderBy(warehouses.id),
    ]);

    const settings: Record<string, string> = {};
    for (const s of settingsRows) {
      if (s.isSecret) {
        settings[s.key] = s.value ? "••••••••" : "";
      } else {
        settings[s.key] = s.value;
      }
    }

    return NextResponse.json({
      settings,
      gameTypes: gTypes,
      categories: cats,
      cashAccounts: cashAccts,
      warehouses: whs,
    });
  } catch (error) {
    console.error("GET /api/settings error:", error);
    return NextResponse.json({ error: "خطا در دریافت تنظیمات" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requirePermission("settings", "edit");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      if (body.settings && typeof body.settings === "object") {
        for (const [key, rawVal] of Object.entries(
          body.settings as Record<string, string>
        )) {
          const val = String(rawVal ?? "");
          const [existing] = await tx
            .select()
            .from(systemSettings)
            .where(eq(systemSettings.key, key))
            .limit(1);

          // Never overwrite secrets with mask placeholder
          if (existing?.isSecret && (val === "••••••••" || val === "")) {
            continue;
          }

          if (existing) {
            await tx
              .update(systemSettings)
              .set({ value: val, updatedBy: auth.user.id, updatedAt: new Date() })
              .where(eq(systemSettings.key, key));
          } else {
            await tx.insert(systemSettings).values({
              key,
              value: val,
              category: key.startsWith("sms_") ? "sms" : "club",
              isSecret: key === "sms_password" || key === "sms_username",
              updatedBy: auth.user.id,
            });
          }
        }
      }

      if (Array.isArray(body.gameTypes)) {
        for (const g of body.gameTypes as Array<{
          id: number;
          nameFa?: string;
          hourlyRate: number;
          extraPlayerRate?: number;
          isActive?: boolean;
        }>) {
          await tx
            .update(gameTypes)
            .set({
              nameFa: g.nameFa,
              hourlyRate: parseTomanInt(g.hourlyRate, { fieldName: "نرخ ساعتی بازی" }),
              extraPlayerRate: parseTomanInt(g.extraPlayerRate ?? 0, {
                fieldName: "نرخ نفر اضافه",
              }),
              isActive: g.isActive ?? true,
            })
            .where(eq(gameTypes.id, Number(g.id)));
        }
      }

      if (body.newCategoryName) {
        await tx
          .insert(productCategories)
          .values({
            nameFa: String(body.newCategoryName).trim(),
            description: body.newCategoryDesc ? String(body.newCategoryDesc).trim() : null,
          })
          .onConflictDoNothing();
      }

      if (body.newCashAccountName) {
        const nameFa = String(body.newCashAccountName).trim();
        await tx.insert(cashAccounts).values({
          code: `bank_${Date.now().toString().slice(-5)}`,
          nameFa,
          accountType: "bank",
          bankDetails: body.newCashAccountDetails
            ? String(body.newCashAccountDetails).trim()
            : null,
        });
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "update_settings",
        module: "settings",
        entityType: "system_settings",
        afterData: { keysUpdated: Object.keys(body.settings ?? {}) },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: "به‌روزرسانی تنظیمات سیستم، قیمت خدمات بازی یا دسته‌بندی‌ها",
      });
    });

    return NextResponse.json({
      ok: true,
      message: "تنظیمات سیستم با موفقیت ذخیره شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ذخیره تنظیمات";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
