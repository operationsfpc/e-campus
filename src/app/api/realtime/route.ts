export const dynamic = "force-dynamic";
// Bound each stream so a serverless instance is not pinned forever; the client
// reconnects automatically (lib/dataSync) and the outbox poller covers the gap.
export const maxDuration = 300;

import { getSessionFromRequest } from "@/lib/api-auth";
import { addRealtimeClient, removeRealtimeClient, isRealtimeEventForClient } from "@/lib/realtimeServer";
import { getDb } from "@/lib/db";
import { generateId } from "@/lib/id";

export async function GET(request: Request) {
  let session = null;
  try {
    session = await getSessionFromRequest(request);
  } catch (_) {
    session = null;
  }
  if (!session) {
    return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" }
    });
  }

  const userId = String(session.userId || "");
  const role = String(session.role || "");
  const collegeId = session.collegeId ? String(session.collegeId) : "";

  const aliasSet = new Set<string>();
  if (userId) aliasSet.add(userId.trim());
  if (session.email) aliasSet.add(String(session.email).trim());
  const aliases = Array.from(aliasSet);

  // Fast non-blocking outbox poll mode: returns immediately so LiteSpeed / LSAPI
  // workers are never held open by long-lived EventSource connections.
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode");
  if (mode === "poll") {
    const since = (url.searchParams.get("since") || "").trim();
    try {
      const db = await getDb();
      if (!since) {
        const row = await db.get("SELECT NOW()::text AS now");
        return Response.json(
          { success: true, events: [], cursor: row?.now || new Date().toISOString() },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      const rows = await db.all(
        `SELECT event_id, domain, action, college_id, target_user_ids, target_roles, payload, created_at::text AS created_at
         FROM event_outbox
         WHERE created_at::timestamptz > ?::timestamptz
         ORDER BY created_at ASC LIMIT 100`,
        [since]
      );

      let nextCursor = since;
      const events: any[] = [];
      const parse = (v: any) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);

      for (const r of rows) {
        if (r.created_at && r.created_at > nextCursor) nextCursor = r.created_at;
        const targetUserIds = parse(r.target_user_ids);
        const targetRoles = parse(r.target_roles);
        const evt = {
          eventId: String(r.event_id || ""),
          domain: r.domain || "general",
          action: r.action || "updated",
          collegeId: r.college_id || undefined,
          targetUserIds: Array.isArray(targetUserIds) && targetUserIds.length ? targetUserIds : undefined,
          targetRoles: Array.isArray(targetRoles) && targetRoles.length ? targetRoles : undefined,
          payload: parse(r.payload) ?? undefined,
          timestamp: Date.now()
        };
        if (isRealtimeEventForClient(evt, { userId: userId || undefined, aliases, role: role || undefined, collegeId: collegeId || undefined })) {
          events.push(evt);
        }
      }

      return Response.json(
        { success: true, events, cursor: nextCursor },
        { headers: { "Cache-Control": "no-store" } }
      );
    } catch {
      return Response.json(
        { success: true, events: [], cursor: since || new Date().toISOString() },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  // Terminate legacy SSE clients cleanly so cached browser tabs stop pinning
  // LiteSpeed/LSAPI worker slots; SSE remains opt-in via ?mode=sse.
  if (mode !== "sse") {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  const clientId = generateId("rtc");
  let intervalId: any = null;
  let timeoutId: any = null;

  const cleanup = () => {
    if (intervalId) { clearInterval(intervalId); intervalId = null; }
    if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
    removeRealtimeClient(clientId);
  };

  request.signal?.addEventListener?.("abort", cleanup);

  const stream = new ReadableStream({
    start(controller) {
      addRealtimeClient({
        id: clientId,
        userId: userId || undefined,
        aliases,
        role: role || undefined,
        collegeId: collegeId || undefined,
        controller
      });

      const encoder = new TextEncoder();
      intervalId = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch (_) {
          cleanup();
        }
      }, 20000);

      timeoutId = setTimeout(() => {
        try {
          controller.close();
        } catch (_) {}
        cleanup();
      }, 270000);
    },
    cancel() {
      cleanup();
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}
