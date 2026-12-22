import { redirect } from "next/navigation";

/** /cm is an alias for the default CM tab — one entry path for every workspace. */
export default function CmIndexPage() {
  redirect("/cm/overview");
}
