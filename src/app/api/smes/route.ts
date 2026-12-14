export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { hashPassword } from "@/lib/auth";
import { DEFAULT_PASSWORD } from "@/lib/authConfig";

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const group = searchParams.get("group");

    const allSmes = await db.all("SELECT * FROM sme_users ORDER BY name ASC");

    if (group) {
      const cleanGroup = group.toLowerCase().trim();
      const smesInGroup = allSmes.filter(s => {
        const sub = (s.subject || "").toLowerCase();
        const headGroup = (s.head_subject_group || "").toLowerCase();
        const mGroup = (s.mentor_group || "").toLowerCase();

        return (sub && (sub.includes(cleanGroup) || cleanGroup.includes(sub))) ||
               (headGroup && (headGroup.includes(cleanGroup) || cleanGroup.includes(headGroup))) ||
               (mGroup && (mGroup.includes(cleanGroup) || cleanGroup.includes(mGroup)));
      });

      const finalSmes = smesInGroup.length > 0 ? smesInGroup : allSmes;
      return NextResponse.json({
        success: true,
        group,
        count: finalSmes.length,
        exactMatchCount: smesInGroup.length,
        smes: finalSmes
      });
    }

    return NextResponse.json({ success: true, smes: allSmes });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { id, name, email, subject } = body;

    if (!id || !name || !email) {
      return NextResponse.json({ success: false, message: "Missing required fields: id, name, email" }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();

    // Check unique constraints
    const existingSme = await db.get("SELECT id FROM sme_users WHERE id = ? OR LOWER(email) = ?", [id, cleanEmail]);
    if (existingSme) {
      return NextResponse.json({ success: false, message: "An SME with this ID or Email already exists." }, { status: 400 });
    }

    // SME row + login must commit together (see POST /api/cm for the failure mode).
    // ON CONFLICT (id) DO NOTHING folds simultaneous identical creates (both passed
    // the probe above) onto one SME; the loser skips the credential sweep/insert —
    // it must never reset the winner's login — and gets the same 400 as the probe.
    let created = true;
    try {
      await db.transaction(async (tx) => {
        const insertRes: any = await tx.run(
          "INSERT INTO sme_users (id, name, email, subject) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
          [id, name, cleanEmail, subject || null]
        );
        created = insertRes?.changes !== 0;
        if (!created) return;

        // Clean old credentials associated with this email
        await tx.run("DELETE FROM users WHERE LOWER(email) = ?", cleanEmail);

        // Create corresponding entry in centralized users table
        const now = new Date().toISOString();
        await tx.run(
          `INSERT INTO users (id, email, password_hash, role, reference_id, status, must_change_password, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, cleanEmail, hashPassword(DEFAULT_PASSWORD), "sme", id, "Active", 1, now, now]
        );
      });
    } catch (txError: any) {
      const isUniqueViolation =
        txError?.code === "23505" || /unique constraint|duplicate key/i.test(txError?.message || "");
      if (!isUniqueViolation) throw txError;
      created = false;
    }
    if (!created) {
      return NextResponse.json({ success: false, message: "An SME with this ID or Email already exists." }, { status: 400 });
    }

    return NextResponse.json({ success: true, message: "SME created successfully." });
  } catch (error: any) {
    console.error("API POST SMEs error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { id, name, email, subject } = body;

    if (!id) {
      return NextResponse.json({ success: false, message: "Missing required field: id" }, { status: 400 });
    }

    const cleanEmail = email ? email.toLowerCase().trim() : null;

    if (name && cleanEmail) {
      // Full update — profile, stale credentials and login move as one unit.
      await db.transaction(async (tx) => {
        await tx.run(
          "UPDATE sme_users SET name = ?, email = ?, subject = ? WHERE id = ?",
          [name, cleanEmail, subject || null, id]
        );

        // Clean old credentials associated with this email (excluding current SME ID)
        await tx.run("DELETE FROM users WHERE LOWER(email) = ? AND reference_id != ?", [cleanEmail, id]);

        const existingUser = await tx.get("SELECT password_hash FROM users WHERE role = 'sme' AND reference_id = ?", id);
        const passHashToKeep = existingUser?.password_hash || hashPassword(DEFAULT_PASSWORD);
        const mustChange = existingUser?.password_hash ? 0 : 1;

        // Create or update centralized users table entry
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
          [id, cleanEmail, passHashToKeep, "sme", id, "Active", mustChange, now, now]
        );
      });
    } else {
      // Partial update (just group name mapping)
      await db.run(
        "UPDATE sme_users SET subject = ? WHERE id = ?",
        [subject || null, id]
      );
    }

    return NextResponse.json({ success: true, message: "SME updated successfully." });
  } catch (error: any) {
    console.error("API PUT SMEs error:", error);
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
      return NextResponse.json({ success: false, message: "Missing required field: id" }, { status: 400 });
    }

    // Delete from both users and sme_users — as one unit, so a half-delete cannot
    // leave a login that authenticates to a profile that no longer exists.
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM users WHERE role = 'sme' AND reference_id = ?", id);
      await tx.run("DELETE FROM sme_users WHERE id = ?", id);
    });

    return NextResponse.json({ success: true, message: "SME deleted successfully." });
  } catch (error: any) {
    console.error("API DELETE SMEs error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
