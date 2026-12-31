import { notFound } from "next/navigation";
import { onAdminHost } from "@/server/product";
import { ForgotForm } from "../forms";

// Admins have no self-service password reset (see hooks in src/server/auth.ts).
export default async function ForgotPage() {
  if (await onAdminHost()) notFound();
  return <ForgotForm />;
}
