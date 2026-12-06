import { useCallback, useEffect } from 'react';
import { useSWRConfig } from 'swr';

export function useInvalidateCacheOnUnmount() {
  const { mutate } = useSWRConfig();
  // https://swr.vercel.app/docs/mutation#revalidation
  // When you call mutate(key) without any data, it will trigger a revalidation for the resource.
  useEffect(
    () => () => {
      // mutate is async; SWR context may already be torn down when a scoped SWRConfig unmounts
      void mutate(() => true).catch(() => undefined);
    },
    [mutate]
  );
}

/**
 * Custom hook that provides functions to clear the SWR cache.
 * It returns two functions: one to clear all cache, and another to clear cache by a
 * specific key. `clearCacheByKey` is particularly useful for scenarios such as forms
 * when creating a new resource. By clearing the cache using the URL from the main table,
 * it helps to avoid flickering. This is essential especially if it's the first resource
 * being created, as SWR would otherwise provide no results.
 */
export function useClearCache() {
  const { cache, mutate } = useSWRConfig();

  const clearAllCache = useCallback(() => {
    for (const key of cache.keys()) {
      cache.delete(key);
    }
  }, [cache]);

  const INFINITE_KEY = '$inf$';

  const clearCacheByKey = useCallback(
    (key: string) => {
      const keyBase = removeQueryString(key);
      const matchingKeys = Array.from(cache.keys()).filter((cacheKey) => {
        if (typeof cacheKey !== 'string') return false;
        let cacheKeyBase = removeQueryString(cacheKey);
        if (cacheKeyBase.startsWith(INFINITE_KEY)) {
          cacheKeyBase = cacheKeyBase.slice(INFINITE_KEY.length);
        }
        return cacheKeyBase.startsWith(keyBase);
      });
      for (const cacheKey of matchingKeys) {
        cache.delete(cacheKey);
        // Deleting the entry does not reset SWR's deduping marker for the key. A
        // component that mounts within the deduping interval of the last fetch
        // (for example, the details page right after an edit form saves) would
        // skip its fetch and wait forever on the empty entry. mutate(key) without
        // data drops the marker and revalidates mounted hooks; it does not write
        // the entry back. Keys are collected first because revalidation can add
        // cache entries while we iterate.
        // The SWR state for an unmounted provider is gone, so ignore that rejection.
        void mutate(cacheKey).catch(() => undefined);
      }
    },
    [cache, mutate]
  );

  return { clearAllCache, clearCacheByKey };
}

function removeQueryString(url: string) {
  if (url.includes('?')) {
    return url.split('?')[0];
  }
  return url;
}
