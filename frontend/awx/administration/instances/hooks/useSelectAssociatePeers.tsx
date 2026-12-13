import { MultiSelectDialog, usePageDialogs, QueryParams } from '@ansible/ansible-ui-framework';
import { useGetItem } from '@ansible/common-ui/crud/useGet';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { awxAPI } from '../../../common/api/awx-utils';
import { useAwxView } from '../../../common/useAwxView';
import { Instance, Peer } from '../../../interfaces/Instance';
import { usePeersTabFilters } from '../Instances';
import { usePeersColumns } from './usePeersColumns';

export interface PeerInstanceModalProps {
  instanceId: string;
  onPeer: (peers: Peer[]) => void;
}

function PeerInstanceModal(props: PeerInstanceModalProps) {
  const { t } = useTranslation();
  const { instanceId, onPeer } = props;
  const toolbarFilters = usePeersTabFilters();
  const columns = usePeersColumns({ disableLinks: true });
  const tableColumns = useMemo(
    () =>
      columns.filter((item) =>
        ['Instance name', 'Address', 'Port', 'Node type', 'Protocol'].includes(item.header)
      ),
    [columns]
  );

  const { data: instance } = useGetItem<Instance>(awxAPI`/instances/`, instanceId);

  // Offer every receptor address except this instance's own, the addresses of
  // instances that already peer to this one (reverse peers), and the addresses
  // it already peers to.
  const queryParams: QueryParams = {
    is_internal: 'false',
    order_by: 'address',
    not__instance: [instance?.id ?? '', ...(instance?.reverse_peers ?? [])].map(String),
  };
  const peerIds = instance?.peers?.map(String) ?? [];
  if (peerIds.length > 0) queryParams['not__id__in'] = peerIds;

  const view = useAwxView<Peer>({
    url: awxAPI`/receptor_addresses/`,
    toolbarFilters,
    tableColumns,
    disableQueryString: true,
    queryParams: queryParams,
  });

  return (
    <MultiSelectDialog
      title={t('Select peer addresses')}
      onSelect={onPeer}
      toolbarFilters={toolbarFilters}
      tableColumns={tableColumns}
      view={view}
      confirmText={t('Associate peers')}
      description={t(
        'A peer relationship is strictly one-directional. For instance, if you establish a peer relationship from Instance 1 to Instance 2, you cannot create a peer relationship in the reverse direction, from Instance 2 back to Instance 1.\n\nAn instance must have a port number assigned to it before it can be designated as a peer to another instance.'
      )}
    />
  );
}

export function usePeerInstanceModal() {
  const { pushDialog, popDialog } = usePageDialogs();
  const [props, setProps] = useState<PeerInstanceModalProps>();

  useEffect(() => {
    if (props) {
      pushDialog(<PeerInstanceModal {...props} />);
    } else {
      popDialog();
    }
  }, [props, pushDialog, popDialog]);
  return setProps;
}
