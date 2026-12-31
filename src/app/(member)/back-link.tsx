import Link from "next/link";
import { type Locale, t } from "@/i18n";
import { focusRing } from "@/lib/utils";

export const BackLink = ({ locale }: { locale: Locale }) => (
  <Link href="/" className={`inline-flex min-h-11 items-center text-sm text-foreground/70 ${focusRing}`}>
    ← {t(locale, "module.back")}
  </Link>
);
