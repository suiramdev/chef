import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Component, lazy, Suspense, type ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { uiSource } from "../lib/reply-segments";

// SAFETY: OpenUI's runtime and components load only when a reply holds an interface, keeping them out of startup.
const GenerativeUi = lazy(() =>
  import("./GenerativeUi").then((module) => ({ default: module.GenerativeUi })),
);

class SourceOnFailure extends Component<
  { code: string; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? (
      <ResponseMarkdown text={uiSource(this.props.code)} />
    ) : (
      this.props.children
    );
  }
}

export function GenerativeUiBlock({
  code,
  streaming,
  onPrompt,
}: {
  code: string;
  streaming: boolean;
  onPrompt?: (prompt: string) => void;
}) {
  return (
    <SourceOnFailure code={code}>
      <Suspense fallback={<ThinkingShimmer>Loading interface…</ThinkingShimmer>}>
        <GenerativeUi code={code} streaming={streaming} onPrompt={onPrompt} />
      </Suspense>
    </SourceOnFailure>
  );
}
