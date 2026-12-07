#!/usr/bin/env node
/**
 * Local/test CLI for super-admin accounts.
 *
 *   npm run check-passwords
 *   npm run create-super-admin -- --username superadmin --phone 09121110001
 *   npm run create-super-admin -- --username superadmin --password 'secret' --phone 09121110001
 *
 * Passwords are stored with the same helper the app uses: bcryptjs, cost 12.
 * The script never prints password hashes.
 */
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import pg from "pg";

const BCRYPT_COST = 12;
const BCRYPT_RE = /^\$2[aby]\$(\d{2})\$[./A-Za-z0-9]{53}$/;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

dotenv.config({ path: path.join(root, ".env") });

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const value = process.argv[i + 1];
  if (!value || value.startsWith("--")) return true;
  return value;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function randomPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(16);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function classifyHash(hash) {
  if (typeof hash !== "string" || hash.length === 0) {
    return { ok: false, reason: "empty" };
  }
  const match = hash.match(BCRYPT_RE);
  if (!match) {
    return { ok: false, reason: "not-bcrypt" };
  }
  const cost = Number(match[1]);
  if (cost !== BCRYPT_COST) {
    return { ok: false, reason: `bcrypt-cost-${cost}` };
  }
  return { ok: true, reason: "bcrypt-12" };
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    if (hasFlag("check") || process.argv.length <= 2) {
      await checkPasswords(pool);
    }
    if (hasFlag("check") && !arg("username")) {
      return;
    }
    if (!arg("username") && hasFlag("check")) {
      return;
    }
    if (!arg("username")) {
      return;
    }
    await createSuperAdmin(pool);
  } finally {
    await pool.end();
  }
}

async function checkPasswords(pool) {
  const { rows } = await pool.query(`
    SELECT u.username, u.status, r.slug AS role, u.password_hash
    FROM users u
    JOIN roles r ON r.id = u.role_id
    ORDER BY u.id
  `);

  if (rows.length === 0) {
    console.log("no users yet");
    return;
  }

  let bad = 0;
  for (const row of rows) {
    const result = classifyHash(row.password_hash);
    if (!result.ok) bad += 1;
    console.log(
      `${result.ok ? "OK" : "BAD"}\t${row.username}\t${row.role}\t${row.status}\t${result.reason}`
    );
  }
  console.log(`checked ${rows.length} password hash(es), ${bad} invalid`);
  if (bad > 0) process.exitCode = 1;
}

async function createSuperAdmin(pool) {
  const username = String(arg("username")).trim().toLowerCase();
  const phone = String(arg("phone") ?? "09121110001").replace(/[^\d]/g, "");
  const fullName = String(arg("full-name") ?? "سوپر ادمین تست");
  const password = arg("password") === true || !arg("password") ? randomPassword() : String(arg("password"));
  const mustChange = hasFlag("must-change");

  if (!/^[a-z0-9_.-]{3,}$/.test(username)) {
    throw new Error("username must be at least 3 chars: a-z 0-9 _ . -");
  }
  if (password.length < 8) {
    throw new Error("password must be at least 8 characters");
  }
  if (!/^09\d{9}$/.test(phone)) {
    throw new Error("phone must look like 09123456789");
  }

  const role = await pool.query(`SELECT id FROM roles WHERE slug = 'super_admin' LIMIT 1`);
  if (role.rowCount === 0) {
    throw new Error("super_admin role is missing; open the app once so bootstrap can seed roles");
  }

  const existing = await pool.query(`SELECT id FROM users WHERE username = $1 LIMIT 1`, [username]);
  if (existing.rowCount > 0) {
    throw new Error(`user ${username} already exists`);
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const storedOk = classifyHash(passwordHash).ok;
  const verifies = await bcrypt.compare(password, passwordHash);
  const wrongRejected = !(await bcrypt.compare(password + "x", passwordHash));
  if (!storedOk || !verifies || !wrongRejected) {
    throw new Error("bcrypt self-check failed; user was not created");
  }

  const inserted = await pool.query(
    `
    INSERT INTO users (
      username, password_hash, phone, full_name, role_id, status,
      must_change_password, failed_login_attempts
    )
    VALUES ($1, $2, $3, $4, $5, 'active', $6, 0)
    RETURNING id, username, status
    `,
    [username, passwordHash, phone, fullName, role.rows[0].id, mustChange]
  );

  const saved = await pool.query(`SELECT password_hash FROM users WHERE id = $1`, [inserted.rows[0].id]);
  const roundTrip = await bcrypt.compare(password, saved.rows[0].password_hash);
  if (!roundTrip) {
    throw new Error("stored hash does not verify; check the users row");
  }

  console.log("created super admin");
  console.log(`id: ${inserted.rows[0].id}`);
  console.log(`username: ${inserted.rows[0].username}`);
  console.log(`password: ${password}`);
  console.log(`phone: ${phone}`);
  console.log(`status: ${inserted.rows[0].status}`);
  console.log(`must_change_password: ${mustChange}`);
  console.log("hash: bcrypt cost 12, verified with bcrypt.compare");
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
