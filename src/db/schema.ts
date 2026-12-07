import {
  pgTable,
  serial,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  real,
} from "drizzle-orm/pg-core";

// ============================================================================
// 1. AUTHENTICATION, ROLES, PERMISSIONS & SESSIONS
// ============================================================================

export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  nameFa: text("name_fa").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const permissions = pgTable(
  "permissions",
  {
    id: serial("id").primaryKey(),
    module: text("module").notNull(),
    action: text("action").notNull(), // view | create | edit | delete | export
    labelFa: text("label_fa").notNull(),
  },
  (table) => [uniqueIndex("permissions_module_action_idx").on(table.module, table.action)]
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: serial("id").primaryKey(),
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: integer("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (table) => [uniqueIndex("role_permissions_unique_idx").on(table.roleId, table.permissionId)]
);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  phone: text("phone").notNull(),
  fullName: text("full_name"),
  roleId: integer("role_id")
    .notNull()
    .references(() => roles.id),
  status: text("status").notNull().default("pending"), // pending | active | inactive | blocked | rejected
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  approvedBy: integer("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  lastLoginIp: text("last_login_ip"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userPermissionOverrides = pgTable(
  "user_permission_overrides",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permissionId: integer("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    granted: boolean("granted").notNull(),
  },
  (table) => [
    uniqueIndex("user_perm_override_unique_idx").on(table.userId, table.permissionId),
  ]
);

export const userSessions = pgTable("user_sessions", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const loginLogs = pgTable("login_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  usernameAttempted: text("username_attempted").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  success: boolean("success").notNull(),
  failureReason: text("failure_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 2. CLUB CUSTOMERS (CRM) & GAMING SESSIONS
// ============================================================================

export const customers = pgTable(
  "customers",
  {
    id: serial("id").primaryKey(),
    customerCode: text("customer_code").notNull().unique(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    phone: text("phone").notNull().unique(),
    birthDate: text("birth_date"), // ISO YYYY-MM-DD optional
    membershipDate: timestamp("membership_date", { withTimezone: true })
      .notNull()
      .defaultNow(),
    referralSource: text("referral_source"),
    isStaff: boolean("is_staff").notNull().default(false),
    notes: text("notes"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
    deleteReason: text("delete_reason"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("customers_name_idx").on(table.lastName, table.firstName)]
);

export const customerBalances = pgTable("customer_balances", {
  customerId: integer("customer_id")
    .primaryKey()
    .references(() => customers.id, { onDelete: "cascade" }),
  totalGameCharges: bigint("total_game_charges", { mode: "number" }).notNull().default(0),
  totalStoreCharges: bigint("total_store_charges", { mode: "number" }).notNull().default(0),
  totalPayments: bigint("total_payments", { mode: "number" }).notNull().default(0),
  totalRefunds: bigint("total_refunds", { mode: "number" }).notNull().default(0),
  currentDebt: bigint("current_debt", { mode: "number" }).notNull().default(0), // Positive = customer owes club
  creditBalance: bigint("credit_balance", { mode: "number" }).notNull().default(0), // Positive = club owes / customer prepaid credit
  visitCount: integer("visit_count").notNull().default(0),
  lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
  lastPaymentAt: timestamp("last_payment_at", { withTimezone: true }),
  debtStartedAt: timestamp("debt_started_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameTypes = pgTable("game_types", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // ps5_eco | ps5_vip | pc | rc | dart | cr | vr
  nameFa: text("name_fa").notNull(),
  hourlyRate: bigint("hourly_rate", { mode: "number" }).notNull().default(0),
  extraPlayerRate: bigint("extra_player_rate", { mode: "number" }).notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const gameSessions = pgTable(
  "game_sessions",
  {
    id: serial("id").primaryKey(),
    sessionNumber: text("session_number").notNull().unique(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    gameTypeId: integer("game_type_id")
      .notNull()
      .references(() => gameTypes.id),
    gameCode: text("game_code").notNull(),
    sessionDate: timestamp("session_date", { withTimezone: true }).notNull().defaultNow(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    playerCount: integer("player_count"),
    basePrice: bigint("base_price", { mode: "number" }).notNull(),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    finalAmount: bigint("final_amount", { mode: "number" }).notNull(),
    paidAmount: bigint("paid_amount", { mode: "number" }).notNull().default(0),
    remainingAmount: bigint("remaining_amount", { mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("unpaid"), // settled | partial | unpaid | cancelled
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").unique(),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id),
    cancelledBy: integer("cancelled_by").references(() => users.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
    deleteReason: text("delete_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("game_sessions_customer_idx").on(table.customerId),
    index("game_sessions_date_idx").on(table.sessionDate),
  ]
);

// ============================================================================
// 3. PRODUCTS, CATEGORIES, WAREHOUSES, STOCK & SUPPLIERS
// ============================================================================

export const productCategories = pgTable("product_categories", {
  id: serial("id").primaryKey(),
  nameFa: text("name_fa").notNull().unique(),
  description: text("description"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deleteReason: text("delete_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const warehouses = pgTable("warehouses", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // central | game_club
  nameFa: text("name_fa").notNull(),
  isCentral: boolean("is_central").notNull().default(false),
  isSalesFloor: boolean("is_sales_floor").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
});

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    sku: text("sku").notNull().unique(),
    barcode: text("barcode"),
    nameFa: text("name_fa").notNull(),
    categoryId: integer("category_id").references(() => productCategories.id, {
      onDelete: "set null",
    }),
    imageUrl: text("image_url"),
    unit: text("unit").notNull().default("عدد"),
    purchasePrice: bigint("purchase_price", { mode: "number" }).notNull().default(0),
    regularSellPrice: bigint("regular_sell_price", { mode: "number" }).notNull().default(0),
    staffSellPrice: bigint("staff_sell_price", { mode: "number" }).notNull().default(0),
    minStockAlert: integer("min_stock_alert").notNull().default(5),
    nearestExpiryDate: timestamp("nearest_expiry_date", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    description: text("description"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
    deleteReason: text("delete_reason"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("products_name_idx").on(table.nameFa)]
);

export const stockBalances = pgTable(
  "stock_balances",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stock_balances_prod_wh_idx").on(table.productId, table.warehouseId),
  ]
);

export const stockBatches = pgTable(
  "stock_batches",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    purchaseItemId: integer("purchase_item_id"),
    unitCost: bigint("unit_cost", { mode: "number" }).notNull(),
    initialQty: integer("initial_qty").notNull(),
    remainingQty: integer("remaining_qty").notNull(),
    expiryDate: timestamp("expiry_date", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("stock_batches_fifo_idx").on(table.productId, table.warehouseId, table.receivedAt),
  ]
);

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  address: text("address"),
  notes: text("notes"),
  totalPurchased: bigint("total_purchased", { mode: "number" }).notNull().default(0),
  totalPaid: bigint("total_paid", { mode: "number" }).notNull().default(0),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deleteReason: text("delete_reason"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchases = pgTable("purchases", {
  id: serial("id").primaryKey(),
  purchaseNumber: text("purchase_number").notNull().unique(),
  supplierId: integer("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  supplierInvoiceNo: text("supplier_invoice_no"),
  purchaseDate: timestamp("purchase_date", { withTimezone: true }).notNull().defaultNow(),
  subtotal: bigint("subtotal", { mode: "number" }).notNull(),
  discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
  shippingCost: bigint("shipping_cost", { mode: "number" }).notNull().default(0),
  finalAmount: bigint("final_amount", { mode: "number" }).notNull(),
  paidAmount: bigint("paid_amount", { mode: "number" }).notNull().default(0),
  remainingDebt: bigint("remaining_debt", { mode: "number" }).notNull().default(0),
  paymentMethod: text("payment_method").notNull().default("credit"), // cash | pos | card_to_card | credit
  status: text("status").notNull().default("unpaid"), // settled | partial | unpaid | cancelled
  notes: text("notes"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deleteReason: text("delete_reason"),
  idempotencyKey: text("idempotency_key").unique(),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseItems = pgTable("purchase_items", {
  id: serial("id").primaryKey(),
  purchaseId: integer("purchase_id")
    .notNull()
    .references(() => purchases.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
  unitCost: bigint("unit_cost", { mode: "number" }).notNull(),
  lineTotal: bigint("line_total", { mode: "number" }).notNull(),
  expiryDate: timestamp("expiry_date", { withTimezone: true }),
});

export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: serial("id").primaryKey(),
    movementNumber: text("movement_number").notNull().unique(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    warehouseId: integer("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    relatedWarehouseId: integer("related_warehouse_id").references(() => warehouses.id),
    movementType: text("movement_type").notNull(), // purchase_in | transfer_to_club | transfer_to_central | sale_out | sale_return | waste | adjustment_in | adjustment_out
    quantity: integer("quantity").notNull(), // signed delta for that warehouse
    balanceAfter: integer("balance_after").notNull(),
    unitCost: bigint("unit_cost", { mode: "number" }).notNull().default(0),
    referenceType: text("reference_type").notNull(), // purchase | transfer | invoice | manual | cancellation
    referenceId: integer("reference_id"),
    notes: text("notes"),
    movementDate: timestamp("movement_date", { withTimezone: true }).notNull().defaultNow(),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("inv_mov_prod_date_idx").on(table.productId, table.movementDate),
    index("inv_mov_wh_idx").on(table.warehouseId),
  ]
);

// ============================================================================
// 4. STORE POS INVOICES, PAYMENTS, CASH ACCOUNTS & CUSTOMER LEDGER
// ============================================================================

export const cashAccounts = pgTable("cash_accounts", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(), // cash_register | pos_terminal | card_to_card | bank_main
  nameFa: text("name_fa").notNull(),
  accountType: text("account_type").notNull(), // cash | pos | card_to_card | bank
  currentBalance: bigint("current_balance", { mode: "number" }).notNull().default(0),
  bankDetails: text("bank_details"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    invoiceNumber: text("invoice_number").notNull().unique(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    isStaffSale: boolean("is_staff_sale").notNull().default(false),
    subtotal: bigint("subtotal", { mode: "number" }).notNull(),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    finalAmount: bigint("final_amount", { mode: "number" }).notNull(),
    paidAmount: bigint("paid_amount", { mode: "number" }).notNull().default(0),
    remainingDebt: bigint("remaining_debt", { mode: "number" }).notNull().default(0),
    totalCogs: bigint("total_cogs", { mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("paid"), // settled | partial | unpaid | cancelled
    cancelReason: text("cancel_reason"),
    cancelledBy: integer("cancelled_by").references(() => users.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
    deleteReason: text("delete_reason"),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").unique(),
    sellerId: integer("seller_id")
      .notNull()
      .references(() => users.id),
    invoiceDate: timestamp("invoice_date", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("invoices_customer_idx").on(table.customerId),
    index("invoices_date_idx").on(table.invoiceDate),
  ]
);

export const invoiceItems = pgTable("invoice_items", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  productNameSnapshot: text("product_name_snapshot").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceSnapshot: bigint("unit_price_snapshot", { mode: "number" }).notNull(),
  unitCostSnapshot: bigint("unit_cost_snapshot", { mode: "number" }).notNull(),
  lineTotal: bigint("line_total", { mode: "number" }).notNull(),
  lineCogs: bigint("line_cogs", { mode: "number" }).notNull(),
  lineProfit: bigint("line_profit", { mode: "number" }).notNull(),
});

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    paymentNumber: text("payment_number").notNull().unique(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id),
    targetType: text("target_type").notNull(), // game_session | invoice | debt_settlement | customer_credit | refund
    gameSessionId: integer("game_session_id").references(() => gameSessions.id),
    invoiceId: integer("invoice_id").references(() => invoices.id),
    paymentMethod: text("payment_method").notNull(), // cash | pos | card_to_card | credit_use
    cashAccountId: integer("cash_account_id").references(() => cashAccounts.id),
    amount: bigint("amount", { mode: "number" }).notNull(),
    isRefund: boolean("is_refund").notNull().default(false),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").unique(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("payments_customer_idx").on(table.customerId)]
);

export const customerTransactions = pgTable(
  "customer_transactions",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    txType: text("tx_type").notNull(), // game_charge | invoice_charge | payment | debt_settlement | discount | refund | credit_deposit | reversal
    direction: text("direction").notNull(), // debit (increases debt) | credit (reduces debt / adds credit)
    amount: bigint("amount", { mode: "number" }).notNull(),
    paymentMethod: text("payment_method"),
    gameSessionId: integer("game_session_id").references(() => gameSessions.id),
    invoiceId: integer("invoice_id").references(() => invoices.id),
    paymentId: integer("payment_id").references(() => payments.id),
    balanceAfter: bigint("balance_after", { mode: "number" }).notNull(), // positive = debt, negative = credit
    description: text("description").notNull(),
    txDate: timestamp("tx_date", { withTimezone: true }).notNull().defaultNow(),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("cust_tx_cust_date_idx").on(table.customerId, table.txDate)]
);

export const supplierPayments = pgTable("supplier_payments", {
  id: serial("id").primaryKey(),
  paymentNumber: text("payment_number").notNull().unique(),
  supplierId: integer("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  purchaseId: integer("purchase_id").references(() => purchases.id),
  paymentMethod: text("payment_method").notNull(), // cash | pos | card_to_card | bank
  cashAccountId: integer("cash_account_id")
    .notNull()
    .references(() => cashAccounts.id),
  amount: bigint("amount", { mode: "number" }).notNull(),
  notes: text("notes"),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 5. CENTRAL ACCOUNTING, CASH FLOW, EXPENSES & SHIFTS
// ============================================================================

export const cashTransactions = pgTable(
  "cash_transactions",
  {
    id: serial("id").primaryKey(),
    transactionNumber: text("transaction_number").notNull().unique(),
    cashAccountId: integer("cash_account_id")
      .notNull()
      .references(() => cashAccounts.id),
    direction: text("direction").notNull(), // in | out
    txType: text("tx_type").notNull(), // game_payment | pos_payment | debt_settlement | manual_income | expense | supplier_payment | transfer_in | transfer_out | refund | reversal
    amount: bigint("amount", { mode: "number" }).notNull(),
    balanceAfter: bigint("balance_after", { mode: "number" }).notNull(),
    referenceType: text("reference_type").notNull(),
    referenceId: integer("reference_id"),
    description: text("description").notNull(),
    txDate: timestamp("tx_date", { withTimezone: true }).notNull().defaultNow(),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("cash_tx_acct_date_idx").on(table.cashAccountId, table.txDate)]
);

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  expenseNumber: text("expense_number").notNull().unique(),
  title: text("title").notNull(),
  category: text("category").notNull(), // product_purchase | staff_salary | rent | utilities | internet | repairs | marketing | operational | other
  amount: bigint("amount", { mode: "number" }).notNull(),
  expenseDate: timestamp("expense_date", { withTimezone: true }).notNull().defaultNow(),
  paymentMethod: text("payment_method").notNull(), // cash | pos | card_to_card | bank
  cashAccountId: integer("cash_account_id")
    .notNull()
    .references(() => cashAccounts.id),
  payerName: text("payer_name").notNull(),
  receiptImageUrl: text("receipt_image_url"),
  description: text("description"),
  status: text("status").notNull().default("active"), // active | reversed
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deleteReason: text("delete_reason"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const manualIncomes = pgTable("manual_incomes", {
  id: serial("id").primaryKey(),
  incomeNumber: text("income_number").notNull().unique(),
  title: text("title").notNull(),
  category: text("category").notNull(), // other | tournament | vip_membership | sponsorship
  amount: bigint("amount", { mode: "number" }).notNull(),
  incomeDate: timestamp("income_date", { withTimezone: true }).notNull().defaultNow(),
  paymentMethod: text("payment_method").notNull(),
  cashAccountId: integer("cash_account_id")
    .notNull()
    .references(() => cashAccounts.id),
  description: text("description"),
  status: text("status").notNull().default("active"), // active | reversed
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deleteReason: text("delete_reason"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accountingAccounts = pgTable("accounting_accounts", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  nameFa: text("name_fa").notNull(),
  accountType: text("account_type").notNull(), // asset | liability | equity | revenue | cogs | expense
  normalBalance: text("normal_balance").notNull(), // debit | credit
  isSystem: boolean("is_system").notNull().default(true),
});

export const accountingJournals = pgTable("accounting_journals", {
  id: serial("id").primaryKey(),
  journalNumber: text("journal_number").notNull().unique(),
  journalDate: timestamp("journal_date", { withTimezone: true }).notNull().defaultNow(),
  description: text("description").notNull(),
  referenceType: text("reference_type").notNull(),
  referenceId: integer("reference_id"),
  isReversal: boolean("is_reversal").notNull().default(false),
  reversedJournalId: integer("reversed_journal_id"),
  status: text("status").notNull().default("posted"), // posted | reversed
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accountingJournalEntries = pgTable(
  "accounting_journal_entries",
  {
    id: serial("id").primaryKey(),
    journalId: integer("journal_id")
      .notNull()
      .references(() => accountingJournals.id, { onDelete: "cascade" }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accountingAccounts.id),
    debit: bigint("debit", { mode: "number" }).notNull().default(0),
    credit: bigint("credit", { mode: "number" }).notNull().default(0),
    memo: text("memo"),
  },
  (table) => [index("journal_entries_acct_idx").on(table.accountId)]
);

export const shifts = pgTable("shifts", {
  id: serial("id").primaryKey(),
  shiftNumber: text("shift_number").notNull().unique(),
  cashAccountId: integer("cash_account_id")
    .notNull()
    .references(() => cashAccounts.id),
  openedBy: integer("opened_by")
    .notNull()
    .references(() => users.id),
  openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
  closedBy: integer("closed_by").references(() => users.id),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  handedOverToUserId: integer("handed_over_to_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  handedOverToName: text("handed_over_to_name"),
  openingBalance: bigint("opening_balance", { mode: "number" }).notNull().default(0),
  cashInTotal: bigint("cash_in_total", { mode: "number" }).notNull().default(0),
  posInTotal: bigint("pos_in_total", { mode: "number" }).notNull().default(0),
  cardInTotal: bigint("card_in_total", { mode: "number" }).notNull().default(0),
  gameSalesTotal: bigint("game_sales_total", { mode: "number" }).notNull().default(0),
  storeSalesTotal: bigint("store_sales_total", { mode: "number" }).notNull().default(0),
  discountsTotal: bigint("discounts_total", { mode: "number" }).notNull().default(0),
  debtsCreatedTotal: bigint("debts_created_total", { mode: "number" }).notNull().default(0),
  debtSettlementsTotal: bigint("debt_settlements_total", { mode: "number" })
    .notNull()
    .default(0),
  refundsTotal: bigint("refunds_total", { mode: "number" }).notNull().default(0),
  paymentsOutTotal: bigint("payments_out_total", { mode: "number" }).notNull().default(0),
  expensesOutTotal: bigint("expenses_out_total", { mode: "number" }).notNull().default(0),
  transfersNet: bigint("transfers_net", { mode: "number" }).notNull().default(0),
  expectedClosingBalance: bigint("expected_closing_balance", { mode: "number" })
    .notNull()
    .default(0),
  actualClosingBalance: bigint("actual_closing_balance", { mode: "number" }),
  discrepancy: bigint("discrepancy", { mode: "number" }),
  discrepancyReason: text("discrepancy_reason"),
  summarySnapshot: jsonb("summary_snapshot"),
  status: text("status").notNull().default("open"), // open | closed
  notes: text("notes"),
});

// ============================================================================
// 6. SMS (SMSRAYGAN), NOTIFICATIONS, AUDIT LOGS & SYSTEM SETTINGS
// ============================================================================

export const smsTemplates = pgTable("sms_templates", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  category: text("category").notNull(), // discount | tournament | event | birthday | welcome | debt_reminder | custom
  body: text("body").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: integer("deleted_by").references(() => users.id, { onDelete: "set null" }),
  deleteReason: text("delete_reason"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const smsMessages = pgTable("sms_messages", {
  id: serial("id").primaryKey(),
  recipientPhone: text("recipient_phone").notNull(),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
  messageBody: text("message_body").notNull(),
  templateId: integer("template_id").references(() => smsTemplates.id, {
    onDelete: "set null",
  }),
  userGroupId: text("user_group_id"),
  providerGroupId: text("provider_group_id"),
  providerMessageId: text("provider_message_id"),
  smsParts: integer("sms_parts").notNull().default(1),
  estimatedCost: bigint("estimated_cost", { mode: "number" }).notNull().default(0),
  status: text("status").notNull().default("pending"), // pending | queued | sent | delivered | undelivered | filtered | failed
  statusTextFa: text("status_text_fa").notNull().default("در انتظار بررسی"),
  errorMessage: text("error_message"),
  dedupHash: text("dedup_hash"),
  sentBy: integer("sent_by")
    .notNull()
    .references(() => users.id),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  severity: text("severity").notNull().default("info"), // info | warning | critical
  entityType: text("entity_type"),
  entityId: integer("entity_id"),
  isRead: boolean("is_read").notNull().default(false),
  readBy: integer("read_by").references(() => users.id, { onDelete: "set null" }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    username: text("username"),
    action: text("action").notNull(),
    module: text("module").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    beforeData: jsonb("before_data"),
    afterData: jsonb("after_data"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    description: text("description").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_logs_created_idx").on(table.createdAt)]
);

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  category: text("category").notNull(),
  isSecret: boolean("is_secret").notNull().default(false),
  updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 8. GAMENET STATIONS + FRIDGE CAMERA EVENTS
// These tables are separate from dashboard aggregates.
// ============================================================================

export const gamenetAccounts = pgTable("gamenet_accounts", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name"),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
  creditBalance: bigint("credit_balance", { mode: "number" }).notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customerPortalSessions = pgTable("customer_portal_sessions", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gamenetStations = pgTable("gamenet_stations", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  nameFa: text("name_fa").notNull(),
  stationType: text("station_type").notNull().default("pc"),
  agentTokenHash: text("agent_token_hash").notNull(),
  lockState: text("lock_state").notNull().default("locked"),
  ratePerMinute: bigint("rate_per_minute", { mode: "number" }).notNull().default(1500),
  minPlayMinutes: integer("min_play_minutes").notNull().default(30),
  lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
  lastIp: text("last_ip"),
  lastHostname: text("last_hostname"),
  lastOs: text("last_os"),
  localIps: text("local_ips"),
  linkMode: text("link_mode"),
  launcherVersion: text("launcher_version"),
  currentSessionId: integer("current_session_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gamenetGameCategories = pgTable(
  "gamenet_game_categories",
  {
    id: serial("id").primaryKey(),
    stationType: text("station_type").notNull(),
    nameFa: text("name_fa").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("gamenet_game_categories_type_name_idx").on(table.stationType, table.nameFa)]
);

export const gamenetGames = pgTable(
  "gamenet_games",
  {
    id: serial("id").primaryKey(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => gamenetGameCategories.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("gamenet_games_category_slug_idx").on(table.categoryId, table.slug)]
);

export const gamenetSessions = pgTable(
  "gamenet_sessions",
  {
    id: serial("id").primaryKey(),
    stationId: integer("station_id")
      .notNull()
      .references(() => gamenetStations.id),
    accountId: integer("account_id")
      .notNull()
      .references(() => gamenetAccounts.id),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    plannedEndAt: timestamp("planned_end_at", { withTimezone: true }),
    ratePerMinute: bigint("rate_per_minute", { mode: "number" }).notNull(),
    chargedAmount: bigint("charged_amount", { mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("active"),
    endReason: text("end_reason"),
    openedByStaff: boolean("opened_by_staff").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("gamenet_sessions_station_idx").on(table.stationId),
    index("gamenet_sessions_account_idx").on(table.accountId),
  ]
);

export const gamenetCharges = pgTable("gamenet_charges", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id")
    .notNull()
    .references(() => gamenetSessions.id, { onDelete: "cascade" }),
  accountId: integer("account_id")
    .notNull()
    .references(() => gamenetAccounts.id),
  amount: bigint("amount", { mode: "number" }).notNull(),
  balanceAfter: bigint("balance_after", { mode: "number" }).notNull(),
  chargedAt: timestamp("charged_at", { withTimezone: true }).notNull().defaultNow(),
});

export const fridgeEvents = pgTable(
  "fridge_events",
  {
    id: serial("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    cameraCode: text("camera_code").notNull(),
    itemLabel: text("item_label").notNull(),
    direction: text("direction").notNull().default("out"),
    confidence: real("confidence"),
    snapshotNote: text("snapshot_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("fridge_events_time_idx").on(table.occurredAt)]
);

export const cctvCameras = pgTable("cctv_cameras", {
  id: serial("id").primaryKey(),
  nameFa: text("name_fa").notNull(),
  host: text("host").notNull(),
  port: integer("port").notNull().default(554),
  username: text("username").notNull().default("admin"),
  password: text("password").notNull().default(""),
  streamPath: text("stream_path").notNull().default("/stream"),
  protocol: text("protocol").notNull().default("rtsp"),
  authMode: text("auth_mode").notNull().default("userinfo"),
  mjpegUrl: text("mjpeg_url"),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
