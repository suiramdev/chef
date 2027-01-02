import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { aiReviewNoteLimit, botAvailableIn } from "@chef/domain";
import { useState } from "react";

import { OwnerIcon } from "../../../features/select-owner";
import { useDesktopState, userMessage } from "../../../shared/api";
import { useChosenModel } from "../model/use-chosen-model";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";
import { ModelChoice } from "./ModelChoice";
import { ReviewerOptionView, StartAiReviewView } from "./StartAiReviewView";

export function StartAiReview() {
  const { detail, aiReviews, announce, openReview, setReviewPanel } = useItem();
  const { view } = useDesktopState();
  const [chosen, setChosen] = useState(aiReviews.reviews[0]?.agent.id ?? null);
  const { model, choose, remember } = useChosenModel("review");
  const [note, setNote] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>();
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const agents = (snapshot?.bots ?? []).filter((bot) => botAvailableIn(bot, detail.projectId));
  const agent = agents.find(({ id }) => id === chosen);
  const reviewer = agent
    ? ({ type: "agent", botId: agent.id } as const)
    : model && ({ type: "model", model } as const);

  async function start() {
    if (starting || !reviewer) return;
    setStarting(true);
    setError(undefined);

    try {
      await aiReviews.run({
        type: "start-ai-review",
        item: forgeItemTarget(detail),
        reviewer,
        note,
        again: true,
      });

      if (!agent) remember();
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
      ready={reviewer !== undefined}
      modelPicker={
        agent ? undefined : (
          <ModelChoice
            label="Model that reviews"
            model={model}
            disabled={starting}
            onChoose={choose}
          />
        )
      }
      error={error}
      onAgentChange={setChosen}
      onNoteChange={setNote}
      onStart={() => void start()}
      onCancel={() => setReviewPanel(null)}
    >
      {agents.length > 0 &&
        agents.map((bot) => (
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
