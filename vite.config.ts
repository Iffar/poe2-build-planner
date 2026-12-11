import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Content-Security-Policy for the built site (GitHub Pages can't send headers,
// so it goes in a <meta>). Build-only: Vite's dev server injects inline
// scripts that a strict policy would block. Inline <style> in index.html and
// React style attributes need 'unsafe-inline' for styles; scripts stay 'self'.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

const cspMeta = (): Plugin => ({
  name: "csp-meta",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    { tag: "meta", attrs: { name: "referrer", content: "strict-origin-when-cross-origin" }, injectTo: "head-prepend" },
  ],
});

// On `vite build` we target a GitHub Pages project site served under
// https://<user>.github.io/poe2-build-planner/. Dev keeps base "/".
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/poe2-build-planner/" : "/",
  plugins: [react(), cspMeta()],
  // Stamped onto data URLs so a new deploy never pairs new code with a
  // browser-cached copy of last deploy's gems.json (Pages caches 10 min).
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  server: {
    // Localhost only: the Vite 5 dev server has known file-read issues, so
    // don't expose it to the LAN by default. Use `npm run dev -- --host` to opt in.
    port: 5173,
  },
}));
