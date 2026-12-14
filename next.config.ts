import type { NextConfig } from "next";
import pkg from "./package.json";

const nextConfig: NextConfig = {
  // Docker image (Dockerfile): .next/standalone has server.js and only the node_modules the app needs.
  output: "standalone",
  // The LOS version under the wordmark (src/lib/version.ts), read from package.json at build time.
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
};

export default nextConfig;
