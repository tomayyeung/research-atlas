import type { NextConfig } from "next";

// Images up to 25 MB are uploaded through Server Actions (brief §8). PDFs (M3, up to 50 MB)
// will go straight to Supabase Storage with signed upload URLs instead.
const UPLOAD_LIMIT = "26mb";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: { bodySizeLimit: UPLOAD_LIMIT },
    proxyClientMaxBodySize: UPLOAD_LIMIT,
  },
  serverExternalPackages: ["sharp"],
};

export default nextConfig;
