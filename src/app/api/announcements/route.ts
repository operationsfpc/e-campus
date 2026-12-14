export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth, Role } from "@/lib/authGuard";
import { createHash } from "crypto";

const normKey = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const detId = (prefix: string, parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("\x1f")).digest("hex").slice(0, 16)}`;
import { dispatchSystemNotification } from "@/lib/notifications";
import { notifyRealtimeEvent } from "@/lib/realtimeServer";

const ANNOUNCE_READ_ROLES: Role[] = [
  "admin", "cm", "kam", "sme", "mentor", "student", "fee_manager", "L and D", "hr"
];

export async function GET(request: Request) {
  const { auth, errorResponse } = await requireAuth(request, {
    allowedRoles: ANNOUNCE_READ_ROLES,
    checkCsrf: false
  });
  if (errorResponse) return errorResponse;

  try {
    const db = await getDb();
    const user = auth!.user;
    const role = String(user.role || "").toLowerCase().replace(/[_-]+/g, " ").trim();

    let query = "SELECT * FROM announcements WHERE 1=1";
    const params: any[] = [];

    if (role === "kam") {
      const kam = await db.get(
        "SELECT id FROM kam_users WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1",
        [user.reference_id, String(user.email || "")]
      );
      if (!kam) return NextResponse.json({ success: true, announcements: [] });
      query += " AND (college_id IS NULL OR college_id IN (SELECT id FROM colleges WHERE kam_id = ?))";
      params.push(kam.id);
    } else if (role !== "admin") {
      if (user.college_id) {
        query += " AND (college_id = ? OR college_id IS NULL)";
        params.push(user.college_id);
      } else {
        query += " AND college_id IS NULL";
      }
    }

    const normalizedRole = ["cam", "campus manager"].includes(role)
      ? "cm"
      : ["fee manager", "fee_manager"].includes(role)
        ? "fee_manager"
        : ["l&d", "lnd", "ld"].includes(role)
          ? "l and d"
          : role;
    query += " AND (LOWER(TRIM(target_role)) = ? OR LOWER(TRIM(target_role)) = 'all' OR target_role IS NULL)";
    params.push(normalizedRole);

    const announcementId = new URL(request.url).searchParams.get("id");
    if (announcementId) {
      query += " AND id = ?";
      params.push(announcementId);
    }

    query += " ORDER BY created_at DESC";

    const announcements = await db.all(query, params);
    return NextResponse.json({ success: true, announcements });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
  if (errorResponse) return errorResponse;

  try {
    const db = await getDb();
    const body = await request.json();
    const { title, description, target_role, college_id } = body;

    if (!title) {
      return NextResponse.json({ success: false, message: "Title is required" }, { status: 400 });
    }

    // Idempotent creation: college+created_by+title+description+target+day.
    // The notification dedupeKey (keyed on this id) cannot protect the row
    // itself, so the row id is deterministic and conflicts become no-ops;
    // a deduped retry also skips re-dispatching notifications.
    const createdBy = auth?.user?.name || "Admin";
    const nowStr = new Date().toISOString();
    const dayStr = nowStr.slice(0, 10);
    const suppliedId = String(body.id || body.announcementId || "").trim();
    const newId = suppliedId || detId("ann", [college_id || "", createdBy, title, description || "", target_role || "All", dayStr]);

    const preExisting = suppliedId
      ? await db.get("SELECT id FROM announcements WHERE id = ?", [newId]).catch(() => null)
      : await db.get(
          `SELECT id FROM announcements
           WHERE COALESCE(college_id, '') = COALESCE(?, '') AND created_by = ?
             AND LOWER(TRIM(title)) = LOWER(TRIM(?)) AND LOWER(TRIM(COALESCE(description, ''))) = LOWER(TRIM(?))
             AND LOWER(TRIM(COALESCE(target_role, ''))) = LOWER(TRIM(?))
             AND created_at >= ? AND created_at < ?
           ORDER BY created_at ASC LIMIT 1`,
          [college_id || null, createdBy, title, description || "", target_role || "All", `${dayStr}T00:00:00`, `${dayStr}T23:59:59.999Z`]
        ).catch(() => null);
    if (preExisting) {
      return NextResponse.json({
        success: true, message: "Announcement created successfully.", created: false,
        id: preExisting.id || newId, announcementId: preExisting.id || newId,
      });
    }

    const ins = await db.run(
      `INSERT INTO announcements (id, title, description, created_by, target_role, college_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
      [newId, title, description || null, createdBy, target_role || "All", college_id || null, nowStr]
    );

    if (ins?.changes === 0) {
      const existing = await db.get("SELECT id FROM announcements WHERE id = ?", [newId]).catch(() => null);
      return NextResponse.json({
        success: true, message: "Announcement created successfully.", created: false,
        id: existing?.id || newId, announcementId: existing?.id || newId,
      });
    }

    // Instant multi-recipient dispatch: notify all users or target audience
    const normalizedTarget = (target_role || "All").toLowerCase();
    const targetRoles = normalizedTarget === "all"
      ? ["student", "mentor", "cm", "kam", "admin", "sme", "hr", "fee_manager", "L and D"]
      : [normalizedTarget];

    try {
      await dispatchSystemNotification(db, {
        roles: targetRoles,
        collegeId: college_id || undefined,
        title: `Announcement: ${title}`,
        message: description ? (description.length > 120 ? description.slice(0, 117) + "..." : description) : "A new campus announcement was posted.",
        link: `/announcements?id=${encodeURIComponent(newId)}`,
        type: "info",
        domain: "notifications",
        action: "created",
        payload: {
          announcementId: newId,
          title,
          description,
          collegeId: college_id || null,
          targetRole: target_role || "All"
        },
        dedupeKey: `announcement:${newId}`
      });
    } catch (notifErr: any) {
      console.warn("Announcements: notification dispatch error", notifErr?.message);
    }

    return NextResponse.json({
      success: true, message: "Announcement created successfully.", created: true,
      id: newId, announcementId: newId,
    });
  } catch (error: any) {
    console.error("API POST Announcements error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
  if (errorResponse) return errorResponse;

  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "ID is required" }, { status: 400 });
    }

    await db.run("DELETE FROM announcements WHERE id = ?", [id]);

    return NextResponse.json({ success: true, message: "Announcement deleted successfully." });
  } catch (error: any) {
    console.error("API DELETE Announcements error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
