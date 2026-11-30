import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/hasa-:asset', destination: '/79a-:asset', permanent: false },
      { source: '/icons/hasa-:asset', destination: '/icons/79a-:asset', permanent: false },
    ];
  },
  async headers() {
    const pages = ['/', '/history', '/signin-with-chatgpt', '/verify', '/migration/verify', '/share/:path*'];
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      ],
    }, ...pages.map(source => ({
      source,
      headers: [{ key: 'Content-Security-Policy', value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'" }],
    }))];
  },
};

export default nextConfig;
