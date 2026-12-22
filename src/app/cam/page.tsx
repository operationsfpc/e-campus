import { redirect } from "next/navigation";

/** Legacy /cam spelling keeps working as a canonical redirect to /cm. */
export default function CamLegacyPage() {
  redirect("/cm/overview");
}
