export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { hashPassword } from "@/lib/auth";
import { DEFAULT_PASSWORD } from "@/lib/authConfig";

// GET /api/cm?id=cam_1  — returns CM profile + their college's data
export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const camId = searchParams.get("id");

    if (!camId) {
      return NextResponse.json({ success: false, message: "CM id required" }, { status: 400 });
    }

    const cam = await db.get(`
      SELECT cm.*, c.name as college_name, c.address as college_address, k.name as kam_name
      FROM campus_managers cm
      LEFT JOIN colleges c ON cm.college_id = c.id
      LEFT JOIN kam_users k ON cm.kam_id = k.id
      WHERE cm.id = ? OR LOWER(cm.email) = ? OR cm.email = ?
    `, [camId, camId.toLowerCase(), camId]);
    if (!cam) {
      return NextResponse.json({ success: false, message: "Campus Manager not found" }, { status: 404 });
    }

    const collegeId = cam.college_id;

    // Fetch all college data concurrently (Promise.all = ~120ms vs ~450ms sequential)
    const [departments, mentors, slots, subjects] = await Promise.all([
      db.all("SELECT * FROM departments WHERE college_id = ? ORDER BY name", [collegeId]),
      db.all(
        "SELECT m.*, ? as headerName FROM mentors m WHERE m.college_id = ? ORDER BY m.department, m.name",
        [cam.name, collegeId]
      ),
      db.all("SELECT * FROM slots WHERE college_id = ?", [collegeId]),
      db.all("SELECT sub.* FROM subjects sub WHERE sub.college_id = ?", [collegeId])
    ]);

    // Stats
    const stats = {
      totalDepts: departments.length,
      totalMentors: mentors.length,
      totalSlots: slots.length,
      totalSubjects: subjects.length
    };

    return NextResponse.json({
      success: true,
      cam: { ...cam, role: "cm" },
      college: {
        id: collegeId,
        name: cam.college_name,
        address: cam.college_address
      },
      departments,
      mentors: mentors.map((m: any) => ({ ...m, role: "mentor" })),
      slots,
      subjects,
      stats
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { id, name, email, college_id, kam_id, password } = body;
    if (!id || !name || !email || !college_id || !kam_id) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }
    const cleanId = id.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanCollegeId = college_id.trim();
    const initialPassword = String(password || "").trim() || DEFAULT_PASSWORD;
    if (String(password || "").trim() && initialPassword.length < 6) {
      return NextResponse.json({ success: false, message: "Initial password must be at least 6 characters." }, { status: 400 });
    }

    // Idempotent creation: read before writing, by supplied id AND by natural
    // key (email). A retry of the same request returns the existing manager
    // instead of failing on the PRIMARY KEY; the same id/email bound to a
    // different record is a 409, never a silent duplicate.
    const isSameCm = (row: any) =>
      !!row &&
      String(row.id) === cleanId &&
      String(row.email || "").toLowerCase().trim() === cleanEmail &&
      (row.college_id || null) === cleanCollegeId;
    const probeExistingCm = async () => {
      try {
        return {
          byId: await db.get("SELECT * FROM campus_managers WHERE id = ?", [cleanId]).catch(() => null),
          byEmail: await db.get("SELECT * FROM campus_managers WHERE LOWER(email) = ?", [cleanEmail]).catch(() => null),
        };
      } catch {
        return { byId: null, byEmail: null };
      }
    };
    const isCmConflict = (byId: any, byEmail: any) =>
      (byId && !isSameCm(byId)) || (byEmail && !isSameCm(byEmail));

    const preProbe = await probeExistingCm();
    if (isCmConflict(preProbe.byId, preProbe.byEmail)) {
      return NextResponse.json({ success: false, message: "A Campus Manager with this ID or email already exists." }, { status: 409 });
    }
    const preExistingCm = preProbe.byId || preProbe.byEmail;
    if (preExistingCm) {
      return NextResponse.json({ success: true, message: "Campus Manager created successfully", created: false, cam: preExistingCm, id: preExistingCm.id });
    }

    // Profile row, stale-credential sweep and the new login must land together.
    // Autocommitted, a failure between them leaves a Campus Manager with no users
    // row at all — i.e. an account that cannot sign in and shows up in the list.
    // ON CONFLICT (id) DO NOTHING makes a concurrent duplicate insert a no-op
    // (changes === 0) instead of a PRIMARY KEY failure; the credential sweep is
    // then skipped so a lost race cannot reset the winner's login (and its
    // initial password) on a retry.
    let created = true;
    try {
      await db.transaction(async (tx) => {
        const insertRes = await tx.run(
          `INSERT INTO campus_managers (id, name, email, college_id, kam_id) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          cleanId, name.trim(), cleanEmail, cleanCollegeId, kam_id.trim()
        );
        created = insertRes?.changes !== 0;
        if (!created) return;

        // Clean old credentials associated with this email
        await tx.run("DELETE FROM users WHERE LOWER(email) = ?", cleanEmail);

        // Create corresponding entry in centralized users table with hashed password
        const now = new Date().toISOString();
        const initialHashed = hashPassword(initialPassword);
        await tx.run(
          `INSERT INTO users (id, email, password_hash, role, reference_id, status, must_change_password, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [cleanId, cleanEmail, initialHashed, "cm", cleanId, "Active", 1, now, now]
        );
      });
    } catch (txError: any) {
      const isUniqueViolation =
        txError?.code === "23505" || /unique constraint|duplicate key/i.test(txError?.message || "");
      if (!isUniqueViolation) throw txError;
      // Lost a race against a concurrent insert (e.g. on a unique email index);
      // resolved as idempotent/conflict below instead of a 500.
      created = false;
    }

    if (!created) {
      const reprobe = await probeExistingCm();
      if (isCmConflict(reprobe.byId, reprobe.byEmail)) {
        return NextResponse.json({ success: false, message: "A Campus Manager with this ID or email already exists." }, { status: 409 });
      }
      const existingCm = reprobe.byId || reprobe.byEmail;
      return NextResponse.json({ success: true, message: "Campus Manager created successfully", created: false, cam: existingCm || undefined, id: existingCm?.id || cleanId });
    }

    return NextResponse.json({ success: true, message: "Campus Manager created successfully" });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { id, name, email, college_id, kam_id } = body;
    if (!id || !name || !email || !college_id || !kam_id) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }
    const cleanEmail = email.trim().toLowerCase();

    await db.transaction(async (tx) => {
      await tx.run(
        "UPDATE campus_managers SET name = ?, email = ?, college_id = ?, kam_id = ? WHERE id = ?",
        name.trim(), cleanEmail, college_id.trim(), kam_id.trim(), id
      );

      // Clean old credentials associated with this email (excluding the current CM ID)
      await tx.run("DELETE FROM users WHERE LOWER(email) = ? AND reference_id != ?", [cleanEmail, id]);

      // Check existing user to preserve password_hash (match legacy 'cam' rows too)
      const existingUser = await tx.get("SELECT password_hash FROM users WHERE role IN ('cm', 'cam') AND reference_id = ?", id);
      const passHashToKeep = existingUser?.password_hash || hashPassword(DEFAULT_PASSWORD);
      const mustChange = existingUser?.password_hash ? 0 : 1;

      const now = new Date().toISOString();
      await tx.run(
        `INSERT INTO users (id, email, password_hash, role, reference_id, status, must_change_password, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           email = EXCLUDED.email,
           password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role,
           reference_id = EXCLUDED.reference_id,
           status = EXCLUDED.status,
           must_change_password = EXCLUDED.must_change_password,
           updated_at = EXCLUDED.updated_at`,
        [id, cleanEmail, passHashToKeep, "cm", id, "Active", mustChange, now, now]
      );
    });

    return NextResponse.json({ success: true, message: "Campus Manager updated successfully" });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, message: "Campus Manager id required" }, { status: 400 });
    }
    
    // Delete from both users and campus_managers — together, or a retry of the
    // first half strands an orphan login pointing at a deleted manager.
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM users WHERE role IN ('cm', 'cam') AND reference_id = ?", id);
      await tx.run("DELETE FROM campus_managers WHERE id = ?", id);
    });
    
    return NextResponse.json({ success: true, message: "Campus Manager deleted successfully" });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
