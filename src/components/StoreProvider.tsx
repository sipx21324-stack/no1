"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export type StoreCustomer = {
  id: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  fullName: string;
  currentDebt: number;
  creditBalance: number;
  isStaff: boolean;
};

export type CartLine = {
  productId: number;
  nameFa: string;
  unitPrice: number;
  quantity: number;
  stockQty: number;
  imageUrl: string | null;
};

type StoreContextValue = {
  customer: StoreCustomer | null;
  loading: boolean;
  cart: CartLine[];
  cartCount: number;
  cartTotal: number;
  toast: (message: string, type?: "success" | "error" | "info") => void;
  refreshCustomer: () => Promise<StoreCustomer | null>;
  login: (phone: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  addToCart: (item: Omit<CartLine, "quantity">, qty?: number) => void;
  setQty: (productId: number, quantity: number) => void;
  clearCart: () => void;
};

const StoreContext = createContext<StoreContextValue | null>(null);
const CART_KEY = "no1_store_cart";
const CUSTOMER_TOKEN_KEY = "no1_customer_session_token";

function readCustomerToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CUSTOMER_TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveCustomerToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(CUSTOMER_TOKEN_KEY, token);
    else window.localStorage.removeItem(CUSTOMER_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function storeFetch(input: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const token = readCustomerToken();
  if (token) headers.set("x-no1-customer-session", token);
  return fetch(input, {
    ...init,
    credentials: "include",
    headers,
  });
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [customer, setCustomer] = useState<StoreCustomer | null>(null);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [toasts, setToasts] = useState<
    Array<{ id: string; message: string; type: "success" | "error" | "info" }>
  >([]);
  const pathname = usePathname();
  const router = useRouter();

  const toast = useCallback(
    (message: string, type: "success" | "error" | "info" = "info") => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
    },
    []
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CART_KEY);
      if (raw) setCart(JSON.parse(raw));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  const refreshCustomer = useCallback(async () => {
    try {
      const res = await storeFetch("/api/store/auth/me", { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 401) saveCustomerToken(null);
        setCustomer(null);
        return null;
      }
      const body = await res.json();
      setCustomer(body.customer);
      return body.customer as StoreCustomer;
    } catch {
      setCustomer(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCustomer();
  }, [refreshCustomer]);

  useEffect(() => {
    if (loading) return;
    const isLogin = pathname === "/store/login";
    if (!customer && !isLogin && pathname.startsWith("/store")) {
      if (pathname !== "/store") router.replace("/store/login");
    }
  }, [loading, customer, pathname, router]);

  const login = useCallback(
    async (phone: string, password: string) => {
      const res = await storeFetch("/api/store/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "ورود انجام نشد", "error");
        return false;
      }
      if (body.token) saveCustomerToken(String(body.token));
      setCustomer(body.customer);
      toast(`خوش آمدید ${body.customer.fullName}`, "success");
      return true;
    },
    [toast]
  );

  const logout = useCallback(async () => {
    try {
      await storeFetch("/api/store/auth/logout", { method: "POST" });
    } finally {
      saveCustomerToken(null);
      setCustomer(null);
      router.replace("/store/login");
    }
  }, [router]);

  const addToCart = useCallback(
    (item: Omit<CartLine, "quantity">, qty = 1) => {
      setCart((prev) => {
        const existing = prev.find((p) => p.productId === item.productId);
        if (existing) {
          const nextQty = Math.min(item.stockQty, existing.quantity + qty);
          if (nextQty === existing.quantity) {
            toast("موجودی کافی نیست", "error");
            return prev;
          }
          return prev.map((p) =>
            p.productId === item.productId ? { ...p, quantity: nextQty, stockQty: item.stockQty } : p
          );
        }
        if (item.stockQty < 1) {
          toast("این محصول موجود نیست", "error");
          return prev;
        }
        return [...prev, { ...item, quantity: Math.min(qty, item.stockQty) }];
      });
      toast("به سبد اضافه شد", "success");
    },
    [toast]
  );

  const setQty = useCallback((productId: number, quantity: number) => {
    setCart((prev) =>
      prev
        .map((p) =>
          p.productId === productId
            ? { ...p, quantity: Math.max(0, Math.min(p.stockQty, quantity)) }
            : p
        )
        .filter((p) => p.quantity > 0)
    );
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const cartCount = useMemo(() => cart.reduce((n, i) => n + i.quantity, 0), [cart]);
  const cartTotal = useMemo(
    () => cart.reduce((n, i) => n + i.quantity * i.unitPrice, 0),
    [cart]
  );

  const value: StoreContextValue = {
    customer,
    loading,
    cart,
    cartCount,
    cartTotal,
    toast,
    refreshCustomer,
    login,
    logout,
    addToCart,
    setQty,
    clearCart,
  };

  return (
    <StoreContext.Provider value={value}>
      <div className="min-h-screen bg-[#070709] text-zinc-100">
        <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#070709]/90 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
            <Link href="/store" className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-red-600 to-red-800 text-sm font-black">
                N1
              </div>
              <div>
                <div className="text-sm font-black tracking-wide">
                  NO1 <span className="text-red-500">STORE</span>
                </div>
                <div className="text-[10px] text-zinc-500">سفارش آنلاین باشگاه</div>
              </div>
            </Link>
            <nav className="flex flex-wrap items-center justify-end gap-1 text-xs font-bold">
              <Link href="/store" className="rounded-xl px-2.5 py-2 hover:bg-zinc-900">
                فروشگاه
              </Link>
              <Link href="/store/cart" className="relative rounded-xl px-2.5 py-2 hover:bg-zinc-900">
                سبد
                {cartCount > 0 && (
                  <span className="absolute -top-0.5 left-1 rounded-full bg-red-600 px-1.5 text-[10px]">
                    {cartCount.toLocaleString("fa-IR")}
                  </span>
                )}
              </Link>
              <Link href="/store/orders" className="rounded-xl px-2.5 py-2 hover:bg-zinc-900">
                سفارش‌ها
              </Link>
              <Link href="/store/wallet" className="rounded-xl px-2.5 py-2 hover:bg-zinc-900">
                ولت
              </Link>
              <Link href="/store/charge" className="rounded-xl px-2.5 py-2 hover:bg-zinc-900">
                شارژ
              </Link>
              <Link href="/store/profile" className="rounded-xl px-2.5 py-2 hover:bg-zinc-900">
                پروفایل
              </Link>
              {customer ? (
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-xl px-2.5 py-2 text-zinc-400 hover:bg-zinc-900"
                >
                  خروج
                </button>
              ) : (
                <Link
                  href="/store/login"
                  className="rounded-xl bg-red-600 px-3 py-2 text-white"
                >
                  ورود
                </Link>
              )}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-5">{children}</main>
        {customer && (
          <div className="mx-auto max-w-5xl px-4 pb-8 text-[11px] text-zinc-500">
            وارد شده: {customer.fullName} · کد {customer.customerCode}
            {" · "}
            بدهی ERP {customer.currentDebt.toLocaleString("fa-IR")}
            {" · "}
            اعتبار {customer.creditBalance.toLocaleString("fa-IR")}
          </div>
        )}
      </div>
      <div className="fixed bottom-4 left-4 z-50 flex max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl border px-4 py-3 text-xs shadow-xl ${
              t.type === "success"
                ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
                : t.type === "error"
                  ? "border-red-500/40 bg-red-950/90 text-red-100"
                  : "border-zinc-700 bg-zinc-900 text-zinc-100"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}
