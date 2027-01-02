import { liveSpeechLimit } from "@chef/protocol";

import type { LiveEvent } from "./live-connection";
import { spokenSentences } from "./spoken-text";
import type { Reply } from "./talk";

const quietMs = 1500;

export type LiveTalkState = { readonly hearing: string | null; readonly speaking: boolean };

export type AgentProgress = {
  readonly replies: ReadonlyArray<Reply>;
  readonly working: boolean;
  readonly needsApproval: boolean;
};

type LiveTalkOptions = {
  readonly name: string;
  readonly alreadySaid: ReadonlyArray<Reply>;
  readonly speak: (text: string) => void;
  readonly ask: (request: string) => void;
  readonly onChange: (state: LiveTalkState) => void;
};

export class LiveTalk {
  private readonly told: Set<string>;
  private readonly asked = new Set<string>();
  private hearing: { readonly id: string; readonly text: string } | null = null;
  private speakingTurn: string | null = null;
  private waiting = false;
  private working = false;
  private needsApproval = false;
  private quiet: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: LiveTalkOptions) {
    this.told = new Set(options.alreadySaid.filter(({ complete }) => complete).map(({ id }) => id));
  }

  receive(event: LiveEvent): void {
    if (event.type === "delegation.created") {
      const request = event.item.content
        .map(({ text }) => text ?? "")
        .join("\n")
        .trim();

      if (!request || this.asked.has(event.item.id)) return;
      this.asked.add(event.item.id);
      this.waiting = true;
      clearTimeout(this.quiet);
      this.options.ask(request);

      return;
    }

    if (event.type === "turn.created") {
      if (event.turn.role === "assistant") this.speakingTurn = event.turn.id;
      else this.hearing = { id: event.turn.id, text: event.turn.transcript ?? "" };
    } else if (event.type === "turn.delta") {
      if (this.hearing?.id !== event.turn_id) return;
      this.hearing = { id: event.turn_id, text: this.hearing.text + event.delta };
    } else if (this.hearing?.id === event.turn.id) this.hearing = null;
    else if (this.speakingTurn === event.turn.id) this.speakingTurn = null;

    this.options.onChange({
      hearing: this.hearing ? this.hearing.text.trim() : null,
      speaking: this.speakingTurn !== null,
    });
  }

  update({ replies, working, needsApproval }: AgentProgress): void {
    const { name, speak } = this.options;

    for (const { id, text, complete } of replies) {
      if (!complete || this.told.has(id)) continue;
      this.told.add(id);
      this.waiting = false;

      const spoken = spokenSentences(text).join(" ").slice(0, liveSpeechLimit);

      speak(spoken || `${name} answered in the chat, with something to read.`);
    }

    if (needsApproval && !this.needsApproval)
      speak(`${name} needs the user's approval before it can go on. It's on the screen.`);

    clearTimeout(this.quiet);

    if (this.waiting && this.working && !working)
      this.quiet = setTimeout(() => this.stoppedQuietly(), quietMs);

    this.needsApproval = needsApproval;

    if (!this.waiting || working) this.working = working;
  }

  failed(): void {
    this.waiting = false;
    this.options.speak(
      "Chef couldn't pass on that request. The user can see why on the screen, and send it from there.",
    );
  }

  close(): void {
    clearTimeout(this.quiet);
  }

  private stoppedQuietly(): void {
    this.waiting = false;
    this.working = false;
    this.options.speak(`${this.options.name} stopped without an answer. The chat may show why.`);
  }
}
