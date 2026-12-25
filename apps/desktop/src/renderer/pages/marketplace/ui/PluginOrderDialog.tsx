import type { InstalledPlugin } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { SortableList } from "@chef/ui/components/sortable-list";
import { useState } from "react";

import { orderPlugins } from "../model/actions";

export function PluginOrderDialog({
  plugins,
  onClose,
}: {
  plugins: ReadonlyArray<InstalledPlugin>;
  onClose(): void;
}) {
  const [ids, setIds] = useState<ReadonlyArray<string>>(() => plugins.map(({ id }) => id));
  const nameOf = (id: string) => plugins.find((plugin) => plugin.id === id)?.name ?? id;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Order of plug-ins</DialogTitle>
          <DialogDescription>
            When two plug-ins change the same part of Chef, the higher one has the last word. Their
            pages, tabs and buttons follow this order too.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border bg-background">
          <SortableList
            ids={ids}
            itemLabel={nameOf}
            onReorder={async (next) => setIds(next)}
            aria-label="Order of plug-ins"
          >
            {(id, handle) => (
              <div className="flex min-h-10 items-center gap-2 px-2">
                {handle}
                <span className="min-w-0 truncate text-sm">{nameOf(id)}</span>
              </div>
            )}
          </SortableList>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              onClose();
              void orderPlugins(ids);
            }}
          >
            Save order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
