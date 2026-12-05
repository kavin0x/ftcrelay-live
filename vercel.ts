import { routes, type VercelConfig } from "@vercel/config/v1";

const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' https://*.blob.vercel-storage.com https://vercel.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export const config: VercelConfig = {
  installCommand: "bun install",
  buildCommand: "bun run build:api && cd frontend && bun run build",
  outputDirectory: "frontend/dist",
  rewrites: [
    routes.rewrite("/graphql", "/api/graphql"),
    routes.rewrite("/recordings/:path*", "/api/graphql"),
    routes.rewrite("/files/:path*", "/api/graphql"),
    routes.rewrite("/upload", "/api/graphql"),
    routes.rewrite("/((?!api/).*)", "/index.html"),
  ],
  headers: [
    routes.header("/assets/:path*", [
      { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ]),
    routes.header("/:path*", [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ]),
    routes.header("/api/:path*", [
      { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" },
    ]),
  ],
  crons: [{ path: "/api/cron", schedule: "0 13 * * *" }],
};
