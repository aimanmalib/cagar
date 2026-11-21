"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";

export function BadHoldId() {
  const { t } = useApp();
  return (
    <main className="shell narrow receipt">
      <p className="kicker">{t("receipt.title")}</p>
      <p className="note-warn" role="status">{t("receipt.badId")}</p>
      <Link href="/" prefetch={false}>{t("notFound.cta")}</Link>
    </main>
  );
}
