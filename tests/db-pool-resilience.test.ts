import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const poolQuery = vi.fn();
const poolEnd = vi.fn();
const poolOn = vi.fn();
const poolConfigs: any[] = [];

vi.mock("pg", () => ({
  default: {
    Pool: class MockPool {
      constructor(config: any) {
        poolConfigs.push(config);
      }
      query = poolQuery;
      end = poolEnd;
      on = poolOn;
      connect = vi.fn(async () => ({
        query: vi.fn(),
        release: vi.fn(),
      }));
    },
  },
}));

async function freshDbModule(): Promise<typeof import("../src/lib/db")> {
  vi.resetModules();
  (globalThis as any).__fpDbInstance = undefined;
  (globalThis as any).__fpDbPromise = undefined;
  return import("../src/lib/db");
}

beforeEach(() => {
  poolQuery.mockReset();
  poolEnd.mockReset().mockResolvedValue(undefined);
  poolOn.mockReset();
  poolConfigs.length = 0;
  process.env.DATABASE_URL = "postgresql://postgres:pw@db.abcdefghij.supabase.co:5432/postgres";
});

afterEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.PG_POOL_MAX;
  delete process.env.VERCEL;
  vi.unstubAllEnvs();
});

describe("pg-pool resilience and fail-fast behavior", () => {
  it("enables TCP keepAlive, client query_timeout, and sizes persistent servers to 15 while keeping serverless at 5", async () => {
    vi.stubEnv("NODE_ENV", "production");
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    await (await freshDbModule()).getDb();
    expect(poolConfigs[0]).toMatchObject({
      max: 15,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      query_timeout: 60000,
    });

    process.env.VERCEL = "1";
    await (await freshDbModule()).getDb();
    expect(poolConfigs[1].max).toBe(5);
  });

  it("fails fast without retrying when pg-pool rejects with pool wait timeout", async () => {
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    const db = await (await freshDbModule()).getDb();
    poolQuery.mockReset();
    poolQuery.mockRejectedValue(new Error("timeout exceeded when trying to connect"));

    await expect(db.get("SELECT * FROM colleges LIMIT 1")).rejects.toThrow(/timeout exceeded/i);
    expect(poolQuery).toHaveBeenCalledTimes(1);
  });

  it("still retries transient socket termination errors on reads", async () => {
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    const db = await (await freshDbModule()).getDb();
    poolQuery.mockReset();
    poolQuery
      .mockRejectedValueOnce(new Error("Connection terminated unexpectedly"))
      .mockResolvedValueOnce({ rows: [{ id: "c1" }], rowCount: 1 });

    await expect(db.get("SELECT * FROM colleges WHERE id = ?", "c1")).resolves.toMatchObject({ id: "c1" });
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("rethrows pool wait timeout from multiQuery without exploding into per-slice queries", async () => {
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    const db = await (await freshDbModule()).getDb();
    poolQuery.mockReset();
    poolQuery.mockRejectedValue(new Error("timeout exceeded when trying to connect"));

    await expect(
      db.multiQuery([
        { sql: "SELECT * FROM colleges", params: [] },
        { sql: "SELECT * FROM mentors", params: [] },
        { sql: "SELECT * FROM students", params: [] },
      ])
    ).rejects.toThrow(/timeout exceeded/i);

    expect(poolQuery).toHaveBeenCalledTimes(1);
  });
});
