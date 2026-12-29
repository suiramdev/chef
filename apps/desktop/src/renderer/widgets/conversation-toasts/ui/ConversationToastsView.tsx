import { ComposerToast, ComposerToasts } from "@chef/ui/components/composer";
import { Spinner } from "@chef/ui/components/spinner";
import type { ReactNode } from "react";

export function ConversationToastsView({
  connectionLost,
  compacting,
  onDismiss,
  children,
}: {
  connectionLost?: ReactNode;
  compacting: boolean;
  onDismiss(): void;
  children?: ReactNode;
}) {
  return (
    <ComposerToasts className="mx-6 not-empty:mt-1.5">
      {connectionLost}
      {compacting && (
        <ComposerToast
          key="compaction"
          icon={<Spinner role={undefined} aria-label={undefined} />}
          title="Compacting the conversation…"
          onDismiss={onDismiss}
        />
      )}
      {children}
    </ComposerToasts>
  );
}
