import { redirect } from "next/navigation";

/** Legacy /l-d spelling redirects to the canonical /l-and-d workspace. */
export default async function LdHyphenPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const tab = sp?.tab === "rules" || sp?.tab === "queue" ? `?tab=${sp.tab}` : "";
  redirect(`/l-and-d${tab}`);
}
