import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  output: 'standalone',
  async redirects() {
    return [{ source: '/signup', destination: '/register', permanent: false }]
  },
};

export default nextConfig;
