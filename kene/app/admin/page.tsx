import { redirect } from "next/navigation";

export default function AdminEntryPage() {
  redirect("/?view=admin");
}
