import { ComposerToast, ComposerToasts } from "@chef/ui/components/composer";
import { Speck } from "@chef/ui/components/speck";
import type { ReactNode } from "react";

export function ConversationToastsView({
  connectionLost,
  limit,
  compacting,
  onDismiss,
  children,
}: {
  connectionLost?: ReactNode;
  limit?: ReactNode;
  compacting: boolean;
  onDismiss(): void;
  children?: ReactNode;
}) {
  return (
    <ComposerToasts className="mx-6 not-empty:mt-1.5">
      {connectionLost}
      {limit}
      {compacting && (
        <ComposerToast
          key="compaction"
          icon={<Speck state="busy" className="size-4" />}
          title="Compacting the conversation…"
          onDismiss={onDismiss}
        />
      )}
      {children}
    </ComposerToasts>
  );
}
