import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { aiReviewNoteLimit, botAvailableIn } from "@chef/domain";
import { useState } from "react";

import { OwnerIcon } from "../../../features/select-owner";
import { useDesktopState, userMessage } from "../../../shared/api";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";
import { ReviewerOptionView, StartAiReviewView } from "./StartAiReviewView";

const reviewerName = "Reviewer";

export function StartAiReview() {
  const { detail, aiReviews, announce, openReview, setReviewPanel } = useItem();
  const { view } = useDesktopState();
  const [chosen, setChosen] = useState(aiReviews.reviews[0]?.agent.id);
  const [note, setNote] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>();
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const agents = (snapshot?.bots ?? []).filter((bot) => botAvailableIn(bot, detail.projectId));
  const agent =
    agents.find(({ id }) => id === chosen) ??
    agents.find(({ name }) => name === reviewerName) ??
    agents.find(({ id }) => id === snapshot?.defaultBotId) ??
    agents[0];

  async function start() {
    if (starting) return;
    setStarting(true);
    setError(undefined);

    try {
      await aiReviews.run({
        type: "start-ai-review",
        item: forgeItemTarget(detail),
        botId: agent?.id ?? null,
        note,
        again: true,
      });

      announce("AI review started.");
      setReviewPanel(null);
      openReview();
    } catch (failure) {
      setError(`The review didn’t start. ${userMessage(failure)}`);
    } finally {
      setStarting(false);
    }
  }

  return (
    <StartAiReviewView
      noun={itemNoun(detail)}
      forgeName={forgeCopy(detail.provider).name}
      agentId={agent?.id ?? null}
      agentName={agent?.name}
      agentIcon={agent && <OwnerIcon owner={agent} className="size-4.5" />}
      note={note}
      noteLimit={aiReviewNoteLimit}
      starting={starting}
      error={error}
      onAgentChange={setChosen}
      onNoteChange={setNote}
      onStart={() => void start()}
      onCancel={() => setReviewPanel(null)}
    >
      {agents.map((bot) => (
        <ReviewerOptionView
          key={bot.id}
          id={bot.id}
          name={bot.name}
          icon={<OwnerIcon owner={bot} className="size-4.5" />}
        />
      ))}
    </StartAiReviewView>
  );
}
