import { Skeleton } from "@chef/ui/components/skeleton";
import { Component, lazy, Suspense, type ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { interfaceSource } from "../lib/interface-source";
import type { GenerativeUiProps } from "./GenerativeUi";

// SAFETY: OpenUI's runtime and components load only when a thread holds an interface, keeping them out of startup.
const GenerativeUi = lazy(() =>
  import("./GenerativeUi").then((module) => ({ default: module.GenerativeUi })),
);

class SourceOnFailure extends Component<
  { program: string; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? (
      <ResponseMarkdown text={interfaceSource(this.props.program)} />
    ) : (
      this.props.children
    );
  }
}

function InterfaceLoadingView() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">Loading interface…</span>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function GenerativeUiBlock({ title, program, streaming, onPrompt }: GenerativeUiProps) {
  return (
    <SourceOnFailure program={program}>
      <Suspense fallback={<InterfaceLoadingView />}>
        <GenerativeUi title={title} program={program} streaming={streaming} onPrompt={onPrompt} />
      </Suspense>
    </SourceOnFailure>
  );
}
