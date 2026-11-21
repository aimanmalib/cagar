"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";
import { LangToggle } from "./LangToggle";
import { Mark } from "./Mark";

// Each later screen adds its entry here when it ships (stay, host, agent, activity).
const LINKS: { href: string; key: MessageKey }[] = [
  { href: "/", key: "nav.home" },
  { href: "/docs", key: "nav.docs" },
];

export function Header() {
  const pathname = usePathname();
  const { t } = useApp();
  return (
    <>
    <a className="skip" href="#main">
      {t("nav.skip")}
    </a>
    <header className="topbar">
      <div className="shell topbar-row">
        <Link href="/" className="brand" prefetch={false}>
          <Mark />
          <span>Cagar</span>
        </Link>
        <nav className="nav" aria-label={t("nav.main")}>
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link key={l.href} href={l.href} prefetch={false} aria-current={active ? "page" : undefined}>
                {t(l.key)}
              </Link>
            );
          })}
        </nav>
        <LangToggle />
      </div>
    </header>
    </>
  );
}
