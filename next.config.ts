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
      // The evidence register became the Session report (#147–#152): the stored
      // record is named for what it reports on. Old links and bookmarks are kept
      // as permanent redirects into the new addresses.
      { source: "/evidence/:sessionId", destination: "/sessions/:sessionId", permanent: true },
      {
        source: "/admin/questions/:key/evidence",
        destination: "/admin/questions/:key/sessions",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
