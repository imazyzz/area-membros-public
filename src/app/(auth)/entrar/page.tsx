import { onAdminHost } from "@/server/product";
import { SignInForm } from "../forms";

export default async function SignInPage({ searchParams }: PageProps<"/entrar">) {
  const { bloqueado } = await searchParams;
  return <SignInForm blocked={bloqueado === "1"} forgot={!(await onAdminHost())} />;
}
