import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

/**
 * Production builds carry a Content-Security-Policy `<meta>` so the web build is protected
 * even where the host sets no headers (the desktop app also has its own policy in
 * tauri.conf.json; keep the two in step). The one inline script (theme, applied before
 * first paint) is allowed by hash, so `script-src` needs no `'unsafe-inline'`.
 * `connect-src` allows https because the web build fetches link previews on request.
 * Not applied in dev: Vite's HMR client is inline.
 */
export function cspMeta(html: string): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1] ?? "").digest("base64")}'`,
  );
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https: ipc: http://ipc.localhost",
    "frame-src https://www.youtube-nocookie.com blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; ");
  return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
}

const webCsp = (): Plugin => ({ name: "base-web-csp", apply: "build", transformIndexHtml: { order: "post", handler: cspMeta } });

export default defineConfig({
  plugins: [react(), webCsp()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  clearScreen: false,
  server: { strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2023",
    sourcemap: false,
    // Keep vendor code in a stable chunk so app updates don't bust it.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) return "react";
          if (id.includes("node_modules/@radix-ui")) return "radix";
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    setupFiles: ["tests/unit/setup.ts"],
  },
});
