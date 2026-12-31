import { notFound } from "next/navigation";
import { requireAdmin } from "@/server/session";

// Unknown admin paths: non-admins get the same 404 as everywhere else; admins too, after the check.
export default async function AdminCatchAll() {
  await requireAdmin();
  notFound();
}
