// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  css: ["~/assets/css/main.css"],
  runtimeConfig: {
    public: {
      socketUrl: process.env.SOCKET_URL || "http://localhost:5002",
      batteryVoltage: 11.8,
      api: process.env.API_URL || "http://localhost:5002",
    },
  },
  modules: ["@pinia/nuxt", "@vite-pwa/nuxt"],
  pwa: {
    registerType: "autoUpdate",
    includeManifestIcons: false,
    manifest: {
      name: "nuxt-app",
      short_name: "nuxt-app",
      lang: "en",
      start_url: "/?standalone=true",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#000000",
      icons: [64, 120, 144, 152, 192, 384, 512].map((size) => ({
        src: "/icon.png",
        type: "image/png",
        sizes: `${size}x${size}`,
        purpose: "any maskable",
      })),
    },
    generateSW: {
      clientsClaim: true,
      skipWaiting: true,
      globPatterns: [],
      navigateFallback: null,
      runtimeCaching: [
        {
          urlPattern: /^https?:\/\/[^/]+\/(?:$|dashboard(?:\/.*)?$)/,
          handler: "NetworkFirst",
          options: {
            cacheName: "pages",
            cacheableResponse: { statuses: [200] },
          },
        },
        {
          urlPattern: /\.(?:css|js|mjs|worker)(?:\?.*)?$/,
          handler: "StaleWhileRevalidate",
          options: {
            cacheName: "assets",
            cacheableResponse: { statuses: [200] },
          },
        },
        {
          urlPattern: /\.(?:png|jpe?g|svg|gif|webp|ico|avif)(?:\?.*)?$/i,
          handler: "CacheFirst",
          options: {
            cacheName: "images",
            cacheableResponse: { statuses: [200] },
            expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 30 },
          },
        },
      ],
    },
  },
  app: {
    head: {
      link: [
        { rel: "manifest", href: "/manifest.webmanifest" },
        { rel: "shortcut icon", href: "/icon.png" },
        { rel: "apple-touch-icon", href: "/icon.png", sizes: "512x512" },
      ],
      meta: [
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-title", content: "nuxt-app" },
        { name: "theme-color", content: "#000000" },
      ],
    },
  },
  postcss: {
    plugins: {
      tailwindcss: {},
      autoprefixer: {},
    },
  },
  ssr: false,
  devtools: { enabled: true },
});
