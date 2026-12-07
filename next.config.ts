import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow access from local network devices
  allowedDevOrigins: ['192.168.86.250'],
};

export default nextConfig;
