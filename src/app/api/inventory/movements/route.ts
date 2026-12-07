import { NextResponse } from "next/server";
import { db } from "@/db";
import { inventoryMovements, products, users, warehouses } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";
import { parseFlexibleDate } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("inventory", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const productId = url.searchParams.get("productId")
      ? Number(url.searchParams.get("productId"))
      : null;
    const warehouseCode = url.searchParams.get("warehouseCode") ?? "";
    const movementType = url.searchParams.get("movementType") ?? "";
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

    const rows = await db
      .select({
        id: inventoryMovements.id,
        movementNumber: inventoryMovements.movementNumber,
        productId: inventoryMovements.productId,
        productName: products.nameFa,
        productSku: products.sku,
        productUnit: products.unit,
        warehouseId: inventoryMovements.warehouseId,
        warehouseCode: warehouses.code,
        warehouseName: warehouses.nameFa,
        movementType: inventoryMovements.movementType,
        quantity: inventoryMovements.quantity,
        balanceAfter: inventoryMovements.balanceAfter,
        unitCost: inventoryMovements.unitCost,
        referenceType: inventoryMovements.referenceType,
        referenceId: inventoryMovements.referenceId,
        notes: inventoryMovements.notes,
        movementDate: inventoryMovements.movementDate,
        staffName: users.username,
      })
      .from(inventoryMovements)
      .innerJoin(products, eq(inventoryMovements.productId, products.id))
      .innerJoin(warehouses, eq(inventoryMovements.warehouseId, warehouses.id))
      .innerJoin(users, eq(inventoryMovements.createdBy, users.id))
      .orderBy(desc(inventoryMovements.movementDate), desc(inventoryMovements.id));

    const filtered = rows.filter((r) => {
      if (productId && r.productId !== productId) return false;
      if (warehouseCode && r.warehouseCode !== warehouseCode) return false;
      if (movementType && r.movementType !== movementType) return false;
      if (startDate && r.movementDate < startDate) return false;
      if (endDate && r.movementDate > endDate) return false;
      if (q) {
        const text = `${r.movementNumber} ${r.productName} ${r.productSku} ${r.notes ?? ""}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    const totals = filtered.reduce(
      (acc, r) => {
        if (r.quantity > 0) acc.totalIn += r.quantity;
        else acc.totalOut += Math.abs(r.quantity);
        acc.netQty += r.quantity;
        acc.totalValue += Math.abs(r.quantity) * r.unitCost;
        return acc;
      },
      { totalIn: 0, totalOut: 0, netQty: 0, totalValue: 0 }
    );

    return NextResponse.json({ movements: filtered, totals });
  } catch (error) {
    console.error("GET /api/inventory/movements error:", error);
    return NextResponse.json({ error: "خطا در دریافت گردش کالا" }, { status: 500 });
  }
}
