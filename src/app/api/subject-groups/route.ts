export const maxDuration = 60;

import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { getDb, allCapped, syncMentorSubjectGroups, consolidateSubjectGroups, writeInChunks, type QueryFailure } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";

// Concurrent-safe, idempotent creation: the group name is the natural key, so
// new rows get a deterministic id derived from the normalized name (lowercase,
// spaces/punctuation removed). Simultaneous identical requests collide on the
// PRIMARY KEY — handled with ON CONFLICT DO NOTHING — instead of relying on
// the DB's UNIQUE(name) error surfacing as a 400/500.
function normalizeGroupName(name: unknown): string {
  return String(name ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "");
}

function isUniqueViolation(error: any): boolean {
  return error?.code === "23505" || /unique constraint|duplicate key/i.test(error?.message || "");
}

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    if (searchParams.get("action") === "consolidate") {
      await consolidateSubjectGroups(db);
    }
    const groups = await allCapped(db, "SELECT * FROM subject_groups ORDER BY name ASC");
    return NextResponse.json({ success: true, groups });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { name, description, lead_sme_id, lead_sme_name, subjectIds, mentorIds } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ success: false, message: "Group name is required." }, { status: 400 });
    }

    const cleanName = name.trim();
    const normalizedName = normalizeGroupName(cleanName);
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
    let id = `g_${slug}_${createHash("sha256").update(normalizedName).digest("hex").slice(0, 16)}`;

    let smeId = lead_sme_id || null;
    let smeName = lead_sme_name || null;

    if (smeId && !smeName) {
      const sme = await db.get("SELECT name FROM sme_users WHERE id = ?", [smeId]);
      if (sme) smeName = sme.name;
    }

    // Read before writing, by deterministic id AND by normalized name, so a
    // retry — including one against a row minted with the old random-suffixed
    // id format — adopts the existing group instead of failing on UNIQUE(name).
    const findExistingGroup = async () => {
      try {
        const byId = await db.get("SELECT * FROM subject_groups WHERE id = ?", [id]).catch(() => null);
        if (byId) return byId;
        const candidates = (await db.all("SELECT * FROM subject_groups WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))", [cleanName]).catch(() => null)) || [];
        return candidates.find((row: any) => normalizeGroupName(row.name) === normalizedName) || null;
      } catch {
        // Best-effort pre-read; the deterministic-id insert below stays safe.
        return null;
      }
    };

    let created = true;
    const preExistingGroup = await findExistingGroup();
    if (preExistingGroup) {
      id = preExistingGroup.id;
      created = false;
    } else {
      try {
        const insertRes = await db.run(
          `INSERT INTO subject_groups (id, name, description, lead_sme_id, lead_sme_name) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          [id, cleanName, description || "", smeId, smeName]
        );
        created = insertRes?.changes !== 0;
        if (!created) {
          const racedGroup = await findExistingGroup();
          if (racedGroup) id = racedGroup.id;
        }
      } catch (insertError: any) {
        if (!isUniqueViolation(insertError)) throw insertError;
        const racedGroup = await findExistingGroup();
        if (!racedGroup) throw insertError;
        id = racedGroup.id;
        created = false;
      }
    }

    // Sync Head SME status in sme_users table
    try {
      if (smeId) {
        // Clear previous Head SME status for this group name
        await db.run(
          "UPDATE sme_users SET is_head_sme = 0 WHERE head_subject_group = ?",
          [cleanName]
        );
        // Set new Head SME
        await db.run(
          "UPDATE sme_users SET is_head_sme = 1, head_subject_group = ? WHERE id = ?",
          [cleanName, smeId]
        );
      }
    } catch (smeErr) {
      console.warn("sme_users head SME sync notice:", smeErr);
    }

    // Map selected Mentors to this Mentor Group
    if (Array.isArray(mentorIds) && mentorIds.length > 0) {
      await writeInChunks(db, mentorIds, (chunk, ph) => ({
        sql: `UPDATE mentors SET mentor_group = ?, subject_group = ? WHERE id IN (${ph})`,
        params: [cleanName, cleanName, ...chunk]
      }));
    }

    // Map selected Subjects to this Group
    if (Array.isArray(subjectIds) && subjectIds.length > 0) {
      await writeInChunks(db, subjectIds, (chunk, ph) => ({
        sql: `UPDATE subjects SET mentor_group = ?, subject_group = ? WHERE id IN (${ph})`,
        params: [cleanName, cleanName, ...chunk]
      }));
    }

    await syncMentorSubjectGroups(db);

    return NextResponse.json(
      created
        ? { success: true, message: "Subject group created successfully.", id }
        : { success: true, message: "Subject group created successfully.", id, created: false }
    );
  } catch (error: any) {
    if (isUniqueViolation(error)) {
      return NextResponse.json({ success: false, message: "A subject group with this name already exists." }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { id, name, description, lead_sme_id, lead_sme_name, subjectIds, mentorIds } = body;

    if (!id || !name || !name.trim()) {
      return NextResponse.json({ success: false, message: "ID and name are required." }, { status: 400 });
    }

    const cleanName = name.trim();

    // The group row and the lead-SME name lookup are independent (one keys off the
    // edited group, the other off the posted SME id), so they share a round trip. Both
    // decide what gets written, so a failed slice aborts instead of mis-reporting.
    let smeId = lead_sme_id || null;
    const groupFailures: QueryFailure[] = [];
    const [originalRows, smeRows] = await db.multiQuery(
      [
        { sql: "SELECT name, lead_sme_id FROM subject_groups WHERE id = ?", params: [id] },
        smeId && !lead_sme_name
          ? { sql: "SELECT name FROM sme_users WHERE id = ?", params: [smeId] }
          : { sql: "SELECT 1 WHERE 1=0" },
      ],
      groupFailures
    );
    if (groupFailures.length > 0) {
      return NextResponse.json({ success: false, message: "Could not load this subject group. Please try again." }, { status: 500 });
    }

    const original = originalRows[0] || null;
    if (!original) {
      return NextResponse.json({ success: false, message: "Subject group not found." }, { status: 404 });
    }

    let smeName = lead_sme_name || null;
    if (smeRows[0]) smeName = smeRows[0].name;

    await db.run(
      "UPDATE subject_groups SET name = ?, description = ?, lead_sme_id = ?, lead_sme_name = ? WHERE id = ?",
      [cleanName, description || "", smeId, smeName, id]
    );

    // Sync Head SME status in sme_users table
    try {
      // Reset previous Head SME for this group
      await db.run(
        "UPDATE sme_users SET is_head_sme = 0 WHERE head_subject_group = ? OR head_subject_group = ?",
        [original.name, cleanName]
      );

      if (smeId) {
        await db.run(
          "UPDATE sme_users SET is_head_sme = 1, head_subject_group = ? WHERE id = ?",
          [cleanName, smeId]
        );
      }
    } catch (smeErr) {
      console.warn("sme_users head SME sync notice:", smeErr);
    }

    // Reset mentors currently in original group name to NULL
    await db.run("UPDATE mentors SET mentor_group = NULL, subject_group = NULL WHERE mentor_group = ? OR subject_group = ?", [original.name, original.name]);

    // Reset subjects currently in original group name to NULL
    await db.run("UPDATE subjects SET mentor_group = NULL, subject_group = NULL WHERE mentor_group = ? OR subject_group = ?", [original.name, original.name]);

    // Set selected Mentors to cleanName
    if (Array.isArray(mentorIds) && mentorIds.length > 0) {
      await writeInChunks(db, mentorIds, (chunk, ph) => ({
        sql: `UPDATE mentors SET mentor_group = ?, subject_group = ? WHERE id IN (${ph})`,
        params: [cleanName, cleanName, ...chunk]
      }));
    }

    // Set selected Subjects to cleanName
    if (Array.isArray(subjectIds) && subjectIds.length > 0) {
      await writeInChunks(db, subjectIds, (chunk, ph) => ({
        sql: `UPDATE subjects SET mentor_group = ?, subject_group = ? WHERE id IN (${ph})`,
        params: [cleanName, cleanName, ...chunk]
      }));
    }

    await syncMentorSubjectGroups(db);

    return NextResponse.json({ success: true, message: "Subject group updated successfully." });
  } catch (error: any) {
    if (error.message?.includes("UNIQUE constraint failed")) {
      return NextResponse.json({ success: false, message: "A subject group with this name already exists." }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "Group ID is required." }, { status: 400 });
    }

    const original = await db.get("SELECT name, lead_sme_id FROM subject_groups WHERE id = ?", id);
    if (!original) {
      return NextResponse.json({ success: false, message: "Subject group not found." }, { status: 404 });
    }

    // Delete group
    await db.run("DELETE FROM subject_groups WHERE id = ?", id);

    // Reset Lead SME status in sme_users
    if (original.lead_sme_id) {
      await db.run("UPDATE sme_users SET is_head_sme = 0, head_subject_group = NULL WHERE id = ?", [original.lead_sme_id]);
    }

    // Reset references to NULL
    await db.run("UPDATE mentors SET mentor_group = NULL, subject_group = NULL WHERE mentor_group = ? OR subject_group = ?", [original.name, original.name]);
    await db.run("UPDATE subjects SET mentor_group = NULL, subject_group = NULL WHERE mentor_group = ? OR subject_group = ?", [original.name, original.name]);

    await syncMentorSubjectGroups(db);

    return NextResponse.json({ success: true, message: "Subject group deleted successfully." });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
