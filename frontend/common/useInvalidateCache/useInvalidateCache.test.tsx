/* eslint-disable i18next/no-literal-string */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import useSWR, { SWRConfig } from 'swr';
import { describe, expect, it, vi } from 'vitest';
import { useClearCache } from './useInvalidateCache';

function ClearAllComponent() {
  const { clearAllCache } = useClearCache();
  return (
    <div>
      <button onClick={clearAllCache}>Clear Cache</button>
    </div>
  );
}

function ClearByKeyComponent({ cacheKey }: { cacheKey: string }) {
  const { clearCacheByKey } = useClearCache();
  return (
    <div>
      <button onClick={() => clearCacheByKey(cacheKey)}>Clear Cache By Key</button>
    </div>
  );
}

function ItemName({ fetcher }: { fetcher: (key: string) => Promise<string> }) {
  const { data } = useSWR('/api/items/1/', fetcher);
  return <p>{data ?? 'Loading'}</p>;
}

/** Mimics an edit form that saves, clears the item's cache, and navigates to the item page. */
function EditThenShow({ fetcher }: { fetcher: (key: string) => Promise<string> }) {
  const { clearCacheByKey } = useClearCache();
  const [page, setPage] = useState<'edit' | 'details'>('edit');
  return page === 'edit' ? (
    <div>
      <ItemName fetcher={fetcher} />
      <button
        onClick={() => {
          clearCacheByKey('/api/items/1/');
          setPage('details');
        }}
      >
        Save
      </button>
    </div>
  ) : (
    <ItemName fetcher={fetcher} />
  );
}

describe('useClearCache', () => {
  it('should refetch a cleared key that remounts within the deduping interval', async () => {
    const user = userEvent.setup();
    let name = 'Before';
    const fetcher = vi.fn(() => Promise.resolve(name));

    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 60_000 }}>
        <EditThenShow fetcher={fetcher} />
      </SWRConfig>
    );
    expect(await screen.findByText('Before')).toBeInTheDocument();

    name = 'After';
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('After')).toBeInTheDocument();
    // One fetch for the first mount, and one revalidation that the remount reuses.
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('should clear all cache when button is clicked', async () => {
    const user = userEvent.setup();
    const mockCache = new Map();
    mockCache.set('key1', 'value1');
    mockCache.set('key2', 'value2');
    expect(mockCache.size).toBe(2);

    render(
      <SWRConfig value={{ provider: () => mockCache }}>
        <ClearAllComponent />
      </SWRConfig>
    );

    await user.click(screen.getByRole('button', { name: 'Clear Cache' }));

    await waitFor(() => {
      expect(mockCache.size).toBe(0);
    });
  });

  it('should clear cache by key when button is clicked', async () => {
    const user = userEvent.setup();
    const mockCache = new Map();
    mockCache.set('key1', 'value1');
    mockCache.set('key2', 'value2');
    mockCache.set('key3?query=string', 'value3');

    render(
      <SWRConfig value={{ provider: () => mockCache }}>
        <ClearByKeyComponent cacheKey={'key3'} />
      </SWRConfig>
    );

    await user.click(screen.getByRole('button', { name: 'Clear Cache By Key' }));

    await waitFor(() => {
      expect(mockCache.size).toBe(2);
      expect(mockCache.has('key1')).toBe(true);
      expect(mockCache.has('key2')).toBe(true);
      expect(mockCache.has('key3?query=string')).toBe(false);
    });
  });

  it('should clear infinite-query cache keys that match the base key', async () => {
    const user = userEvent.setup();
    const mockCache = new Map();
    mockCache.set('$inf$/api/items/', 'value1');
    mockCache.set('other', 'value2');

    render(
      <SWRConfig value={{ provider: () => mockCache }}>
        <ClearByKeyComponent cacheKey={'/api/items/'} />
      </SWRConfig>
    );

    await user.click(screen.getByRole('button', { name: 'Clear Cache By Key' }));

    await waitFor(() => {
      expect(mockCache.has('$inf$/api/items/')).toBe(false);
      expect(mockCache.has('other')).toBe(true);
    });
  });
});
