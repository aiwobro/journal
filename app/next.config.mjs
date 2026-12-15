import { withPayload } from '@payloadcms/next/withPayload'

const config = withPayload({
  poweredByHeader: false,
  // Published photos can be withdrawn; never serve them from a stale image optimizer cache.
  images: { unoptimized: true },
  experimental: {
    cpus: 1,
    webpackMemoryOptimizations: true,
    webpackBuildWorker: true,
    parallelServerCompiles: false,
    parallelServerBuildTraces: false,
  },
  webpack(config, { dev }) {
    if (!dev) {
      config.parallelism = 2
      config.cache = false
    }
    return config
  },
  // Local staging is not intended for indexing.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }]
  },
})

// Only the admin SSR theme depends on Payload's color-scheme client hints.
// Critical-CH otherwise makes Chromium restart the first reader request.
export default {
  ...config,
  async headers() {
    const rules = await config.headers()
    return rules.map(rule => {
      const themeOnly = rule.source === '/:path*' && rule.headers.length > 0 &&
        rule.headers.every(({key, value}) =>
          ['Accept-CH', 'Vary', 'Critical-CH'].includes(key) && value === 'Sec-CH-Prefers-Color-Scheme')
      return themeOnly ? { ...rule, source: '/admin/:path*' } : rule
    })
  },
}
