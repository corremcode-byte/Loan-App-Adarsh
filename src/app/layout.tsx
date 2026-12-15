import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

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
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-surface antialiased">
        {children}
      </body>
    </html>
  );
}
