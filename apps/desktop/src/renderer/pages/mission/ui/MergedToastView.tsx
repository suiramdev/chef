import { Button } from "@chef/ui/components/button";
import { ComposerToast } from "@chef/ui/components/composer";
import { Spinner } from "@chef/ui/components/spinner";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import type { ReactNode } from "react";

export function MergedToastView({
  title,
  pending,
  children,
  onDismiss,
  onDelete,
  onArchive,
}: {
  title: string;
  pending: boolean;
  children?: ReactNode;
  onDismiss(): void;
  onDelete(): void;
  onArchive(): void;
}) {
  return (
    <ComposerToast
      icon={<IconGitMerge />}
      title={`${title} Archive this mission?`}
      onDismiss={onDismiss}
      action={
        <>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onDelete}>
            Delete…
          </Button>
          <Button type="button" size="sm" disabled={pending} onClick={onArchive}>
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Archive
          </Button>
          {children}
        </>
      }
    />
  );
}
