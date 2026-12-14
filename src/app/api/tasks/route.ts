export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { createHash } from "crypto";

// Deterministic id from the task's natural key (college + title + assignee +
// dueDate), so an id-less retry collides on the PK instead of assigning twice.
const normKey = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const detId = (prefix: string, ...parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("|")).digest("hex").slice(0, 16)}`;
const normVal = (v: unknown) => String(v ?? "").trim().toLowerCase();
import { ensureMigration } from "@/lib/migrations";
import { dispatchSystemNotification } from "@/lib/notifications";

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const tasks = await db.all("SELECT * FROM kam_tasks ORDER BY created_at DESC");
    return NextResponse.json({ success: true, tasks });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["kam", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureMigration("schema_alignment_2026_10");
    const body = await request.json();
    const { id, title, collegeId, assigned_cam_id, description, priority, status, dueDate } = body;

    if (!title || !dueDate) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    const insertParams = [title, collegeId || null, assigned_cam_id || null, description || null, priority || "medium", status || "pending", dueDate];
    const insertCols = `INSERT INTO kam_tasks (id, title, collegeId, assigned_cam_id, description, priority, status, dueDate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

    // Supplied id = edit upsert. Keep DO UPDATE, but only inside the caller's
    // scope (college + assignee); an id owned elsewhere is a 409, not an overwrite.
    let created = true;
    let taskId: string;
    if (id) {
      const existingTask = await db.get("SELECT * FROM kam_tasks WHERE id = ?", [id]);
      if (existingTask) {
        const collegeMismatch = collegeId && existingTask.collegeId && normKey(existingTask.collegeId) !== normKey(collegeId);
        const assigneeMismatch = assigned_cam_id && existingTask.assigned_cam_id && normKey(existingTask.assigned_cam_id) !== normKey(assigned_cam_id);
        if (collegeMismatch || assigneeMismatch) {
          return NextResponse.json(
            { success: false, code: "DUPLICATE", message: "A task with this id already exists for a different college or assignee." },
            { status: 409 }
          );
        }
        created = false;
      }
      taskId = id;
      await db.run(
        `${insertCols}
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         collegeId = EXCLUDED.collegeId,
         assigned_cam_id = EXCLUDED.assigned_cam_id,
         description = EXCLUDED.description,
         priority = EXCLUDED.priority,
         status = EXCLUDED.status,
         dueDate = EXCLUDED.dueDate`,
        [taskId, ...insertParams]
      );
    } else {
      // Creation: deterministic id from college/title/assignee/dueDate. Identical
      // retry returns the existing task; same natural key with clearly different
      // payload is a 409. Either way the assignment notification fires only once.
      taskId = detId("t", collegeId || "", title, assigned_cam_id || "", dueDate);
      const differs = (row: any) =>
        normVal(row.description) !== normVal(description || null) ||
        normVal(row.priority) !== normVal(priority || "medium") ||
        normVal(row.status) !== normVal(status || "pending");
      const existingTask = await db.get("SELECT * FROM kam_tasks WHERE id = ?", [taskId]);
      if (existingTask) {
        if (differs(existingTask)) {
          return NextResponse.json(
            { success: false, code: "DUPLICATE", message: "An identical task (college, title, assignee, due date) already exists with different details." },
            { status: 409 }
          );
        }
        return NextResponse.json({ success: true, created: false, task: existingTask });
      }
      const insertRes = await db.run(`${insertCols} ON CONFLICT (id) DO NOTHING`, [taskId, ...insertParams]);
      if ((insertRes as any)?.changes === 0) {
        const winner = await db.get("SELECT * FROM kam_tasks WHERE id = ?", [taskId]);
        if (winner) {
          if (differs(winner)) {
            return NextResponse.json(
              { success: false, code: "DUPLICATE", message: "An identical task (college, title, assignee, due date) already exists with different details." },
              { status: 409 }
            );
          }
          return NextResponse.json({ success: true, created: false, task: winner });
        }
      }
    }

    if (assigned_cam_id || collegeId) {
      try {
        await dispatchSystemNotification(db, {
          userIds: assigned_cam_id ? [assigned_cam_id] : undefined,
          roles: !assigned_cam_id ? ["cm"] : undefined,
          collegeId: collegeId || null,
          title: `New Task Assigned: ${title}`,
          message: `Task "${title}" (Priority: ${priority || "medium"}) has been assigned. Due date: ${dueDate}.`,
          link: "/cm/tasks",
          type: priority === "high" || priority === "urgent" ? "warning" : "info",
          domain: "tasks",
          action: "assigned",
          dedupeKey: `task:${taskId}:assigned`,
          payload: { taskId, title, priority, dueDate, collegeId }
        });
      } catch (taskNotifErr) {
        console.error("[tasks] dispatch notification error:", taskNotifErr);
      }
    }

    return NextResponse.json({ success: true, created, task: { id: taskId, title, collegeId, assigned_cam_id, description, priority, status, dueDate } });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["kam", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureMigration("schema_alignment_2026_10");
    const body = await request.json();
    const { id, status, title, priority, dueDate, assigned_cam_id, description } = body;

    if (!id) {
      return NextResponse.json({ success: false, message: "Task ID is required" }, { status: 400 });
    }

    if (status) {
      await db.run("UPDATE kam_tasks SET status = ? WHERE id = ?", [status, id]);
    }
    if (assigned_cam_id !== undefined) {
      await db.run("UPDATE kam_tasks SET assigned_cam_id = ? WHERE id = ?", [assigned_cam_id, id]);
    }
    if (description !== undefined) {
      await db.run("UPDATE kam_tasks SET description = ? WHERE id = ?", [description, id]);
    }
    if (title) {
      await db.run("UPDATE kam_tasks SET title = ? WHERE id = ?", [title, id]);
    }
    if (priority) {
      await db.run("UPDATE kam_tasks SET priority = ? WHERE id = ?", [priority, id]);
    }
    if (dueDate) {
      await db.run("UPDATE kam_tasks SET dueDate = ? WHERE id = ?", [dueDate, id]);
    }

    const updated = await db.get("SELECT * FROM kam_tasks WHERE id = ?", [id]);

    if (updated?.assigned_cam_id) {
      try {
        await dispatchSystemNotification(db, {
          userIds: [updated.assigned_cam_id],
          title: `Task Updated: ${updated.title}`,
          message: status ? `Task status updated to: ${status}.` : `Task details updated.`,
          link: "/cm/tasks",
          type: "info",
          domain: "tasks",
          action: "updated",
          dedupeKey: `task:${id}:updated:${String(status || "details").toLowerCase()}`,
          payload: { taskId: id, status, title: updated.title }
        });
      } catch (_) {}
    }

    return NextResponse.json({ success: true, task: updated });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["kam", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "Task ID is required" }, { status: 400 });
    }

    await db.run("DELETE FROM kam_tasks WHERE id = ?", [id]);
    return NextResponse.json({ success: true, message: "Task deleted successfully" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
