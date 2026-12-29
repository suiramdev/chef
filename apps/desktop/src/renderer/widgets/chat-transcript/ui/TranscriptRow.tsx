import type { AgentReference } from "@chef/domain";
import type { ReactNode } from "react";

export type TranscriptIndent = "avatar" | "bubble";

export const transcriptIndent = (agent: AgentReference | null): TranscriptIndent =>
  agent !== null && agent.botId !== null ? "avatar" : "bubble";

const textInsets: Record<TranscriptIndent, string> = {
  avatar: "ps-11.5",
  bubble: "ps-3.5",
};

const edgeInsets: Record<TranscriptIndent, string> = { avatar: "ps-8", bubble: "" };

export function TranscriptRow({
  indent,
  align = "text",
  children,
}: {
  indent: TranscriptIndent;
  align?: "text" | "edge";
  children: ReactNode;
}) {
  const inset = align === "text" ? textInsets[indent] : edgeInsets[indent];

  return <div className={`w-full min-w-0 ${inset}`}>{children}</div>;
}
