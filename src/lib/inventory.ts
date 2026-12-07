import { db } from "@/db";
import {
  warehouses,
  products,
  stockBalances,
  stockBatches,
  inventoryMovements,
} from "@/db/schema";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { makeDocNumber } from "./audit";
import { evaluateProductAlerts } from "./notifications";

export type TxOrDb = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export async function getWarehouseByCode(tx: TxOrDb, code: "central" | "game_club") {
  const [wh] = await tx
    .select()
    .from(warehouses)
    .where(eq(warehouses.code, code))
    .limit(1);
  if (!wh) throw new Error(`انبار ${code} یافت نشد`);
  return wh;
}

export async function ensureStockBalanceRow(
  tx: TxOrDb,
  productId: number,
  warehouseId: number
) {
  const [existing] = await tx
    .select()
    .from(stockBalances)
    .where(
      and(eq(stockBalances.productId, productId), eq(stockBalances.warehouseId, warehouseId))
    )
    .limit(1);
  if (existing) return existing;

  const [created] = await tx
    .insert(stockBalances)
    .values({ productId, warehouseId, quantity: 0 })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [fetched] = await tx
    .select()
    .from(stockBalances)
    .where(
      and(eq(stockBalances.productId, productId), eq(stockBalances.warehouseId, warehouseId))
    )
    .limit(1);
  return fetched;
}

/**
 * Receive purchased items strictly into Central Warehouse (`central`).
 */
export async function receivePurchaseToCentral(
  tx: TxOrDb,
  params: {
    productId: number;
    quantity: number;
    unitCost: number;
    purchaseId: number;
    purchaseItemId: number;
    expiryDate?: Date | null;
    movementDate?: Date;
    notes?: string;
    createdBy: number;
  }
) {
  if (params.quantity <= 0) throw new Error("تعداد ورود به انبار باید مثبت باشد");
  const centralWh = await getWarehouseByCode(tx, "central");
  await ensureStockBalanceRow(tx, params.productId, centralWh.id);

  const [updatedBal] = await tx
    .update(stockBalances)
    .set({
      quantity: sql`${stockBalances.quantity} + ${params.quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(stockBalances.productId, params.productId),
        eq(stockBalances.warehouseId, centralWh.id)
      )
    )
    .returning();

  await tx.insert(stockBatches).values({
    productId: params.productId,
    warehouseId: centralWh.id,
    purchaseItemId: params.purchaseItemId,
    unitCost: params.unitCost,
    initialQty: params.quantity,
    remainingQty: params.quantity,
    expiryDate: params.expiryDate ?? null,
    receivedAt: params.movementDate ?? new Date(),
  });

  if (params.expiryDate) {
    const [prod] = await tx
      .select({ nearestExpiryDate: products.nearestExpiryDate })
      .from(products)
      .where(eq(products.id, params.productId))
      .limit(1);
    if (!prod?.nearestExpiryDate || params.expiryDate < prod.nearestExpiryDate) {
      await tx
        .update(products)
        .set({ nearestExpiryDate: params.expiryDate, updatedAt: new Date() })
        .where(eq(products.id, params.productId));
    }
  }

  await tx.insert(inventoryMovements).values({
    movementNumber: makeDocNumber("MOV"),
    productId: params.productId,
    warehouseId: centralWh.id,
    movementType: "purchase_in",
    quantity: params.quantity,
    balanceAfter: updatedBal.quantity,
    unitCost: params.unitCost,
    referenceType: "purchase",
    referenceId: params.purchaseId,
    notes: params.notes ?? "ورود خرید کالا به انبار مرکزی",
    movementDate: params.movementDate ?? new Date(),
    createdBy: params.createdBy,
  });

  await evaluateProductAlerts(tx, params.productId);
  return updatedBal.quantity;
}

/**
 * Consume FIFO batches from a source warehouse and return batch slices consumed.
 */
async function consumeFifoBatches(
  tx: TxOrDb,
  productId: number,
  warehouseId: number,
  neededQty: number,
  fallbackCost: number
): Promise<Array<{ qty: number; unitCost: number; expiryDate: Date | null }>> {
  const batches = await tx
    .select()
    .from(stockBatches)
    .where(
      and(
        eq(stockBatches.productId, productId),
        eq(stockBatches.warehouseId, warehouseId),
        gt(stockBatches.remainingQty, 0)
      )
    )
    .orderBy(asc(stockBatches.receivedAt), asc(stockBatches.id));

  let remainingToTake = neededQty;
  const taken: Array<{ qty: number; unitCost: number; expiryDate: Date | null }> = [];

  for (const b of batches) {
    if (remainingToTake <= 0) break;
    const take = Math.min(b.remainingQty, remainingToTake);
    await tx
      .update(stockBatches)
      .set({ remainingQty: b.remainingQty - take })
      .where(eq(stockBatches.id, b.id));
    taken.push({ qty: take, unitCost: b.unitCost, expiryDate: b.expiryDate });
    remainingToTake -= take;
  }

  if (remainingToTake > 0) {
    // Fallback if manual initial stock existed before batches
    taken.push({ qty: remainingToTake, unitCost: fallbackCost, expiryDate: null });
  }

  return taken;
}

/**
 * Transfer stock atomically between Central Warehouse and Game Club Warehouse.
 * Never creates revenue or expense! Preserves FIFO batch costs.
 */
export async function transferStockBetweenWarehouses(
  tx: TxOrDb,
  params: {
    productId: number;
    direction: "central_to_club" | "club_to_central";
    quantity: number;
    movementDate?: Date;
    notes?: string;
    createdBy: number;
  }
) {
  if (params.quantity <= 0 || !Number.isInteger(params.quantity)) {
    throw new Error("تعداد انتقال باید عدد صحیح مثبت باشد");
  }

  const [prod] = await tx
    .select()
    .from(products)
    .where(eq(products.id, params.productId))
    .limit(1);
  if (!prod) throw new Error("محصول یافت نشد");

  const centralWh = await getWarehouseByCode(tx, "central");
  const clubWh = await getWarehouseByCode(tx, "game_club");

  const fromWh = params.direction === "central_to_club" ? centralWh : clubWh;
  const toWh = params.direction === "central_to_club" ? clubWh : centralWh;

  const fromBal = await ensureStockBalanceRow(tx, params.productId, fromWh.id);
  await ensureStockBalanceRow(tx, params.productId, toWh.id);

  if (fromBal.quantity < params.quantity) {
    throw new Error(
      `موجودی کافی در ${fromWh.nameFa} وجود ندارد (موجودی فعلی: ${fromBal.quantity})`
    );
  }

  // Decrement source atomically with check
  const [updatedFrom] = await tx
    .update(stockBalances)
    .set({
      quantity: sql`${stockBalances.quantity} - ${params.quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(stockBalances.productId, params.productId),
        eq(stockBalances.warehouseId, fromWh.id),
        sql`${stockBalances.quantity} >= ${params.quantity}`
      )
    )
    .returning();

  if (!updatedFrom) {
    throw new Error(`موجودی کافی در ${fromWh.nameFa} وجود ندارد`);
  }

  const [updatedTo] = await tx
    .update(stockBalances)
    .set({
      quantity: sql`${stockBalances.quantity} + ${params.quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(stockBalances.productId, params.productId),
        eq(stockBalances.warehouseId, toWh.id)
      )
    )
    .returning();

  // Move FIFO batches preserving original purchase cost
  const slices = await consumeFifoBatches(
    tx,
    params.productId,
    fromWh.id,
    params.quantity,
    prod.purchasePrice
  );

  const now = params.movementDate ?? new Date();
  let totalCost = 0;
  for (const s of slices) {
    totalCost += s.qty * s.unitCost;
    await tx.insert(stockBatches).values({
      productId: params.productId,
      warehouseId: toWh.id,
      unitCost: s.unitCost,
      initialQty: s.qty,
      remainingQty: s.qty,
      expiryDate: s.expiryDate,
      receivedAt: now,
    });
  }
  const avgUnitCost = Math.round(totalCost / params.quantity);

  const movType =
    params.direction === "central_to_club" ? "transfer_to_club" : "transfer_to_central";

  await tx.insert(inventoryMovements).values({
    movementNumber: makeDocNumber("MOV"),
    productId: params.productId,
    warehouseId: fromWh.id,
    relatedWarehouseId: toWh.id,
    movementType: movType,
    quantity: -params.quantity,
    balanceAfter: updatedFrom.quantity,
    unitCost: avgUnitCost,
    referenceType: "transfer",
    notes: params.notes ?? `انتقال از ${fromWh.nameFa} به ${toWh.nameFa}`,
    movementDate: now,
    createdBy: params.createdBy,
  });

  await tx.insert(inventoryMovements).values({
    movementNumber: makeDocNumber("MOV"),
    productId: params.productId,
    warehouseId: toWh.id,
    relatedWarehouseId: fromWh.id,
    movementType: movType,
    quantity: params.quantity,
    balanceAfter: updatedTo.quantity,
    unitCost: avgUnitCost,
    referenceType: "transfer",
    notes: params.notes ?? `دریافت انتقالی از ${fromWh.nameFa} به ${toWh.nameFa}`,
    movementDate: now,
    createdBy: params.createdBy,
  });

  await evaluateProductAlerts(tx, params.productId);

  return {
    fromBalance: updatedFrom.quantity,
    toBalance: updatedTo.quantity,
  };
}

/**
 * Deduct sold items strictly from Game Club Warehouse (`game_club`) using FIFO batches.
 */
export async function deductSaleFromGameClub(
  tx: TxOrDb,
  params: {
    productId: number;
    quantity: number;
    invoiceId: number;
    invoiceNumber: string;
    saleDate?: Date;
    createdBy: number;
  }
): Promise<{ totalCogs: number; avgUnitCost: number }> {
  if (params.quantity <= 0 || !Number.isInteger(params.quantity)) {
    throw new Error("تعداد فروش باید عدد صحیح مثبت باشد");
  }

  const [prod] = await tx
    .select()
    .from(products)
    .where(eq(products.id, params.productId))
    .limit(1);
  if (!prod) throw new Error("محصول یافت نشد");

  const clubWh = await getWarehouseByCode(tx, "game_club");
  const clubBal = await ensureStockBalanceRow(tx, params.productId, clubWh.id);

  if (clubBal.quantity < params.quantity) {
    throw new Error(
      `موجودی گیم‌کلاب برای «${prod.nameFa}» کافی نیست (موجودی فعلی: ${clubBal.quantity}، درخواستی: ${params.quantity})`
    );
  }

  const [updated] = await tx
    .update(stockBalances)
    .set({
      quantity: sql`${stockBalances.quantity} - ${params.quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(stockBalances.productId, params.productId),
        eq(stockBalances.warehouseId, clubWh.id),
        sql`${stockBalances.quantity} >= ${params.quantity}`
      )
    )
    .returning();

  if (!updated) {
    throw new Error(`موجودی گیم‌کلاب برای «${prod.nameFa}» کافی نیست`);
  }

  const slices = await consumeFifoBatches(
    tx,
    params.productId,
    clubWh.id,
    params.quantity,
    prod.purchasePrice
  );

  let totalCogs = 0;
  for (const s of slices) {
    totalCogs += s.qty * s.unitCost;
  }
  const avgUnitCost = Math.round(totalCogs / params.quantity);

  await tx.insert(inventoryMovements).values({
    movementNumber: makeDocNumber("MOV"),
    productId: params.productId,
    warehouseId: clubWh.id,
    movementType: "sale_out",
    quantity: -params.quantity,
    balanceAfter: updated.quantity,
    unitCost: avgUnitCost,
    referenceType: "invoice",
    referenceId: params.invoiceId,
    notes: `فروش طی فاکتور ${params.invoiceNumber}`,
    movementDate: params.saleDate ?? new Date(),
    createdBy: params.createdBy,
  });

  await evaluateProductAlerts(tx, params.productId);

  return { totalCogs, avgUnitCost };
}

/**
 * Return stock back to Game Club Warehouse on invoice cancellation.
 */
export async function returnSaleToGameClub(
  tx: TxOrDb,
  params: {
    productId: number;
    quantity: number;
    unitCost: number;
    invoiceId: number;
    invoiceNumber: string;
    reason: string;
    createdBy: number;
  }
) {
  const clubWh = await getWarehouseByCode(tx, "game_club");
  await ensureStockBalanceRow(tx, params.productId, clubWh.id);

  const [updated] = await tx
    .update(stockBalances)
    .set({
      quantity: sql`${stockBalances.quantity} + ${params.quantity}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(stockBalances.productId, params.productId),
        eq(stockBalances.warehouseId, clubWh.id)
      )
    )
    .returning();

  await tx.insert(stockBatches).values({
    productId: params.productId,
    warehouseId: clubWh.id,
    unitCost: params.unitCost,
    initialQty: params.quantity,
    remainingQty: params.quantity,
    receivedAt: new Date(),
  });

  await tx.insert(inventoryMovements).values({
    movementNumber: makeDocNumber("MOV"),
    productId: params.productId,
    warehouseId: clubWh.id,
    movementType: "sale_return",
    quantity: params.quantity,
    balanceAfter: updated.quantity,
    unitCost: params.unitCost,
    referenceType: "cancellation",
    referenceId: params.invoiceId,
    notes: `برگشت کالا بابت لغو فاکتور ${params.invoiceNumber}: ${params.reason}`,
    movementDate: new Date(),
    createdBy: params.createdBy,
  });
}

/**
 * Record waste, loss, or manual stock adjustment on either warehouse.
 */
export async function recordManualStockAdjustment(
  tx: TxOrDb,
  params: {
    productId: number;
    warehouseCode: "central" | "game_club";
    movementType: "waste" | "adjustment_in" | "adjustment_out";
    quantity: number; // positive magnitude
    notes: string;
    createdBy: number;
  }
) {
  if (params.quantity <= 0 || !Number.isInteger(params.quantity)) {
    throw new Error("تعداد باید عدد صحیح مثبت باشد");
  }
  const [prod] = await tx
    .select()
    .from(products)
    .where(eq(products.id, params.productId))
    .limit(1);
  if (!prod) throw new Error("محصول یافت نشد");

  const wh = await getWarehouseByCode(tx, params.warehouseCode);
  const bal = await ensureStockBalanceRow(tx, params.productId, wh.id);

  const isOut = params.movementType === "waste" || params.movementType === "adjustment_out";
  if (isOut && bal.quantity < params.quantity) {
    throw new Error(
      `موجودی ${wh.nameFa} کمتر از مقدار کاهشی است (موجودی: ${bal.quantity})`
    );
  }

  const delta = isOut ? -params.quantity : params.quantity;
  const [updated] = await tx
    .update(stockBalances)
    .set({
      quantity: sql`${stockBalances.quantity} + ${delta}`,
      updatedAt: new Date(),
    })
    .where(
      and(eq(stockBalances.productId, params.productId), eq(stockBalances.warehouseId, wh.id))
    )
    .returning();

  let unitCost = prod.purchasePrice;
  if (isOut) {
    const slices = await consumeFifoBatches(
      tx,
      params.productId,
      wh.id,
      params.quantity,
      prod.purchasePrice
    );
    const total = slices.reduce((acc, s) => acc + s.qty * s.unitCost, 0);
    unitCost = Math.round(total / params.quantity);
  } else {
    await tx.insert(stockBatches).values({
      productId: params.productId,
      warehouseId: wh.id,
      unitCost: prod.purchasePrice,
      initialQty: params.quantity,
      remainingQty: params.quantity,
      receivedAt: new Date(),
    });
  }

  await tx.insert(inventoryMovements).values({
    movementNumber: makeDocNumber("MOV"),
    productId: params.productId,
    warehouseId: wh.id,
    movementType: params.movementType,
    quantity: delta,
    balanceAfter: updated.quantity,
    unitCost,
    referenceType: "manual",
    notes: params.notes,
    movementDate: new Date(),
    createdBy: params.createdBy,
  });

  await evaluateProductAlerts(tx, params.productId);
  return updated.quantity;
}
