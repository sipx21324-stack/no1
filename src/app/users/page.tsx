"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Check,
  KeyRound,
  Shield,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatJalaliDateTime, toPersianDigits } from "@/lib/jalali";

interface UserRow {
  id: number;
  username: string;
  phone: string;
  fullName: string | null;
  roleId: number;
  roleSlug: string;
  roleNameFa: string;
  status: string;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  createdAt: string;
}

interface RoleRow {
  id: number;
  slug: string;
  nameFa: string;
  description: string | null;
}

interface PermRow {
  id: number;
  module: string;
  action: string;
  labelFa: string;
}

interface OverrideRow {
  userId: number;
  permissionId: number;
  granted: boolean;
}

interface LoginLogRow {
  id: number;
  userId: number | null;
  usernameAttempted: string;
  ipAddress: string | null;
  userAgent: string | null;
  success: boolean;
  failureReason: string | null;
  createdAt: string;
}

interface AuditRow {
  id: number;
  userId: number | null;
  username: string | null;
  action: string;
  module: string;
  description: string;
  ipAddress: string | null;
  createdAt: string;
}

const STATUS_LABELS: Record<string, { text: string; cls: string }> = {
  pending: { text: "در انتظار تأیید", cls: "bg-amber-500/15 text-amber-400" },
  active: { text: "فعال", cls: "bg-emerald-500/15 text-emerald-400" },
  inactive: { text: "غیرفعال / حذف دسترسی", cls: "bg-zinc-600/30 text-zinc-300" },
  blocked: { text: "مسدودشده", cls: "bg-red-600/20 text-red-400" },
  rejected: { text: "رد شده", cls: "bg-red-600/20 text-red-400" },
};

export default function UsersPage() {
  const { can, toast } = useAuth();

  const [tab, setTab] = useState<"users" | "roles" | "logins" | "activities">("users");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permissions, setPermissions] = useState<PermRow[]>([]);
  const [overrides, setOverrides] = useState<OverrideRow[]>([]);
  const [logins, setLogins] = useState<LoginLogRow[]>([]);
  const [activities, setActivities] = useState<AuditRow[]>([]);
  const [roleMappings, setRoleMappings] = useState<
    Array<{ roleId: number; permissionId: number }>
  >([]);

  // User Edit / Perms / Reset Password Modal
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [editRoleId, setEditRoleId] = useState("");
  const [resetPw, setResetPw] = useState("");
  const [userOverridesMap, setUserOverridesMap] = useState<Record<number, "default" | "allow" | "deny">>({});
  const [userDetailLogins, setUserDetailLogins] = useState<LoginLogRow[]>([]);
  const [userDetailActs, setUserDetailActs] = useState<AuditRow[]>([]);
  const [savingUser, setSavingUser] = useState(false);

  // Role editor
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null);
  const [rolePermIds, setRolePermIds] = useState<number[]>([]);

  const loadAll = useCallback(async () => {
    const [uRes, rRes] = await Promise.all([
      fetch("/api/users", { cache: "no-store" }),
      fetch("/api/roles", { cache: "no-store" }),
    ]);
    if (uRes.ok) {
      const ud = await uRes.json();
      setUsers(ud.users ?? []);
      setRoles(ud.roles ?? []);
      setPermissions(ud.permissions ?? []);
      setOverrides(ud.overrides ?? []);
      setLogins(ud.recentLogins ?? []);
      setActivities(ud.recentActivities ?? []);
    }
    if (rRes.ok) {
      const rd = await rRes.json();
      setRoleMappings(rd.rolePermissions ?? []);
      if (!editingRoleId && rd.roles?.[1]?.id) {
        const defaultRole = rd.roles[1];
        setEditingRoleId(defaultRole.id);
        setRolePermIds(
          (rd.rolePermissions ?? [])
            .filter((m: { roleId: number }) => m.roleId === defaultRole.id)
            .map((m: { permissionId: number }) => m.permissionId)
        );
      }
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const updateUserStatus = async (u: UserRow, status: string) => {
    const res = await fetch(`/api/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا", "error");
    else {
      toast(data.message, "success");
      loadAll();
    }
  };

  const openUserModal = async (u: UserRow) => {
    setSelectedUser(u);
    setEditRoleId(String(u.roleId));
    setResetPw("");
    const map: Record<number, "default" | "allow" | "deny"> = {};
    for (const p of permissions) map[p.id] = "default";
    for (const ov of overrides) {
      if (ov.userId === u.id) {
        map[ov.permissionId] = ov.granted ? "allow" : "deny";
      }
    }
    setUserOverridesMap(map);

    const res = await fetch(`/api/users/${u.id}`, { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setUserDetailLogins(d.logins ?? []);
      setUserDetailActs(d.activities ?? []);
    }
  };

  const handleSaveUserModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setSavingUser(true);
    try {
      const ovList = Object.entries(userOverridesMap)
        .filter(([, state]) => state !== "default")
        .map(([pid, state]) => ({
          permissionId: Number(pid),
          granted: state === "allow",
        }));

      const res = await fetch(`/api/users/${selectedUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roleId: Number(editRoleId),
          newPassword: resetPw.trim() ? resetPw.trim() : undefined,
          permissionOverrides: ovList,
        }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "خطا", "error");
      else {
        toast(data.message, "success");
        setSelectedUser(null);
        loadAll();
      }
    } finally {
      setSavingUser(false);
    }
  };

  const selectRoleForMatrix = (rId: number) => {
    setEditingRoleId(rId);
    setRolePermIds(
      roleMappings.filter((m) => m.roleId === rId).map((m) => m.permissionId)
    );
  };

  const saveRoleMatrix = async () => {
    if (!editingRoleId) return;
    const res = await fetch("/api/roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roleId: editingRoleId, permissionIds: rolePermIds }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا", "error");
    else {
      toast(data.message, "success");
      loadAll();
    }
  };

  // Group permissions by module for matrix display
  const moduleGroups = Array.from(new Set(permissions.map((p) => p.module)));

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مدیریت کاربران، نقش‌ها و سطوح دسترسی</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                تأیید ثبت‌نام، مدیریت نقش، بازنشانی رمز عبور، دسترسی اختصاصی و رصد IP و فعالیت‌ها
              </p>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-2">
          {[
            { id: "users", label: "کاربران و درخواست‌های عضویت" },
            { id: "roles", label: "سطوح دسترسی نقش‌ها (RBAC)" },
            { id: "logins", label: "گزارش ورودها و IP" },
            { id: "activities", label: "گزارش تغییرات کاربران" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-xl px-4 py-2 text-xs font-bold ${
                tab === t.id
                  ? "bg-red-600 text-white"
                  : "bg-[var(--bg-card)] text-[var(--text-secondary)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "users" && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <tr>
                  <th className="p-3">نام کاربری</th>
                  <th className="p-3">شماره تماس</th>
                  <th className="p-3">نقش</th>
                  <th className="p-3">وضعیت</th>
                  <th className="p-3">تاریخ ثبت‌نام</th>
                  <th className="p-3">آخرین ورود و IP</th>
                  <th className="p-3">عملیات مدیریتی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {users.map((u) => {
                  const st = STATUS_LABELS[u.status] ?? {
                    text: u.status,
                    cls: "bg-zinc-700 text-white",
                  };
                  return (
                    <tr key={u.id} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="p-3">
                        <div className="font-bold">{u.username}</div>
                        {u.fullName && (
                          <div className="text-[10px] text-[var(--text-secondary)]">
                            {u.fullName}
                          </div>
                        )}
                      </td>
                      <td className="p-3">{toPersianDigits(u.phone)}</td>
                      <td className="p-3 font-bold text-red-400">{u.roleNameFa}</td>
                      <td className="p-3">
                        <span className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>
                          {st.text}
                        </span>
                      </td>
                      <td className="p-3">{formatJalaliDateTime(u.createdAt)}</td>
                      <td className="p-3">
                        <div>{formatJalaliDateTime(u.lastLoginAt)}</div>
                        {u.lastLoginIp && (
                          <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                            IP: {u.lastLoginIp}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        {can("users", "edit") && (
                          <div className="flex flex-wrap gap-1.5">
                            {u.status === "pending" && (
                              <>
                                <button
                                  onClick={() => updateUserStatus(u, "active")}
                                  className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                  <Check className="h-3 w-3" />
                                  تأیید
                                </button>
                                <button
                                  onClick={() => updateUserStatus(u, "rejected")}
                                  className="flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                  <UserX className="h-3 w-3" />
                                  رد
                                </button>
                              </>
                            )}
                            {u.status === "active" && u.username !== "admin" && (
                              <>
                                <button
                                  onClick={() => updateUserStatus(u, "inactive")}
                                  className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:border-amber-500"
                                >
                                  غیرفعال
                                </button>
                                <button
                                  onClick={() => updateUserStatus(u, "blocked")}
                                  className="flex items-center gap-1 rounded-lg border border-red-500/40 px-2 py-1 text-[11px] text-red-400 hover:bg-red-600/20"
                                >
                                  <Ban className="h-3 w-3" />
                                  مسدود
                                </button>
                              </>
                            )}
                            {(u.status === "inactive" || u.status === "blocked" || u.status === "rejected") && (
                              <button
                                onClick={() => updateUserStatus(u, "active")}
                                className="flex items-center gap-1 rounded-lg bg-emerald-600/20 px-2 py-1 text-[11px] font-bold text-emerald-400"
                              >
                                <UserCheck className="h-3 w-3" />
                                فعال‌سازی
                              </button>
                            )}
                            <button
                              onClick={() => openUserModal(u)}
                              className="flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-bold hover:border-red-500 border border-[var(--border-subtle)]"
                            >
                              <KeyRound className="h-3 w-3 text-red-400" />
                              نقش / رمز / دسترسی
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === "roles" && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {roles.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => selectRoleForMatrix(r.id)}
                    className={`rounded-xl px-3 py-2 text-xs font-bold ${
                      editingRoleId === r.id
                        ? "bg-red-600 text-white"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-primary)]"
                    }`}
                  >
                    {r.nameFa}
                  </button>
                ))}
              </div>
              {can("roles", "edit") && (
                <button
                  onClick={saveRoleMatrix}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  ذخیره دسترسی‌های نقش
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  <tr>
                    <th className="p-2.5">بخش (ماژول)</th>
                    <th className="p-2.5 text-center">مشاهده</th>
                    <th className="p-2.5 text-center">ثبت</th>
                    <th className="p-2.5 text-center">ویرایش</th>
                    <th className="p-2.5 text-center">حذف/لغو</th>
                    <th className="p-2.5 text-center">خروجی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {moduleGroups.map((mod) => (
                    <tr key={mod}>
                      <td className="p-2.5 font-bold">{mod}</td>
                      {["view", "create", "edit", "delete", "export"].map((act) => {
                        const perm = permissions.find(
                          (p) => p.module === mod && p.action === act
                        );
                        if (!perm) return <td key={act} />;
                        const checked = rolePermIds.includes(perm.id);
                        return (
                          <td key={act} className="p-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setRolePermIds((prev) =>
                                  e.target.checked
                                    ? [...prev, perm.id]
                                    : prev.filter((id) => id !== perm.id)
                                )
                              }
                              className="accent-red-600 h-4 w-4"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "logins" && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <tr>
                  <th className="p-3">نام کاربری</th>
                  <th className="p-3">وضعیت</th>
                  <th className="p-3">IP</th>
                  <th className="p-3">مرورگر / دستگاه</th>
                  <th className="p-3">تاریخ و ساعت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {logins.map((l) => (
                  <tr key={l.id}>
                    <td className="p-3 font-bold">{l.usernameAttempted}</td>
                    <td className="p-3">
                      {l.success ? (
                        <span className="text-emerald-400 font-bold">ورود موفق</span>
                      ) : (
                        <span className="text-red-400">ناموفق ({l.failureReason})</span>
                      )}
                    </td>
                    <td className="p-3 font-mono">{l.ipAddress}</td>
                    <td className="p-3 max-w-xs truncate text-[var(--text-secondary)]">
                      {l.userAgent}
                    </td>
                    <td className="p-3">{formatJalaliDateTime(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "activities" && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <tr>
                  <th className="p-3">کاربر</th>
                  <th className="p-3">بخش</th>
                  <th className="p-3">شرح عملیات</th>
                  <th className="p-3">IP</th>
                  <th className="p-3">تاریخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {activities.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 font-bold">{a.username ?? "سیستم"}</td>
                    <td className="p-3">{a.module}</td>
                    <td className="p-3">{toPersianDigits(a.description)}</td>
                    <td className="p-3 font-mono">{a.ipAddress}</td>
                    <td className="p-3">{formatJalaliDateTime(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* User Detail, Role, Password Reset & Custom Permissions Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-red-500" />
                <h2 className="text-base font-extrabold">
                  تنظیمات امنیتی و دسترسی کاربر «{selectedUser.username}»
                </h2>
              </div>
              <button onClick={() => setSelectedUser(null)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>

            <form onSubmit={handleSaveUserModal} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    تغییر نقش کاربر
                  </label>
                  <select
                    value={editRoleId}
                    onChange={(e) => setEditRoleId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.nameFa}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    بازنشانی رمز عبور (اختیاری - حداقل ۶ کاراکتر)
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={resetPw}
                    onChange={(e) => setResetPw(e.target.value)}
                    placeholder="در صورت نیاز به تغییر رمز وارد کنید..."
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold text-red-400">
                  تعیین سطح دسترسی اختصاصی این کاربر (Override بر نقش)
                </h3>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border-subtle)]">
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-[var(--bg-elevated)] sticky top-0">
                      <tr>
                        <th className="p-2">بخش</th>
                        <th className="p-2">مشاهده</th>
                        <th className="p-2">ثبت</th>
                        <th className="p-2">ویرایش</th>
                        <th className="p-2">حذف</th>
                        <th className="p-2">خروجی</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {moduleGroups.map((mod) => (
                        <tr key={mod}>
                          <td className="p-2 font-bold">{mod}</td>
                          {["view", "create", "edit", "delete", "export"].map((act) => {
                            const perm = permissions.find(
                              (p) => p.module === mod && p.action === act
                            );
                            if (!perm) return <td key={act} />;
                            const val = userOverridesMap[perm.id] ?? "default";
                            return (
                              <td key={act} className="p-1.5">
                                <select
                                  value={val}
                                  onChange={(e) =>
                                    setUserOverridesMap((prev) => ({
                                      ...prev,
                                      [perm.id]: e.target.value as "default" | "allow" | "deny",
                                    }))
                                  }
                                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-1 py-0.5 text-[10px]"
                                >
                                  <option value="default">پیش‌فرض نقش</option>
                                  <option value="allow">مجاز</option>
                                  <option value="deny">ممنوع</option>
                                </select>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* User Logins & Activity History */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-[11px]">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 max-h-40 overflow-y-auto">
                  <div className="mb-1.5 font-bold text-[var(--text-secondary)]">
                    تاریخچه ورودها و IP این کاربر
                  </div>
                  {userDetailLogins.map((l) => (
                    <div key={l.id} className="flex justify-between py-0.5 border-b border-[var(--border-subtle)]/40">
                      <span>{l.success ? "موفق" : "ناموفق"} ({l.ipAddress})</span>
                      <span>{formatJalaliDateTime(l.createdAt)}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 max-h-40 overflow-y-auto">
                  <div className="mb-1.5 font-bold text-[var(--text-secondary)]">
                    آخرین فعالیت‌های این کاربر
                  </div>
                  {userDetailActs.map((a) => (
                    <div key={a.id} className="py-0.5 border-b border-[var(--border-subtle)]/40">
                      {toPersianDigits(a.description)} ({formatJalaliDateTime(a.createdAt)})
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs"
                >
                  بستن
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white"
                >
                  {savingUser ? "در حال ذخیره..." : "ذخیره تغییرات کاربر"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
