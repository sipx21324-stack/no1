import crypto from "crypto";
import { pool } from "@/db";

export async function fridgeIngestToken(): Promise<string | null> {
  const { rows } = await pool.query(
    `SELECT value FROM system_settings WHERE key = 'fridge_ingest_token' LIMIT 1`
  );
  return rows[0]?.value ?? null;
}

export function fridgeTokenMatches(provided: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function insertFridgeOut(input: {
  occurredAt: Date;
  cameraCode: string;
  itemLabel: string;
  confidence: number | null;
  snapshotNote: string | null;
}): Promise<{ id: number; occurredAt: Date; itemLabel: string }> {
  const cameraCode = input.cameraCode.trim();
  const itemLabel = input.itemLabel.trim();
  if (!cameraCode || cameraCode.length > 40) throw new Error("کد دوربین نامعتبر است");
  if (!itemLabel || itemLabel.length > 80) throw new Error("نام کالا نامعتبر است");
  if (input.confidence !== null && (input.confidence < 0 || input.confidence > 1)) {
    throw new Error("confidence باید بین ۰ و ۱ باشد");
  }
  const { rows } = await pool.query(
    `INSERT INTO fridge_events (occurred_at, camera_code, item_label, direction, confidence, snapshot_note)
     VALUES ($1, $2, $3, 'out', $4, $5)
     RETURNING id, occurred_at, item_label`,
    [input.occurredAt, cameraCode, itemLabel, input.confidence, input.snapshotNote]
  );
  return { id: rows[0].id, occurredAt: rows[0].occurred_at, itemLabel: rows[0].item_label };
}

export async function listFridgeOut(limit: number) {
  const { rows } = await pool.query(
    `SELECT id, occurred_at, camera_code, item_label, direction, confidence, snapshot_note
     FROM fridge_events
     WHERE direction = 'out'
     ORDER BY occurred_at DESC
     LIMIT $1`,
    [limit]
  );
  return rows.map((row) => ({
    id: row.id,
    occurredAt: row.occurred_at,
    cameraCode: row.camera_code,
    itemLabel: row.item_label,
    direction: row.direction,
    confidence: row.confidence === null ? null : Number(row.confidence),
    snapshotNote: row.snapshot_note,
  }));
}
