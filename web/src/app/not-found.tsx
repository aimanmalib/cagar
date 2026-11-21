"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";

export default function NotFound() {
  const { t } = useApp();
  return (
    <main className="shell narrow">
      <h1>{t("notFound.title")}</h1>
      <p className="lede">{t("notFound.body")}</p>
      <p>
        <Link className="btn" href="/" prefetch={false}>
          {t("notFound.cta")}
        </Link>
      </p>
    </main>
  );
}
