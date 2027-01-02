import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { HuggingFaceModelId } from "@chef/domain";
import type { FoundSpeechModel, SpeechModelKind } from "@chef/protocol";
import { useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { AddSpeechModelDialogView, FoundSpeechModelView } from "./AddSpeechModelDialogView";

const numbers = new Intl.NumberFormat("en", { notation: "compact" });

const texts = {
  listening: { title: "Add a listening model", example: "whisper small" },
  speaking: { title: "Add a voice", example: "mms-tts-fra" },
} satisfies Record<SpeechModelKind, { title: string; example: string }>;

const detailsOf = ({ size, downloads, license }: FoundSpeechModel) =>
  [
    ...(size > 0 ? [formatByteSize(size)] : []),
    ...(downloads > 0 ? [`${numbers.format(downloads)} downloads a month`] : []),
    license ? `License: ${license}` : "No license given",
  ].join(" · ");

export function AddSpeechModelDialog({
  kind,
  added,
  onAdd,
  onClose,
}: {
  kind: SpeechModelKind;
  added: ReadonlyArray<string>;
  onAdd(model: HuggingFaceModelId): Promise<void>;
  onClose(): void;
}) {
  const [found, setFound] = useState<ReadonlyArray<FoundSpeechModel>>();
  const [error, setError] = useState<string>();
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const newest = useRef(0);

  const search = (query: string) => {
    newest.current += 1;

    const own = newest.current;

    setSearching(true);
    setError(undefined);

    void desktop
      .searchSpeechModels(kind, query)
      .then(
        (models) => {
          if (own === newest.current) setFound(models);
        },
        (cause: unknown) => {
          if (own === newest.current) setError(userMessage(cause));
        },
      )
      .finally(() => {
        if (own === newest.current) setSearching(false);
      });
  };

  const add = (model: HuggingFaceModelId) => {
    setAdding(true);
    setError(undefined);

    void onAdd(model)
      .then(onClose, (cause: unknown) => setError(userMessage(cause)))
      .finally(() => setAdding(false));
  };

  return (
    <AddSpeechModelDialogView
      open
      {...texts[kind]}
      searching={searching}
      searched={found !== undefined}
      error={error}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSearch={search}
    >
      {found && found.length > 0
        ? found.map((model) => (
            <FoundSpeechModelView
              key={model.id}
              name={model.id.slice("hf:".length)}
              details={detailsOf(model)}
              problem={model.problem ?? undefined}
              added={added.includes(model.id)}
              disabled={adding}
              onAdd={() => add(model.id)}
            />
          ))
        : null}
    </AddSpeechModelDialogView>
  );
}
