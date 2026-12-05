import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `pg` uses Node built-ins and dynamic requires; keep it out of the bundle.
  serverExternalPackages: ["pg"],
  devIndicators: false,
  async redirects() {
    return [
      // Employees became People (#63): the tab, page and route describe the
      // surface rather than the entity.
      { source: "/admin/employees", destination: "/admin/people", permanent: true },
    ];
  },
};

export default nextConfig;
