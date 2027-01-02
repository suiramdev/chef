import { reactionOf } from "@chef/client-runtime/reactions";
import { ReactionChip } from "@chef/ui/components/reactions";

export function MessageReaction({
  emoji,
  waiting = false,
  picked = false,
  onRemove,
}: {
  emoji: string;
  waiting?: boolean;
  picked?: boolean;
  onRemove?: () => void;
}) {
  const { label, gesture } = reactionOf(emoji);

  return (
    <ReactionChip
      emoji={emoji}
      label={waiting ? `${label}, waiting for the agent's next step` : label}
      gesture={gesture}
      waiting={waiting}
      celebrate={picked}
      onRemove={onRemove}
    />
  );
}
