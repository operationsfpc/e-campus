export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { createHash } from "crypto";

// Deterministic id from the material's natural key, so an id-less retry (double
// submit, lost response) collides on the PK instead of creating a second row.
const normKey = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const detId = (prefix: string, ...parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("|")).digest("hex").slice(0, 16)}`;
const normVal = (v: unknown) => String(v ?? "").trim().toLowerCase();

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const subject = searchParams.get("subject");
    const unit = searchParams.get("unit");
    const classGroup = searchParams.get("classGroup");
    const collegeId = searchParams.get("collegeId");

    let query = "SELECT * FROM subject_materials WHERE 1=1";
    const params: any[] = [];

    if (subject) {
      query += " AND (LOWER(subject) = LOWER(?) OR LOWER(subject) LIKE LOWER(?))";
      params.push(subject.trim(), `%${subject.trim()}%`);
    }

    if (unit && unit !== "all") {
      const unitNum = parseInt(unit, 10);
      if (!isNaN(unitNum)) {
        query += " AND unit_number = ?";
        params.push(unitNum);
      }
    }

    if (classGroup) {
      query += " AND (class_group IS NULL OR class_group = ? OR class_group = '')";
      params.push(classGroup);
    }

    if (collegeId) {
      query += " AND (college_id IS NULL OR college_id = '' OR LOWER(college_id) = LOWER(?))";
      params.push(collegeId);
    }

    query += " ORDER BY unit_number ASC, created_at DESC";

    const materials = await db.all(query, ...params);
    return NextResponse.json({ success: true, materials });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["mentor", "cm", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const {
      id,
      subject,
      unit_number,
      title,
      description,
      material_type,
      file_url,
      external_url,
      file_size,
      uploaded_by,
      mentor_id,
      class_group,
      college_id
    } = body;

    if (!subject || !title || !unit_number) {
      return NextResponse.json(
        { success: false, message: "Subject, title, and unit number are required" },
        { status: 400 }
      );
    }

    const unitNum = parseInt(unit_number, 10) || 1;
    const insertParams = [
      subject,
      unitNum,
      title,
      description || null,
      material_type || "notes",
      file_url || null,
      external_url || null,
      file_size || "2.0 MB",
      uploaded_by || "Faculty Mentor",
      mentor_id || null,
      class_group || null,
      college_id || null
    ];
    const insertCols = `INSERT INTO subject_materials (
        id, subject, unit_number, title, description, material_type, file_url, external_url, file_size, uploaded_by, mentor_id, class_group, college_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`;

    // Supplied id = the edit form's PUT-like upsert. Keep DO UPDATE, but only
    // inside the caller's scope: an id owned by another college/mentor is a 409,
    // never a silent overwrite of their row.
    if (id) {
      const existingMat = await db.get("SELECT * FROM subject_materials WHERE id = ?", [id]);
      if (existingMat) {
        const collegeMismatch = college_id && existingMat.college_id && normKey(existingMat.college_id) !== normKey(college_id);
        const mentorMismatch = mentor_id && existingMat.mentor_id && normKey(existingMat.mentor_id) !== normKey(mentor_id);
        if (collegeMismatch || mentorMismatch) {
          return NextResponse.json(
            { success: false, code: "DUPLICATE", message: "A material with this id already exists under a different college or mentor." },
            { status: 409 }
          );
        }
        await db.run(
          `${insertCols}
          ON CONFLICT (id) DO UPDATE SET
            subject = EXCLUDED.subject,
            unit_number = EXCLUDED.unit_number,
            title = EXCLUDED.title,
            description = EXCLUDED.description,
            material_type = EXCLUDED.material_type,
            file_url = EXCLUDED.file_url,
            external_url = EXCLUDED.external_url,
            file_size = EXCLUDED.file_size,
            uploaded_by = EXCLUDED.uploaded_by,
            mentor_id = EXCLUDED.mentor_id,
            class_group = EXCLUDED.class_group,
            college_id = EXCLUDED.college_id,
            updated_at = CURRENT_TIMESTAMP`,
          [id, ...insertParams]
        );
        const savedEdit = await db.get("SELECT * FROM subject_materials WHERE id = ?", [id]);
        return NextResponse.json({ success: true, material: savedEdit, created: false });
      }
      const createdRes = await db.run(`${insertCols} ON CONFLICT (id) DO NOTHING`, [id, ...insertParams]);
      const savedNew = await db.get("SELECT * FROM subject_materials WHERE id = ?", [id]);
      return NextResponse.json({ success: true, material: savedNew, created: (createdRes as any)?.changes !== 0 });
    }

    // No id supplied (creation, e.g. a retry of the publish submit): deterministic
    // id from subject/college/uploader/unit/title/url. Identical retry returns
    // the existing row; same natural key with clearly different payload is a 409.
    const materialId = detId("mat", subject, college_id || "", mentor_id || uploaded_by || "", unitNum, title, file_url || external_url || "");
    const differs = (row: any) =>
      normVal(row.description) !== normVal(description || null) ||
      normVal(row.material_type) !== normVal(material_type || "notes") ||
      normVal(row.class_group) !== normVal(class_group || null);
    const dup409 = () => NextResponse.json(
      { success: false, code: "DUPLICATE", message: "A material with the same subject, title and unit already exists with different details." },
      { status: 409 }
    );

    const existingMat = await db.get("SELECT * FROM subject_materials WHERE id = ?", [materialId]);
    if (existingMat) {
      if (differs(existingMat)) return dup409();
      return NextResponse.json({ success: true, material: existingMat, created: false });
    }

    const insertRes = await db.run(`${insertCols} ON CONFLICT (id) DO NOTHING`, [materialId, ...insertParams]);
    const saved = await db.get("SELECT * FROM subject_materials WHERE id = ?", [materialId]);
    if ((insertRes as any)?.changes === 0 && saved) {
      if (differs(saved)) return dup409();
      return NextResponse.json({ success: true, material: saved, created: false });
    }
    return NextResponse.json({ success: true, material: saved, created: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["mentor", "cm", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "Material ID is required" }, { status: 400 });
    }

    await db.run("DELETE FROM subject_materials WHERE id = ?", [id]);
    return NextResponse.json({ success: true, message: "Material deleted successfully" });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
