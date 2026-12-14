export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb, type QueryFailure } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { createHash } from "crypto";

const normKey = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const detId = (prefix: string, parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("\x1f")).digest("hex").slice(0, 16)}`;

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "kam", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { debtorId, creditorId, subject, month, approverName } = body;

    if (!debtorId || !creditorId || !subject || !month) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    // 1+2. The mentor lookups and the handover match all key off the body, so one
    // round trip answers all three. A failed mentor read must not read as "not found".
    const resolveFailures: QueryFailure[] = [];
    const [debtorRows, creditorRows, matchRows] = await db.multiQuery([
      { sql: "SELECT name FROM mentors WHERE id = ?", params: [debtorId] },
      { sql: "SELECT name FROM mentors WHERE id = ?", params: [creditorId] },
      {
        sql: `SELECT ah.slotId, ah.dateStr
      FROM approved_handovers ah
      JOIN slots s ON s.id = ah.slotId
      WHERE ah.originalMentorId = ? AND ah.coverStaffId = ? AND s.course = ? AND ah.dateStr LIKE ?
      LIMIT 1`,
        params: [debtorId, creditorId, subject, `${month}%`],
      },
    ], resolveFailures);
    if (resolveFailures.length > 0) {
      return NextResponse.json({ success: false, message: "Could not verify this resolution. Please try again." }, { status: 500 });
    }
    const debtor = debtorRows[0];
    const creditor = creditorRows[0];
    const match = matchRows[0];

    if (!debtor || !creditor) {
      return NextResponse.json({ success: false, message: "Debtor or Creditor mentor not found." }, { status: 404 });
    }

    let slotId = match?.slotId;
    let dateStr = match?.dateStr || `${month}-01`;

    if (!slotId) {
      // Both fallbacks key off the body and only their preference order makes them a
      // chain, so one round trip answers both. The slotId feeds the ledger INSERT.
      const slotFallbackFailures: QueryFailure[] = [];
      const [courseSlots, mentorSlots] = await db.multiQuery([
        { sql: "SELECT id FROM slots WHERE course = ? LIMIT 1", params: [subject] },
        { sql: "SELECT id FROM slots WHERE mentorId = ? OR mentorId = ? LIMIT 1", params: [debtorId, creditorId] },
      ], slotFallbackFailures);
      if (slotFallbackFailures.length > 0) {
        return NextResponse.json({ success: false, message: "Could not locate a slot for this resolution. Please try again." }, { status: 500 });
      }
      slotId = courseSlots[0]?.id || mentorSlots[0]?.id || "resolved_slot";
    }

    // Idempotent creation: a retried resolve must not credit the ledger twice.
    // The natural key is the compensated handover (insert column order below:
    // original=creditor, cover=debtor) + subject + month + matched slot/date.
    // A client-supplied requestId/resolutionId, when present, is honoured as the
    // idempotency key; otherwise both ids are deterministic from that key.
    const suppliedRef = String(body.requestId || body.resolutionId || body.id || "").trim();
    const naturalParts = [creditorId, debtorId, subject, month, slotId, dateStr];
    const requestId = suppliedRef || detId("res", naturalParts);
    const resolutionId = detId("h_res", [requestId, ...naturalParts]);
    const logId = detId("log", [resolutionId]);

    const preExisting = await db.get(
      `SELECT id, requestId FROM approved_handovers
       WHERE id = ? OR requestId = ?
          OR (originalMentorId = ? AND coverStaffId = ? AND course = ? AND ledger_month = ? AND slotId = ? AND dateStr = ?)
       LIMIT 1`,
      [resolutionId, requestId, creditorId, debtorId, subject, month, slotId, dateStr]
    ).catch(() => null);
    if (preExisting) {
      return NextResponse.json({
        success: true, message: "Balance successfully resolved", created: false,
        resolutionId: preExisting.id || resolutionId, requestId: preExisting.requestId || requestId,
      });
    }

    // The compensation row and its audit entry are one act: separated, a failure on
    // the second left a ledger that had been settled with no trail proving it.
    // ON CONFLICT (id) DO NOTHING makes concurrent identical resolves insert the
    // compensation exactly once; the loser (changes === 0) skips the audit row too.
    const created = await db.transaction(async (tx) => {
      const ins = await tx.run(
        `INSERT INTO approved_handovers (id, requestId, slotId, dateStr, originalMentorId, coverStaffId, coverStaffName, course, ledger_month)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [resolutionId, requestId, slotId, dateStr, creditorId, debtorId, debtor.name, subject, month]
      );
      if (ins?.changes === 0) return false;

      const logDesc = `CAM resolved past-month balance: ${debtor.name} compensated ${creditor.name} for subject "${subject}" in ${month}`;
      await tx.run(
        "INSERT INTO audit_logs (id, type, description, actorName, actorRole, timestamp) VALUES (?, 'handover_approval', ?, ?, 'CAM Resolution', ?)",
        [logId, logDesc, approverName || "System / CAM", new Date().toISOString()]
      );
      return true;
    });

    if (!created) {
      const existing = await db.get(
        "SELECT id, requestId FROM approved_handovers WHERE id = ? OR requestId = ? LIMIT 1",
        [resolutionId, requestId]
      ).catch(() => null);
      return NextResponse.json({
        success: true, message: "Balance successfully resolved", created: false,
        resolutionId: existing?.id || resolutionId, requestId: existing?.requestId || requestId,
      });
    }

    return NextResponse.json({ success: true, message: "Balance successfully resolved", created: true, resolutionId, requestId });
  } catch (error: any) {
    console.error("API POST Resolve Request error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
