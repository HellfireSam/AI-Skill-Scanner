import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `pg` uses Node built-ins and dynamic requires; keep it out of the bundle.
  serverExternalPackages: ["pg"],
  devIndicators: false,
};

export default nextConfig;
