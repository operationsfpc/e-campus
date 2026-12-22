import { redirect } from "next/navigation";

/** Legacy /cam/[tab] spelling redirects to the canonical /cm/[tab] route. */
export default async function CamLegacyTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  redirect(`/cm/${tab || "overview"}`);
}
