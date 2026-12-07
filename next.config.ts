import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Exclude native modules from client-side bundling
  serverExternalPackages: ['better-sqlite3', 'node-cron'],
  // Allow access from local network devices
  allowedDevOrigins: ['192.168.86.250'],
};

export default nextConfig;
