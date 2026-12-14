export const maxDuration = 60;

import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const rules = await db.all("SELECT * FROM demo_rules ORDER BY created_at DESC");
    return NextResponse.json({ success: true, rules });
  } catch (error: any) {
    console.error("API GET Demo Rules error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { action } = body;

    if (action === "create") {
      const { subject, week, target } = body;
      if (!subject || week === undefined || target === undefined) {
        return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
      }

      // Deterministic id from the normalized natural key (subject+week): simultaneous
      // identical creates collide on the PK instead of both passing the probe below.
      const normSubject = String(subject).toLowerCase().replace(/[^a-z0-9]/g, "");
      const id = `rule_${createHash("sha256").update(`${normSubject}|${String(week).trim()}`).digest("hex").slice(0, 16)}`;

      // Check if duplicate rule exists (by deterministic id, then exact natural key so
      // legacy random-id rules are still recognised)
      const existing =
        (await db.get("SELECT id FROM demo_rules WHERE id = ?", [id]).catch(() => null)) ||
        (await db.get("SELECT id FROM demo_rules WHERE subject = ? AND week = ?", [subject, week]).catch(() => null));
      if (existing) {
        return NextResponse.json({ success: false, message: "A rule for this subject group and week already exists." });
      }

      const insertResult: any = await db.run(
        "INSERT INTO demo_rules (id, subject, week, target, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
        [id, subject, week, target, new Date().toISOString()]
      );
      if ((insertResult?.changes ?? 0) === 0) {
        return NextResponse.json({ success: false, message: "A rule for this subject group and week already exists." });
      }

      return NextResponse.json({ success: true, message: "Rule added successfully!" });

    } else if (action === "delete") {
      const { id } = body;
      if (!id) {
        return NextResponse.json({ success: false, message: "Missing rule ID" }, { status: 400 });
      }

      await db.run("DELETE FROM demo_rules WHERE id = ?", [id]);
      return NextResponse.json({ success: true, message: "Rule deleted successfully." });
    }

    return NextResponse.json({ success: false, message: "Invalid action" }, { status: 400 });
  } catch (error: any) {
    console.error("API POST Demo Rules error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
