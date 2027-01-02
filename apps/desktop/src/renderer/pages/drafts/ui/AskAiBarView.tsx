import { Button } from "@chef/ui/components/button";
import { Composer, ComposerControl } from "@chef/ui/components/composer";
import { Kbd } from "@chef/ui/components/kbd";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconClose } from "@pixilui/icons/react/close";
import { IconUndo } from "@pixilui/icons/react/undo";
import type { ReactNode, Ref } from "react";

export function AppliedView({
  doneRef,
  instruction,
  target,
  retitled = false,
  onUndo,
  onClose,
}: {
  doneRef?: Ref<HTMLButtonElement>;
  instruction: string;
  target: string;
  retitled?: boolean;
  onUndo(): void;
  onClose(): void;
}) {
  return (
    <Composer>
      <div className="flex min-h-14 flex-wrap items-center gap-2 px-4 py-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-body">
          <IconCheck aria-hidden="true" className="size-4 shrink-0 text-chart-2" />
          <span className="truncate" role="status">
            {`Applied “${instruction}” to ${target}${retitled ? " and title" : ""}`}
          </span>
        </span>
        <Button variant="ghost" size="sm" onClick={onUndo}>
          <IconUndo aria-hidden="true" />
          Undo
        </Button>
        <Button ref={doneRef} variant="outline" size="sm" onClick={onClose}>
          Done
          <Kbd>Esc</Kbd>
        </Button>
      </div>
    </Composer>
  );
}

export function AskAiHintView({ working, target }: { working: boolean; target: string }) {
  return (
    <p className="flex items-center gap-1.5 px-4 pt-3 text-caption text-muted-foreground">
      {working ? (
        <LoadingText>{`Working on ${target}…`}</LoadingText>
      ) : (
        <>
          <IconAi aria-hidden="true" className="size-3.5 text-chart-2" />
          {`Ask AI about ${target}. It can read this project’s code.`}
        </>
      )}
    </p>
  );
}

export function AskAiActionsView({ children, onClose }: { children: ReactNode; onClose(): void }) {
  return (
    <>
      <ComposerControl icon={<IconClose />} aria-label="Close" onClick={onClose} />
      {children}
    </>
  );
}

export function AskAiBarView({
  working,
  children,
  onStop,
  onClose,
}: {
  working: boolean;
  children: ReactNode;
  onStop(): void;
  onClose(): void;
}) {
  return (
    <section
      aria-label="Ask AI"
      className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 motion-safe:ease-out"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();

        if (working) onStop();
        else onClose();
      }}
    >
      {children}
    </section>
  );
}
