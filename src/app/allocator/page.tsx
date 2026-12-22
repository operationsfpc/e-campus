import { redirect } from "next/navigation";

/** Original Demo Allocator URL redirects to the canonical /l-and-d workspace. */
export default async function LegacyAllocatorPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const tab = sp?.tab === "rules" || sp?.tab === "queue" ? `?tab=${sp.tab}` : "";
  redirect(`/l-and-d${tab}`);
}
