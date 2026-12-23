import type { NextConfig } from "next";

// Images up to 25 MB are uploaded through Server Actions (brief §8). PDFs (up to 50 MB) go
// straight to Supabase Storage with signed upload URLs instead.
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
  // PDF.js runs unbundled on the server (text extraction); it loads its worker module at runtime.
  serverExternalPackages: ["sharp", "pdfjs-dist"],
};

export default nextConfig;
