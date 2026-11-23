import { publicConfigFromEnv } from "@cagar/server";
import type { Metadata } from "next";
import { IBM_Plex_Mono, Schibsted_Grotesk } from "next/font/google";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { StatusBanner } from "@/components/StatusBanner";
import { AppProvider } from "@/lib/app-context";
import { DEFAULT_LANG, isLang, LANG_COOKIE, translate, type Lang } from "@/lib/i18n";
import { siteMetadata, siteOrigin } from "@/lib/site-meta";
import { Providers } from "./providers";
import "./globals.css";
import "./stay.css";
import "./host.css";
import "./agent.css";

const sans = Schibsted_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-sans", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono-face", display: "swap" });

async function currentLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : DEFAULT_LANG;
}

export async function generateMetadata(): Promise<Metadata> {
  const lang = await currentLang();
  const text = { title: translate(lang, "meta.title"), description: translate(lang, "meta.description"), lang };
  return siteMetadata(text, siteOrigin(await headers()));
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await currentLang();
  const config = publicConfigFromEnv();
  return (
    <html lang={lang} className={`${sans.variable} ${mono.variable}`}>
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
