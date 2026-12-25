const mediaBaseUrl = process.env.MEDIA_PUBLIC_BASE_URL?.trim();
let mediaHostname = null;
if (mediaBaseUrl) {
  try {
    mediaHostname = new URL(mediaBaseUrl).hostname;
  } catch {
    mediaHostname = null;
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Force synchronous <head> metadata on all routes (including dynamic generateMetadata)
  // so crawlers, curl/HTTP checks, and Lighthouse see <title>, description, and canonical in initial HTML.
  htmlLimitedBots: /.*/,
  transpilePackages: ['@nava/domain', '@nava/shared', '@nava/db'],
  serverExternalPackages: ['sharp', 'pdf-lib', 'fontkit'],
  outputFileTracingIncludes: {
    '/api/orders/[orderNumber]/invoice': ['./assets/fonts/**/*'],
    '/api/cron/process-notifications': ['./assets/fonts/**/*'],
    '/api/admin/orders/[id]/verify-payment': ['./assets/fonts/**/*'],
    '/api/admin/orders/[id]/cod-remittance': ['./assets/fonts/**/*'],
    '/api/admin/orders/[id]/resend-notification': ['./assets/fonts/**/*'],
    '/api/admin/orders/[id]': ['./assets/fonts/**/*'],
    '/api/admin/orders/[id]/refund': ['./assets/fonts/**/*'],
    '/api/orders/[orderNumber]/cancel': ['./assets/fonts/**/*'],
    '/api/orders/[orderNumber]/cancel-request': ['./assets/fonts/**/*'],
    '/api/orders/[orderNumber]/contact-email': ['./assets/fonts/**/*'],
  },
  experimental: {
    middlewareClientMaxBodySize: '20mb',
  },
  ...(mediaHostname ? { env: { NEXT_PUBLIC_MEDIA_HOSTNAME: mediaHostname } } : {}),
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      ...(mediaHostname
        ? [
            {
              protocol: 'https',
              hostname: mediaHostname,
            },
          ]
        : []),
    ],
  },
  async headers() {
    const globalHeaders = [
      {
        key: 'X-Frame-Options',
        value: 'DENY',
      },
      {
        key: 'Content-Security-Policy',
        value: "frame-ancestors 'none'",
      },
      {
        key: 'X-Content-Type-Options',
        value: 'nosniff',
      },
      {
        key: 'Referrer-Policy',
        value: 'strict-origin-when-cross-origin',
      },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=()',
      },
    ];

    if (process.env.NODE_ENV === 'production') {
      globalHeaders.push({
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000',
      });
    }

    return [
      {
        source: '/(.*)',
        headers: globalHeaders,
      },
      {
        source: '/orders/:path*',
        headers: [
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
        ],
      },
      {
        source: '/api/orders/:path*',
        headers: [
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
        ],
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: '/nava-bridal-edit-2026.pdf',
          destination: '/api/lookbook/download',
        },
      ],
    };
  },
};

export default nextConfig;
