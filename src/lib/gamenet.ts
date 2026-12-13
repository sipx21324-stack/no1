import crypto from "crypto";
import bcrypt from "bcryptjs";
import { pool } from "@/db";

const BCRYPT_COST = 12;
const OFFLINE_SECONDS = 180;
const CHARGE_EVERY_SECONDS = 60;

export function generateAgentToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function hashAgentToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function tokensMatch(token: string, tokenHash: string): boolean {
  const actual = hashAgentToken(token);
  if (actual.length !== tokenHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(tokenHash));
}

type StationRow = {
  id: number;
  code: string;
  name_fa: string;
  agent_token_hash: string;
  lock_state: string;
  rate_per_minute: string;
  current_session_id: number | null;
  last_heartbeat_at: Date | null;
};

type AccountRow = {
  id: number;
  username: string;
  password_hash: string;
  display_name: string | null;
  credit_balance: string;
  status: string;
};

function num(value: string | number | null | undefined): number {
  return Number(value ?? 0);
}

async function loadStation(code: string, token: string): Promise<StationRow | null> {
  const { rows } = await pool.query<StationRow>(
    `SELECT id, code, name_fa, agent_token_hash, lock_state, rate_per_minute,
            current_session_id, last_heartbeat_at
     FROM gamenet_stations WHERE code = $1 LIMIT 1`,
    [code]
  );
  const station = rows[0];
  if (!station || !tokensMatch(token, station.agent_token_hash)) return null;
  return station;
}

async function endSession(
  client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  sessionId: number,
  stationId: number,
  reason: string
) {
  await client.query(
    `UPDATE gamenet_sessions
     SET status = 'ended', ended_at = now(), end_reason = $2
     WHERE id = $1 AND status IN ('active', 'paused')`,
    [sessionId, reason]
  );
  await client.query(
    `UPDATE gamenet_stations
     SET lock_state = 'locked', current_session_id = NULL
     WHERE id = $1`,
    [stationId]
  );
}

async function chargeMinute(
  client: {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
  },
  sessionId: number,
  accountId: number,
  rate: number
): Promise<{ ok: true; balance: number } | { ok: false }> {
  const account = await client.query(
    `SELECT credit_balance FROM gamenet_accounts WHERE id = $1 FOR UPDATE`,
    [accountId]
  );
  const balance = num(account.rows[0]?.credit_balance as string);
  if (balance < rate) return { ok: false };
  const next = balance - rate;
  await client.query(
    `UPDATE gamenet_accounts SET credit_balance = $2, updated_at = now() WHERE id = $1`,
    [accountId, next]
  );
  await client.query(
    `UPDATE gamenet_sessions
     SET charged_amount = charged_amount + $2
     WHERE id = $1`,
    [sessionId, rate]
  );
  await client.query(
    `INSERT INTO gamenet_charges (session_id, account_id, amount, balance_after)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, accountId, rate, next]
  );
  return { ok: true, balance: next };
}

export type StationPerf = {
  engine?: string;
  networkMs?: number | null;
  networkOk?: boolean;
  networkLabel?: string;
  gpuName?: string;
  gpuUtil?: number | null;
  gpuTempC?: number | null;
  vramUsedMb?: number | null;
  vramTotalMb?: number | null;
  gpuLabel?: string;
  summary?: string;
};

export async function agentHeartbeat(input: {
  code: string;
  token: string;
  ip: string;
  network?: {
    hostname?: string;
    os?: string;
    localIps?: string[];
    linkMode?: string;
    launcherVersion?: string;
  };
  perf?: StationPerf;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const known = await loadStation(input.code, input.token);
  if (!known) return { status: 401, body: { error: "ایستگاه یا رمز عامل نامعتبر است" } };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const stationRes = await client.query(
      `SELECT id, current_session_id, last_heartbeat_at, rate_per_minute, lock_state
       FROM gamenet_stations WHERE id = $1 FOR UPDATE`,
      [known.id]
    );
    const station = stationRes.rows[0];
    let sessionId = station.current_session_id as number | null;
    let lockState = String(station.lock_state || "locked");
    const lastBeat = station.last_heartbeat_at ? new Date(station.last_heartbeat_at) : null;
    const offline =
      sessionId &&
      lastBeat &&
      Date.now() - lastBeat.getTime() > OFFLINE_SECONDS * 1000;

    if (sessionId && offline) {
      await endSession(client, sessionId, known.id, "agent_offline");
      sessionId = null;
      lockState = "locked";
    }

    let balance: number | null = null;
    let displayName: string | null = null;
    let sessionStatus: string | null = null;
    if (sessionId) {
      const sessionRes = await client.query(
        `SELECT id, account_id, rate_per_minute, status, planned_end_at
         FROM gamenet_sessions WHERE id = $1 FOR UPDATE`,
        [sessionId]
      );
      const session = sessionRes.rows[0];
      sessionStatus = session?.status ?? null;
      if (!session || (session.status !== "active" && session.status !== "paused")) {
        await client.query(
          `UPDATE gamenet_stations SET lock_state = 'locked', current_session_id = NULL WHERE id = $1`,
          [known.id]
        );
        sessionId = null;
        lockState = "locked";
      } else {
        const plannedEnd = session.planned_end_at ? new Date(session.planned_end_at) : null;
        if (plannedEnd && plannedEnd.getTime() <= Date.now()) {
          await endSession(client, sessionId, known.id, "timer_finished");
          sessionId = null;
          lockState = "locked";
        } else if (session.status === "paused" || lockState === "paused") {
          lockState = "paused";
          const account = await client.query(
            `SELECT credit_balance, display_name, username FROM gamenet_accounts WHERE id = $1`,
            [session.account_id]
          );
          balance = num(account.rows[0]?.credit_balance);
          displayName = account.rows[0]?.display_name || account.rows[0]?.username;
        } else {
        const lastCharge = await client.query(
          `SELECT charged_at FROM gamenet_charges
           WHERE session_id = $1 ORDER BY charged_at DESC LIMIT 1`,
          [sessionId]
        );
        const chargedAt = lastCharge.rows[0]
          ? new Date(lastCharge.rows[0].charged_at)
          : new Date(0);
        if (Date.now() - chargedAt.getTime() >= CHARGE_EVERY_SECONDS * 1000) {
          const billed = await chargeMinute(
            client,
            sessionId,
            session.account_id,
            num(session.rate_per_minute)
          );
          if (!billed.ok) {
            await endSession(client, sessionId, known.id, "insufficient_credit");
            sessionId = null;
            lockState = "locked";
          } else {
            balance = billed.balance;
          }
        }
        if (sessionId) {
          lockState = "open";
          const account = await client.query(
            `SELECT credit_balance, display_name, username FROM gamenet_accounts WHERE id = $1`,
            [session.account_id]
          );
          balance = num(account.rows[0]?.credit_balance);
          displayName = account.rows[0]?.display_name || account.rows[0]?.username;
        }
      }
      }
    } else {
      lockState = "locked";
    }

    const network = input.network;
    const localIps = (network?.localIps ?? []).map((ip) => ip.trim()).filter(Boolean).slice(0, 8);
    const perf = input.perf;
    const perfJson = perf ? JSON.stringify(perf) : null;
    await client.query(
      `UPDATE gamenet_stations
       SET last_heartbeat_at = now(), last_ip = $2, lock_state = $3,
           last_hostname = COALESCE($4, last_hostname),
           last_os = COALESCE($5, last_os),
           local_ips = COALESCE($6, local_ips),
           link_mode = COALESCE($7, link_mode),
           launcher_version = COALESCE($8, launcher_version),
           last_perf_json = COALESCE($9, last_perf_json),
           last_network_ms = COALESCE($10, last_network_ms),
           last_gpu_util = COALESCE($11, last_gpu_util),
           last_gpu_temp_c = COALESCE($12, last_gpu_temp_c),
           last_perf_engine = COALESCE($13, last_perf_engine)
       WHERE id = $1`,
      [
        known.id,
        input.ip,
        lockState,
        network?.hostname?.trim() || null,
        network?.os?.trim() || null,
        localIps.length ? localIps.join(", ") : null,
        network?.linkMode?.trim() || null,
        network?.launcherVersion?.trim() || null,
        perfJson,
        Number.isFinite(Number(perf?.networkMs)) ? Math.round(Number(perf?.networkMs)) : null,
        Number.isFinite(Number(perf?.gpuUtil)) ? Math.round(Number(perf?.gpuUtil)) : null,
        Number.isFinite(Number(perf?.gpuTempC)) ? Math.round(Number(perf?.gpuTempC)) : null,
        perf?.engine?.trim() || null,
      ]
    );
    await client.query("COMMIT");
    return {
      status: 200,
      body: {
        ok: true,
        lock: lockState !== "open",
        paused: lockState === "paused",
        floorState: lockState,
        sessionId,
        sessionStatus,
        balance,
        displayName,
        station: known.code,
        serverTime: new Date().toISOString(),
        seenIp: input.ip,
        linkMode: network?.linkMode?.trim() || null,
      },
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function agentLogin(input: {
  code: string;
  token: string;
  username: string;
  password: string;
  ip: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const known = await loadStation(input.code, input.token);
  if (!known) return { status: 401, body: { error: "ایستگاه یا رمز عامل نامعتبر است" } };
  const username = input.username.trim().toLowerCase();
  if (!username || !input.password) {
    return { status: 400, body: { error: "نام کاربری و رمز عبور الزامی است" } };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const stationRes = await client.query(
      `SELECT id, current_session_id, rate_per_minute FROM gamenet_stations WHERE id = $1 FOR UPDATE`,
      [known.id]
    );
    const station = stationRes.rows[0];
    if (station.current_session_id) {
      await client.query("ROLLBACK");
      return { status: 409, body: { error: "این سیستم همین حالا در حال بازی است" } };
    }

    const accountRes = await client.query<AccountRow>(
      `SELECT id, username, password_hash, display_name, credit_balance, status
       FROM gamenet_accounts WHERE username = $1 FOR UPDATE`,
      [username]
    );
    const account = accountRes.rows[0];
    if (!account || !(await bcrypt.compare(input.password, account.password_hash))) {
      await client.query("ROLLBACK");
      return { status: 401, body: { error: "نام کاربری یا رمز عبور حساب بازی اشتباه است" } };
    }
    if (account.status !== "active") {
      await client.query("ROLLBACK");
      return { status: 403, body: { error: "حساب بازی غیرفعال است" } };
    }
    const busy = await client.query(
      `SELECT id FROM gamenet_sessions WHERE account_id = $1 AND status = 'active' LIMIT 1`,
      [account.id]
    );
    if (busy.rowCount) {
      await client.query("ROLLBACK");
      return { status: 409, body: { error: "این حساب روی سیستم دیگری باز است" } };
    }

    const rate = num(station.rate_per_minute);
    const billedStart = num(account.credit_balance);
    if (billedStart < rate) {
      await client.query("ROLLBACK");
      return {
        status: 402,
        body: { error: "شارژ حساب برای شروع بازی کافی نیست", balance: billedStart, ratePerMinute: rate },
      };
    }

    const session = await client.query(
      `INSERT INTO gamenet_sessions (station_id, account_id, rate_per_minute, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [known.id, account.id, rate]
    );
    const sessionId = session.rows[0].id as number;
    const charged = await chargeMinute(client, sessionId, account.id, rate);
    if (!charged.ok) {
      await client.query("ROLLBACK");
      return { status: 402, body: { error: "شارژ حساب برای شروع بازی کافی نیست" } };
    }
    await client.query(
      `UPDATE gamenet_stations
       SET lock_state = 'open', current_session_id = $2, last_heartbeat_at = now(), last_ip = $3
       WHERE id = $1`,
      [known.id, sessionId, input.ip]
    );
    await client.query("COMMIT");
    return {
      status: 200,
      body: {
        ok: true,
        lock: false,
        sessionId,
        balance: charged.balance,
        ratePerMinute: rate,
        displayName: account.display_name || account.username,
      },
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function agentLogout(input: {
  code: string;
  token: string;
  ip: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const known = await loadStation(input.code, input.token);
  if (!known) return { status: 401, body: { error: "ایستگاه یا رمز عامل نامعتبر است" } };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const stationRes = await client.query(
      `SELECT current_session_id FROM gamenet_stations WHERE id = $1 FOR UPDATE`,
      [known.id]
    );
    const sessionId = stationRes.rows[0]?.current_session_id as number | null;
    if (sessionId) await endSession(client, sessionId, known.id, "logout");
    await client.query(
      `UPDATE gamenet_stations SET last_heartbeat_at = now(), last_ip = $2, lock_state = 'locked' WHERE id = $1`,
      [known.id, input.ip]
    );
    await client.query("COMMIT");
    return { status: 200, body: { ok: true, lock: true } };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export type StationType = "pc" | "ps5" | "vr";

export function assertStationType(value: string): StationType {
  const type = value.trim().toLowerCase();
  if (type !== "pc" && type !== "ps5" && type !== "vr") {
    throw new Error("نوع ایستگاه باید pc یا ps5 یا vr باشد");
  }
  return type;
}

function ratePerMinuteFromHour(ratePerHour: number) {
  if (!Number.isFinite(ratePerHour) || ratePerHour <= 0) {
    throw new Error("قیمت هر ساعت باید عدد مثبت باشد");
  }
  const perMinute = Math.round(ratePerHour / 60);
  if (perMinute < 1) throw new Error("قیمت هر ساعت خیلی کم است");
  return perMinute;
}

export async function createStation(input: {
  code: string;
  nameFa: string;
  ratePerMinute?: number;
  ratePerHour?: number;
  minPlayMinutes?: number;
  stationType: StationType;
}): Promise<{ id: number; code: string; stationType: StationType; agentToken: string }> {
  const code = input.code.trim().toLowerCase();
  const stationType = assertStationType(input.stationType);
  if (!/^[a-z0-9_-]{2,32}$/.test(code)) {
    throw new Error("کد ایستگاه فقط حروف انگلیسی، عدد، خط تیره و زیرخط است");
  }
  if (!input.nameFa.trim()) throw new Error("نام ایستگاه الزامی است");
  const ratePerMinute =
    input.ratePerHour != null
      ? ratePerMinuteFromHour(Number(input.ratePerHour))
      : Number(input.ratePerMinute);
  if (!Number.isInteger(ratePerMinute) || ratePerMinute <= 0) {
    throw new Error("نرخ هر دقیقه باید عدد مثبت باشد");
  }
  const minPlayMinutes = Number(input.minPlayMinutes ?? 30);
  if (!Number.isInteger(minPlayMinutes) || minPlayMinutes < 1 || minPlayMinutes > 24 * 60) {
    throw new Error("حداقل زمان بازی باید بین ۱ تا ۱۴۴۰ دقیقه باشد");
  }
  const agentToken = generateAgentToken();
  const { rows } = await pool.query(
    `INSERT INTO gamenet_stations (code, name_fa, station_type, agent_token_hash, rate_per_minute, min_play_minutes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, code, station_type`,
    [code, input.nameFa.trim(), stationType, hashAgentToken(agentToken), ratePerMinute, minPlayMinutes]
  );
  return {
    id: rows[0].id,
    code: rows[0].code,
    stationType: rows[0].station_type,
    agentToken,
  };
}

export async function updateStationPricing(
  code: string,
  input: { ratePerHour: number; minPlayMinutes: number; nameFa?: string }
) {
  const clean = code.trim().toLowerCase();
  const ratePerMinute = ratePerMinuteFromHour(Number(input.ratePerHour));
  const minPlayMinutes = Number(input.minPlayMinutes);
  if (!Number.isInteger(minPlayMinutes) || minPlayMinutes < 1 || minPlayMinutes > 24 * 60) {
    throw new Error("حداقل زمان بازی باید بین ۱ تا ۱۴۴۰ دقیقه باشد");
  }
  const nameFa = input.nameFa?.trim();
  const { rows } = await pool.query(
    `UPDATE gamenet_stations
     SET rate_per_minute = $2,
         min_play_minutes = $3,
         name_fa = COALESCE($4, name_fa)
     WHERE code = $1
     RETURNING id, code, name_fa, rate_per_minute, min_play_minutes`,
    [clean, ratePerMinute, minPlayMinutes, nameFa || null]
  );
  if (!rows.length) throw new Error("ایستگاه پیدا نشد");
  return {
    id: rows[0].id,
    code: rows[0].code,
    nameFa: rows[0].name_fa,
    ratePerMinute: num(rows[0].rate_per_minute),
    ratePerHour: num(rows[0].rate_per_minute) * 60,
    minPlayMinutes: Number(rows[0].min_play_minutes),
  };
}

export async function reissueStationToken(code: string): Promise<{ code: string; agentToken: string; nameFa: string }> {
  const clean = code.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,32}$/.test(clean)) throw new Error("کد ایستگاه نامعتبر است");
  const agentToken = generateAgentToken();
  const { rows } = await pool.query(
    `UPDATE gamenet_stations
     SET agent_token_hash = $2
     WHERE code = $1
     RETURNING code, name_fa`,
    [clean, hashAgentToken(agentToken)]
  );
  if (!rows.length) throw new Error("ایستگاه پیدا نشد");
  return { code: rows[0].code, nameFa: rows[0].name_fa, agentToken };
}

export async function staffCloseStation(code: string) {
  const clean = code.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const station = await client.query(
      `SELECT id, current_session_id FROM gamenet_stations WHERE code = $1 FOR UPDATE`,
      [clean]
    );
    if (!station.rowCount) throw new Error("ایستگاه پیدا نشد");
    const row = station.rows[0];
    if (row.current_session_id) {
      await endSession(client, row.current_session_id, row.id, "staff_close");
    } else {
      await client.query(
        `UPDATE gamenet_stations SET lock_state = 'locked', current_session_id = NULL WHERE id = $1`,
        [row.id]
      );
    }
    await client.query("COMMIT");
    return { code: clean, lockState: "locked" };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function ensurePlayCredit(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>; rowCount: number | null }> },
  accountId: number,
  needed: number
) {
  const account = await client.query(
    `SELECT credit_balance FROM gamenet_accounts WHERE id = $1 FOR UPDATE`,
    [accountId]
  );
  const balance = num(account.rows[0]?.credit_balance as string);
  if (balance >= needed) return balance;
  const next = needed;
  await client.query(
    `UPDATE gamenet_accounts SET credit_balance = $2, updated_at = now() WHERE id = $1`,
    [accountId, next]
  );
  return next;
}

export async function quickCreateClubCustomer(input: {
  firstName: string;
  lastName: string;
  phone: string;
  password?: string;
  openingCredit?: number;
  createdBy?: number;
}) {
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const phone = String(input.phone).replace(/[^\d]/g, "");
  if (!firstName || !lastName) throw new Error("نام و نام خانوادگی الزامی است");
  if (!/^09\d{9}$/.test(phone)) throw new Error("شماره موبایل معتبر نیست");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const exists = await client.query(
      `SELECT id, first_name, last_name FROM customers WHERE phone = $1 AND deleted_at IS NULL LIMIT 1`,
      [phone]
    );
    if (exists.rowCount) {
      throw new Error(
        `این شماره قبلاً برای «${exists.rows[0].first_name} ${exists.rows[0].last_name}» ثبت شده است`
      );
    }
    const maxRow = await client.query(`SELECT COALESCE(MAX(id), 0) AS max_id FROM customers`);
    const customerCode = `N1-${1001 + Number(maxRow.rows[0].max_id)}`;
    const customer = await client.query(
      `INSERT INTO customers (customer_code, first_name, last_name, phone, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, customer_code, first_name, last_name, phone`,
      [customerCode, firstName, lastName, phone, input.createdBy ?? null]
    );
    await client.query(
      `INSERT INTO customer_balances (customer_id) VALUES ($1)`,
      [customer.rows[0].id]
    );

    const username = `c${phone}`;
    const password = input.password && input.password.length >= 6 ? input.password : phone.slice(-6);
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const openingCredit = Number.isInteger(input.openingCredit) ? Number(input.openingCredit) : 0;
    const account = await client.query(
      `INSERT INTO gamenet_accounts (username, password_hash, display_name, customer_id, credit_balance, status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       RETURNING id, username, display_name, credit_balance, customer_id`,
      [
        username,
        passwordHash,
        `${firstName} ${lastName}`,
        customer.rows[0].id,
        Math.max(0, openingCredit),
      ]
    );
    await client.query("COMMIT");
    return {
      customer: {
        id: customer.rows[0].id,
        customerCode: customer.rows[0].customer_code,
        firstName: customer.rows[0].first_name,
        lastName: customer.rows[0].last_name,
        phone: customer.rows[0].phone,
      },
      account: {
        id: account.rows[0].id,
        username: account.rows[0].username,
        displayName: account.rows[0].display_name,
        creditBalance: num(account.rows[0].credit_balance),
        customerId: account.rows[0].customer_id,
        password,
      },
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listClubCustomersForPlay(q = "") {
  const query = q.trim();
  const { rows } = await pool.query(
    `SELECT c.id, c.customer_code, c.first_name, c.last_name, c.phone,
            a.id AS account_id, a.username, a.credit_balance
     FROM customers c
     LEFT JOIN gamenet_accounts a ON a.customer_id = c.id
     WHERE c.deleted_at IS NULL
       AND (
         $1 = '' OR
         c.phone ILIKE '%' || $1 || '%' OR
         c.first_name ILIKE '%' || $1 || '%' OR
         c.last_name ILIKE '%' || $1 || '%' OR
         c.customer_code ILIKE '%' || $1 || '%'
       )
     ORDER BY c.id DESC
     LIMIT 40`,
    [query]
  );
  return rows.map((row) => ({
    id: row.id,
    customerCode: row.customer_code,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    fullName: `${row.first_name} ${row.last_name}`,
    accountId: row.account_id,
    username: row.username,
    creditBalance: row.credit_balance == null ? 0 : num(row.credit_balance),
  }));
}

export async function listSessionReport(limit = 80) {
  const { rows } = await pool.query(
    `SELECT gs.id, gs.status, gs.started_at, gs.ended_at, gs.planned_end_at,
            gs.rate_per_minute, gs.charged_amount, gs.end_reason, gs.opened_by_staff,
            s.code AS station_code, s.name_fa AS station_name, s.station_type,
            a.username, a.display_name, a.customer_id,
            c.customer_code, c.first_name, c.last_name, c.phone,
            CASE
              WHEN a.username LIKE 'guest_%' THEN 'guest'
              WHEN a.customer_id IS NOT NULL THEN 'customer'
              ELSE 'user'
            END AS player_kind
     FROM gamenet_sessions gs
     JOIN gamenet_stations s ON s.id = gs.station_id
     JOIN gamenet_accounts a ON a.id = gs.account_id
     LEFT JOIN customers c ON c.id = a.customer_id
     ORDER BY gs.started_at DESC
     LIMIT $1`,
    [Math.min(200, Math.max(1, limit))]
  );

  const sessions = rows.map((row) => {
    const start = new Date(row.started_at).getTime();
    const end = row.ended_at ? new Date(row.ended_at).getTime() : Date.now();
    const planned = row.planned_end_at ? new Date(row.planned_end_at).getTime() : null;
    const elapsedMinutes = Math.max(1, Math.round((end - start) / 60000));
    const plannedMinutes = planned ? Math.max(1, Math.round((planned - start) / 60000)) : null;
    return {
      id: row.id,
      status: row.status,
      stationCode: row.station_code,
      stationName: row.station_name,
      stationType: row.station_type,
      playerKind: row.player_kind as "guest" | "customer" | "user",
      playerLabel:
        row.player_kind === "customer"
          ? `${row.first_name || ""} ${row.last_name || ""}`.trim() || row.display_name
          : row.display_name || row.username,
      username: row.username,
      customerCode: row.customer_code,
      phone: row.phone,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      plannedEndAt: row.planned_end_at,
      plannedMinutes,
      elapsedMinutes,
      ratePerMinute: num(row.rate_per_minute),
      chargedAmount: num(row.charged_amount),
      endReason: row.end_reason,
      openedByStaff: Boolean(row.opened_by_staff),
    };
  });

  const today = sessions.filter((s) => {
    const d = new Date(s.startedAt);
    const now = new Date();
    return d.toDateString() === now.toDateString();
  });
  const summary = {
    todaySessions: today.length,
    todayMinutes: today.reduce((sum, s) => sum + s.elapsedMinutes, 0),
    todayAmount: today.reduce((sum, s) => sum + s.chargedAmount, 0),
    activeSessions: sessions.filter((s) => s.status === "active" || s.status === "paused").length,
  };

  return { summary, sessions };
}

export async function staffOpenStation(input: {
  code: string;
  mode: "guest" | "user" | "customer";
  minutes: number;
  username?: string;
  password?: string;
  guestName?: string;
  customerId?: number;
}) {
  const clean = input.code.trim().toLowerCase();
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) {
    throw new Error("زمان باید بین ۱ تا ۱۴۴۰ دقیقه باشد");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const stationRes = await client.query(
      `SELECT id, rate_per_minute, min_play_minutes, current_session_id
       FROM gamenet_stations WHERE code = $1 FOR UPDATE`,
      [clean]
    );
    if (!stationRes.rowCount) throw new Error("ایستگاه پیدا نشد");
    const station = stationRes.rows[0];
    if (station.current_session_id) {
      throw new Error("این سیستم الان باز است. اول ببندید");
    }
    const minPlay = Number(station.min_play_minutes ?? 1);
    if (minutes < minPlay) {
      throw new Error(`حداقل زمان بازی برای این سیستم ${minPlay} دقیقه است`);
    }

    const rate = num(station.rate_per_minute);
    const needed = rate * minutes;
    let accountId: number;
    let username: string;
    let displayName: string;
    let playerKind: "guest" | "user" | "customer" = input.mode;

    if (input.mode === "guest") {
      const stamp = Date.now().toString(36);
      username = `guest_${clean.replace(/[^a-z0-9]/g, "")}_${stamp}`.slice(0, 32);
      displayName = (input.guestName || "مهمان").trim() || "مهمان";
      const passwordHash = await bcrypt.hash(crypto.randomBytes(12).toString("hex"), BCRYPT_COST);
      const created = await client.query(
        `INSERT INTO gamenet_accounts (username, password_hash, display_name, credit_balance, status)
         VALUES ($1, $2, $3, $4, 'active') RETURNING id, username, display_name`,
        [username, passwordHash, displayName, needed]
      );
      accountId = created.rows[0].id;
      username = created.rows[0].username;
      displayName = created.rows[0].display_name;
    } else if (input.mode === "customer") {
      const customerId = Number(input.customerId);
      if (!customerId) throw new Error("مشتری باشگاه انتخاب نشده است");
      const customer = await client.query(
        `SELECT id, first_name, last_name, phone, customer_code
         FROM customers WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [customerId]
      );
      if (!customer.rowCount) throw new Error("مشتری باشگاه پیدا نشد");
      const cust = customer.rows[0];
      let account = await client.query(
        `SELECT id, username, display_name, credit_balance, status
         FROM gamenet_accounts WHERE customer_id = $1 FOR UPDATE`,
        [customerId]
      );
      if (!account.rowCount) {
        const uname = `c${cust.phone}`.slice(0, 32);
        const passwordHash = await bcrypt.hash(String(cust.phone).slice(-6), BCRYPT_COST);
        account = await client.query(
          `INSERT INTO gamenet_accounts (username, password_hash, display_name, customer_id, credit_balance, status)
           VALUES ($1, $2, $3, $4, $5, 'active')
           RETURNING id, username, display_name, credit_balance, status`,
          [uname, passwordHash, `${cust.first_name} ${cust.last_name}`, customerId, needed]
        );
      } else if (account.rows[0].status !== "active") {
        throw new Error("حساب بازی این مشتری غیرفعال است");
      } else {
        await ensurePlayCredit(client, account.rows[0].id as number, needed);
      }
      const busy = await client.query(
        `SELECT id FROM gamenet_sessions WHERE account_id = $1 AND status IN ('active', 'paused') LIMIT 1`,
        [account.rows[0].id]
      );
      if (busy.rowCount) throw new Error("این مشتری روی سیستم دیگری باز است");
      accountId = account.rows[0].id as number;
      username = String(account.rows[0].username);
      displayName = String(account.rows[0].display_name || `${cust.first_name} ${cust.last_name}`);
      playerKind = "customer";
    } else {
      username = String(input.username || "")
        .trim()
        .toLowerCase();
      if (!username) throw new Error("نام کاربری لازم است");
      const accountRes = await client.query(
        `SELECT id, username, display_name, password_hash, credit_balance, status
         FROM gamenet_accounts WHERE username = $1 FOR UPDATE`,
        [username]
      );
      if (!accountRes.rowCount) throw new Error("کاربر بازی پیدا نشد");
      const account = accountRes.rows[0];
      if (account.status !== "active") throw new Error("حساب بازی غیرفعال است");
      if (input.password) {
        const ok = await bcrypt.compare(String(input.password), account.password_hash);
        if (!ok) throw new Error("رمز عبور کاربر اشتباه است");
      }
      const busy = await client.query(
        `SELECT id FROM gamenet_sessions WHERE account_id = $1 AND status IN ('active', 'paused') LIMIT 1`,
        [account.id]
      );
      if (busy.rowCount) throw new Error("این کاربر روی سیستم دیگری باز است");
      if (num(account.credit_balance) < needed) {
        throw new Error(
          `شارژ کافی نیست. برای ${minutes} دقیقه حدود ${needed.toLocaleString("fa-IR")} تومان لازم است`
        );
      }
      accountId = account.id;
      username = account.username;
      displayName = account.display_name || account.username;
      playerKind = "user";
    }

    const plannedEnd = new Date(Date.now() + minutes * 60 * 1000);
    const session = await client.query(
      `INSERT INTO gamenet_sessions
         (station_id, account_id, rate_per_minute, status, planned_end_at, opened_by_staff)
       VALUES ($1, $2, $3, 'active', $4, true)
       RETURNING id`,
      [station.id, accountId, rate, plannedEnd]
    );
    const billed = await chargeMinute(client, session.rows[0].id, accountId, rate);
    if (!billed.ok) {
      throw new Error("شارژ برای شروع کافی نیست");
    }
    await client.query(
      `UPDATE gamenet_stations
       SET lock_state = 'open', current_session_id = $2, last_heartbeat_at = now()
       WHERE id = $1`,
      [station.id, session.rows[0].id]
    );
    await client.query("COMMIT");
    return {
      code: clean,
      sessionId: session.rows[0].id,
      username,
      displayName,
      playerKind,
      minutes,
      plannedEndAt: plannedEnd.toISOString(),
      balance: billed.balance,
      lockState: "open",
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function setStationPause(code: string, paused: boolean) {
  const clean = code.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const station = await client.query(
      `SELECT id, current_session_id, lock_state FROM gamenet_stations WHERE code = $1 FOR UPDATE`,
      [clean]
    );
    if (!station.rowCount) throw new Error("ایستگاه پیدا نشد");
    const row = station.rows[0];
    if (!row.current_session_id) {
      throw new Error("این سیستم سشن بازی فعال ندارد");
    }
    if (paused) {
      await client.query(
        `UPDATE gamenet_sessions SET status = 'paused' WHERE id = $1 AND status IN ('active', 'paused')`,
        [row.current_session_id]
      );
      await client.query(`UPDATE gamenet_stations SET lock_state = 'paused' WHERE id = $1`, [row.id]);
    } else {
      await client.query(
        `UPDATE gamenet_sessions SET status = 'active' WHERE id = $1 AND status IN ('active', 'paused')`,
        [row.current_session_id]
      );
      await client.query(`UPDATE gamenet_stations SET lock_state = 'open' WHERE id = $1`, [row.id]);
    }
    await client.query("COMMIT");
    return { code: clean, paused };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function floorLive() {
  // Auto-close timed sessions even if the launcher is offline.
  await pool.query(
    `WITH due AS (
       SELECT gs.id AS session_id, s.id AS station_id
       FROM gamenet_sessions gs
       JOIN gamenet_stations s ON s.current_session_id = gs.id
       WHERE gs.status IN ('active', 'paused')
         AND gs.planned_end_at IS NOT NULL
         AND gs.planned_end_at <= now()
     )
     UPDATE gamenet_sessions gs
     SET status = 'ended', ended_at = now(), end_reason = 'timer_finished'
     FROM due WHERE gs.id = due.session_id`
  );
  await pool.query(
    `UPDATE gamenet_stations s
     SET lock_state = 'locked', current_session_id = NULL
     WHERE current_session_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM gamenet_sessions gs
         WHERE gs.id = s.current_session_id AND gs.status IN ('active', 'paused')
       )`
  );

  const { rows } = await pool.query(
    `SELECT s.id, s.code, s.name_fa, s.station_type, s.lock_state, s.rate_per_minute,
            s.min_play_minutes,
            s.last_heartbeat_at, s.last_ip, s.last_hostname, s.local_ips, s.link_mode,
            s.last_perf_json, s.last_network_ms, s.last_gpu_util, s.last_gpu_temp_c, s.last_perf_engine,
            s.current_session_id, gs.status AS session_status, gs.started_at, gs.charged_amount,
            gs.planned_end_at, gs.opened_by_staff,
            a.username AS account_username, a.display_name, a.credit_balance
     FROM gamenet_stations s
     LEFT JOIN gamenet_sessions gs
       ON gs.id = s.current_session_id AND gs.status IN ('active', 'paused')
     LEFT JOIN gamenet_accounts a ON a.id = gs.account_id
     ORDER BY s.station_type, s.code`
  );

  const now = Date.now();
  const stations = rows.map((row) => {
    const lastBeat = row.last_heartbeat_at ? new Date(row.last_heartbeat_at).getTime() : 0;
    const stale = Boolean(lastBeat) && now - lastBeat > OFFLINE_SECONDS * 1000;
    let floorState = "locked";
    if (row.current_session_id && (row.session_status === "paused" || row.lock_state === "paused")) {
      // Staff-opened sessions stay visible as paused even without heartbeat.
      floorState = "paused";
    } else if (row.current_session_id && row.session_status === "active") {
      floorState = "open";
    } else if (stale) {
      floorState = "offline";
    } else {
      floorState = "locked";
    }

    const plannedEndAt = row.planned_end_at ? new Date(row.planned_end_at).toISOString() : null;
    const remainingMinutes =
      plannedEndAt && row.current_session_id
        ? Math.max(0, Math.ceil((new Date(plannedEndAt).getTime() + 500 - now) / 60000))
        : null;

    return {
      id: row.id,
      code: row.code,
      nameFa: row.name_fa,
      stationType: row.station_type,
      floorState,
      lockState: row.lock_state,
      ratePerMinute: num(row.rate_per_minute),
      ratePerHour: num(row.rate_per_minute) * 60,
      minPlayMinutes: Number(row.min_play_minutes ?? 30),
      lastHeartbeatAt: row.last_heartbeat_at,
      lastIp: row.last_ip,
      lastHostname: row.last_hostname,
      localIps: row.local_ips,
      linkMode: row.link_mode,
      perfEngine: row.last_perf_engine,
      networkMs: row.last_network_ms == null ? null : Number(row.last_network_ms),
      gpuUtil: row.last_gpu_util == null ? null : Number(row.last_gpu_util),
      gpuTempC: row.last_gpu_temp_c == null ? null : Number(row.last_gpu_temp_c),
      perfSummary: (() => {
        try {
          if (!row.last_perf_json) return null;
          const parsed = JSON.parse(String(row.last_perf_json));
          return parsed?.summary || parsed?.networkLabel || null;
        } catch {
          return null;
        }
      })(),
      sessionId: row.current_session_id,
      sessionStatus: row.session_status,
      startedAt: row.started_at,
      plannedEndAt,
      remainingMinutes,
      openedByStaff: Boolean(row.opened_by_staff),
      chargedAmount: num(row.charged_amount),
      accountUsername: row.account_username,
      displayName: row.display_name,
      creditBalance: row.credit_balance == null ? null : num(row.credit_balance),
    };
  });

  const counts = {
    open: stations.filter((s) => s.floorState === "open").length,
    locked: stations.filter((s) => s.floorState === "locked").length,
    paused: stations.filter((s) => s.floorState === "paused").length,
    offline: stations.filter((s) => s.floorState === "offline").length,
    total: stations.length,
  };

  return { counts, stations, serverTime: new Date().toISOString() };
}

export async function listStations(stationType?: StationType) {
  const { rows } = await pool.query(
    `SELECT s.id, s.code, s.name_fa, s.station_type, s.lock_state, s.rate_per_minute,
            s.min_play_minutes,
            s.last_heartbeat_at, s.last_ip, s.last_hostname, s.last_os, s.local_ips,
            s.link_mode, s.launcher_version, s.current_session_id,
            a.username AS account_username, a.display_name
     FROM gamenet_stations s
     LEFT JOIN gamenet_sessions gs
       ON gs.id = s.current_session_id AND gs.status IN ('active', 'paused')
     LEFT JOIN gamenet_accounts a ON a.id = gs.account_id
     WHERE ($1::text IS NULL OR s.station_type = $1)
     ORDER BY s.code`,
    [stationType ?? null]
  );
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    nameFa: row.name_fa,
    stationType: row.station_type,
    lockState: row.lock_state,
    ratePerMinute: num(row.rate_per_minute),
    ratePerHour: num(row.rate_per_minute) * 60,
    minPlayMinutes: Number(row.min_play_minutes ?? 30),
    lastHeartbeatAt: row.last_heartbeat_at,
    lastIp: row.last_ip,
    lastHostname: row.last_hostname,
    lastOs: row.last_os,
    localIps: row.local_ips,
    linkMode: row.link_mode,
    launcherVersion: row.launcher_version,
    currentSessionId: row.current_session_id,
    accountUsername: row.account_username,
    displayName: row.display_name,
  }));
}

type CatalogGame = { id: number; name: string; slug: string };
type CatalogCategory = { id: number; nameFa: string; games: CatalogGame[] };

function groupCatalog(rows: Array<Record<string, unknown>>, stationType: string) {
  const categories: CatalogCategory[] = [];
  const byId = new Map<number, CatalogCategory>();
  for (const row of rows) {
    if (!row.category_id) continue;
    const id = Number(row.category_id);
    let category = byId.get(id);
    if (!category) {
      category = { id, nameFa: String(row.category_name), games: [] };
      byId.set(id, category);
      categories.push(category);
    }
    if (row.game_id) {
      category.games.push({
        id: Number(row.game_id),
        name: String(row.game_name),
        slug: String(row.slug),
      });
    }
  }
  return { stationType, categories };
}

export async function previewLauncherLogin(input: {
  stationType: StationType;
  username: string;
  password: string;
}) {
  const stationType = assertStationType(input.stationType);
  const catalog = await listCatalog(stationType);
  const username = input.username.trim().toLowerCase();
  if (!username || !input.password) {
    return {
      status: 400,
      body: { error: "نام کاربری و رمز عبور الزامی است", catalog, lock: true },
    };
  }
  const { rows } = await pool.query(
    `SELECT username, password_hash, display_name, credit_balance, status
     FROM gamenet_accounts WHERE username = $1 LIMIT 1`,
    [username]
  );
  const account = rows[0];
  const passwordOk = account ? await bcrypt.compare(input.password, account.password_hash) : false;
  if (!account || !passwordOk) {
    return {
      status: 401,
      body: { error: "نام کاربری یا رمز عبور حساب بازی اشتباه است", catalog, lock: true },
    };
  }
  if (account.status !== "active") {
    return {
      status: 403,
      body: { error: "حساب بازی غیرفعال است", catalog, lock: true },
    };
  }
  return {
    status: 200,
    body: {
      ok: true,
      lock: false,
      simulated: true,
      balance: num(account.credit_balance),
      displayName: account.display_name || account.username,
      catalog,
    },
  };
}

export async function listCatalog(stationType: StationType) {
  const { rows } = await pool.query(
    `SELECT c.id AS category_id, c.name_fa AS category_name,
            g.id AS game_id, g.name AS game_name, g.slug
     FROM gamenet_game_categories c
     LEFT JOIN gamenet_games g ON g.category_id = c.id AND g.is_active = true
     WHERE c.station_type = $1
     ORDER BY c.sort_order, c.id, g.sort_order, g.id`,
    [stationType]
  );
  return groupCatalog(rows, stationType);
}

export async function catalogForStationCode(code: string) {
  const { rows } = await pool.query(
    `SELECT s.station_type, c.id AS category_id, c.name_fa AS category_name,
            g.id AS game_id, g.name AS game_name, g.slug
     FROM gamenet_stations s
     LEFT JOIN gamenet_game_categories c ON c.station_type = s.station_type
     LEFT JOIN gamenet_games g ON g.category_id = c.id AND g.is_active = true
     WHERE s.code = $1
     ORDER BY c.sort_order, c.id, g.sort_order, g.id`,
    [code]
  );
  const stationType = String(rows[0]?.station_type ?? "pc");
  return groupCatalog(rows, stationType);
}

export async function createGameCategory(input: { stationType: StationType; nameFa: string }) {
  const stationType = assertStationType(input.stationType);
  const nameFa = input.nameFa.trim();
  if (nameFa.length < 2) throw new Error("نام دسته‌بندی کوتاه است");
  const { rows } = await pool.query(
    `INSERT INTO gamenet_game_categories (station_type, name_fa)
     VALUES ($1, $2) RETURNING id, name_fa`,
    [stationType, nameFa]
  );
  return { id: rows[0].id, nameFa: rows[0].name_fa, stationType };
}

export async function createLauncherGame(input: {
  categoryId: number;
  name: string;
}) {
  const name = input.name.trim();
  if (name.length < 2) throw new Error("نام بازی کوتاه است");
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || `game-${Date.now()}`;
  const { rows } = await pool.query(
    `INSERT INTO gamenet_games (category_id, name, slug)
     VALUES ($1, $2, $3) RETURNING id, name, slug`,
    [input.categoryId, name, slug]
  );
  return { id: rows[0].id, name: rows[0].name, slug: rows[0].slug };
}

export async function createGamenetAccount(input: {
  username: string;
  password: string;
  displayName?: string;
  openingCredit: number;
}): Promise<{ id: number; username: string; creditBalance: number }> {
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    throw new Error("نام کاربری حساب بازی باید حداقل ۳ کاراکتر انگلیسی باشد");
  }
  if (input.password.length < 6) throw new Error("رمز حساب بازی باید حداقل ۶ کاراکتر باشد");
  if (!Number.isInteger(input.openingCredit) || input.openingCredit < 0) {
    throw new Error("شارژ اولیه نامعتبر است");
  }
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
  const verifies = await bcrypt.compare(input.password, passwordHash);
  if (!verifies || !passwordHash.startsWith("$2")) {
    throw new Error("هش رمز ساخته نشد");
  }
  const { rows } = await pool.query(
    `INSERT INTO gamenet_accounts (username, password_hash, display_name, credit_balance)
     VALUES ($1, $2, $3, $4) RETURNING id, username, credit_balance`,
    [username, passwordHash, input.displayName?.trim() || null, input.openingCredit]
  );
  return {
    id: rows[0].id,
    username: rows[0].username,
    creditBalance: num(rows[0].credit_balance),
  };
}

export async function listGamenetAccounts() {
  const { rows } = await pool.query(
    `SELECT id, username, display_name, credit_balance, status, created_at
     FROM gamenet_accounts ORDER BY id`
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    creditBalance: num(row.credit_balance),
    status: row.status,
    createdAt: row.created_at,
  }));
}

export async function chargeGamenetAccount(input: {
  accountId?: number;
  username?: string;
  amount: number;
}): Promise<{ id: number; username: string; creditBalance: number }> {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new Error("مبلغ شارژ باید عدد مثبت باشد");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = input.accountId
      ? await client.query(
          `SELECT id, username, credit_balance FROM gamenet_accounts WHERE id = $1 FOR UPDATE`,
          [input.accountId]
        )
      : await client.query(
          `SELECT id, username, credit_balance FROM gamenet_accounts WHERE username = $1 FOR UPDATE`,
          [input.username?.trim().toLowerCase() ?? ""]
        );
    if (!found.rowCount) {
      throw new Error("حساب بازی پیدا نشد");
    }
    const next = num(found.rows[0].credit_balance) + input.amount;
    await client.query(
      `UPDATE gamenet_accounts SET credit_balance = $2, updated_at = now() WHERE id = $1`,
      [found.rows[0].id, next]
    );
    await client.query("COMMIT");
    return { id: found.rows[0].id, username: found.rows[0].username, creditBalance: next };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
