import { db } from "@/db";
import {
  notifications,
  products,
  stockBalances,
  warehouses,
  systemSettings,
} from "@/db/schema";
import { and, eq, gte, sql } from "drizzle-orm";

type TxOrDb = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export async function createNotification(
  executor: TxOrDb,
  params: {
    type: string;
    title: string;
    message: string;
    severity?: "info" | "warning" | "critical";
    entityType?: string;
    entityId?: number;
  }
) {
  await executor.insert(notifications).values({
    type: params.type,
    title: params.title,
    message: params.message,
    severity: params.severity ?? "info",
    entityType: params.entityType ?? null,
    entityId: params.entityId ?? null,
  });
}

/**
 * Checks product stock levels (both Game Club and Total) and expiry date,
 * emitting unread notifications if thresholds are breached (avoiding spam within 12h).
 */
export async function evaluateProductAlerts(executor: TxOrDb, productId: number) {
  const [prod] = await executor
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  if (!prod || !prod.isActive) return;

  const balances = await executor
    .select({
      warehouseCode: warehouses.code,
      quantity: stockBalances.quantity,
    })
    .from(stockBalances)
    .innerJoin(warehouses, eq(stockBalances.warehouseId, warehouses.id))
    .where(eq(stockBalances.productId, productId));

  let totalQty = 0;
  let clubQty = 0;
  for (const b of balances) {
    totalQty += b.quantity;
    if (b.warehouseCode === "game_club") clubQty = b.quantity;
  }

  const twelveHoursAgo = new Date(Date.now() - 12 * 3600 * 1000);

  if (totalQty <= 0 || clubQty <= 0) {
    const existing = await executor
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.type, "out_of_stock"),
          eq(notifications.entityType, "product"),
          eq(notifications.entityId, productId),
          eq(notifications.isRead, false),
          gte(notifications.createdAt, twelveHoursAgo)
        )
      )
      .limit(1);
    if (existing.length === 0) {
      await createNotification(executor, {
        type: "out_of_stock",
        title: "اتمام موجودی محصول",
        message:
          totalQty <= 0
            ? `موجودی کل محصول «${prod.nameFa}» به اتمام رسیده است.`
            : `موجودی گیم‌کلاب محصول «${prod.nameFa}» به صفر رسیده است (موجودی کل: ${totalQty}).`,
        severity: "critical",
        entityType: "product",
        entityId: productId,
      });
    }
  } else if (totalQty <= prod.minStockAlert || clubQty <= prod.minStockAlert) {
    const existing = await executor
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.type, "low_stock"),
          eq(notifications.entityType, "product"),
          eq(notifications.entityId, productId),
          eq(notifications.isRead, false),
          gte(notifications.createdAt, twelveHoursAgo)
        )
      )
      .limit(1);
    if (existing.length === 0) {
      await createNotification(executor, {
        type: "low_stock",
        title: "هشدار کمبود موجودی",
        message: `موجودی محصول «${prod.nameFa}» پایین است (گیم‌کلاب: ${clubQty}، کل: ${totalQty}).`,
        severity: "warning",
        entityType: "product",
        entityId: productId,
      });
    }
  }

  if (prod.nearestExpiryDate) {
    const [setting] = await executor
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, "expiry_alert_days"))
      .limit(1);
    const alertDays = Number(setting?.value ?? 14) || 14;
    const cutoff = new Date(Date.now() + alertDays * 86400000);
    if (prod.nearestExpiryDate <= cutoff) {
      const existing = await executor
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.type, "expiring_soon"),
            eq(notifications.entityType, "product"),
            eq(notifications.entityId, productId),
            eq(notifications.isRead, false),
            gte(notifications.createdAt, twelveHoursAgo)
          )
        )
        .limit(1);
      if (existing.length === 0) {
        await createNotification(executor, {
          type: "expiring_soon",
          title: "نزدیک شدن تاریخ انقضای محصول",
          message: `تاریخ انقضای محصول «${prod.nameFa}» نزدیک شده است.`,
          severity: "warning",
          entityType: "product",
          entityId: productId,
        });
      }
    }
  }
}

export async function refreshSystemExpiryAndStockAlerts() {
  const activeProds = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.isActive, true));
  for (const p of activeProds) {
    await evaluateProductAlerts(db, p.id);
  }
  await db.execute(sql`SELECT 1`);
}
