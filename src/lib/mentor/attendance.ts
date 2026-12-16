// Pure slot-time parsing helpers extracted from MentorDashboard (Slice 9).
import { getServerNow } from "@/lib/serverTime";

  // Parse the START time from a slot time string (e.g. "8.20 AM - 9.10 AM", "9.00 A.M to 10.00 A.M")
  export const parseSlotStartTime = (timeStr: string): Date | null => {
    const match = timeStr.match(/(\d{1,2})[.:]\s*(\d{2})\s*(A\.?M\.?|P\.?M\.?)/i);
    if (!match) return null;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const period = match[3].replace(/\./g, "").toUpperCase();
    if (period === "PM" && hours !== 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;
    // Authoritative server-calibrated time (prevents mobile clock manipulation)
    const now = getServerNow();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0);
  };

  export const parseSlotStartTimeForDate = (timeStr: string, dateStr: string): Date | null => {
    const match = timeStr.match(/(\d{1,2})[.:]\s*(\d{2})\s*(A\.?M\.?|P\.?M\.?)/i);
    if (!match) return null;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const period = match[3].replace(/\./g, "").toUpperCase();
    if (period === "PM" && hours !== 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;

    let year = new Date().getFullYear();
    let month = new Date().getMonth();
    let day = new Date().getDate();

    if (dateStr.includes("-")) {
      const parts = dateStr.split("-");
      if (parts.length === 3) {
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10) - 1;
        day = parseInt(parts[2], 10);
      }
    } else {
      const parts = dateStr.split(" ");
      if (parts.length >= 2) {
        day = parseInt(parts[0], 10);
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const mName = parts[1].substring(0, 3);
        const mIdx = monthNames.findIndex(m => m.toLowerCase() === mName.toLowerCase());
        if (mIdx !== -1) month = mIdx;
        if (parts.length >= 3) year = parseInt(parts[2], 10);
      }
    }

    return new Date(year, month, day, hours, minutes, 0);
  };

  export const parseSlotEndTimeForDate = (timeStr: string, dateStr: string): Date | null => {
    const regex = /(\d{1,2})[.:]\s*(\d{2})\s*(A\.?M\.?|P\.?M\.?)?/gi;
    const matches = Array.from(timeStr.matchAll(regex));
    if (!matches || matches.length === 0) return null;

    const targetMatch = matches.length >= 2 ? matches[1] : matches[0];
    let hours = parseInt(targetMatch[1], 10);
    const minutes = parseInt(targetMatch[2], 10);
    const periodStr = targetMatch[3] || (matches.length >= 2 && matches[0][3] ? matches[0][3] : "");
    const period = periodStr ? periodStr.replace(/\./g, "").toUpperCase() : "";
    if (period === "PM" && hours !== 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;

    let year = new Date().getFullYear();
    let month = new Date().getMonth();
    let day = new Date().getDate();

    if (dateStr.includes("-")) {
      const parts = dateStr.split("-");
      if (parts.length === 3) {
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10) - 1;
        day = parseInt(parts[2], 10);
      }
    } else {
      const parts = dateStr.split(" ");
      if (parts.length >= 2) {
        day = parseInt(parts[0], 10);
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const mName = parts[1].substring(0, 3);
        const mIdx = monthNames.findIndex(m => m.toLowerCase() === mName.toLowerCase());
        if (mIdx !== -1) month = mIdx;
        if (parts.length >= 3) year = parseInt(parts[2], 10);
      }
    }

    const parsedDate = new Date(year, month, day, hours, minutes, 0);
    if (matches.length === 1) {
      return new Date(parsedDate.getTime() + 55 * 60 * 1000);
    }
    return parsedDate;
  };
