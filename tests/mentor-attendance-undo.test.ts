import { describe, it, expect, vi, beforeEach } from "vitest";

const mockState = {
  // The single attendance row the mocked db.get returns (null = none today).
  record: null as any,
  deletes: [] as { sql: string; params: any[] }[],
};

vi.mock("@/lib/db", () => ({
  getDb: async () => ({
    isPostgres: false,
    get: async (sql: string, params: any) => {
      const p = Array.isArray(params) ? params : [params];
      if (sql.includes("FROM mentor_attendance") && sql.includes("within_window")) {
        if (!mockState.record) return null;
        // The handler scopes by the caller's own mentor id + today.
        if (mockState.record.mentor_id !== p[0]) return null;
        return mockState.record;
      }
      return null;
    },
    run: async (sql: string, params: any) => {
      mockState.deletes.push({ sql, params: Array.isArray(params) ? params : [params] });
      return { changes: 1 };
    },
  }),
}));

let mockUser: any = { id: "user_mentor_1", reference_id: "mentor_1", role: "mentor", college_id: "col_1" };

vi.mock("@/lib/authGuard", () => ({
  requireAuth: async () => ({
    auth: { user: mockUser },
    errorResponse: null,
  }),
}));

vi.mock("@/lib/realtimeServer", () => ({
  notifyRealtimeEvent: vi.fn(),
}));

import { DELETE } from "../src/app/api/mentor-attendance/route";

const selfMarkedRecord = () => ({
  id: "att_1",
  mentor_id: "mentor_1",
  status: "Present",
  marked_by: "self",
  punch_in_time: "08:55 AM",
  college_id: "col_1",
  within_window: 1,
});

describe("DELETE /api/mentor-attendance — self-punch undo guards", () => {
  beforeEach(() => {
    mockState.record = null;
    mockState.deletes = [];
    mockUser = { id: "user_mentor_1", reference_id: "mentor_1", role: "mentor", college_id: "col_1" };
  });

  const callDelete = () =>
    DELETE(new Request("http://localhost/api/mentor-attendance", { method: "DELETE" }));

  it("rejects non-mentor roles", async () => {
    mockUser = { id: "user_cm_1", reference_id: "cm_1", role: "cm", college_id: "col_1" };
    mockState.record = selfMarkedRecord();
    const res = await callDelete();
    const body = await res.json();
    expect(res.status).toBe(403);
    expect(body.success).toBe(false);
    expect(mockState.deletes).toHaveLength(0);
  });

  it("returns NOTHING_TO_UNDO (404) when there is no record for today", async () => {
    mockState.record = null;
    const res = await callDelete();
    const body = await res.json();
    expect(res.status).toBe(404);
    expect(body.code).toBe("NOTHING_TO_UNDO");
    expect(mockState.deletes).toHaveLength(0);
  });

  it("refuses to undo a record marked by someone else (NOT_SELF_MARKED)", async () => {
    mockState.record = { ...selfMarkedRecord(), marked_by: "Campus Manager" };
    const res = await callDelete();
    const body = await res.json();
    expect(res.status).toBe(403);
    expect(body.code).toBe("NOT_SELF_MARKED");
    expect(mockState.deletes).toHaveLength(0);
  });

  it("refuses once the grace window has closed (UNDO_WINDOW_CLOSED)", async () => {
    mockState.record = { ...selfMarkedRecord(), within_window: 0 };
    const res = await callDelete();
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.code).toBe("UNDO_WINDOW_CLOSED");
    expect(mockState.deletes).toHaveLength(0);
  });

  it("deletes only the caller's own row inside the window", async () => {
    mockState.record = selfMarkedRecord();
    const res = await callDelete();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.record.previousStatus).toBe("Present");
    expect(mockState.deletes).toHaveLength(1);
    expect(mockState.deletes[0].sql).toContain("DELETE FROM mentor_attendance");
    expect(mockState.deletes[0].params).toEqual(["att_1", "mentor_1"]);
  });
});
