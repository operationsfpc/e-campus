import { redirect } from "next/navigation";

/** /admin is an alias for the default admin tab — one entry path for every workspace. */
export default function AdminIndexPage() {
  redirect("/admin/overview");
}
