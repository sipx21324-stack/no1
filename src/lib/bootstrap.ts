import { db } from "@/db";
import {
  roles,
  permissions,
  rolePermissions,
  users,
  gameTypes,
  warehouses,
  cashAccounts,
  accountingAccounts,
  productCategories,
  smsTemplates,
  systemSettings,
} from "@/db/schema";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";

const MODULES: Array<{ module: string; nameFa: string }> = [
  { module: "dashboard", nameFa: "داشبورد" },
  { module: "users", nameFa: "مدیریت کاربران" },
  { module: "roles", nameFa: "مدیریت نقش‌ها" },
  { module: "customers", nameFa: "باشگاه مشتریان" },
  { module: "games", nameFa: "خدمات بازی" },
  { module: "customer_debts", nameFa: "بدهی مشتریان" },
  { module: "sms", nameFa: "پنل پیامکی" },
  { module: "products", nameFa: "مدیریت محصولات" },
  { module: "inventory", nameFa: "انبار و انتقال کالا" },
  { module: "purchases", nameFa: "خرید کالا" },
  { module: "suppliers", nameFa: "تأمین‌کنندگان" },
  { module: "pos", nameFa: "فروش محصولات" },
  { module: "invoices", nameFa: "فاکتورها" },
  { module: "accounting", nameFa: "حسابداری و صندوق‌ها" },
  { module: "expenses", nameFa: "هزینه‌ها" },
  { module: "shifts", nameFa: "بستن صندوق" },
  { module: "reports", nameFa: "گزارش‌ها" },
  { module: "staff_performance", nameFa: "عملکرد پرسنل" },
  { module: "notifications", nameFa: "اعلان‌ها" },
  { module: "audit_logs", nameFa: "گزارش تغییرات" },
  { module: "archive", nameFa: "بایگانی حذف‌شده‌ها" },
  { module: "settings", nameFa: "تنظیمات سیستم" },
  { module: "backup", nameFa: "پشتیبان‌گیری" },
  { module: "cameras", nameFa: "دوربین مدار بسته" },
];

const ACTIONS: Array<{ action: string; nameFa: string }> = [
  { action: "view", nameFa: "مشاهده" },
  { action: "create", nameFa: "ثبت" },
  { action: "edit", nameFa: "ویرایش" },
  { action: "delete", nameFa: "حذف/لغو" },
  { action: "export", nameFa: "خروجی" },
];

const ROLE_DEFS: Array<{
  slug: string;
  nameFa: string;
  description: string;
  modules: Record<string, string[]>;
}> = [
  {
    slug: "super_admin",
    nameFa: "مدیر اصلی (Super Admin)",
    description: "دسترسی کامل به تمام بخش‌های سیستم، امنیت، تایید کاربران و تنظیمات",
    modules: Object.fromEntries(
      MODULES.map((m) => [m.module, ACTIONS.map((a) => a.action)])
    ),
  },
  {
    slug: "manager",
    nameFa: "مدیر مجموعه",
    description: "مدیریت عملیاتی کامل باشگاه، فروشگاه، انبار، گزارش‌ها و پرسنل",
    modules: {
      dashboard: ["view", "export"],
      users: ["view"],
      customers: ["view", "create", "edit", "delete", "export"],
      games: ["view", "create", "edit", "delete", "export"],
      customer_debts: ["view", "create", "edit", "export"],
      sms: ["view", "create", "edit", "delete", "export"],
      products: ["view", "create", "edit", "delete", "export"],
      inventory: ["view", "create", "edit", "export"],
      purchases: ["view", "create", "edit", "delete", "export"],
      suppliers: ["view", "create", "edit", "delete", "export"],
      pos: ["view", "create", "edit", "export"],
      invoices: ["view", "create", "edit", "delete", "export"],
      accounting: ["view", "create", "edit", "delete", "export"],
      expenses: ["view", "create", "edit", "delete", "export"],
      shifts: ["view", "create", "edit", "export"],
      reports: ["view", "export"],
      staff_performance: ["view", "export"],
      notifications: ["view", "edit"],
      audit_logs: ["view"],
      archive: ["view", "edit", "export"],
      settings: ["view", "edit"],
      backup: ["view", "export"],
      cameras: ["view", "create", "edit", "delete"],
    },
  },
  {
    slug: "crm_manager",
    nameFa: "مسئول باشگاه مشتریان",
    description: "ثبت مشتریان، ثبت خدمات بازی، پیگیری بدهی باشگاه و ارسال پیامک",
    modules: {
      dashboard: ["view"],
      customers: ["view", "create", "edit", "export"],
      games: ["view", "create", "edit", "export"],
      customer_debts: ["view", "create", "export"],
      sms: ["view", "create", "edit", "export"],
      reports: ["view", "export"],
      notifications: ["view", "edit"],
    },
  },
  {
    slug: "sales_fridge_manager",
    nameFa: "مسئول فروش و یخچال",
    description: "فروش محصولات POS، مدیریت یخچال و انتقال کالا، ثبت خرید و تأمین",
    modules: {
      dashboard: ["view"],
      customers: ["view", "create"],
      products: ["view", "create", "edit", "export"],
      inventory: ["view", "create", "export"],
      purchases: ["view", "create", "export"],
      suppliers: ["view", "create", "edit"],
      pos: ["view", "create", "export"],
      invoices: ["view", "create", "export"],
      customer_debts: ["view", "create"],
      shifts: ["view", "create"],
      reports: ["view", "export"],
      notifications: ["view", "edit"],
    },
  },
  {
    slug: "accountant",
    nameFa: "حسابدار",
    description: "مدیریت صندوق‌ها، اسناد حسابداری، هزینه‌ها، تسویه بدهی و گزارش‌های مالی",
    modules: {
      dashboard: ["view", "export"],
      customers: ["view", "export"],
      games: ["view", "export"],
      customer_debts: ["view", "create", "edit", "export"],
      products: ["view", "export"],
      inventory: ["view", "export"],
      purchases: ["view", "create", "edit", "export"],
      suppliers: ["view", "create", "edit", "export"],
      invoices: ["view", "export"],
      accounting: ["view", "create", "edit", "export"],
      expenses: ["view", "create", "edit", "delete", "export"],
      shifts: ["view", "create", "edit", "export"],
      reports: ["view", "export"],
      staff_performance: ["view", "export"],
      notifications: ["view", "edit"],
    },
  },
  {
    slug: "staff",
    nameFa: "پرسنل عادی",
    description: "ثبت مشتری، ثبت بازی، فروش سریع فروشگاه و بستن صندوق شیفت",
    modules: {
      dashboard: ["view"],
      customers: ["view", "create"],
      games: ["view", "create"],
      customer_debts: ["view", "create"],
      products: ["view"],
      inventory: ["view"],
      pos: ["view", "create"],
      invoices: ["view", "create"],
      shifts: ["view", "create"],
      notifications: ["view"],
    },
  },
];

let seedPromise: Promise<void> | null = null;

export async function ensureSystemSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runBootstrap().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runBootstrap(): Promise<void> {
  // 1. Seed permissions
  const existingPerms = await db.select().from(permissions);
  const permMap = new Map<string, number>();
  for (const p of existingPerms) {
    permMap.set(`${p.module}:${p.action}`, p.id);
  }

  for (const mod of MODULES) {
    for (const act of ACTIONS) {
      const key = `${mod.module}:${act.action}`;
      if (!permMap.has(key)) {
        const [inserted] = await db
          .insert(permissions)
          .values({
            module: mod.module,
            action: act.action,
            labelFa: `${act.nameFa} ${mod.nameFa}`,
          })
          .onConflictDoNothing()
          .returning();
        if (inserted) {
          permMap.set(key, inserted.id);
        } else {
          const all = await db.select().from(permissions);
          for (const row of all) permMap.set(`${row.module}:${row.action}`, row.id);
        }
      }
    }
  }

  // 2. Seed roles and role_permissions
  const existingRoles = await db.select().from(roles);
  const roleMap = new Map<string, number>();
  for (const r of existingRoles) roleMap.set(r.slug, r.id);

  for (const rDef of ROLE_DEFS) {
    let roleId = roleMap.get(rDef.slug);
    if (!roleId) {
      const [inserted] = await db
        .insert(roles)
        .values({
          slug: rDef.slug,
          nameFa: rDef.nameFa,
          description: rDef.description,
          isSystem: true,
        })
        .onConflictDoNothing()
        .returning();
      if (inserted) {
        roleId = inserted.id;
      } else {
        const found = await db.select().from(roles).where(eq(roles.slug, rDef.slug));
        roleId = found[0]?.id;
      }
      if (roleId) roleMap.set(rDef.slug, roleId);
    }
    // Keep system role permissions in sync (adds new modules like cameras without wiping custom grants)
    if (roleId) {
      for (const [mod, acts] of Object.entries(rDef.modules)) {
        for (const act of acts) {
          const pId = permMap.get(`${mod}:${act}`);
          if (pId) {
            await db
              .insert(rolePermissions)
              .values({ roleId, permissionId: pId })
              .onConflictDoNothing();
          }
        }
      }
    }
  }

  // Ensure super_admin always has ALL permissions even if new modules were added
  const superAdminRoleId = roleMap.get("super_admin");
  if (superAdminRoleId) {
    for (const permId of permMap.values()) {
      await db
        .insert(rolePermissions)
        .values({ roleId: superAdminRoleId, permissionId: permId })
        .onConflictDoNothing();
    }
  }

  // Ensure manager role gets archive & backup view permissions if newly introduced
  const managerRoleId = roleMap.get("manager");
  if (managerRoleId) {
    for (const key of [
      "archive:view",
      "archive:edit",
      "archive:export",
      "backup:view",
      "backup:export",
      "products:delete",
      "customers:delete",
      "suppliers:delete",
      "purchases:delete",
      "expenses:delete",
      "accounting:delete",
      "sms:delete",
    ]) {
      const pId = permMap.get(key);
      if (pId) {
        await db
          .insert(rolePermissions)
          .values({ roleId: managerRoleId, permissionId: pId })
          .onConflictDoNothing();
      }
    }
  }

  // 3. Seed Super Admin (admin / M12345678) ONLY if admin user does not exist yet
  if (superAdminRoleId) {
    const existingAdmin = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, "admin"));
    if (existingAdmin.length === 0) {
      const passwordHash = await bcrypt.hash("M12345678", 12);
      await db
        .insert(users)
        .values({
          username: "admin",
          passwordHash,
          phone: "09120000000",
          fullName: "مدیر اصلی سیستم",
          roleId: superAdminRoleId,
          status: "active",
          mustChangePassword: true,
        })
        .onConflictDoNothing();
    }
  }

  // 4. Seed 7 Game Types
  const gameDefs = [
    { code: "ps5_eco", nameFa: "PS5 Eco", hourlyRate: 120000, extraPlayerRate: 30000, sortOrder: 1 },
    { code: "ps5_vip", nameFa: "PS5 VIP", hourlyRate: 200000, extraPlayerRate: 50000, sortOrder: 2 },
    { code: "pc", nameFa: "PC", hourlyRate: 90000, extraPlayerRate: 0, sortOrder: 3 },
    { code: "rc", nameFa: "RC", hourlyRate: 150000, extraPlayerRate: 0, sortOrder: 4 },
    { code: "dart", nameFa: "Dart", hourlyRate: 80000, extraPlayerRate: 20000, sortOrder: 5 },
    { code: "cr", nameFa: "CR", hourlyRate: 140000, extraPlayerRate: 25000, sortOrder: 6 },
    { code: "vr", nameFa: "VR", hourlyRate: 250000, extraPlayerRate: 0, sortOrder: 7 },
  ];
  for (const g of gameDefs) {
    await db.insert(gameTypes).values(g).onConflictDoNothing();
  }

  // 5. Seed 2 Warehouses
  const whDefs = [
    { code: "central", nameFa: "انبار مرکزی", isCentral: true, isSalesFloor: false },
    { code: "game_club", nameFa: "انبار گیم‌کلاب", isCentral: false, isSalesFloor: true },
  ];
  for (const w of whDefs) {
    await db.insert(warehouses).values(w).onConflictDoNothing();
  }

  // 6. Seed Cash Accounts
  const cashDefs = [
    { code: "cash_register", nameFa: "صندوق نقدی", accountType: "cash", sortOrder: 1 },
    { code: "pos_terminal", nameFa: "حساب کارتخوان", accountType: "pos", sortOrder: 2 },
    { code: "card_to_card", nameFa: "حساب کارت به کارت", accountType: "card_to_card", sortOrder: 3 },
    { code: "bank_main", nameFa: "سایر حساب‌های بانکی", accountType: "bank", sortOrder: 4 },
  ];
  for (const c of cashDefs) {
    await db.insert(cashAccounts).values(c).onConflictDoNothing();
  }

  // 7. Seed Chart of Accounts
  const acctDefs = [
    { code: "1010", nameFa: "صندوق و بانک", accountType: "asset", normalBalance: "debit" },
    { code: "1020", nameFa: "حساب‌های دریافتنی مشتریان", accountType: "asset", normalBalance: "debit" },
    { code: "1030", nameFa: "موجودی کالا", accountType: "asset", normalBalance: "debit" },
    { code: "2010", nameFa: "حساب‌های پرداختنی تأمین‌کنندگان", accountType: "liability", normalBalance: "credit" },
    { code: "2020", nameFa: "بستانکاری و پیش‌دریافت مشتریان", accountType: "liability", normalBalance: "credit" },
    { code: "3010", nameFa: "سرمایه و حقوق مالکانه", accountType: "equity", normalBalance: "credit" },
    { code: "4010", nameFa: "درآمد خدمات بازی", accountType: "revenue", normalBalance: "credit" },
    { code: "4020", nameFa: "درآمد فروش کالا", accountType: "revenue", normalBalance: "credit" },
    { code: "4030", nameFa: "سایر درآمدها", accountType: "revenue", normalBalance: "credit" },
    { code: "5010", nameFa: "بهای تمام‌شده کالای فروش‌رفته", accountType: "cogs", normalBalance: "debit" },
    { code: "5020", nameFa: "هزینه‌های عملیاتی", accountType: "expense", normalBalance: "debit" },
    { code: "5030", nameFa: "تخفیفات فروش و خدمات", accountType: "expense", normalBalance: "debit" },
  ];
  for (const a of acctDefs) {
    await db.insert(accountingAccounts).values(a).onConflictDoNothing();
  }

  // 8. Seed Product Categories
  const catDefs = [
    { nameFa: "نوشیدنی سرد", description: "نوشابه، انرژی‌زا، آبمیوه و آب معدنی", sortOrder: 1 },
    { nameFa: "نوشیدنی گرم", description: "قهوه، اسپرسو، هات چاکلت و چای", sortOrder: 2 },
    { nameFa: "خوراکی و تنقلات", description: "چیپس، پفک، شکلات، کیک و بیسکویت", sortOrder: 3 },
    { nameFa: "فست فود و میان‌وعده", description: "ساندویچ، اسنک و پیتزا", sortOrder: 4 },
    { nameFa: "سایر محصولات", description: "سایر اقلام مصرفی باشگاه", sortOrder: 5 },
  ];
  for (const cat of catDefs) {
    await db.insert(productCategories).values(cat).onConflictDoNothing();
  }

  // 9. Seed SMS Templates
  const existingTemplates = await db.select({ id: smsTemplates.id }).from(smsTemplates);
  if (existingTemplates.length === 0) {
    await db.insert(smsTemplates).values([
      {
        title: "اطلاع‌رسانی تخفیف ویژه",
        category: "discount",
        body: "گیمر عزیز، به مناسبت جشنواره ویژه No1 Tech Club از ۲۰٪ تخفیف روی بازی‌های PS5 VIP و VR بهره‌مند شوید!",
      },
      {
        title: "دعوت به مسابقات باشگاه",
        category: "tournament",
        body: "تورنومنت بزرگ FC25 در No1 Tech Club آغاز شد! برای ثبت‌نام و اطلاع از جوایز نقدی به پذیرش باشگاه مراجعه کنید.",
      },
      {
        title: "اطلاع‌رسانی رویداد جدید",
        category: "event",
        body: "رویداد شبانه گیمینگ این پنج‌شنبه در No1 Tech Club با پذیرایی ویژه برگزار می‌شود. منتظر حضور گرم شما هستیم.",
      },
      {
        title: "پیام تبریک تولد",
        category: "birthday",
        body: "تولدتان مبارک! به همین مناسبت یک ساعت بازی رایگان هدیه باشگاه No1 Tech Club برای شما فعال شد.",
      },
      {
        title: "پیام خوشامدگویی عضویت",
        category: "welcome",
        body: "به خانواده بزرگ No1 Tech Club خوش آمدید! عضویت شما با موفقیت ثبت شد. ساعات خوشی را برایتان آرزومندیم.",
      },
      {
        title: "یادآوری تسویه حساب",
        category: "debt_reminder",
        body: "مشتری گرامی، یادآوری می‌شود مانده حساب شما در No1 Tech Club آماده تسویه است. با تشکر از همراهی شما.",
      },
    ]);
  }

  // 10. Seed System Settings
  const defaultSettings: Array<{
    key: string;
    value: string;
    category: string;
    isSecret?: boolean;
  }> = [
    { key: "club_name", value: "No1 Tech Club", category: "club" },
    { key: "club_phone", value: "021-00000000", category: "club" },
    { key: "club_address", value: "تهران - مجموعه گیمینگ و سرگرمی No1 Tech Club", category: "club" },
    { key: "currency_unit", value: "تومان", category: "currency" },
    { key: "currency_format", value: "persian_digits", category: "currency" },
    { key: "invoice_prefix", value: "INV", category: "invoice" },
    { key: "game_session_prefix", value: "GM", category: "invoice" },
    { key: "default_min_stock_alert", value: "5", category: "inventory" },
    { key: "expiry_alert_days", value: "14", category: "inventory" },
    { key: "theme_default", value: "dark-red", category: "theme" },
    { key: "sms_base_url", value: "https://www.raygansms.com/api/smsAPI", category: "sms" },
    { key: "sms_username", value: "", category: "sms", isSecret: true },
    { key: "sms_password", value: "", category: "sms", isSecret: true },
    { key: "sms_sender_number", value: "", category: "sms" },
    { key: "sms_enabled", value: "false", category: "sms" },
    { key: "backup_auto_note", value: "پشتیبان‌گیری دستی و خودکار JSON دیتابیس", category: "backup" },
  ];

  for (const s of defaultSettings) {
    await db
      .insert(systemSettings)
      .values({
        key: s.key,
        value: s.value,
        category: s.category,
        isSecret: Boolean(s.isSecret),
      })
      .onConflictDoNothing();
  }
}
