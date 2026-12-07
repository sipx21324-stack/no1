import { db } from "@/db";
import { auditLogs } from "@/db/schema";

type TxOrDb = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export async function recordAuditLog(
  executor: TxOrDb,
  params: {
    userId: number | null;
    username: string | null;
    action: string;
    module: string;
    entityType?: string;
    entityId?: string | number;
    beforeData?: unknown;
    afterData?: unknown;
    ipAddress?: string;
    userAgent?: string;
    description: string;
  }
) {
  await executor.insert(auditLogs).values({
    userId: params.userId,
    username: params.username,
    action: params.action,
    module: params.module,
    entityType: params.entityType ?? null,
    entityId: params.entityId !== undefined ? String(params.entityId) : null,
    beforeData: params.beforeData ?? null,
    afterData: params.afterData ?? null,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
    description: params.description,
  });
}

export function makeDocNumber(prefix: string): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  const ts = Date.now().toString().slice(-6);
  return `${prefix}-${ts}${rand}`;
}
