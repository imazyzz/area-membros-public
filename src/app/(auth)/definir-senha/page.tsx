import { PasswordForm } from "../forms";

// The URL carries the reset token; keep it out of Referer headers.
export const metadata = { referrer: "no-referrer" };

export default async function SetPasswordPage({ searchParams }: PageProps<"/definir-senha">) {
  const { token } = await searchParams;
  return <PasswordForm token={typeof token === "string" ? token : null} title="auth.setPassword.title" />;
}
