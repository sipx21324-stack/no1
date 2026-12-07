import { NextResponse } from "next/server";
import { db } from "@/db";
import { products } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import {
  recordManualStockAdjustment,
  transferStockBetweenWarehouses,
} from "@/lib/inventory";
import { parseFlexibleDate } from "@/lib/jalali";

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("inventory", "create");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const action = String(body.action ?? "transfer"); // transfer | waste | adjustment_in | adjustment_out
    const productId = Number(body.productId);
    const quantity = Math.floor(Number(body.quantity));
    const notes = body.notes ? String(body.notes).trim() : "";
    const movementDate = parseFlexibleDate(body.movementDate, false) ?? new Date();
    const meta = await getRequestMeta(req);

    if (!Number.isInteger(productId) || productId <= 0) {
      return NextResponse.json({ error: "محصول انتخاب‌شده نامعتبر است" }, { status: 400 });
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return NextResponse.json({ error: "تعداد باید عدد صحیح بزرگتر از صفر باشد" }, { status: 400 });
    }

    const [prod] = await db
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!prod) {
      return NextResponse.json({ error: "محصول یافت نشد" }, { status: 404 });
    }

    if (action === "transfer") {
      const direction =
        body.direction === "club_to_central" ? "club_to_central" : "central_to_club";

      const result = await db.transaction(async (tx) => {
        const res = await transferStockBetweenWarehouses(tx, {
          productId,
          direction,
          quantity,
          movementDate,
          notes:
            notes ||
            (direction === "central_to_club"
              ? "انتقال کالا از انبار مرکزی به انبار گیم‌کلاب"
              : "بازگشت کالا از گیم‌کلاب به انبار مرکزی"),
          createdBy: auth.user.id,
        });

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: "inventory_transfer",
          module: "inventory",
          entityType: "product",
          entityId: productId,
          afterData: { direction, quantity, ...res },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `${
            direction === "central_to_club"
              ? "انتقال به گیم‌کلاب"
              : "بازگشت به انبار مرکزی"
          }: ${quantity} ${prod.unit} «${prod.nameFa}»`,
        });

        return res;
      });

      return NextResponse.json({
        ok: true,
        ...result,
        message: "انتقال کالا بین انبارها با موفقیت ثبت شد (بدون ثبت درآمد یا فروش)",
      });
    } else {
      const warehouseCode =
        body.warehouseCode === "central" ? "central" : "game_club";
      const movementType =
        action === "waste"
          ? "waste"
          : action === "adjustment_in"
          ? "adjustment_in"
          : "adjustment_out";

      if (!notes) {
        return NextResponse.json(
          { error: "ثبت توضیحات بابت ضایعات یا تعدیل انبار الزامی است" },
          { status: 400 }
        );
      }

      const newBal = await db.transaction(async (tx) => {
        const bal = await recordManualStockAdjustment(tx, {
          productId,
          warehouseCode,
          movementType,
          quantity,
          notes,
          createdBy: auth.user.id,
        });

        await recordAuditLog(tx, {
          userId: auth.user.id,
          username: auth.user.username,
          action: `inventory_${movementType}`,
          module: "inventory",
          entityType: "product",
          entityId: productId,
          afterData: { warehouseCode, movementType, quantity, newBalance: bal },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          description: `ثبت ${movementType} به تعداد ${quantity} برای «${prod.nameFa}»: ${notes}`,
        });

        return bal;
      });

      return NextResponse.json({
        ok: true,
        newBalance: newBal,
        message: "گردش انبار با موفقیت ثبت شد",
      });
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در عملیات انبار";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
