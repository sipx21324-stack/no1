import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  accountingAccounts,
  accountingJournalEntries,
  accountingJournals,
  auditLogs,
  cashAccounts,
  cashTransactions,
  customerBalances,
  customers,
  customerTransactions,
  expenses,
  gameSessions,
  gameTypes,
  inventoryMovements,
  invoiceItems,
  invoices,
  loginLogs,
  manualIncomes,
  notifications,
  payments,
  permissions,
  productCategories,
  products,
  purchaseItems,
  purchases,
  rolePermissions,
  roles,
  shifts,
  smsMessages,
  smsTemplates,
  stockBalances,
  stockBatches,
  supplierPayments,
  suppliers,
  systemSettings,
  userPermissionOverrides,
  users,
  userSessions,
  warehouses,
} from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import {
  getCandidateTokens,
  getRequestMeta,
  hashSessionToken,
  requirePermission,
} from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

const DATE_FIELDS: Record<string, string[]> = {
  roles: ["createdAt"],
  users: ["lockedUntil", "approvedAt", "lastLoginAt", "createdAt", "updatedAt"],
  loginLogs: ["createdAt"],
  customers: ["membershipDate", "deletedAt", "createdAt", "updatedAt"],
  customerBalances: ["lastVisitAt", "lastPaymentAt", "debtStartedAt", "updatedAt"],
  gameSessions: ["sessionDate", "cancelledAt", "deletedAt", "createdAt"],
  productCategories: ["deletedAt", "createdAt"],
  products: ["nearestExpiryDate", "deletedAt", "createdAt", "updatedAt"],
  stockBalances: ["updatedAt"],
  stockBatches: ["expiryDate", "receivedAt"],
  suppliers: ["deletedAt", "createdAt"],
  purchases: ["purchaseDate", "deletedAt", "createdAt"],
  purchaseItems: ["expiryDate"],
  inventoryMovements: ["movementDate", "createdAt"],
  invoices: ["cancelledAt", "deletedAt", "invoiceDate", "createdAt"],
  payments: ["paidAt", "createdAt"],
  customerTransactions: ["txDate", "createdAt"],
  supplierPayments: ["paidAt", "createdAt"],
  cashTransactions: ["txDate", "createdAt"],
  expenses: ["expenseDate", "deletedAt", "createdAt"],
  manualIncomes: ["incomeDate", "deletedAt", "createdAt"],
  accountingJournals: ["journalDate", "createdAt"],
  shifts: ["openedAt", "closedAt"],
  smsTemplates: ["deletedAt", "createdAt"],
  smsMessages: ["sentAt", "updatedAt"],
  notifications: ["readAt", "createdAt"],
  auditLogs: ["createdAt"],
  systemSettings: ["updatedAt"],
};

function hydrateRows<T extends Record<string, unknown>>(
  tableName: string,
  rows: unknown
): T[] {
  if (!Array.isArray(rows)) return [];
  const dFields = DATE_FIELDS[tableName] ?? [];
  return rows.map((raw) => {
    const obj = { ...(raw as Record<string, unknown>) };
    for (const f of dFields) {
      if (obj[f] !== null && obj[f] !== undefined && !(obj[f] instanceof Date)) {
        const parsed = new Date(String(obj[f]));
        obj[f] = Number.isNaN(parsed.getTime()) ? null : parsed;
      }
    }
    return obj as T;
  });
}

async function insertChunked<T extends Record<string, unknown>>(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  rows: T[]
) {
  if (rows.length === 0) return;
  const CHUNK_SIZE = 150;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    await tx.insert(table).values(chunk).onConflictDoNothing();
  }
}

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("backup", "export");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const metaOnly = url.searchParams.get("metaOnly") === "1";
    const meta = await getRequestMeta(req);

    const tables = {
      roles: await db.select().from(roles),
      permissions: await db.select().from(permissions),
      rolePermissions: await db.select().from(rolePermissions),
      users: await db.select().from(users),
      userPermissionOverrides: await db.select().from(userPermissionOverrides),
      systemSettings: await db.select().from(systemSettings),
      gameTypes: await db.select().from(gameTypes),
      warehouses: await db.select().from(warehouses),
      cashAccounts: await db.select().from(cashAccounts),
      accountingAccounts: await db.select().from(accountingAccounts),
      productCategories: await db.select().from(productCategories),
      customers: await db.select().from(customers),
      customerBalances: await db.select().from(customerBalances),
      products: await db.select().from(products),
      stockBalances: await db.select().from(stockBalances),
      suppliers: await db.select().from(suppliers),
      purchases: await db.select().from(purchases),
      purchaseItems: await db.select().from(purchaseItems),
      stockBatches: await db.select().from(stockBatches),
      gameSessions: await db.select().from(gameSessions),
      invoices: await db.select().from(invoices),
      invoiceItems: await db.select().from(invoiceItems),
      payments: await db.select().from(payments),
      customerTransactions: await db.select().from(customerTransactions),
      supplierPayments: await db.select().from(supplierPayments),
      inventoryMovements: await db.select().from(inventoryMovements),
      cashTransactions: await db.select().from(cashTransactions),
      expenses: await db.select().from(expenses),
      manualIncomes: await db.select().from(manualIncomes),
      accountingJournals: await db.select().from(accountingJournals),
      accountingJournalEntries: await db.select().from(accountingJournalEntries),
      shifts: await db.select().from(shifts),
      smsTemplates: await db.select().from(smsTemplates),
      smsMessages: await db.select().from(smsMessages),
      notifications: await db.select().from(notifications),
      auditLogs: await db.select().from(auditLogs),
      loginLogs: await db.select().from(loginLogs),
    };

    const counts = Object.fromEntries(
      Object.entries(tables).map(([k, v]) => [k, v.length])
    );

    if (metaOnly) {
      return NextResponse.json({
        counts,
        totalRecords: Object.values(counts).reduce((s, n) => s + n, 0),
      });
    }

    const snapshot = {
      version: "2.0",
      app: "NO1 TECH CLUB MANAGEMENT SYSTEM",
      exportedAt: new Date().toISOString(),
      exportedBy: auth.user.username,
      counts,
      tables,
    };

    await recordAuditLog(db, {
      userId: auth.user.id,
      username: auth.user.username,
      action: "export_backup",
      module: "backup",
      afterData: { counts },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      description: "تهیه نسخه پشتیبان کامل از تمامی اطلاعات دیتابیس سیستم",
    });

    return new NextResponse(JSON.stringify(snapshot, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="no1-tech-club-backup-${Date.now()}.json"`,
      },
    });
  } catch (error) {
    console.error("Backup export error:", error);
    return NextResponse.json({ error: "خطا در تهیه نسخه پشتیبان" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("backup", "edit");
    if ("error" in auth) return auth.error;

    if (auth.user.roleSlug !== "super_admin") {
      return NextResponse.json(
        { error: "بازیابی کامل نسخه پشتیبان فقط توسط مدیر اصلی (Super Admin) مجاز است" },
        { status: 403 }
      );
    }

    const body = await req.json();
    if (!body?.tables || typeof body.tables !== "object") {
      return NextResponse.json(
        { error: "ساختار فایل نسخه پشتیبان نامعتبر است" },
        { status: 400 }
      );
    }

    const t = body.tables as Record<string, unknown>;
    if (!Array.isArray(t.users) || !Array.isArray(t.roles) || t.users.length === 0) {
      return NextResponse.json(
        { error: "فایل پشتیبان فاقد جداول ضروری کاربران و نقش‌ها است" },
        { status: 400 }
      );
    }

    const meta = await getRequestMeta(req);
    const candidateTokens = await getCandidateTokens(req);
    const currentSessionHashes = candidateTokens.map(hashSessionToken);
    const existingSessions =
      currentSessionHashes.length > 0
        ? await db.select().from(userSessions)
        : [];
    const activeSessionRow = existingSessions.find(
      (s) => currentSessionHashes.includes(s.tokenHash) && !s.revokedAt
    );

    const restoredSummary = await db.transaction(async (tx) => {
      // Truncate all data tables cleanly & reset identity sequences
      await tx.execute(sql`
        TRUNCATE TABLE
          accounting_journal_entries,
          accounting_journals,
          audit_logs,
          login_logs,
          notifications,
          sms_messages,
          sms_templates,
          shifts,
          manual_incomes,
          expenses,
          cash_transactions,
          supplier_payments,
          customer_transactions,
          payments,
          invoice_items,
          invoices,
          inventory_movements,
          stock_batches,
          stock_balances,
          purchase_items,
          purchases,
          suppliers,
          products,
          product_categories,
          game_sessions,
          customer_balances,
          customers,
          game_types,
          warehouses,
          cash_accounts,
          accounting_accounts,
          system_settings,
          user_permission_overrides,
          user_sessions,
          users,
          role_permissions,
          permissions,
          roles
        RESTART IDENTITY CASCADE
      `);

      // Restore in strict dependency order
      const rolesRows = hydrateRows("roles", t.roles);
      await insertChunked(tx, roles, rolesRows);

      const permsRows = hydrateRows("permissions", t.permissions);
      await insertChunked(tx, permissions, permsRows);

      const rpRows = hydrateRows("rolePermissions", t.rolePermissions);
      await insertChunked(tx, rolePermissions, rpRows);

      const userRows = hydrateRows("users", t.users);
      await insertChunked(tx, users, userRows);

      const overrideRows = hydrateRows("userPermissionOverrides", t.userPermissionOverrides);
      await insertChunked(tx, userPermissionOverrides, overrideRows);

      const settingsRows = hydrateRows("systemSettings", t.systemSettings);
      await insertChunked(tx, systemSettings, settingsRows);

      const gameTypeRows = hydrateRows("gameTypes", t.gameTypes);
      await insertChunked(tx, gameTypes, gameTypeRows);

      const whRows = hydrateRows("warehouses", t.warehouses);
      await insertChunked(tx, warehouses, whRows);

      const cashAcctRows = hydrateRows("cashAccounts", t.cashAccounts);
      await insertChunked(tx, cashAccounts, cashAcctRows);

      const acctRows = hydrateRows("accountingAccounts", t.accountingAccounts);
      await insertChunked(tx, accountingAccounts, acctRows);

      const catRows = hydrateRows("productCategories", t.productCategories);
      await insertChunked(tx, productCategories, catRows);

      const custRows = hydrateRows("customers", t.customers);
      await insertChunked(tx, customers, custRows);

      const custBalRows = hydrateRows("customerBalances", t.customerBalances);
      await insertChunked(tx, customerBalances, custBalRows);

      const prodRows = hydrateRows("products", t.products);
      await insertChunked(tx, products, prodRows);

      const stockBalRows = hydrateRows("stockBalances", t.stockBalances);
      await insertChunked(tx, stockBalances, stockBalRows);

      const supRows = hydrateRows("suppliers", t.suppliers);
      await insertChunked(tx, suppliers, supRows);

      const purRows = hydrateRows("purchases", t.purchases);
      await insertChunked(tx, purchases, purRows);

      const purItemRows = hydrateRows("purchaseItems", t.purchaseItems);
      await insertChunked(tx, purchaseItems, purItemRows);

      const batchRows = hydrateRows("stockBatches", t.stockBatches);
      await insertChunked(tx, stockBatches, batchRows);

      const gameRows = hydrateRows("gameSessions", t.gameSessions);
      await insertChunked(tx, gameSessions, gameRows);

      const invRows = hydrateRows("invoices", t.invoices);
      await insertChunked(tx, invoices, invRows);

      const invItemRows = hydrateRows("invoiceItems", t.invoiceItems);
      await insertChunked(tx, invoiceItems, invItemRows);

      const payRows = hydrateRows("payments", t.payments);
      await insertChunked(tx, payments, payRows);

      const custTxRows = hydrateRows("customerTransactions", t.customerTransactions);
      await insertChunked(tx, customerTransactions, custTxRows);

      const supPayRows = hydrateRows("supplierPayments", t.supplierPayments);
      await insertChunked(tx, supplierPayments, supPayRows);

      const movRows = hydrateRows("inventoryMovements", t.inventoryMovements);
      await insertChunked(tx, inventoryMovements, movRows);

      const cashTxRows = hydrateRows("cashTransactions", t.cashTransactions);
      await insertChunked(tx, cashTransactions, cashTxRows);

      const expRows = hydrateRows("expenses", t.expenses);
      await insertChunked(tx, expenses, expRows);

      const incRows = hydrateRows("manualIncomes", t.manualIncomes);
      await insertChunked(tx, manualIncomes, incRows);

      const jrnRows = hydrateRows("accountingJournals", t.accountingJournals);
      await insertChunked(tx, accountingJournals, jrnRows);

      const jrnEntryRows = hydrateRows("accountingJournalEntries", t.accountingJournalEntries);
      await insertChunked(tx, accountingJournalEntries, jrnEntryRows);

      const shiftRows = hydrateRows("shifts", t.shifts);
      await insertChunked(tx, shifts, shiftRows);

      const tplRows = hydrateRows("smsTemplates", t.smsTemplates);
      await insertChunked(tx, smsTemplates, tplRows);

      const smsRows = hydrateRows("smsMessages", t.smsMessages);
      await insertChunked(tx, smsMessages, smsRows);

      const notifRows = hydrateRows("notifications", t.notifications);
      await insertChunked(tx, notifications, notifRows);

      const auditRows = hydrateRows("auditLogs", t.auditLogs);
      await insertChunked(tx, auditLogs, auditRows);

      const loginLogRows = hydrateRows("loginLogs", t.loginLogs);
      await insertChunked(tx, loginLogs, loginLogRows);

      // Reset all PostgreSQL SERIAL sequences to MAX(id)
      const seqTables = [
        "roles",
        "permissions",
        "role_permissions",
        "users",
        "user_permission_overrides",
        "user_sessions",
        "login_logs",
        "customers",
        "game_types",
        "game_sessions",
        "product_categories",
        "warehouses",
        "products",
        "stock_balances",
        "stock_batches",
        "suppliers",
        "purchases",
        "purchase_items",
        "inventory_movements",
        "cash_accounts",
        "invoices",
        "invoice_items",
        "payments",
        "customer_transactions",
        "supplier_payments",
        "cash_transactions",
        "expenses",
        "manual_incomes",
        "accounting_accounts",
        "accounting_journals",
        "accounting_journal_entries",
        "shifts",
        "sms_templates",
        "sms_messages",
        "notifications",
        "audit_logs",
      ];
      for (const tbl of seqTables) {
        await tx.execute(
          sql.raw(
            `SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), (SELECT COUNT(*) > 0 FROM ${tbl}))`
          )
        );
      }

      // Preserve current Super Admin login session so user isn't kicked out after restore
      if (activeSessionRow) {
        const [matchingRestoredUser] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.username, auth.user.username))
          .limit(1);
        const fallbackAdmin =
          matchingRestoredUser ??
          (await tx.select({ id: users.id }).from(users).limit(1))[0];
        if (fallbackAdmin) {
          await tx.insert(userSessions).values({
            tokenHash: activeSessionRow.tokenHash,
            userId: fallbackAdmin.id,
            ipAddress: activeSessionRow.ipAddress,
            userAgent: activeSessionRow.userAgent,
            expiresAt: activeSessionRow.expiresAt,
          });
        }
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "restore_backup",
        module: "backup",
        afterData: {
          exportedAt: body.exportedAt,
          restoredCustomers: custRows.length,
          restoredProducts: prodRows.length,
          restoredInvoices: invRows.length,
          restoredGames: gameRows.length,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `بازیابی کامل تمام اطلاعات و جزئیات دیتابیس از نسخه پشتیبان (${body.exportedAt ?? "نامشخص"})`,
      });

      return {
        roles: rolesRows.length,
        users: userRows.length,
        customers: custRows.length,
        gameSessions: gameRows.length,
        productCategories: catRows.length,
        products: prodRows.length,
        suppliers: supRows.length,
        purchases: purRows.length,
        invoices: invRows.length,
        payments: payRows.length,
        expenses: expRows.length,
        accountingJournals: jrnRows.length,
        shifts: shiftRows.length,
      };
    });

    return NextResponse.json({
      ok: true,
      summary: restoredSummary,
      message:
        "بازیابی کامل نسخه پشتیبان با موفقیت انجام شد و تمامی اطلاعات و جزئیات به سیستم بازگشت",
    });
  } catch (error) {
    console.error("Backup restore error:", error);
    const msg = error instanceof Error ? error.message : "خطا در بازیابی نسخه پشتیبان";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
