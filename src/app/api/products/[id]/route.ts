import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  products,
  productCategories,
  stockBalances,
  stockBatches,
  warehouses,
  inventoryMovements,
  invoiceItems,
  invoices,
  customers,
  users,
} from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { parseFlexibleDate, parseTomanInt } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("products", "view");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const productId = Number(id);
    if (!Number.isInteger(productId)) {
      return NextResponse.json({ error: "شناسه محصول نامعتبر است" }, { status: 400 });
    }

    const url = new URL(req.url);
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);
    const movementTypeFilter = url.searchParams.get("movementType") ?? "";
    const warehouseFilter = url.searchParams.get("warehouseCode") ?? "";

    const [prodRow] = await db
      .select({
        product: products,
        categoryName: productCategories.nameFa,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
      .where(eq(products.id, productId))
      .limit(1);

    if (!prodRow) {
      return NextResponse.json({ error: "محصول یافت نشد" }, { status: 404 });
    }

    const whs = await db.select().from(warehouses);
    const centralWh = whs.find((w) => w.code === "central");
    const clubWh = whs.find((w) => w.code === "game_club");

    const bals = await db
      .select()
      .from(stockBalances)
      .where(eq(stockBalances.productId, productId));

    const centralQty = bals.find((b) => b.warehouseId === centralWh?.id)?.quantity ?? 0;
    const clubQty = bals.find((b) => b.warehouseId === clubWh?.id)?.quantity ?? 0;

    const batches = await db
      .select()
      .from(stockBatches)
      .where(eq(stockBatches.productId, productId));

    const allMovements = await db
      .select({
        id: inventoryMovements.id,
        movementNumber: inventoryMovements.movementNumber,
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
      .innerJoin(warehouses, eq(inventoryMovements.warehouseId, warehouses.id))
      .innerJoin(users, eq(inventoryMovements.createdBy, users.id))
      .where(eq(inventoryMovements.productId, productId))
      .orderBy(desc(inventoryMovements.movementDate), desc(inventoryMovements.id));

    // Calculate opening stock before startDate and period totals
    let openingStock = 0;
    if (startDate) {
      for (const m of allMovements) {
        if (m.movementDate < startDate) {
          openingStock += m.quantity;
        }
      }
    }

    const filteredMovements = allMovements.filter((m) => {
      if (startDate && m.movementDate < startDate) return false;
      if (endDate && m.movementDate > endDate) return false;
      if (movementTypeFilter && m.movementType !== movementTypeFilter) return false;
      if (warehouseFilter && m.warehouseCode !== warehouseFilter) return false;
      return true;
    });

    const summary = {
      openingStock,
      purchasedQty: 0,
      centralInQty: 0,
      transferredToClubQty: 0,
      returnedFromClubQty: 0,
      soldQty: 0,
      saleReturnedQty: 0,
      wasteQty: 0,
      closingStock: centralQty + clubQty,
    };

    for (const m of filteredMovements) {
      if (m.movementType === "purchase_in") {
        summary.purchasedQty += m.quantity;
        summary.centralInQty += m.quantity;
      } else if (m.movementType === "adjustment_in" && m.warehouseCode === "central") {
        summary.centralInQty += m.quantity;
      } else if (m.movementType === "transfer_to_club" && m.quantity > 0) {
        summary.transferredToClubQty += m.quantity;
      } else if (m.movementType === "transfer_to_central" && m.quantity > 0) {
        summary.returnedFromClubQty += m.quantity;
      } else if (m.movementType === "sale_out") {
        summary.soldQty += Math.abs(m.quantity);
      } else if (m.movementType === "sale_return") {
        summary.saleReturnedQty += m.quantity;
      } else if (m.movementType === "waste" || m.movementType === "adjustment_out") {
        summary.wasteQty += Math.abs(m.quantity);
      }
    }

    // Buyers of this product
    const buyersRaw = await db
      .select({
        invoiceId: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        invoiceDate: invoices.invoiceDate,
        isStaffSale: invoices.isStaffSale,
        status: invoices.status,
        customerId: customers.id,
        customerCode: customers.customerCode,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
        quantity: invoiceItems.quantity,
        unitPriceSnapshot: invoiceItems.unitPriceSnapshot,
        lineTotal: invoiceItems.lineTotal,
        lineProfit: invoiceItems.lineProfit,
      })
      .from(invoiceItems)
      .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(eq(invoiceItems.productId, productId))
      .orderBy(desc(invoices.invoiceDate));

    const buyers = buyersRaw.filter((b) => {
      if (startDate && b.invoiceDate < startDate) return false;
      if (endDate && b.invoiceDate > endDate) return false;
      return true;
    });

    const activeBuyers = buyers.filter((b) => b.status !== "cancelled");
    const totalSoldAllTime = activeBuyers.reduce((s, b) => s + b.quantity, 0);
    const totalProfitAllTime = activeBuyers.reduce((s, b) => s + b.lineProfit, 0);

    return NextResponse.json({
      product: {
        ...prodRow.product,
        categoryName: prodRow.categoryName ?? "بدون دسته‌بندی",
        centralQty,
        clubQty,
        totalQty: centralQty + clubQty,
        regularUnitProfit: prodRow.product.regularSellPrice - prodRow.product.purchasePrice,
        staffUnitProfit: prodRow.product.staffSellPrice - prodRow.product.purchasePrice,
        totalSoldAllTime,
        totalProfitAllTime,
      },
      batches,
      movements: filteredMovements,
      movementSummary: summary,
      buyers,
    });
  } catch (error) {
    console.error("GET /api/products/[id] error:", error);
    return NextResponse.json({ error: "خطا در دریافت پرونده محصول" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("products", "edit");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const productId = Number(id);
    const body = await req.json();
    const meta = await getRequestMeta(req);

    const [existing] = await db
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "محصول یافت نشد" }, { status: 404 });
    }

    const purchasePrice =
      body.purchasePrice !== undefined
        ? parseTomanInt(body.purchasePrice, { fieldName: "قیمت خرید" })
        : existing.purchasePrice;
    const regularSellPrice =
      body.regularSellPrice !== undefined
        ? parseTomanInt(body.regularSellPrice, { fieldName: "قیمت فروش عادی" })
        : existing.regularSellPrice;
    const staffSellPrice =
      body.staffSellPrice !== undefined
        ? parseTomanInt(body.staffSellPrice, { fieldName: "قیمت فروش پرسنلی" })
        : existing.staffSellPrice;

    const priceChanged =
      purchasePrice !== existing.purchasePrice ||
      regularSellPrice !== existing.regularSellPrice ||
      staffSellPrice !== existing.staffSellPrice;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(products)
        .set({
          nameFa: body.nameFa ? String(body.nameFa).trim() : existing.nameFa,
          barcode:
            body.barcode !== undefined
              ? body.barcode
                ? String(body.barcode).trim()
                : null
              : existing.barcode,
          categoryId:
            body.categoryId !== undefined
              ? body.categoryId
                ? Number(body.categoryId)
                : null
              : existing.categoryId,
          imageUrl:
            body.imageUrl !== undefined
              ? body.imageUrl
                ? String(body.imageUrl).trim()
                : null
              : existing.imageUrl,
          unit: body.unit ? String(body.unit).trim() : existing.unit,
          purchasePrice,
          regularSellPrice,
          staffSellPrice,
          minStockAlert:
            body.minStockAlert !== undefined
              ? Math.max(0, Number(body.minStockAlert) || 0)
              : existing.minStockAlert,
          nearestExpiryDate:
            body.nearestExpiryDate !== undefined
              ? parseFlexibleDate(body.nearestExpiryDate, false)
              : existing.nearestExpiryDate,
          isActive:
            body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
          description:
            body.description !== undefined
              ? body.description
                ? String(body.description).trim()
                : null
              : existing.description,
          updatedAt: new Date(),
        })
        .where(eq(products.id, productId))
        .returning();

      if (priceChanged) {
        await createNotification(tx, {
          type: "price_changed",
          title: "تغییر قیمت محصول",
          message: `قیمت محصول «${row.nameFa}» توسط ${auth.user.username} تغییر یافت (فروش عادی: ${regularSellPrice.toLocaleString("en-US")} تومان).`,
          severity: "info",
          entityType: "product",
          entityId: productId,
        });
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "update_product",
        module: "products",
        entityType: "product",
        entityId: productId,
        beforeData: existing,
        afterData: row,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ویرایش مشخصات و قیمت محصول «${row.nameFa}»`,
      });

      return row;
    });

    return NextResponse.json({
      ok: true,
      product: updated,
      message: "محصول با موفقیت ویرایش شد (فاکتورهای قبلی بدون تغییر باقی ماندند)",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ویرایش محصول";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("products", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const productId = Number(id);
    if (!Number.isInteger(productId)) {
      return NextResponse.json({ error: "شناسه محصول نامعتبر است" }, { status: 400 });
    }

    let deleteReason = "حذف توسط کاربر";
    try {
      const body = await req.json();
      if (body?.reason && String(body.reason).trim()) {
        deleteReason = String(body.reason).trim();
      }
    } catch {
      // optional JSON body
    }

    const [existing] = await db
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "محصول یافت نشد" }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ error: "این محصول قبلاً حذف و بایگانی شده است" }, { status: 400 });
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      await tx
        .update(products)
        .set({
          isActive: false,
          deletedAt: new Date(),
          deletedBy: auth.user.id,
          deleteReason,
          updatedAt: new Date(),
        })
        .where(eq(products.id, productId));

      await createNotification(tx, {
        type: "product_deleted",
        title: "حذف و بایگانی محصول",
        message: `محصول «${existing.nameFa}» (${existing.sku}) توسط ${auth.user.username} به بایگانی حذف‌شده‌ها منتقل شد. دلیل: ${deleteReason}`,
        severity: "warning",
        entityType: "product",
        entityId: productId,
      });

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "delete_product",
        module: "products",
        entityType: "product",
        entityId: productId,
        beforeData: existing,
        afterData: { deletedAt: new Date(), deleteReason },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `حذف محصول «${existing.nameFa}» (${existing.sku}) و انتقال به بایگانی حذف‌شده‌ها: ${deleteReason}`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "محصول با موفقیت حذف و به بایگانی حذف‌شده‌ها منتقل شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در حذف محصول";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
