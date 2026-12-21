import pg from "pg";

/**
 * Shared read-only connection pool for the external HackerRank & LeetCode
 * Supabase analytics database (`HACKERRANK_LEETCODE_DB_URL`).
 *
 * SAFETY CONTRACT:
 * - Strictly READ-ONLY: only query `lc_*` and `hc_*` tables.
 * - Never run migrations or write queries against this pool.
 * - That project contains stale empty copies of legacy app tables — never
 *   point `DATABASE_URL` at it.
 */
let externalPool: pg.Pool | null = null;

export function isExternalCodingDbConfigured(): boolean {
  return Boolean(process.env.HACKERRANK_LEETCODE_DB_URL?.trim());
}

export function getExternalCodingPool(): pg.Pool | null {
  const url = process.env.HACKERRANK_LEETCODE_DB_URL?.trim() || "";
  if (!url) return null;
  if (!externalPool) {
    externalPool = new pg.Pool({
      connectionString: url,
      ssl: { rejectUnauthorized: false },
      max: 6,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 6000,
    });
    externalPool.on("error", (err: any) => {
      console.warn(
        "[External Coding Pool] Idle client error (evicted):",
        err?.message || err
      );
    });
  }
  return externalPool;
}

export const COLLEGE_ALIAS_MAP: Record<string, string> = {
  sdnb: "SDNB",
  sdnbvcw: "SDNB",
  kamaraj: "Kamaraj",
  kamraj: "Kamaraj",
  alliance: "Alliance",
  joy: "Joy University",
  joyuniversity: "Joy University",
  asb: "ASB",
  amrita: "ASB",
  sasurie: "Sasurie",
  amet: "AMET",
  takshashila: "Takshashila",
  rathinam: "Rathinam",
  stagnes: "St.Agnes",
  agnes: "St.Agnes",
  sacas: "SACAS",
  vmrf: "VMRF",
  vinayaka: "VMRF",
  stc: "STC",
  tjs: "TJS",
  rajalakshmi: "Rajalakshmi",
  rec: "Rajalakshmi",
  prince: "Prince",
  hindusthan: "Hindusthan",
  kongunadu: "Kongunadu",
  ramakrishna: "Ramakrishna",
  vlb: "VLB",
  terfs: "Terfs",
  bcas: "BCAS",
  naas: "NAAS",
  studyworld: "Study World",
  niche: "NICHE",
  svyasa: "S Vyasa",
  patrician: "Patrician",
  saengineering: "SA Engineering College",
  faceprep: "FACE Prep",
};

export function normalizeCollegeKey(name: string): string {
  if (!name) return "";
  const cleaned = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const [alias, target] of Object.entries(COLLEGE_ALIAS_MAP)) {
    if (cleaned.includes(alias)) return target;
  }
  return name.trim();
}

export function cleanRegNo(reg: string | null | undefined): string {
  if (!reg) return "";
  return reg.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function extractCodingUsername(url: string | null | undefined): string {
  if (!url) return "";
  const raw = url.trim();
  if (!raw) return "";
  try {
    const cleaned = raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    const parts = cleaned.split("/").filter(Boolean);
    if (parts.length === 0) return "";
    if (parts[0].toLowerCase().includes("leetcode.com") || parts[0].toLowerCase().includes("hackerrank.com")) {
      if (parts[1] === "u" || parts[1] === "profile") {
        return parts[2] || "";
      }
      // Ignore non-profile paths like /problem-list/...
      if (parts[1] === "problem-list" || parts[1] === "problems" || parts[1] === "contests") {
        return "";
      }
      return parts[1] || "";
    }
    if (!raw.includes("/") && !raw.includes(" ")) {
      return raw.replace(/^@/, "");
    }
  } catch {
    // ignore malformed URL
  }
  return "";
}
