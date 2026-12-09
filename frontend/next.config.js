/** @type {import('next').NextConfig} */

const HUB = process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001'

// ResourceHub-only routes that don't exist in the main app.
// Requests to these paths are proxied to the ResourceHub dev server.
const hubPaths = [
  '/resources',
  '/search-all',
  '/community',
  '/campus',
  '/spot-guides',
  '/help-us-rate',
  '/vouch',
  '/organizations',
  '/my-resources',
  '/notifications',
  '/orders',
  '/shop',
  '/verify',
  '/visuals',
  '/themes.css',
]

const nextConfig = {
  reactStrictMode: true,
  typescript: {
    // Type errors fail the build (the code type-checks clean since 11 Oct 2026).
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  experimental: {
    // One-click sign-up's server robot (app/api/me/signups/robot) runs a real
    // browser: these stay as installed, not bundled.
    serverComponentsExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || 'http://localhost:8000',
    NEXT_PUBLIC_SERVICE_HUB_URL: process.env.NEXT_PUBLIC_SERVICE_HUB_URL || 'http://localhost:3001',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
  async rewrites() {
    // Development only. On the live sites ResourceHub has its own address, and a page passed through
    // here would miss its own scripts and styles.
    if (process.env.NODE_ENV !== 'development') return []
    return hubPaths.flatMap((p) => [
      { source: p, destination: `${HUB}${p}` },
      { source: `${p}/:path*`, destination: `${HUB}${p}/:path*` },
    ])
  },
  webpack: (config, { dev }) => {
    if (dev) {
      config.watchOptions = {
        ignored: ['**/node_modules/**', '**/.git/**'],
        poll: 1000,
      }
    }
    return config
  },
}

module.exports = nextConfig
