import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Exclude native modules from client-side bundling
  serverExternalPackages: ['better-sqlite3', 'node-cron'],
};

export default nextConfig;
