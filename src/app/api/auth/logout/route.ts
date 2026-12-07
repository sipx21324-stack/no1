import { NextResponse } from "next/server";
import { db } from "@/db";
import { userSessions } from "@/db/schema";
import { inArray } from "drizzle-orm";
import {
  hashSessionToken,
  clearSessionCookie,
  getCandidateTokens,
} from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const tokens = await getCandidateTokens(req);
    if (tokens.length > 0) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(inArray(userSessions.tokenHash, tokens.map(hashSessionToken)));
    }
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res, req);
    return res;
  } catch {
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res, req);
    return res;
  }
}
