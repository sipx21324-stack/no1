import { NextResponse } from "next/server";
import { listStoreCatalog } from "@/lib/store-orders";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const products = await listStoreCatalog();
    return NextResponse.json({
      products,
      categories: Array.from(new Set(products.map((p) => p.categoryName))),
    });
  } catch (error) {
    console.error("store catalog error:", error);
    return NextResponse.json({ error: "خطا در خواندن محصولات" }, { status: 500 });
  }
}
