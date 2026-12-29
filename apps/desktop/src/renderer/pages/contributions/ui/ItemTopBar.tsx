import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import type { ForgeItemTarget } from "@chef/domain";

import { usePageTab } from "../../../shared/model";
import type { ListPosition } from "../model/list-position";
import { ItemTopBarView, PositionView } from "./ItemTopBarView";

export function ItemTopBar({
  target,
  url,
  position,
  loading,
  onRefresh,
  onEdit,
}: {
  target: ForgeItemTarget;
  url: string | undefined;
  position: ListPosition | undefined;
  loading: boolean;
  onRefresh(): void;
  onEdit: (() => void) | undefined;
}) {
  const pageTab = usePageTab();

  return (
    <ItemTopBarView
      kind={target.kind}
      provider={target.provider}
      repository={target.repository}
      reference={forgeItemReference(target)}
      forgeName={forgeCopy(target.provider).name}
      url={url}
      loading={loading}
      onRefresh={onRefresh}
      onEdit={onEdit}
      position={
        position && (
          <PositionView
            position={position.index + 1}
            total={position.total}
            previous={position.previous}
            next={position.next}
            pageTab={pageTab}
          />
        )
      }
    />
  );
}
