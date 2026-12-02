import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // QA only: NEXT_STANDALONE=1 builds a self-contained server with exactly the traced files, like Vercel.
  ...(process.env.NEXT_STANDALONE ? { output: "standalone" as const } : {}),
  serverExternalPackages: ["@react-pdf/renderer", "pdfkit", "exceljs"],
  // pdfkit loads its built-in fonts (Helvetica…) with a dynamic require that the file tracer cannot see.
  // Without this, every PDF fails on Vercel with "Cannot load the standard font Helvetica".
  outputFileTracingIncludes: {
    "/api/pdf/**": ["./node_modules/pdfkit/js/standard-fonts/**", "./node_modules/pdfkit/js/data/**"],
    // exceljs (Excel import on the settings pages) pulls in generator-function and async-function, whose "module-sync" entry
    // (require.mjs) is not traced; without it /settings, /settings/users and /settings/data return 500.
    "/**": ["./node_modules/generator-function/**", "./node_modules/async-function/**"],
  },
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
