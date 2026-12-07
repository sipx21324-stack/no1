import { spawn, type ChildProcess } from "child_process";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { cctvCameras } from "@/db/schema";

let schemaReady: Promise<void> | null = null;

export async function ensureCameraSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS cctv_cameras (
          id serial PRIMARY KEY,
          name_fa text NOT NULL,
          host text NOT NULL,
          port integer NOT NULL DEFAULT 554,
          username text NOT NULL DEFAULT 'admin',
          password text NOT NULL DEFAULT '',
          stream_path text NOT NULL DEFAULT '/stream',
          protocol text NOT NULL DEFAULT 'rtsp',
          is_active boolean NOT NULL DEFAULT true,
          sort_order integer NOT NULL DEFAULT 0,
          notes text,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await pool.query(`
        ALTER TABLE cctv_cameras
          ADD COLUMN IF NOT EXISTS auth_mode text NOT NULL DEFAULT 'userinfo',
          ADD COLUMN IF NOT EXISTS mjpeg_url text
      `);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

export type CameraRecord = typeof cctvCameras.$inferSelect & {
  authMode?: string;
  mjpegUrl?: string | null;
};

export type AuthMode = "userinfo" | "query" | "path";

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|::1|0\.0\.0\.0)/i;

export function isPrivateHost(host: string) {
  return PRIVATE_HOST_RE.test(String(host || "").trim());
}

export function normalizeStreamPath(path: string | null | undefined) {
  const raw = String(path ?? "").trim();
  if (!raw) return "/stream";
  if (/^rtsps?:\/\//i.test(raw)) return raw;
  return raw.startsWith("/") ? raw : `/${raw}`;
}

/** Parse a pasted RTSP URL into form fields. */
export function parseRtspUrl(input: string): {
  protocol: string;
  host: string;
  port: number;
  username: string;
  password: string;
  streamPath: string;
  authMode: AuthMode;
} | null {
  const raw = String(input || "").trim();
  if (!/^rtsps?:\/\//i.test(raw)) return null;
  try {
    const u = new URL(raw);
    const protocol = u.protocol.replace(":", "").toLowerCase() === "rtsps" ? "rtsps" : "rtsp";
    const host = u.hostname;
    const port = u.port ? Number(u.port) : 554;
    const username = decodeURIComponent(u.username || "");
    const password = decodeURIComponent(u.password || "");
    let streamPath = `${u.pathname || ""}${u.search || ""}` || "/";
    // Some vendors put credentials in the path: /user=x&password=y&channel=1&stream=0.sdp
    let authMode: AuthMode = username ? "userinfo" : "userinfo";
    if (/user=/i.test(streamPath) && /password=/i.test(streamPath)) {
      authMode = "query";
    }
    if (!streamPath.startsWith("/")) streamPath = `/${streamPath}`;
    return { protocol, host, port, username, password, streamPath, authMode };
  } catch {
    return null;
  }
}

function fillPathTemplate(path: string, username: string, password: string) {
  return path
    .replaceAll("{username}", encodeURIComponent(username))
    .replaceAll("{password}", encodeURIComponent(password))
    .replaceAll("USERNAME", encodeURIComponent(username))
    .replaceAll("PASSWORD", encodeURIComponent(password));
}

export function buildRtspUrl(camera: {
  host: string;
  port: number;
  username: string;
  password: string;
  streamPath: string;
  protocol?: string;
  authMode?: string | null;
}) {
  const proto = camera.protocol === "rtsps" ? "rtsps" : "rtsp";
  const pathRaw = String(camera.streamPath || "").trim();

  // Full RTSP URL stored in stream_path
  if (/^rtsps?:\/\//i.test(pathRaw)) {
    const parsed = parseRtspUrl(pathRaw);
    if (!parsed) return pathRaw;
    const user = camera.username || parsed.username;
    const pass = camera.password || parsed.password;
    if (parsed.authMode === "query" || (!user && /user=/i.test(parsed.streamPath))) {
      const path = fillPathTemplate(parsed.streamPath, user, pass);
      return `${parsed.protocol}://${parsed.host}:${parsed.port}${path}`;
    }
    const auth = user ? `${encodeURIComponent(user)}:${encodeURIComponent(pass)}@` : "";
    return `${parsed.protocol}://${auth}${parsed.host}:${parsed.port}${parsed.streamPath}`;
  }

  const path = fillPathTemplate(normalizeStreamPath(pathRaw), camera.username, camera.password);
  const mode = (camera.authMode || "userinfo") as AuthMode;

  if (mode === "query") {
    // rtsp://ip:port/user=xxx&password=xxx&channel=1&stream=0.sdp
    let qPath = path;
    if (!/user=/i.test(qPath)) {
      qPath = `/user=${encodeURIComponent(camera.username)}&password=${encodeURIComponent(
        camera.password
      )}&channel=1&stream=0.sdp`;
    }
    return `${proto}://${camera.host}:${camera.port}${qPath}`;
  }

  const user = encodeURIComponent(camera.username || "");
  const pass = encodeURIComponent(camera.password || "");
  const auth = camera.username ? `${user}:${pass}@` : "";
  return `${proto}://${auth}${camera.host}:${camera.port}${path}`;
}

function rowAuthMode(row: CameraRecord): AuthMode {
  const mode = String((row as { authMode?: string }).authMode || "userinfo");
  if (mode === "query" || mode === "path") return mode;
  return "userinfo";
}

function rowMjpegUrl(row: CameraRecord): string | null {
  const v = (row as { mjpegUrl?: string | null }).mjpegUrl;
  return v?.trim() || null;
}

function publicCamera(row: CameraRecord, includeSecret = false) {
  const authMode = rowAuthMode(row);
  const mjpegUrl = rowMjpegUrl(row);
  return {
    id: row.id,
    nameFa: row.nameFa,
    host: row.host,
    port: row.port,
    username: row.username,
    password: includeSecret ? row.password : "",
    hasPassword: Boolean(row.password),
    streamPath: row.streamPath,
    protocol: row.protocol,
    authMode,
    mjpegUrl: includeSecret ? mjpegUrl : mjpegUrl ? "(set)" : null,
    hasMjpegUrl: Boolean(mjpegUrl),
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    previewRtsp: includeSecret
      ? buildRtspUrl({ ...row, authMode }).replace(/:[^:@/]+@/, ":****@")
      : undefined,
    streamUrl: `/api/cameras/${row.id}/stream`,
    snapshotUrl: `/api/cameras/${row.id}/snapshot`,
    testUrl: `/api/cameras/${row.id}/test`,
    hostIsPrivate: isPrivateHost(row.host),
  };
}

async function loadCameraRow(id: number): Promise<CameraRecord | null> {
  await ensureCameraSchema();
  const result = await pool.query(
    `SELECT id, name_fa as "nameFa", host, port, username, password,
            stream_path as "streamPath", protocol,
            coalesce(auth_mode, 'userinfo') as "authMode",
            mjpeg_url as "mjpegUrl",
            is_active as "isActive", sort_order as "sortOrder", notes,
            created_at as "createdAt", updated_at as "updatedAt"
     FROM cctv_cameras WHERE id = $1 LIMIT 1`,
    [id]
  );
  return (result.rows[0] as CameraRecord) || null;
}

export async function listCameras(opts?: { activeOnly?: boolean; includeSecret?: boolean }) {
  await ensureCameraSchema();
  const result = await pool.query(
    `SELECT id, name_fa as "nameFa", host, port, username, password,
            stream_path as "streamPath", protocol,
            coalesce(auth_mode, 'userinfo') as "authMode",
            mjpeg_url as "mjpegUrl",
            is_active as "isActive", sort_order as "sortOrder", notes,
            created_at as "createdAt", updated_at as "updatedAt"
     FROM cctv_cameras
     ${opts?.activeOnly ? "WHERE is_active = true" : ""}
     ORDER BY sort_order ASC, id ASC`
  );
  return (result.rows as CameraRecord[]).map((row) =>
    publicCamera(row, Boolean(opts?.includeSecret))
  );
}

export async function getCameraById(id: number) {
  return loadCameraRow(id);
}

export async function createCamera(input: {
  nameFa: string;
  host: string;
  port?: number;
  username?: string;
  password?: string;
  streamPath?: string;
  protocol?: string;
  authMode?: string;
  mjpegUrl?: string | null;
  isActive?: boolean;
  sortOrder?: number;
  notes?: string | null;
}) {
  await ensureCameraSchema();
  const nameFa = input.nameFa.trim();
  const host = input.host.trim();
  if (!nameFa) throw new Error("نام دوربین الزامی است");
  if (!host) throw new Error("آی‌پی / هاست دوربین الزامی است");
  const port = Number(input.port ?? 554);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("پورت معتبر نیست");
  }
  const authMode: AuthMode =
    input.authMode === "query" || input.authMode === "path" ? input.authMode : "userinfo";

  const result = await pool.query(
    `INSERT INTO cctv_cameras
      (name_fa, host, port, username, password, stream_path, protocol, auth_mode, mjpeg_url, is_active, sort_order, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      nameFa,
      host,
      port,
      (input.username ?? "admin").trim() || "admin",
      String(input.password ?? ""),
      normalizeStreamPath(input.streamPath ?? "/stream"),
      input.protocol === "rtsps" ? "rtsps" : "rtsp",
      authMode,
      input.mjpegUrl?.trim() || null,
      input.isActive !== false,
      Number.isInteger(input.sortOrder) ? Number(input.sortOrder) : 0,
      input.notes?.trim() || null,
    ]
  );
  const row = await loadCameraRow(Number(result.rows[0].id));
  if (!row) throw new Error("ثبت دوربین انجام نشد");
  return publicCamera(row, true);
}

export async function updateCamera(
  id: number,
  input: {
    nameFa?: string;
    host?: string;
    port?: number;
    username?: string;
    password?: string;
    streamPath?: string;
    protocol?: string;
    authMode?: string;
    mjpegUrl?: string | null;
    isActive?: boolean;
    sortOrder?: number;
    notes?: string | null;
  }
) {
  await ensureCameraSchema();
  const existing = await getCameraById(id);
  if (!existing) throw new Error("دوربین پیدا نشد");

  const port = input.port != null ? Number(input.port) : existing.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("پورت معتبر نیست");
  }

  const authMode: AuthMode =
    input.authMode === "query" || input.authMode === "path"
      ? input.authMode
      : input.authMode === "userinfo"
        ? "userinfo"
        : rowAuthMode(existing);

  await pool.query(
    `UPDATE cctv_cameras SET
      name_fa = $1, host = $2, port = $3, username = $4, password = $5,
      stream_path = $6, protocol = $7, auth_mode = $8, mjpeg_url = $9,
      is_active = $10, sort_order = $11, notes = $12, updated_at = now()
     WHERE id = $13`,
    [
      input.nameFa?.trim() || existing.nameFa,
      input.host?.trim() || existing.host,
      port,
      input.username !== undefined ? input.username.trim() || "admin" : existing.username,
      input.password !== undefined && input.password !== ""
        ? String(input.password)
        : existing.password,
      input.streamPath !== undefined
        ? normalizeStreamPath(input.streamPath)
        : existing.streamPath,
      input.protocol === "rtsps"
        ? "rtsps"
        : input.protocol === "rtsp"
          ? "rtsp"
          : existing.protocol,
      authMode,
      input.mjpegUrl !== undefined ? input.mjpegUrl?.trim() || null : rowMjpegUrl(existing),
      input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive,
      input.sortOrder !== undefined && Number.isInteger(Number(input.sortOrder))
        ? Number(input.sortOrder)
        : existing.sortOrder,
      input.notes !== undefined ? input.notes?.trim() || null : existing.notes,
      id,
    ]
  );

  const row = await loadCameraRow(id);
  if (!row) throw new Error("ویرایش انجام نشد");
  return publicCamera(row, true);
}

export async function deleteCamera(id: number) {
  await ensureCameraSchema();
  const deleted = await db.delete(cctvCameras).where(eq(cctvCameras.id, id)).returning();
  if (!deleted.length) throw new Error("دوربین پیدا نشد");
  return { ok: true };
}

function ffmpegErrorHint(errText: string, camera: CameraRecord) {
  const t = errText.toLowerCase();
  if (
    t.includes("network is unreachable") ||
    t.includes("no route to host") ||
    t.includes("connection refused") ||
    t.includes("connection timed out") ||
    t.includes("input/output error") ||
    t.includes("server returned 404")
  ) {
    if (isPrivateHost(camera.host) && !rowMjpegUrl(camera)) {
      return (
        `سرور ابری به آی‌پی داخلی ${camera.host} دسترسی ندارد. ` +
        `یا پورت‌فوروارد/آی‌پی عمومی بگذارید، یا رله LAN را روی یک سیستم داخل باشگاه اجرا کنید و آدرس MJPEG آن را در تنظیمات دوربین وارد کنید.`
      );
    }
    return "اتصال شبکه به دوربین برقرار نشد (timeout / unreachable).";
  }
  if (t.includes("401") || t.includes("unauthorized") || t.includes("auth")) {
    return "یوزرنیم یا پسورد RTSP اشتباه است.";
  }
  if (t.includes("404") || t.includes("not found")) {
    return "مسیر استریم اشتباه است. یکی از مسیرهای /stream یا فرمت user=...&password=... را امتحان کنید.";
  }
  return errText || "دریافت تصویر از دوربین ناموفق بود";
}

async function captureFromMjpegUrl(url: string): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} از رله MJPEG`);
    const ctype = res.headers.get("content-type") || "";
    const buf = Buffer.from(await res.arrayBuffer());
    if (ctype.includes("image/")) return buf;
    // multipart: take first JPEG
    const marker = Buffer.from("\xff\xd8");
    const end = Buffer.from("\xff\xd9");
    const start = buf.indexOf(marker);
    const stop = start >= 0 ? buf.indexOf(end, start) : -1;
    if (start >= 0 && stop > start) return buf.subarray(start, stop + 2);
    if (buf.length > 100) return buf;
    throw new Error("رله MJPEG فریم معتبری نداد");
  } finally {
    clearTimeout(timer);
  }
}

export async function captureSnapshot(camera: CameraRecord): Promise<Buffer> {
  const mjpeg = rowMjpegUrl(camera);
  if (mjpeg) return captureFromMjpegUrl(mjpeg);

  const rtsp = buildRtspUrl({ ...camera, authMode: rowAuthMode(camera) });
  return new Promise((resolve, reject) => {
    const args = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-rtsp_transport",
      "tcp",
      "-timeout",
      "5000000",
      "-i",
      rtsp,
      "-frames:v",
      "1",
      "-f",
      "image2",
      "-vcodec",
      "mjpeg",
      "pipe:1",
    ];
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error(ffmpegErrorHint("connection timed out", camera)));
    }, 12000);

    proc.stdout.on("data", (c) => chunks.push(c));
    proc.stderr.on("data", (c) => errChunks.push(c));
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && chunks.length) {
        resolve(Buffer.concat(chunks));
        return;
      }
      const errText = Buffer.concat(errChunks).toString("utf8").trim();
      reject(new Error(ffmpegErrorHint(errText, camera)));
    });
  });
}

export function spawnMjpegStream(camera: CameraRecord): ChildProcess {
  const rtsp = buildRtspUrl({ ...camera, authMode: rowAuthMode(camera) });
  return spawn(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-rtsp_transport",
      "tcp",
      "-timeout",
      "5000000",
      "-i",
      rtsp,
      "-an",
      "-f",
      "mpjpeg",
      "-q:v",
      "7",
      "-r",
      "8",
      "pipe:1",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
}

/** Wait until ffmpeg produces the first MJPEG chunk, or fail with a clear error. */
export function openRtspMjpegStream(
  camera: CameraRecord,
  opts?: { firstFrameTimeoutMs?: number }
): Promise<{ proc: ChildProcess; firstChunk: Buffer }> {
  const timeoutMs = opts?.firstFrameTimeoutMs ?? 10000;
  return new Promise((resolve, reject) => {
    const proc = spawnMjpegStream(camera);
    const errChunks: Buffer[] = [];
    let settled = false;

    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      reject(new Error(ffmpegErrorHint(msg, camera)));
    };

    const timer = setTimeout(() => fail("connection timed out"), timeoutMs);

    proc.stderr?.on("data", (c: Buffer) => errChunks.push(c));
    proc.on("error", (err) => fail(err.message));
    proc.on("close", (code) => {
      if (settled) return;
      const errText = Buffer.concat(errChunks).toString("utf8").trim();
      fail(errText || `ffmpeg exit ${code}`);
    });
    proc.stdout?.once("data", (chunk: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ proc, firstChunk: chunk });
    });
  });
}

export async function probeCamera(camera: CameraRecord) {
  const mjpeg = rowMjpegUrl(camera);
  const rtsp = buildRtspUrl({ ...camera, authMode: rowAuthMode(camera) });
  const masked = rtsp.replace(/:[^:@/]+@/, ":****@").replace(/password=[^&]+/gi, "password=****");

  if (mjpeg) {
    try {
      const jpeg = await captureFromMjpegUrl(mjpeg);
      return {
        ok: true,
        mode: "mjpeg" as const,
        bytes: jpeg.length,
        preview: masked,
        message: "اتصال به رله MJPEG موفق بود",
      };
    } catch (error) {
      return {
        ok: false,
        mode: "mjpeg" as const,
        preview: masked,
        message: error instanceof Error ? error.message : "رله MJPEG در دسترس نیست",
      };
    }
  }

  if (isPrivateHost(camera.host)) {
    // Fast TCP hint before ffmpeg
    const reachable = await tcpProbe(camera.host, camera.port, 2500);
    if (!reachable) {
      return {
        ok: false,
        mode: "rtsp" as const,
        preview: masked,
        hostIsPrivate: true,
        message:
          `سرور (${process.env.PUBLIC_HOST || "VPS"}) به ${camera.host}:${camera.port} دسترسی شبکه ندارد. ` +
          `آی‌پی‌های 192.168.x.x فقط داخل شبکه باشگاه دیده می‌شوند. ` +
          `راه‌حل: پورت‌فوروارد روی مودم، یا اجرای scripts/cctv-lan-relay.mjs روی یک PC داخل باشگاه و گذاشتن آدرس MJPEG در تنظیمات.`,
      };
    }
  }

  try {
    const jpeg = await captureSnapshot(camera);
    return {
      ok: true,
      mode: "rtsp" as const,
      bytes: jpeg.length,
      preview: masked,
      message: "اتصال RTSP و دریافت فریم موفق بود",
    };
  } catch (error) {
    return {
      ok: false,
      mode: "rtsp" as const,
      preview: masked,
      hostIsPrivate: isPrivateHost(camera.host),
      message: error instanceof Error ? error.message : "تست ناموفق",
    };
  }
}

function tcpProbe(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const net = require("net") as typeof import("net");
    const socket = new net.Socket();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, host);
  });
}

export async function countActiveCameras() {
  await ensureCameraSchema();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(cctvCameras)
    .where(and(eq(cctvCameras.isActive, true)));
  return Number(row?.n ?? 0);
}
