import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  products,
  productCategories,
  stockBalances,
  stockBatches,
  warehouses,
  invoiceItems,
  invoices,
} from "@/db/schema";
import { desc, eq, isNull, ne } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { ensureStockBalanceRow, getWarehouseByCode, recordManualStockAdjustment } from "@/lib/inventory";
import { parseFlexibleDate, parseTomanInt } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("products", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const categoryId = url.searchParams.get("categoryId")
      ? Number(url.searchParams.get("categoryId"))
      : null;
    const stockFilter = url.searchParams.get("stockFilter") ?? ""; // low | out | expiring

    const cats = await db
      .select()
      .from(productCategories)
      .where(isNull(productCategories.deletedAt))
      .orderBy(productCategories.sortOrder);

    const whs = await db.select().from(warehouses);
    const centralId = whs.find((w) => w.code === "central")?.id;
    const clubId = whs.find((w) => w.code === "game_club")?.id;

    const prodRows = await db
      .select({
        product: products,
        categoryName: productCategories.nameFa,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.categoryId, productCategories.id))
      .where(isNull(products.deletedAt))
      .orderBy(desc(products.createdAt));

    const balances = await db.select().from(stockBalances);
    const batches = await db.select().from(stockBatches);

    // Aggregate actual sales & FIFO profits from non-cancelled invoices
    const soldRows = await db
      .select({
        productId: invoiceItems.productId,
        quantity: invoiceItems.quantity,
        lineTotal: invoiceItems.lineTotal,
        lineProfit: invoiceItems.lineProfit,
        status: invoices.status,
      })
      .from(invoiceItems)
      .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
      .where(ne(invoices.status, "cancelled"));

    const soldMap = new Map<number, { qty: number; rev: number; profit: number }>();
    for (const sr of soldRows) {
      const prev = soldMap.get(sr.productId) ?? { qty: 0, rev: 0, profit: 0 };
      prev.qty += sr.quantity;
      prev.rev += sr.lineTotal;
      prev.profit += sr.lineProfit;
      soldMap.set(sr.productId, prev);
    }

    const expiryCutoff = new Date(Date.now() + 14 * 86400000);

    const enriched = prodRows
      .map(({ product, categoryName }) => {
        const centralQty =
          balances.find((b) => b.productId === product.id && b.warehouseId === centralId)
            ?.quantity ?? 0;
        const clubQty =
          balances.find((b) => b.productId === product.id && b.warehouseId === clubId)
            ?.quantity ?? 0;
        const totalQty = centralQty + clubQty;

        // Batch-based true inventory values
        let centralValue = 0;
        let clubValue = 0;
        for (const bt of batches) {
          if (bt.productId === product.id && bt.remainingQty > 0) {
            if (bt.warehouseId === centralId) {
              centralValue += bt.remainingQty * bt.unitCost;
            } else if (bt.warehouseId === clubId) {
              clubValue += bt.remainingQty * bt.unitCost;
            }
          }
        }
        if (centralQty > 0 && centralValue === 0) centralValue = centralQty * product.purchasePrice;
        if (clubQty > 0 && clubValue === 0) clubValue = clubQty * product.purchasePrice;

        const regularUnitProfit = product.regularSellPrice - product.purchasePrice;
        const staffUnitProfit = product.staffSellPrice - product.purchasePrice;
        const regularMarginPct =
          product.regularSellPrice > 0
            ? Math.round((regularUnitProfit / product.regularSellPrice) * 1000) / 10
            : 0;
        const sold = soldMap.get(product.id) ?? { qty: 0, rev: 0, profit: 0 };

        return {
          ...product,
          categoryName: categoryName ?? "بدون دسته‌بندی",
          centralQty,
          clubQty,
          totalQty,
          centralValue,
          clubValue,
          totalValue: centralValue + clubValue,
          regularUnitProfit,
          staffUnitProfit,
          regularMarginPct,
          totalSoldQty: sold.qty,
          totalSalesRevenue: sold.rev,
          totalSalesProfit: sold.profit,
          isLowStock: totalQty > 0 && (totalQty <= product.minStockAlert || clubQty <= product.minStockAlert),
          isOutOfStock: totalQty <= 0 || clubQty <= 0,
          isExpiringSoon: Boolean(
            product.nearestExpiryDate && product.nearestExpiryDate <= expiryCutoff
          ),
        };
      })
      .filter((p) => {
        if (q) {
          const text = `${p.nameFa} ${p.sku} ${p.barcode ?? ""} ${p.categoryName}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        if (categoryId && p.categoryId !== categoryId) return false;
        if (stockFilter === "low" && !p.isLowStock) return false;
        if (stockFilter === "out" && !p.isOutOfStock) return false;
        if (stockFilter === "expiring" && !p.isExpiringSoon) return false;
        return true;
      });

    return NextResponse.json({
      products: enriched,
      categories: cats,
    });
  } catch (error) {
    console.error("GET /api/products error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست محصولات" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("products", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const nameFa = String(body.nameFa ?? "").trim();
    const sku = String(body.sku ?? "").trim().toUpperCase();
    const barcode = body.barcode ? String(body.barcode).trim() : null;
    const categoryId = body.categoryId ? Number(body.categoryId) : null;
    const imageUrl = body.imageUrl ? String(body.imageUrl).trim() : null;
    const unit = String(body.unit ?? "عدد").trim() || "عدد";
    const purchasePrice = parseTomanInt(body.purchasePrice ?? 0, {
      fieldName: "قیمت خرید",
    });
    const regularSellPrice = parseTomanInt(body.regularSellPrice ?? 0, {
      fieldName: "قیمت فروش عادی",
    });
    const staffSellPrice = parseTomanInt(body.staffSellPrice ?? regularSellPrice, {
      fieldName: "قیمت فروش پرسنلی",
    });
    const minStockAlert = Math.max(0, Number(body.minStockAlert ?? 5) || 0);
    const nearestExpiryDate = parseFlexibleDate(body.nearestExpiryDate, false);
    const description = body.description ? String(body.description).trim() : null;
    const initialCentralStock = Math.max(0, Math.floor(Number(body.initialCentralStock ?? 0) || 0));

    if (!nameFa) {
      return NextResponse.json({ error: "نام محصول الزامی است" }, { status: 400 });
    }

    const finalSku = sku || `SKU-${Date.now().toString().slice(-6)}`;
    const dupSku = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.sku, finalSku))
      .limit(1);
    if (dupSku.length > 0) {
      return NextResponse.json({ error: "کد محصول (SKU) تکراری است" }, { status: 409 });
    }

    const meta = await getRequestMeta(req);

    const created = await db.transaction(async (tx) => {
      const [prod] = await tx
        .insert(products)
        .values({
          sku: finalSku,
          barcode,
          nameFa,
          categoryId,
          imageUrl,
          unit,
          purchasePrice,
          regularSellPrice,
          staffSellPrice,
          minStockAlert,
          nearestExpiryDate,
          description,
          createdBy: auth.user.id,
        })
        .returning();

      const centralWh = await getWarehouseByCode(tx, "central");
      const clubWh = await getWarehouseByCode(tx, "game_club");
      await ensureStockBalanceRow(tx, prod.id, centralWh.id);
      await ensureStockBalanceRow(tx, prod.id, clubWh.id);

      if (initialCentralStock > 0) {
        await recordManualStockAdjustment(tx, {
          productId: prod.id,
          warehouseCode: "central",
          movementType: "adjustment_in",
          quantity: initialCentralStock,
          notes: "موجودی اولیه هنگام تعریف محصول",
          createdBy: auth.user.id,
        });
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "create_product",
        module: "products",
        entityType: "product",
        entityId: prod.id,
        afterData: prod,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت محصول جدید «${nameFa}» (${finalSku})`,
      });

      return prod;
    });

    return NextResponse.json({
      ok: true,
      product: created,
      message: "محصول با موفقیت ثبت شد",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ثبت محصول";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
