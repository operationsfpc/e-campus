import { redirect } from "next/navigation";
import { resolveSmeTab } from "@/lib/utils";

/** /sme (with optional ?tab=) resolves to the canonical /sme/[tab] URL. */
export default async function SMEPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  redirect(`/sme/${resolveSmeTab(sp?.tab)}`);
}
