import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

// https://vitejs.dev/config/
export default defineConfig({
  // This changes the out put dir from dist to build
  // comment this out if that isn't relevant for your project
  build: {
    // outDir: "build",
    // Do not emit source maps into dist. They would be published with the site.
    sourcemap: false,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        // Only group libraries every page needs. Page-specific libraries
        // (zod) stays in the lazy chunks that use it, so the
        // home page does not preload code it never runs.
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom', 'react-helmet-async'],
          'supabase': ['@supabase/supabase-js'],
        },
      },
    },
  },
  plugins: [tsconfigPaths(), react()],
  server: {
    port: 4028,
    // No host: bind localhost only (Vite default). host: "0.0.0.0"
    // exposed the dev server to the whole LAN, which is the
    // precondition for the Vite dev-server advisories in issue #133
    // (incl. CVE-2026-140097 against network-exposed dev servers).
    // Pass --host explicitly for a one-off LAN test, never by default.
    strictPort: true
  }
});