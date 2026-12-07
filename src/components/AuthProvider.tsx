"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { KeyRound, ShieldAlert, CheckCircle2, AlertTriangle, X } from "lucide-react";

export interface ClientUser {
  id: number;
  username: string;
  phone: string;
  fullName: string | null;
  roleId: number;
  roleSlug: string;
  roleNameFa: string;
  mustChangePassword: boolean;
  permissions: string[];
}

export interface ToastItem {
  id: string;
  type: "success" | "error" | "info";
  message: string;
}

interface AuthContextValue {
  user: ClientUser | null;
  loading: boolean;
  settings: Record<string, string>;
  unreadNotifications: number;
  theme: "dark-red" | "dark-carbon" | "light";
  setTheme: (t: "dark-red" | "dark-carbon" | "light") => void;
  refreshUser: () => Promise<ClientUser | null>;
  completeLogin: (user: ClientUser, sessionToken?: string) => Promise<boolean>;
  logout: () => Promise<void>;
  can: (module: string, action?: "view" | "create" | "edit" | "delete" | "export") => boolean;
  toast: (message: string, type?: "success" | "error" | "info") => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PUBLIC_PATHS = ["/login", "/register"];
const CUSTOMER_APP_PREFIX = "/store";
const TAB_SESSION_KEY = "no1_tab_session";
const WINDOW_NAME_PREFIX = "__no1_sess__:";

let memorySessionToken: string | null = null;

function saveClientSessionToken(token: string | null) {
  memorySessionToken = token;
  if (typeof window === "undefined") return;
  try {
    if (token) window.sessionStorage.setItem(TAB_SESSION_KEY, token);
    else window.sessionStorage.removeItem(TAB_SESSION_KEY);
  } catch {
    // ignore storage restriction in sandboxed iframe
  }
  try {
    if (token) window.localStorage.setItem(TAB_SESSION_KEY, token);
    else window.localStorage.removeItem(TAB_SESSION_KEY);
  } catch {
    // ignore storage restriction in sandboxed iframe
  }
  try {
    if (token) {
      window.name = `${WINDOW_NAME_PREFIX}${token}`;
    } else if (window.name.startsWith(WINDOW_NAME_PREFIX)) {
      window.name = "";
    }
  } catch {
    // ignore
  }
}

function getClientSessionToken(): string | null {
  if (memorySessionToken) return memorySessionToken;
  if (typeof window === "undefined") return null;
  try {
    const s = window.sessionStorage.getItem(TAB_SESSION_KEY);
    if (s) {
      memorySessionToken = s;
      return s;
    }
  } catch {
    // ignore
  }
  try {
    const l = window.localStorage.getItem(TAB_SESSION_KEY);
    if (l) {
      memorySessionToken = l;
      return l;
    }
  } catch {
    // ignore
  }
  try {
    if (window.name && window.name.startsWith(WINDOW_NAME_PREFIX)) {
      const wTok = window.name.slice(WINDOW_NAME_PREFIX.length).trim();
      if (wTok) {
        memorySessionToken = wTok;
        return wTok;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function buildAuthHeaders(extra?: HeadersInit, explicitToken?: string | null): Headers {
  const headers = new Headers(extra);
  const token = explicitToken ?? getClientSessionToken();
  if (token) {
    if (!headers.has("x-no1-session")) {
      headers.set("x-no1-session", token);
    }
    if (!headers.has("x-club-session")) {
      headers.set("x-club-session", token);
    }
    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }
  return headers;
}

function installApiFetchBridge() {
  if (typeof window === "undefined") return;
  const w = window as unknown as {
    __no1OrigFetch?: typeof window.fetch;
    __no1PatchedFetch?: typeof window.fetch;
  };
  if (w.__no1PatchedFetch && window.fetch === w.__no1PatchedFetch) return;

  const origFetch = (w.__no1OrigFetch ?? window.fetch).bind(window);
  w.__no1OrigFetch = origFetch;

  const patchedFetch: typeof window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const urlStr =
        typeof input === "string"
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;

      const isSameOriginApi =
        urlStr.startsWith("/api/") ||
        urlStr.startsWith(window.location.origin + "/api/");

      if (isSameOriginApi) {
        const headers = buildAuthHeaders(
          init?.headers ?? (input instanceof Request ? input.headers : undefined)
        );
        return origFetch(input, {
          ...init,
          credentials: init?.credentials ?? "include",
          headers,
        });
      }
    } catch {
      // fall back to original fetch
    }
    return origFetch(input, init);
  };

  w.__no1PatchedFetch = patchedFetch;
  window.fetch = patchedFetch;
}

if (typeof window !== "undefined") {
  installApiFetchBridge();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ClientUser | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);
  const [theme, setThemeState] = useState<"dark-red" | "dark-carbon" | "light">("dark-red");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const authEpochRef = useRef(0);

  // Forced password change form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwSubmitting, setPwSubmitting] = useState(false);

  const pathname = usePathname();
  const router = useRouter();

  const setTheme = useCallback((t: "dark-red" | "dark-carbon" | "light") => {
    setThemeState(t);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", t);
      try {
        window.localStorage.setItem("no1_theme", t);
      } catch {
        // ignore storage restrictions
      }
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("no1_theme");
      if (saved === "dark-red" || saved === "dark-carbon" || saved === "light") {
        setTheme(saved);
      }
    } catch {
      // ignore
    }
  }, [setTheme]);

  const toast = useCallback(
    (message: string, type: "success" | "error" | "info" = "info") => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev, { id, type, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    []
  );

  const refreshUser = useCallback(async (): Promise<ClientUser | null> => {
    installApiFetchBridge();
    const myEpoch = authEpochRef.current;
    try {
      const res = await fetch("/api/auth/me", {
        cache: "no-store",
        credentials: "include",
        headers: buildAuthHeaders(),
      });
      if (myEpoch !== authEpochRef.current) {
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setSettings(data.settings ?? {});
        setUnreadNotifications(data.unreadNotifications ?? 0);
        return data.user ?? null;
      } else {
        if (res.status === 401) {
          saveClientSessionToken(null);
          setUser(null);
        }
        return null;
      }
    } catch {
      return null;
    } finally {
      if (myEpoch === authEpochRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const completeLogin = useCallback(
    async (loggedUser: ClientUser, sessionToken?: string): Promise<boolean> => {
      authEpochRef.current += 1;
      const myEpoch = authEpochRef.current;
      installApiFetchBridge();

      if (sessionToken) {
        saveClientSessionToken(sessionToken);
      }

      // Verify /api/auth/me BEFORE triggering redirect so we never flash /dashboard -> /login
      try {
        const res = await fetch("/api/auth/me", {
          cache: "no-store",
          credentials: "include",
          headers: buildAuthHeaders(undefined, sessionToken),
        });
        if (myEpoch !== authEpochRef.current) return false;

        if (res.ok) {
          const data = await res.json();
          setUser(data.user ?? loggedUser);
          setSettings(data.settings ?? {});
          setUnreadNotifications(data.unreadNotifications ?? 0);
          setLoading(false);
          return true;
        }
        if (res.status === 401) {
          saveClientSessionToken(null);
          setUser(null);
          setLoading(false);
          return false;
        }
      } catch {
        // fallback below only if transient network issue while token exists
      }

      setUser(loggedUser);
      setLoading(false);
      return true;
    },
    []
  );

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (loading) return;
    const isCustomerApp =
      pathname === CUSTOMER_APP_PREFIX || pathname.startsWith(`${CUSTOMER_APP_PREFIX}/`);
    if (isCustomerApp) return;
    const isPublic = PUBLIC_PATHS.some(
      (p) => pathname === p || pathname.startsWith(p + "/")
    );
    if (!user && !isPublic) {
      router.replace("/login");
    } else if (user && isPublic) {
      router.replace("/dashboard");
    }
  }, [loading, user, pathname, router]);

  const logout = useCallback(async () => {
    authEpochRef.current += 1;
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: buildAuthHeaders(),
      });
    } finally {
      saveClientSessionToken(null);
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  const can = useCallback(
    (module: string, action: "view" | "create" | "edit" | "delete" | "export" = "view") => {
      if (!user) return false;
      if (user.roleSlug === "super_admin") return true;
      return user.permissions.includes(`${module}:${action}`);
    },
    [user]
  );

  const handleForcedPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError("");
    if (newPassword.length < 8) {
      setPwError("رمز عبور جدید باید حداقل ۸ کاراکتر باشد.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("تکرار رمز عبور جدید با رمز وارد شده مطابقت ندارد.");
      return;
    }
    setPwSubmitting(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        credentials: "include",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwError(data.error || "خطا در تغییر رمز عبور");
      } else {
        toast("رمز عبور با موفقیت تغییر یافت", "success");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        await refreshUser();
      }
    } catch {
      setPwError("خطا در ارتباط با سرور");
    } finally {
      setPwSubmitting(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        settings,
        unreadNotifications,
        theme,
        setTheme,
        refreshUser,
        completeLogin,
        logout,
        can,
        toast,
      }}
    >
      {children}

      {/* Mandatory First-Login Super Admin Password Change Modal */}
      {user?.mustChangePassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-red-600/40 bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-600/20 text-red-500">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[var(--text-primary)]">
                  تغییر اجباری رمز عبور اولیه
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  برای امنیت مجموعه، در اولین ورود باید رمز عبور خود را تغییر دهید.
                </p>
              </div>
            </div>

            {pwError && (
              <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
                {pwError}
              </div>
            )}

            <form onSubmit={handleForcedPasswordSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  رمز عبور فعلی
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-red-500"
                  placeholder="رمز عبور فعلی (مثلاً M12345678)"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  رمز عبور جدید (حداقل ۸ کاراکتر)
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-red-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  تکرار رمز عبور جدید
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-red-500"
                />
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={pwSubmitting}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  {pwSubmitting ? "در حال ذخیره..." : "ثبت رمز جدید و ورود"}
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                >
                  خروج
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Container */}
      <div className="no-print fixed bottom-4 left-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur-md ${
              t.type === "success"
                ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
                : t.type === "error"
                ? "border-red-500/40 bg-red-950/90 text-red-100"
                : "border-zinc-700 bg-zinc-900/95 text-zinc-100"
            }`}
          >
            {t.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : t.type === "error" ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            ) : null}
            <span className="flex-1 text-xs leading-relaxed">{t.message}</span>
            <button
              onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))}
              className="text-zinc-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
