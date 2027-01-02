import type { HeldMessage } from "@chef/domain";

export type ReactionGesture = "tip" | "dip" | "beat" | "shake" | "rock" | "look" | "launch" | "pop";

export type Reaction = {
  readonly emoji: string;
  readonly label: string;
  readonly gesture: ReactionGesture;
};

const pop = (emoji: string, label: string): Reaction => ({ emoji, label, gesture: "pop" });

export const quickReactions: ReadonlyArray<Reaction> = [
  { emoji: "👍", label: "Thumbs up", gesture: "tip" },
  { emoji: "👎", label: "Thumbs down", gesture: "dip" },
  { emoji: "❤️", label: "Heart", gesture: "beat" },
  { emoji: "🎉", label: "Party popper", gesture: "shake" },
  { emoji: "😂", label: "Laughing", gesture: "rock" },
  { emoji: "👀", label: "Eyes", gesture: "look" },
  { emoji: "🚀", label: "Rocket", gesture: "launch" },
];

export const allReactions: ReadonlyArray<Reaction> = [
  ...quickReactions,
  pop("🙏", "Thank you"),
  pop("🔥", "Fire"),
  pop("👏", "Clapping"),
  pop("🙌", "Raised hands"),
  pop("💯", "Hundred points"),
  pop("✅", "Check mark"),
  pop("❌", "Cross mark"),
  pop("🤔", "Thinking"),
  pop("😍", "Heart eyes"),
  pop("😮", "Surprised"),
  pop("😢", "Crying"),
  pop("😡", "Angry"),
  pop("😅", "Sweating"),
  pop("💪", "Strong"),
  pop("🤝", "Handshake"),
  pop("✨", "Sparkles"),
  pop("⭐", "Star"),
  pop("💡", "Light bulb"),
  pop("🐛", "Bug"),
  pop("🎯", "Bullseye"),
  pop("⏳", "Hourglass"),
  pop("❓", "Question mark"),
  pop("☕", "Coffee"),
  pop("🧑‍🍳", "Cook"),
  pop("🍕", "Pizza"),
];

export const reactionOf = (emoji: string): Reaction =>
  allReactions.find((reaction) => reaction.emoji === emoji) ?? pop(emoji, emoji);

export const isHeldReaction = (held: HeldMessage): boolean => held.context.reaction !== undefined;

const none: ReadonlyArray<string> = [];

export function waitingReactions(
  held: ReadonlyArray<HeldMessage>,
  messageId: string,
): ReadonlyArray<string> {
  const waiting = held.flatMap(({ context }) =>
    context.reaction?.messageId === messageId ? [context.reaction.emoji] : [],
  );

  return waiting.length > 0 ? waiting : none;
}
