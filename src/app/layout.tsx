import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ToastRegion } from "@/components/ui/Toast";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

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
      </head>
      <body className="min-h-screen bg-page text-foreground antialiased">
        {children}
        <ToastRegion />
      </body>
    </html>
  );
}
