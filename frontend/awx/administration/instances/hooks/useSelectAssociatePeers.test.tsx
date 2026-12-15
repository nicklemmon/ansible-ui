import { render, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { usePeerInstanceModal } from './useSelectAssociatePeers';

const mockPushDialog = vi.fn();
const mockPopDialog = vi.fn();

vi.mock('@ansible/ansible-ui-framework', async () => {
  const actual = await vi.importActual<typeof import('@ansible/ansible-ui-framework')>(
    '@ansible/ansible-ui-framework'
  );
  return {
    ...actual,
    usePageDialogs: () => ({ pushDialog: mockPushDialog, popDialog: mockPopDialog }),
    MultiSelectDialog: () => <div data-testid="peer-select-dialog" />,
  };
});

const mockUseAwxView = vi.fn((_options: { queryParams?: Record<string, unknown> }) => ({
  data: [],
  error: undefined,
  isLoading: false,
}));
vi.mock('../../../common/useAwxView', () => ({
  useAwxView: (options: { queryParams?: Record<string, unknown> }) => mockUseAwxView(options),
}));
const mockInstance = vi.hoisted(() => ({
  current: { id: 1, peers: [] as number[], reverse_peers: [] as number[], managed: false },
}));
vi.mock('@ansible/common-ui/crud/useGet', () => ({
  useGetItem: () => ({ data: mockInstance.current }),
}));
vi.mock('./usePeersColumns', () => ({
  usePeersColumns: () => [{ header: 'Instance name' }, { header: 'Address' }],
}));
vi.mock('../Instances', () => ({
  usePeersTabFilters: () => [],
}));

describe('usePeerInstanceModal', () => {
  it('opens the associate peers dialog when props are set', async () => {
    const { result } = renderHook(() => usePeerInstanceModal());
    const onPeer = vi.fn();

    result.current({ instanceId: '1', onPeer });

    await waitFor(() => expect(mockPushDialog).toHaveBeenCalledTimes(1));
    expect(mockPushDialog.mock.calls[0]?.[0]).toBeTruthy();
  });

  it('closes the dialog when props are cleared', async () => {
    const { result } = renderHook(() => usePeerInstanceModal());

    result.current({ instanceId: '1', onPeer: vi.fn() });
    await waitFor(() => expect(mockPushDialog).toHaveBeenCalled());

    result.current(undefined);
    await waitFor(() => expect(mockPopDialog).toHaveBeenCalled());
  });

  it('offers addresses except its own, its reverse peers, and its current peers', async () => {
    mockInstance.current = { id: 1, peers: [7], reverse_peers: [3, 4], managed: false };
    const { result } = renderHook(() => usePeerInstanceModal());
    result.current({ instanceId: '1', onPeer: vi.fn() });
    await waitFor(() => expect(mockPushDialog).toHaveBeenCalled());

    render(mockPushDialog.mock.calls.at(-1)?.[0] as ReactElement);

    expect(mockUseAwxView.mock.calls.at(-1)?.[0].queryParams).toEqual({
      is_internal: 'false',
      order_by: 'address',
      not__instance: ['1', '3', '4'],
      not__id__in: ['7'],
    });
  });
});
