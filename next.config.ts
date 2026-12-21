import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // The Docker image runs the traced server; `npm run start` needs the ordinary build.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Opened by path at runtime, so tracing does not see them.
  outputFileTracingIncludes: {
    "/**": [
      "./drizzle/**",
      "./samples/*",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/standard_fonts/**",
      "./node_modules/pdfjs-dist/wasm/**",
      "./node_modules/@napi-rs/canvas*/**",
      // The OCR worker thread and the packages it requires.
      "./node_modules/tesseract.js/src/**",
      "./node_modules/{bmp-js,is-url,regenerator-runtime,wasm-feature-detect,zlibjs}/**",
      "./node_modules/tesseract.js-core/**",
      "./node_modules/@tesseract.js-data/eng/4.0.0_best_int/**",
    ],
  },
  agentRules: false,
  poweredByHeader: false,
  // Native modules and wasm workers must load from node_modules at runtime, not from the bundle.
  serverExternalPackages: [
    "better-sqlite3",
    "pdfjs-dist",
    "@napi-rs/canvas",
    "tesseract.js",
    "tesseract.js-core",
    "exceljs",
  ],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
