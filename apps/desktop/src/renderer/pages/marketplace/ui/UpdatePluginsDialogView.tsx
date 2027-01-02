import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { LoadingText } from "@chef/ui/components/spinner";
import type { ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export function OverrideChange({
  address,
  change,
}: {
  address: string;
  change: "New" | "Removed";
}) {
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <span className="min-w-0 flex-1 break-all">{address}</span>
      <Badge variant={change === "New" ? "secondary" : "outline"}>{change}</Badge>
    </li>
  );
}

export function PluginUpdateChanges({
  name,
  versions,
  problem,
  parts,
  overrides,
}: {
  name: string;
  versions: string;
  problem: string | null;
  parts: ReactNode;
  overrides: ReactNode;
}) {
  return (
    <section aria-label={name} className="grid min-w-0 gap-2">
      <h3 className="text-subtitle weight-semibold">
        {name} <span className="font-normal text-muted-foreground tabular-nums">{versions}</span>
      </h3>
      {problem && <CommandError message={`This version doesn’t work in your Chef. ${problem}`} />}
      {parts && <ul className="grid gap-1 text-body">{parts}</ul>}
      {overrides && (
        <ul
          aria-label={`Parts of Chef ${name} changes`}
          className="divide-y rounded-control border text-caption"
        >
          {overrides}
        </ul>
      )}
      {!parts && !overrides && (
        <p className="text-body text-muted-foreground">
          Changes the same parts of Chef as the version you have.
        </p>
      )}
    </section>
  );
}

export function UpdatePluginsDialogView({
  label,
  loading,
  error,
  updatable,
  onClose,
  onUpdate,
  children,
}: {
  label: string;
  loading: boolean;
  error: string | undefined;
  updatable: boolean;
  onClose(): void;
  onUpdate(): void;
  children?: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Update {label}?</DialogTitle>
          <DialogDescription>
            What the new version changes in Chef, read from its files. Its code can also do more
            than this list shows.
          </DialogDescription>
        </DialogHeader>
        <p role="status" className="text-body empty:sr-only">
          {loading && <LoadingText>Looking at the new version…</LoadingText>}
        </p>
        {error !== undefined && <CommandError message={error} />}
        {children}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!updatable} onClick={onUpdate}>
            Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PartChange({ children }: { children: ReactNode }) {
  return <li>{children}</li>;
}
