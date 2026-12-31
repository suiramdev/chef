import type { ForgeItemTarget } from "@chef/domain";
import { useState } from "react";

import { ModelSelector } from "../../../features/select-model";
import { useDesktopState, userMessage } from "../../../shared/api";
import { lastWriter, rememberWriter, type GuideWriter } from "../model/guide-writer";
import type { GuideReading } from "../model/use-reading-guide";
import { useItem } from "./item-context";
import { StartGuideView } from "./StartGuideView";

export function StartGuide({
  target,
  reading,
  onDone,
}: {
  target: ForgeItemTarget;
  reading: GuideReading;
  onDone?(): void;
}) {
  const { detail, announce } = useItem();
  const { view } = useDesktopState();
  const accounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const [chosen, setChosen] = useState<GuideWriter | undefined>(
    () => reading.guide?.writer ?? lastWriter(),
  );

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>();
  const fallback = accounts.find(({ harnessId }) => harnessId === "pi") ?? accounts[0];
  const writer: GuideWriter | undefined =
    chosen && accounts.some(({ id }) => id === chosen.agentAccountId)
      ? chosen
      : fallback && { agentAccountId: fallback.id, model: null, effort: null };

  async function start() {
    if (starting || !writer) return;
    setStarting(true);
    setError(undefined);

    try {
      await reading.run({
        type: "write-reading-guide",
        item: target,
        writer,
        again: onDone !== undefined,
      });

      rememberWriter(writer);
      announce("Writing the guide.");
      onDone?.();
    } catch (failure) {
      setError(`The guide didn’t start. ${userMessage(failure)}`);
    } finally {
      setStarting(false);
    }
  }

  return (
    <StartGuideView
      open={detail.state === "open"}
      again={onDone !== undefined}
      starting={starting}
      ready={writer !== undefined}
      error={error}
      onStart={() => void start()}
      onCancel={onDone}
      modelPicker={
        <ModelSelector
          value={writer ? { agentAccountId: writer.agentAccountId, model: writer.model } : null}
          traits={{ effort: writer?.effort ?? null, auto: false }}
          allowAuto={false}
          onValueChange={({ agentAccountId, model }, _model, { effort }) =>
            setChosen({ agentAccountId, model, effort })
          }
          placeholder="No model provider"
          disabled={starting || accounts.length === 0}
          triggerProps={{ "aria-label": "Model that writes the guide" }}
        />
      }
    />
  );
}
