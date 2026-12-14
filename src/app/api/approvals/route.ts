export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { canActOnCollege, StaleStateError } from "@/lib/requestScope";
import { requireAuth } from "@/lib/authGuard";
import { createHash } from "crypto";

const normKey = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const detId = (prefix: string, parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("\x1f")).digest("hex").slice(0, 16)}`;
import { dispatchSystemNotification } from "@/lib/notifications";

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "kam", "admin", "L and D", "mentor", "student", "sme", "hr", "fee_manager", "program_ops"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role");
    const userId = searchParams.get("userId");
    const collegeId = searchParams.get("collegeId");
    const moduleType = searchParams.get("moduleType");
    const status = searchParams.get("status");

    let query = "SELECT * FROM approvals WHERE 1=1";
    const params: any[] = [];

    if (moduleType) {
      query += " AND module_type = ?";
      params.push(moduleType);
    }
    if (status) {
      query += " AND status = ?";
      params.push(status);
    }
    if (collegeId) {
      query += " AND college_id = ?";
      params.push(collegeId);
    }
    if (userId) {
      query += " AND (requested_by = ? OR target_user_id = ?)";
      params.push(userId, userId);
    }

    query += " ORDER BY created_at DESC LIMIT 200";

    const rows = await db.all(query, ...params);
    return NextResponse.json({ success: true, approvals: rows });
  } catch (error: any) {
    console.error("GET /api/approvals error:", error);
    return NextResponse.json({ success: false, error: error?.message || "Failed to fetch approvals" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse || !auth) return errorResponse!;
    const user = auth.user;
    const db = await getDb();
    const body = await request.json();
    const { module_type, action_type, title, description, details, target_user_id, target_user_name, college_id } = body;

    if (!module_type || !action_type || !title) {
      return NextResponse.json({ success: false, error: "Missing required fields" }, { status: 400 });
    }

    if (college_id) {
      const allowed = await canActOnCollege(db, user, college_id);
      if (!allowed) {
        return NextResponse.json({ success: false, error: "Unauthorized college scope" }, { status: 403 });
      }
    }

    const detailsJson = details ? (typeof details === "string" ? details : JSON.stringify(details)) : null;

    // Idempotent creation, scoped to pending: an identical retry while a request
    // is still pending returns that request instead of queueing a duplicate.
    // Natural key: requester+module+action+target+college+title (per spec;
    // description/details are not part of the key). The generation term is the
    // count of already-decided identical requests, so (a) concurrent retries
    // with no decided predecessor share one deterministic id, and (b) a genuine
    // resubmission after approval/rejection gets a fresh deterministic id
    // instead of colliding forever with the decided row.
    const naturalParts = [user.id, module_type, action_type, target_user_id || "", college_id || "", title];
    const naturalWhere =
      "requested_by = ? AND module_type = ? AND action_type = ? AND COALESCE(target_user_id, '') = COALESCE(?, '') AND COALESCE(college_id, '') = COALESCE(?, '') AND LOWER(TRIM(title)) = LOWER(TRIM(?))";
    const naturalParams = [user.id, module_type, action_type, target_user_id || null, college_id || null, title];

    const suppliedId = String(body.id || "").trim();
    if (suppliedId) {
      const bySupplied = await db.get("SELECT id, status FROM approvals WHERE id = ?", [suppliedId]).catch(() => null);
      if (bySupplied) {
        return NextResponse.json({ success: true, id: bySupplied.id || suppliedId, message: "Approval request submitted successfully", created: false });
      }
    }

    const pendingExisting = await db.get(
      `SELECT id, status FROM approvals WHERE status = 'pending' AND ${naturalWhere} ORDER BY created_at DESC LIMIT 1`,
      naturalParams
    ).catch(() => null);
    if (pendingExisting) {
      return NextResponse.json({ success: true, id: pendingExisting.id, message: "Approval request submitted successfully", created: false });
    }

    const decidedRow: any = await db.get(
      `SELECT COUNT(*) AS n FROM approvals WHERE COALESCE(status, 'pending') <> 'pending' AND ${naturalWhere}`,
      naturalParams
    ).catch(() => null);
    let generation = Number(decidedRow?.n ?? decidedRow?.count ?? 0);
    if (!Number.isFinite(generation) || generation < 0) generation = 0;

    let id = suppliedId || detId("appr", [...naturalParts, generation]);
    let inserted = false;
    let existingRow: any = null;
    for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
      const ins = await db.run(
        `INSERT INTO approvals (id, module_type, action_type, title, description, details, requested_by, requested_by_name, target_user_id, target_user_name, college_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING`,
        [
          id,
          module_type,
          action_type,
          title,
          description || null,
          detailsJson,
          user.id,
          user.name,
          target_user_id || null,
          target_user_name || null,
          college_id || null
        ]
      );
      if (ins?.changes !== 0) {
        inserted = true;
        break;
      }
      existingRow = await db.get("SELECT id, status FROM approvals WHERE id = ?", [id]).catch(() => null);
      if (!existingRow || normKey(existingRow.status) === "pending") break;
      // The deterministic id belongs to an already-decided predecessor (or a
      // concurrent identical request that was decided in the meantime): move
      // to the next generation and try to create the new pending request.
      if (suppliedId) break;
      generation += 1;
      id = detId("appr", [...naturalParts, generation]);
    }

    if (!inserted) {
      const settled = existingRow
        || await db.get("SELECT id, status FROM approvals WHERE id = ?", [id]).catch(() => null)
        || pendingExisting;
      return NextResponse.json({
        success: true,
        id: settled?.id || id,
        message: "Approval request submitted successfully",
        created: false,
      });
    }

    await dispatchSystemNotification(db, {
      roles: college_id ? ["cm"] : ["admin"],
      collegeId: college_id || undefined,
      title: `New Approval Request: ${title}`,
      message: `${user.name} requested approval for ${module_type}: ${action_type}.`,
      link: `/admin/approvals?id=${encodeURIComponent(id)}`,
      type: "info",
      domain: "approvals",
      action: "submitted",
      dedupeKey: `approval:${id}:submitted`,
      payload: { approvalId: id, collegeId: college_id || null }
    }).catch(() => {});

    return NextResponse.json({ success: true, id, message: "Approval request submitted successfully", created: true });
  } catch (error: any) {
    if (error instanceof StaleStateError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    }
    console.error("POST /api/approvals error:", error);
    return NextResponse.json({ success: false, error: error?.message || "Failed to submit approval" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm", "kam"] });
    if (errorResponse || !auth) return errorResponse!;
    const user = auth.user;
    const db = await getDb();
    const body = await request.json();
    const id = body.id || body.approval_id;
    const status = body.status;
    const decision_notes = body.decision_notes || body.remarks || body.rejection_reason;

    if (!id || !status || !["approved", "rejected"].includes(status)) {
      return NextResponse.json({ success: false, error: "Valid id and status ('approved' | 'rejected') are required" }, { status: 400 });
    }

    const existing = await db.get("SELECT * FROM approvals WHERE id = ?", [id]);
    if (!existing) {
      return NextResponse.json({ success: false, error: "Approval request not found" }, { status: 404 });
    }

    if (existing.college_id) {
      const allowed = await canActOnCollege(db, user, existing.college_id);
      if (!allowed) {
        return NextResponse.json({ success: false, error: "Unauthorized college scope" }, { status: 403 });
      }
    }

    await db.run(
      `UPDATE approvals
       SET status = ?, decision_notes = ?, approved_by = ?, approved_by_name = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, decision_notes || null, user.id, user.name, id]
    );

    await dispatchSystemNotification(db, {
      userIds: [existing.requested_by].filter(Boolean),
      title: `Approval Request ${status === "approved" ? "Approved" : "Rejected"}`,
      message: `Your request “${existing.title}” was ${status} by ${user.name}.${decision_notes ? ` Note: ${decision_notes}` : ""}`,
      link: `/admin/approvals?id=${encodeURIComponent(id)}`,
      type: status === "approved" ? "success" : "warning",
      domain: "approvals",
      action: status,
      dedupeKey: `approval:${id}:${status}`,
      payload: { approvalId: id, status, collegeId: existing.college_id || null }
    }).catch(() => {});

    return NextResponse.json({ success: true, message: `Approval ${status} successfully` });
  } catch (error: any) {
    console.error("PATCH /api/approvals error:", error);
    return NextResponse.json({ success: false, error: error?.message || "Failed to update approval" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  return PATCH(request);
}
