import type { NextConfig } from 'next'

// Browser API-г зөвхөн /api/*-аар (нэг origin) дуудна → httpOnly cookie first-party, CORS хэрэггүй.
const API_ORIGIN = (process.env.API_ORIGIN ?? 'http://localhost:4000').replace(/\/$/, '')

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Home директор дахь өөр lockfile-ийг workspace root гэж андуурахаас сэргийлнэ.
  turbopack: { root: process.cwd() },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` }]
  },
}

export default nextConfig
