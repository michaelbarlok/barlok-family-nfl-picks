import Head from 'next/head'
import type { AppProps } from 'next/app'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ToastProvider } from '@/components/Toast'
import { BowlAuthProvider } from '@/lib/bowls/auth'

/**
 * The frame every /fantasy page renders in — the private Playoff Fantasy
 * league. Members sign in with their Bowl Pick'em accounts, so it runs on
 * the bowl app's sign-in. Kept out of search engines and link previews, and
 * nothing names the league until the server says you're in (see useLeague).
 */
export default function FantasyApp({ Component, pageProps, routeKey, navState }: {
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
            <meta name="robots" content="noindex, nofollow" />
            <meta name="theme-color" content="#09090b" />
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
            <style>{'html, body { background-color: #09090b; }'}</style>
          </Head>
          <div className={`fixed top-0 left-0 right-0 h-[2px] z-[100] transition-opacity duration-400 pointer-events-none ${navState === 'loading' ? 'opacity-100' : 'opacity-0'}`}>
            <div className="h-full bg-gradient-to-r from-fantasy-600 via-fantasy-300 to-fantasy-600" />
          </div>
          <Component key={routeKey} {...pageProps} />
        </ToastProvider>
      </BowlAuthProvider>
    </ErrorBoundary>
  )
}
