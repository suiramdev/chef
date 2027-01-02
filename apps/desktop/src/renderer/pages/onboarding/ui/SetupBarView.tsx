import { Button } from "@chef/ui/components/button";
import type { ReactNode } from "react";

export function SetupBarView({
  steps,
  onBack,
  onSkip,
}: {
  steps: ReactNode;
  onBack(): void;
  onSkip(): void;
}) {
  return (
    <section
      aria-label="Setup"
      className="flex shrink-0 items-center justify-between gap-4 border-t bg-background px-4 py-3"
    >
      <Button type="button" variant="ghost" onClick={onBack}>
        Back
      </Button>
      <div className="w-full max-w-104">{steps}</div>
      <Button type="button" variant="ghost" onClick={onSkip}>
        Skip for now
      </Button>
    </section>
  );
}
