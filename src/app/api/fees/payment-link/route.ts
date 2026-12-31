import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { normalizeRole, requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";

function normalizePaymentUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; message: string } {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return { ok: true, value: null };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: "Enter a valid payment URL starting with https:// or http://." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, message: "Payment link must start with https:// or http://." };
  }
  return { ok: true, value: parsed.toString() };
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse || !auth) return errorResponse!;

    const role = normalizeRole(auth.user.role);
    if (role !== "fee_manager" && role !== "admin") {
      return NextResponse.json(
        { success: false, message: "Only fee managers or admins can update campus payment links." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const collegeId = String(body?.collegeId ?? "").trim();
    if (!collegeId) {
      return NextResponse.json({ success: false, message: "Missing collegeId." }, { status: 400 });
    }

    const validated = normalizePaymentUrl(body?.payLink);
    if (!validated.ok) {
      return NextResponse.json({ success: false, message: validated.message }, { status: 400 });
    }

    await ensureMigration("colleges_pay_link");
    const db = await getDb();

    const college = await db.get("SELECT id, name FROM colleges WHERE id = ? LIMIT 1", collegeId);
    if (!college) {
      return NextResponse.json({ success: false, message: "Campus not found." }, { status: 404 });
    }

    await db.run("UPDATE colleges SET pay_link = ? WHERE id = ?", validated.value, collegeId);

    return NextResponse.json({
      success: true,
      collegeId,
      payLink: validated.value,
      message: validated.value
        ? `Payment link saved for ${college.name}.`
        : `Payment link cleared for ${college.name}.`,
    });
  } catch (error: any) {
    console.error("POST /api/fees/payment-link error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update payment link." },
      { status: 500 }
    );
  }
}
