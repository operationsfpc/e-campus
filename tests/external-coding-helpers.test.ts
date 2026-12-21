import { describe, expect, it } from "vitest";
import {
  cleanRegNo,
  extractCodingUsername,
  normalizeCollegeKey,
} from "@/lib/externalCodingDb";

describe("externalCodingDb helpers", () => {
  it("normalizes college aliases including Kamraj typo", () => {
    expect(normalizeCollegeKey("Clg_KAMRAJ")).toBe("Kamaraj");
    expect(normalizeCollegeKey("Kamaraj College")).toBe("Kamaraj");
    expect(normalizeCollegeKey("SDNBVCW")).toBe("SDNB");
  });

  it("cleans register numbers consistently", () => {
    expect(cleanRegNo(" 2508-2100 4020 ")).toBe("250821004020");
    expect(cleanRegNo(null)).toBe("");
  });

  it("extracts LeetCode and HackerRank usernames from profile URLs and ignores problem-list links", () => {
    expect(extractCodingUsername("https://leetcode.com/u/Daffrin05/")).toBe("Daffrin05");
    expect(extractCodingUsername("https://www.hackerrank.com/profile/daffrin05")).toBe("daffrin05");
    expect(extractCodingUsername("https://leetcode.com/problem-list/d8wadz5i/")).toBe("");
    expect(extractCodingUsername("@antojegan2809")).toBe("antojegan2809");
  });
});
