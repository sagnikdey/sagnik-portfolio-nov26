import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Private résumé sources are read at runtime by the owner-only PDF route.
  outputFileTracingIncludes: { "/api/analytics/campaigns/[id]/pdf": ["./private/resumes/**"] },
  partialPrefetching: true,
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
