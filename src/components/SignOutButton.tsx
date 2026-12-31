"use client";

import { useRouter } from "next/navigation";
import { ActionButton } from "@/components/buttons";
import { type Locale, t } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import { focusRing } from "@/lib/utils";

export function SignOutButton({ locale, className }: { locale: Locale; className?: string }) {
  const router = useRouter();
  return (
    <ActionButton
      className={className ?? `min-h-11 rounded-xl border border-foreground/20 px-4 ${focusRing}`}
      onAction={() => authClient.signOut().then(() => router.push("/entrar"))}
    >
      {t(locale, "account.signOut")}
    </ActionButton>
  );
}
