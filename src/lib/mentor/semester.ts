// Pure semester/class helpers extracted from MentorDashboard (Slice 9).
// Closure-bound helpers that read subjectsList/coursesList or caches stay in
// MentorDashboard until that state moves into a hook.
import { getServerNow } from "@/lib/serverTime";

  export const getShortSemLabel = (semStr: string): string => {
    if (!semStr) return "";
    const s = semStr.toLowerCase();
    if (s.includes("vi") || s.includes("6")) return "Sem VI";
    if (s.includes("iv") || s.includes("4")) return "Sem IV";
    if (s.includes("v") || s.includes("5")) return "Sem V";
    if (s.includes("iii") || s.includes("3")) return "Sem III";
    if (s.includes("ii") || s.includes("2")) return "Sem II";
    if (s.includes("i") || s.includes("1")) return "Sem I";
    return semStr;
  };

  export const getYearForClass = (classGroup?: string) => {
    if (!classGroup) return "";
    const cg = classGroup.toLowerCase();

    // 1. Check explicit semester numbers
    if (cg.includes("sem vi") || cg.includes("sem 6") || cg.includes("semester vi") || cg.includes("semester 6")) return "3rd Year";
    if (cg.includes("sem v") || cg.includes("sem 5") || cg.includes("semester v") || cg.includes("semester 5")) return "3rd Year";
    if (cg.includes("sem iv") || cg.includes("sem 4") || cg.includes("semester iv") || cg.includes("semester 4")) return "2nd Year";
    if (cg.includes("sem iii") || cg.includes("sem 3") || cg.includes("semester iii") || cg.includes("semester 3")) return "2nd Year";
    if (cg.includes("sem ii") || cg.includes("sem 2") || cg.includes("semester ii") || cg.includes("semester 2")) return "1st Year";
    if (cg.includes("sem i") || cg.includes("sem 1") || cg.includes("semester i") || cg.includes("semester 1")) return "1st Year";

    // 2. Check by cohort year in parentheses (dynamic calculation)
    const batchMatch = cg.match(/(20\d{2})\s*[-–]\s*(20\d{2})/);
    if (batchMatch) {
      const batchStart = parseInt(batchMatch[1], 10);
      const batchEnd = parseInt(batchMatch[2], 10);
      // Authoritative server-calibrated time (prevents mobile clock manipulation)
    const now = getServerNow();
      const academicYear = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
      const yearLabels = ["1st Year", "2nd Year", "3rd Year", "4th Year"];
      const maxYear = Math.max(1, batchEnd - batchStart);
      const yearOfStudy = academicYear - batchStart + 1;
      return yearLabels[Math.min(Math.max(yearOfStudy, 1), maxYear) - 1] ?? "";
    }

    // 3. Fallback to explicit year strings and Roman numeral prefixes (e.g. III BCA, II BCA)
    if (cg.includes("3rd year") || cg.includes("3rdyr") || cg.includes("3rd yr") || cg.includes("3nd year") || cg.includes("3ndyr") || cg.startsWith("iii ") || cg.startsWith("iii-") || cg.includes(" iii ") || cg.endsWith(" iii")) return "3rd Year";
    if (cg.includes("2nd year") || cg.includes("2ndyr") || cg.includes("2nd yr") || cg.startsWith("ii ") || cg.startsWith("ii-") || cg.includes(" ii ") || cg.endsWith(" ii")) return "2nd Year";
    if (cg.includes("1st year") || cg.includes("1styr") || cg.includes("1st yr") || cg.includes("1nd year") || cg.includes("1ndyr") || cg.startsWith("i ") || cg.startsWith("i-") || cg.includes(" i ") || cg.endsWith(" i")) return "1st Year";
    if (cg.includes("4th year") || cg.includes("4thyr") || cg.includes("4th yr") || cg.startsWith("iv ") || cg.startsWith("iv-") || cg.includes(" iv ") || cg.endsWith(" iv")) return "4th Year";

    return "";
  };
