import Head from 'next/head'
import type { AppProps } from 'next/app'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ToastProvider } from '@/components/Toast'
import { BowlAuthProvider } from '@/lib/bowls/auth'
import { BOWL_NAME, BOWL_SHARE } from '@/lib/bowls/constants'
import ReinstallPrompt from '@/components/ReinstallPrompt'

/**
 * The frame every /bowls page renders in — the Bowl Pick'em's own app.
 *
 * Its own sign-in (bowl players), its own title and home-screen icon, and its
 * own manifest, so installing from a bowl page puts a separate "Bowl Pick'em"
 * app on the phone that opens straight to /bowls. None of the NFL's providers,
 * install sheet or setup prompts run here.
 */
export default function BowlApp({ Component, pageProps, routeKey, navState }: {
  Component: AppProps['Component']
  pageProps: AppProps['pageProps']
  routeKey: string
  navState: 'idle' | 'loading' | 'done'
}) {
  return (
    <ErrorBoundary>
      <BowlAuthProvider>
        <ToastProvider>
          <Head>
            <title>{BOWL_NAME}</title>
            <link rel="icon" href="/logos/cfp-trophy.svg" type="image/svg+xml" />
            <link rel="manifest" href="/bowls-manifest.json" />
            <meta name="theme-color" content="#09090b" />
            <meta name="apple-mobile-web-app-capable" content="yes" />
            <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
            <meta name="apple-mobile-web-app-title" content="Football Picks" />
            <link rel="apple-touch-icon" href="/icons/app-180.png" />
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
            {/* A shared bowl link's preview (texts, chats, social): the bowl
                picture and name, never the NFL's. Keyed so a page can swap the
                title and line — the join link does. */}
            <meta key="description" name="description" content={BOWL_SHARE.description} />
            <meta property="og:type" content="website" />
            <meta property="og:site_name" content={BOWL_NAME} />
            <meta key="og:title" property="og:title" content={BOWL_NAME} />
            <meta key="og:description" property="og:description" content={BOWL_SHARE.description} />
            <meta property="og:image" content={BOWL_SHARE.image} />
            <meta property="og:image:type" content="image/jpeg" />
            <meta property="og:image:width" content="1200" />
            <meta property="og:image:height" content="630" />
            <meta property="og:image:alt" content={BOWL_SHARE.imageAlt} />
            <meta name="twitter:card" content="summary_large_image" />
            <meta key="twitter:title" name="twitter:title" content={BOWL_NAME} />
            <meta key="twitter:description" name="twitter:description" content={BOWL_SHARE.description} />
            <meta name="twitter:image" content={BOWL_SHARE.image} />
            {/* The bowl app's black, behind everything (overscroll, notch) — on bowl pages only. */}
            <style>{'html, body { background-color: #09090b; }'}</style>
          </Head>

          <div className={`fixed top-0 left-0 right-0 h-[2px] z-[100] transition-opacity duration-400 pointer-events-none ${navState === 'loading' ? 'opacity-100' : 'opacity-0'}`}>
            <div className="h-full bg-gradient-to-r from-yellow-600 via-yellow-400 to-yellow-600" />
          </div>

          {/* A new page mounts fresh; the same page with a new ?query (a phase or
              view tab) keeps its state — it reads the query itself. */}
          <Component key={routeKey} {...pageProps} />
          {/* Once, on iPhones with the app installed before the new icon. */}
          <ReinstallPrompt tone="bowls" />
        </ToastProvider>
      </BowlAuthProvider>
    </ErrorBoundary>
  )
}
