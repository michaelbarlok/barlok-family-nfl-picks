/** How Playoff Fantasy reads JSON from ESPN and Sleeper — swappable in tests. */
export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/** A plain fetch with a timeout, so a slow feed can't hang a request. */
export const webFetch: Fetcher = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } })
