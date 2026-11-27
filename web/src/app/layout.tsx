import { publicConfigFromEnv } from "@cagar/server";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { StatusBanner } from "@/components/StatusBanner";
import { AppProvider } from "@/lib/app-context";
import { DEFAULT_LANG, isLang, LANG_COOKIE, translate, type Lang } from "@/lib/i18n";
import { siteMetadata, siteOrigin } from "@/lib/site-meta";
import { THEME_ATTR, THEME_COOKIE, isTheme } from "@/lib/theme";
import { Providers } from "./providers";
import "./token.css";
import "./globals.css";
import "./home.css";
import "./home-sections.css";
import "./stay.css";
import "./host.css";
import "./agent.css";

// Figtree and Geist Mono (SIL OFL, licences beside the files), served from this site: the faces token.css names (ADR 0038).
const sans = localFont({ src: "./fonts/figtree-latin.woff2", weight: "300 900", variable: "--font-figtree", display: "swap" });
const mono = localFont({ src: "./fonts/geist-mono-latin.woff2", weight: "100 900", variable: "--font-geist-mono", display: "swap" });

async function currentLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : DEFAULT_LANG;
}

/** The visitor's theme choice as the token.css attribute value; none = follow the system. */
async function chosenTheme(): Promise<string | undefined> {
  const v = (await cookies()).get(THEME_COOKIE)?.value;
  return isTheme(v) ? THEME_ATTR[v] : undefined;
}

export async function generateMetadata(): Promise<Metadata> {
  const lang = await currentLang();
  const text = { title: translate(lang, "meta.title"), description: translate(lang, "meta.description"), lang };
  return siteMetadata(text, siteOrigin(await headers()));
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await currentLang();
  const config = publicConfigFromEnv();
  const tema = await chosenTheme();
  // The theme switch changes data-tema on the client after hydration; React must not treat that as a mismatch.
  return (
    <html lang={lang} className={`${sans.variable} ${mono.variable}`} data-tema={tema} suppressHydrationWarning>
      <body>
        <AppProvider lang={lang} config={config}>
          <Providers>
            <Header />
            <StatusBanner />
            <div id="main" className="page">
              {children}
            </div>
            <Footer />
          </Providers>
        </AppProvider>
      </body>
    </html>
  );
}
