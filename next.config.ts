import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The database on this computer (src/lib/sql.ts): loaded from node_modules at run time, never bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: {
    // A long report saves in one go: 20 sections of formatted text can pass the
    // default 1 MB. Vercel takes up to 4.5 MB per request.
    serverActions: { bodySizeLimit: "4mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
