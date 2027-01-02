import type { ReactNode } from "react";

import { BubbleRow, MessageBubble } from "./thread-transcript";

export function HeldMessageView({ children }: { children: ReactNode }) {
  return (
    <BubbleRow from="user">
      <MessageBubble from="user">
        <span className="sr-only">Waiting for the agent's next step: </span>
        <span className="wrap-anywhere whitespace-pre-wrap">{children}</span>
      </MessageBubble>
    </BubbleRow>
  );
}

export function HeldAnnouncementView({ text }: { text: string }) {
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
}
