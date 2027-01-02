import { isHeldReaction } from "@chef/client-runtime/reactions";
import type { HeldMessage } from "@chef/domain";

import { HeldMessagesView, HeldMessageView } from "./held-messages-view";

export function HeldMessages({
  messages: held,
}: {
  readonly messages: ReadonlyArray<HeldMessage>;
}) {
  const messages = held.filter((message) => !isHeldReaction(message));

  if (messages.length === 0) return null;

  return (
    <HeldMessagesView count={messages.length}>
      {messages.map((message) => (
        <HeldMessageView key={message.id} prompt={message.prompt} />
      ))}
    </HeldMessagesView>
  );
}
