"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { useApp } from "@/lib/app-context";
import { NetworkProvider, useNetwork } from "@/lib/network";
import { wagmiConfig } from "@/lib/wagmi";

// RainbowKit takes literal colors; these are --held and --radius from globals.css.
const theme = lightTheme({ accentColor: "#2f3fa8", borderRadius: "medium" });
const WALLET_LOCALE = { en: "en-US", ms: "ms-MY" } as const;

/** Connect the wallet to the app's network, in the app's language. */
function RainbowKit({ children }: { children: ReactNode }) {
  const { net } = useNetwork();
  const { lang } = useApp();
  return (
    <RainbowKitProvider initialChain={net.chain} locale={WALLET_LOCALE[lang]} theme={theme} appInfo={{ appName: "Cagar" }}>
      {children}
    </RainbowKitProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <NetworkProvider>
          <RainbowKit>{children}</RainbowKit>
        </NetworkProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
