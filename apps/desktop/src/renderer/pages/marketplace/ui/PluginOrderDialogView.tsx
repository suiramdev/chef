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

export function PluginOrderDialogView({
  ids,
  nameOf,
  onReorder,
  onClose,
  onSave,
}: {
  ids: ReadonlyArray<string>;
  nameOf(id: string): string;
  onReorder(ids: ReadonlyArray<string>): void;
  onClose(): void;
  onSave(): void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Order of plug-ins</DialogTitle>
          <DialogDescription>
            When two plug-ins change the same part of Chef, the higher one has the last word. What
            they add to Chef follows this order too.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-control border bg-background">
          <SortableList
            ids={ids}
            itemLabel={nameOf}
            onReorder={async (next) => onReorder(next)}
            aria-label="Order of plug-ins"
          >
            {(id, handle) => (
              <div className="flex min-h-10 items-center gap-2 px-2">
                {handle}
                <span className="min-w-0 truncate text-body">{nameOf(id)}</span>
              </div>
            )}
          </SortableList>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={onSave}>
            Save order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
