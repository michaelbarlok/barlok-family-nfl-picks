import type { AppProps } from 'next/app'
import Head from 'next/head'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { AuthProvider } from '@/lib/auth'
import { SeasonProvider } from '@/lib/season'
import { CURRENT_SEASON } from '@/lib/constants'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ToastProvider } from '@/components/Toast'
import InstallPrompt from '@/components/InstallPrompt'
import SetupPrompt from '@/components/SetupPrompt'
import ReinstallPrompt from '@/components/ReinstallPrompt'
import BowlApp from '@/components/bowls/BowlApp'
import FantasyApp from '@/components/fantasy/FantasyApp'
import '@/styles/globals.css'

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter()
  const [navState, setNavState] = useState<'idle' | 'loading' | 'done'>('idle')

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])

  // Tapping a notification while the app is open: if the service worker
  // couldn't navigate this window itself, it asks the page to go there
  // (public/sw.js). Same-site paths only.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (e: MessageEvent) => {
      const url = e.data?.type === 'navigate' && typeof e.data.url === 'string' ? e.data.url : null
      if (!url || !url.startsWith('/') || url.startsWith('//')) return
      if (router.asPath !== url) router.push(url)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    // addEventListener alone doesn't start delivery of messages queued for
    // this page before it was listening.
    navigator.serviceWorker.startMessages?.()
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [router])

  useEffect(() => {
    const handleStart = () => setNavState('loading')
    const handleDone = () => {
      setNavState('done')
      setTimeout(() => setNavState('idle'), 400)
    }
    router.events.on('routeChangeStart', handleStart)
    router.events.on('routeChangeComplete', handleDone)
    router.events.on('routeChangeError', handleDone)
    return () => {
      router.events.off('routeChangeStart', handleStart)
      router.events.off('routeChangeComplete', handleDone)
      router.events.off('routeChangeError', handleDone)
    }
  }, [router])

  // The Bowl Pick'em is its own app under /bowls, with its own sign-in,
  // players, head tags and home-screen app. None of the NFL providers or
  // prompts below run there, and nothing below changes for NFL pages.
  if (router.pathname === '/bowls' || router.pathname.startsWith('/bowls/')) {
    // Keyed by page, not by full URL: a tab that only changes ?phase= / ?view=
    // must not tear the page down and load it all again.
    return <BowlApp Component={Component} pageProps={pageProps} routeKey={router.pathname} navState={navState} />
  }
  // Playoff Fantasy: the private league under /fantasy, on the bowl app's sign-in.
  if (router.pathname === '/fantasy' || router.pathname.startsWith('/fantasy/')) {
    return <FantasyApp Component={Component} pageProps={pageProps} routeKey={router.pathname} navState={navState} />
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <SeasonProvider>
        <ToastProvider>
          <Head>
            <title>Barlok Family NFL Picks {CURRENT_SEASON}</title>
            <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
            <link rel="manifest" href="/manifest.json" />
            <meta name="theme-color" content="#0B1120" />
            <meta name="apple-mobile-web-app-capable" content="yes" />
            <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
            <meta name="apple-mobile-web-app-title" content="Football Picks" />
            <link rel="apple-touch-icon" href="/icons/app-180.png" />
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          </Head>

          {/* Top navigation progress bar */}
          <div
            className={`fixed top-0 left-0 right-0 h-[2px] z-[100] transition-opacity duration-400 pointer-events-none ${
              navState === 'idle' ? 'opacity-0' : navState === 'done' ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <div className="h-full progress-gradient" />
          </div>

          {/* Rendered without a wrapper on purpose.
              This used to sit inside a div that transitioned its opacity on
              navigation. WebKit promotes an element animating opacity to its
              own compositing layer, and that layer becomes the containing block
              for any position:fixed descendant — which includes the mobile
              bottom nav. On iOS the nav therefore anchored to this page-height
              div instead of the viewport and scrolled away with the content.
              Blink doesn't do this, which is why it only showed up on iPhone.
              The cross-fade is no loss: every page already fades its own <main>
              in with animate-fade-in. */}
          <Component key={router.asPath} {...pageProps} />

          {/* App-wide, and outside the keyed <Component>, so navigating
              doesn't restart its timer or reopen it. */}
          <InstallPrompt />
          {/* Profile photo + notifications. Waits for the install sheet. */}
          <SetupPrompt />
          {/* Once, on iPhones with the app installed before the new icon. */}
          <ReinstallPrompt />
        </ToastProvider>
        </SeasonProvider>
      </AuthProvider>
    </ErrorBoundary>
  )
}
