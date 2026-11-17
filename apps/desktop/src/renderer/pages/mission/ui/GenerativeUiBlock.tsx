import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Component, lazy, Suspense, type ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { interfaceSource } from "../lib/interface-source";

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

export function GenerativeUiBlock({
  title,
  program,
  streaming,
  onPrompt,
}: {
  title: string;
  program: string;
  streaming: boolean;
  onPrompt?: (prompt: string) => void;
}) {
  return (
    <SourceOnFailure program={program}>
      <Suspense fallback={<ThinkingShimmer>Loading interface…</ThinkingShimmer>}>
        <GenerativeUi title={title} program={program} streaming={streaming} onPrompt={onPrompt} />
      </Suspense>
    </SourceOnFailure>
  );
}
