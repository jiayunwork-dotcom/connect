import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import svgrPlugin from 'vite-plugin-svgr';
import { sentryVitePlugin } from '@sentry/vite-plugin';

import {
  SENTRY_SOURCEMAP_IGNORE,
  stripProductionSourcemaps,
} from './config/build/sourcemaps';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const isProduction = mode === 'production';
  const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

  // The upload plugin is only wired up for production builds that actually
  // have an auth token. Without a token no upload plugin is created at all,
  // so a build with no SENTRY_AUTH_TOKEN performs zero upload calls.
  let sentryPlugin;
  if (isProduction && sentryAuthToken) {
    sentryPlugin = sentryVitePlugin({
      authToken: sentryAuthToken,
      org: 'moretore',
      project: 'stable',
      // SENTRY_RELEASE groups uploads from repeated releases; the runtime
      // release reported by the SDK still comes from VITE_APP_GIT_SHA.
      release: {
        name: process.env.SENTRY_RELEASE,
      },
      sourcemaps: {
        ignore: SENTRY_SOURCEMAP_IGNORE,
        // Maps are uploaded for debugging but never published in dist/.
        filesToDeleteAfterUpload: ['**/*.map'],
      },
    });
  }

  return {
    build: {
      // Required for Sentry: generate maps during the build so they can be
      // uploaded; the production stripper removes them from the shipped output.
      sourcemap: true,
      rollupOptions: {
        output: {
          // Stable, content-hash-free asset names. Repeated releases (for
          // example two builds uploaded under one SENTRY_RELEASE) keep the
          // same chunk filenames, so a frame's generated location stays
          // comparable across builds while the per-build debug IDs keep the
          // uploaded source maps distinct.
          ...(isProduction ? {
            entryFileNames: 'assets/[name].js',
            chunkFileNames: 'assets/[name].js',
            assetFileNames: 'assets/[name].[ext]',
          } : {}),
        },
      },
    },
    plugins: [
      // TODO: compression plugin
      react(),
      VitePWA({
        workbox: {
          globPatterns: ['**/*.{js,css,html,png,webp,svg,ico}'],
          // Source maps are debugging artifacts, never precache entries.
          globIgnores: ['**/*.map'],
          // TODO: revisit, throw error during build if too large?
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          // Development keeps local service worker maps; production strips them.
          sourcemap: true,
        },
      }),
      svgrPlugin(),
      sentryPlugin,
      isProduction && stripProductionSourcemaps(),
    ].filter(Boolean),
    optimizeDeps: {
      esbuildOptions: {
        // Node.js global to browser globalThis
        // Required for Material UI v1
        define: {
          global: 'globalThis',
        },
      },
    },
  };
});
