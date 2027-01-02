import type { ForgeItemTarget } from "@chef/domain";
import { useState } from "react";

import { userMessage } from "../../../shared/api";
import { useChosenModel } from "../model/use-chosen-model";
import type { GuideReading } from "../model/use-reading-guide";
import { useItem } from "./item-context";
import { ModelChoice } from "./ModelChoice";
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
  const { model, choose, remember } = useChosenModel("guide", reading.guide?.writer);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>();

  async function start() {
    if (starting || !model) return;
    setStarting(true);
    setError(undefined);

    try {
      await reading.run({
        type: "write-reading-guide",
        item: target,
        writer: model,
        again: onDone !== undefined,
      });

      remember();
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
      ready={model !== undefined}
      error={error}
      onStart={() => void start()}
      onCancel={onDone}
      modelPicker={
        <ModelChoice
          label="Model that writes the guide"
          model={model}
          disabled={starting}
          onChoose={choose}
        />
      }
    />
  );
}
