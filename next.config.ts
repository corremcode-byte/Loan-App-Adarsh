import type { NextConfig } from "next";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  // Docker image (Dockerfile): .next/standalone has server.js and only the node_modules the app needs.
  output: "standalone",
  // The LOS version under the wordmark (src/lib/version.ts), read from package.json at build time.
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
  // Installable app (PWA): the service worker, the manifest and the offline page are always revalidated, so a new
  // release is seen at once (public/sw.js gets a new version per image, see Dockerfile).
  async headers() {
    const noCache = [{ key: "Cache-Control", value: "no-cache" }];
    return [
      // Search engines may list the home page and /emi-calculator only (owner, 31 Dec 2026). Everything else is private:
      // the application form, staff pages, sign-in, the APIs and the pages of other organisations (/<link name>/...).
      // Files (/_next, icons, images) carry no header.
      { source: "/:path((?!_next/|emi-calculator$)[^.]+)", headers: [{ key: "X-Robots-Tag", value: "noindex" }] },
      { source: "/sw.js", headers: noCache },
      { source: "/manifest.webmanifest", headers: [...noCache, { key: "Content-Type", value: "application/manifest+json" }] },
      { source: "/offline.html", headers: noCache },
    ];
  },
};

export default nextConfig;
