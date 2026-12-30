import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";

const appContext = readFileSync("src/context/AppContext.tsx", "utf8");
const requestsRoute = readFileSync("src/app/api/requests/route.ts", "utf8");

describe("refreshRequests role guard", () => {
  it("does not poll GET /api/requests for student sessions", () => {
    const start = appContext.indexOf("const refreshRequests = useCallback");
    expect(start).toBeGreaterThan(-1);
    const block = appContext.slice(start, start + 900);
    expect(block).toMatch(/normalizeRoleValue\(sessionUser\.role/);
    expect(block).toContain('["mentor", "cm", "kam", "admin", "sme", "L and D"].includes(role)');
    expect(block).toContain('.includes(role)) return;');
  });

  it("keeps the API allowlist aligned with the client guard", () => {
    expect(requestsRoute).toMatch(/allowedRoles:\s*\["mentor",\s*"cm",\s*"kam",\s*"admin",\s*"sme",\s*"L and D"\]/);
    expect(requestsRoute).not.toMatch(/allowedRoles:\s*\[[^\]]*"student"[^\]]*\]/);
  });
});
