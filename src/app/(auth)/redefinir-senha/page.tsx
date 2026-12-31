import { PasswordForm } from "../forms";

// The URL carries the reset token; keep it out of Referer headers.
export const metadata = { referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/redefinir-senha">) {
  const { token } = await searchParams;
  return <PasswordForm token={typeof token === "string" ? token : null} title="auth.reset.title" />;
}
