import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ToastRegion } from "@/components/ui/Toast";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { PWA_THEME_COLOR } from "@/lib/pwa";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  // Browser tab: "<Page> - LOS" (pages set their own title; the home page is absolute, being in this segment).
  title: { default: "LOS", template: "%s - LOS" },
  description: "Apply for personal and secured loans with easy online process",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: the pre-paint script may add the `dark` class before React hydrates.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Light / Dark (lib/theme.ts): set the saved theme before the first paint, so a dark page never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Correm installable app (PWA): public/manifest.webmanifest, public/sw.js (static build files + offline page
            only, never /api), public/pwa/pwa.js (registers it, "New version available - Reload"). The home-screen
            icon on iPhone stays app/apple-icon.png (Next adds that link itself). */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content={PWA_THEME_COLOR} />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="LOS" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="application-name" content="LOS · Correm" />
        <script src="/pwa/pwa.js" defer />
      </head>
      <body className="min-h-screen bg-page text-foreground antialiased">
        {children}
        <ToastRegion />
      </body>
    </html>
  );
}
