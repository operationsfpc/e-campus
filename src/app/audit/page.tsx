import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionFromRequest } from "@/lib/api-auth";
import { normalizeRole } from "@/lib/authGuard";

/**
 * /audit lands on the signed-in role's audit workspace. The role comes from the
 * verified session (not localStorage), so a stale browser key can't send a KAM to
 * the CM audit view or vice versa.
 */
export default async function AuditRedirectPage() {
  const store = await cookies();
  const cookieHeader = store.getAll().map((c) => `${c.name}=${c.value}`).join("; ");
  let role = "";
  try {
    const request = new Request("http://internal/audit", { headers: { cookie: cookieHeader } });
    const session = await getSessionFromRequest(request);
    role = session?.role ? normalizeRole(session.role) : "";
  } catch {
    role = "";
  }
  if (!role) redirect("/");
  redirect(role === "kam" ? "/kam/audit" : "/cm/audit");
}
