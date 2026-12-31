import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { normalizeRole, requireAuth } from "@/lib/authGuard";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse || !auth) return errorResponse!;

  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ success: false, message: "Missing submission id." }, { status: 400 });
  }

  const db = await getDb();
  const row = await db.get(
    `SELECT st.id, st.student_id, st.week_number, st.submission_url, s.college_id
     FROM student_tracker st
     LEFT JOIN students s ON s.id = st.student_id
     WHERE st.id = ?
     LIMIT 1`,
    [id]
  );

  if (!row || !row.submission_url) {
    return NextResponse.json({ success: false, message: "Submission file not found." }, { status: 404 });
  }

  const role = normalizeRole(auth.user.role);
  const selfId = auth.user.reference_id || auth.user.id || "";
  if (role === "student" && row.student_id !== selfId) {
    return NextResponse.json({ success: false, message: "Forbidden." }, { status: 403 });
  }
  if (role !== "admin" && role !== "kam" && role !== "student") {
    if (auth.user.college_id && row.college_id && row.college_id !== auth.user.college_id) {
      return NextResponse.json({ success: false, message: "Forbidden." }, { status: 403 });
    }
  }

  const url = String(row.submission_url);
  if (!url.startsWith("data:")) {
    return NextResponse.redirect(url);
  }

  const match = url.match(/^data:([^;,]+);base64,(.+)$/s);
  if (!match) {
    return NextResponse.json({ success: false, message: "Invalid stored attachment." }, { status: 422 });
  }

  const mimeType = match[1] || "application/octet-stream";
  const ext = mimeType.includes("pdf")
    ? "pdf"
    : mimeType.includes("zip")
      ? "zip"
      : mimeType.includes("wordprocessingml")
        ? "docx"
        : mimeType.includes("msword")
          ? "doc"
          : "bin";

  const buffer = Buffer.from(match[2], "base64");
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `attachment; filename="Week_${row.week_number || "task"}_Submission.${ext}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
