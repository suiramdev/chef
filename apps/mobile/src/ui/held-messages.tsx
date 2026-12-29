import type { HeldMessage } from "@chef/domain";

import { HeldMessagesView, HeldMessageView } from "./held-messages-view";

export function HeldMessages({ messages }: { readonly messages: ReadonlyArray<HeldMessage> }) {
  if (messages.length === 0) return null;

  return (
    <HeldMessagesView count={messages.length}>
      {messages.map((message) => (
        <HeldMessageView key={message.id} prompt={message.prompt} />
      ))}
    </HeldMessagesView>
  );
}
