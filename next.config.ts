import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker image (Dockerfile): .next/standalone has server.js and only the node_modules the app needs.
  output: "standalone",
};

export default nextConfig;
