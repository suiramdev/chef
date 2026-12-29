import { assistsDrafts, type AssistantChoice } from "@chef/client-runtime/drafts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { defaultDraftTitle, type Draft } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { useNow } from "../../model/clock";
import { environments, type EnvironmentView } from "../../model/environments";
import { modelLabel, traitsText, useModels } from "../../model/models";
import { seedMission } from "../../model/new-mission";
import { useSend } from "../../model/remote";
import { allows, environmentParam, useEnvironment } from "../../model/use-environments";
import { openMission } from "../../model/use-mission-actions";
import {
  AskAiSheet,
  DeleteDraftSheet,
  DraftNotFoundView,
  DraftView,
} from "../../screens/drafts/draftId-view";
import { ModelSheet } from "../../ui/model-sheet";
import { goBack } from "../../ui/screen";
import { toast } from "../../ui/toast";

type Content = { readonly title: string; readonly body: string };

const saveDelay = 600;

const contentOf = (title: string, body: string): Content => ({
  title: title.trim() || defaultDraftTitle,
  body,
});

const same = (left: Content, right: Content) =>
  left.title === right.title && left.body === right.body;

function useSaved(environment: EnvironmentView, draft: Draft) {
  const stored = contentOf(draft.title, draft.body);
  const [content, setContent] = useState<Content>({
    title: draft.title === defaultDraftTitle ? "" : draft.title,
    body: draft.body,
  });

  const [state, setState] = useState<"saved" | "saving" | "failed">("saved");
  const known = useRef(stored);
  const waiting = useRef<Content | null>(null);
  const writing = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { key } = environment;
  const { id } = draft;

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    await writing.current;
    const next = waiting.current;

    if (!next) return true;
    waiting.current = null;
    let failure: unknown = null;

    writing.current = environments
      .call(key, { type: "update-draft", draftId: id, ...next }, "snapshot")
      .then(
        () => {
          known.current = next;
        },
        (cause: unknown) => {
          failure = cause;
          waiting.current ??= next;
        },
      );

    await writing.current;
    writing.current = null;
    setState(failure ? "failed" : waiting.current ? "saving" : "saved");

    return failure === null;
  }, [id, key]);

  const change = (next: Content) => {
    setContent(next);
    waiting.current = contentOf(next.title, next.body);
    setState("saving");

    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), saveDelay);
  };

  useEffect(() => {
    if (waiting.current || writing.current) return;
    const next = contentOf(draft.title, draft.body);

    if (same(known.current, next)) return;
    known.current = next;
    setContent({ title: next.title === defaultDraftTitle ? "" : next.title, body: next.body });
  }, [draft.body, draft.title, state]);

  useEffect(() => () => void flush(), [flush]);

  return { content, change, flush, state };
}

function Editor({
  environment,
  draft,
}: {
  readonly environment: EnvironmentView;
  readonly draft: Draft;
}) {
  const now = useNow();
  const { content, change, flush, state } = useSaved(environment, draft);
  const [view, setView] = useState<"write" | "read">(draft.body ? "read" : "write");
  const [sheet, setSheet] = useState<"ask" | "model" | "delete" | null>(null);
  const [instruction, setInstruction] = useState("");
  const [dismissed, setDismissed] = useState<string | null>(null);
  const catalog = useModels(environment);
  const { busy, pending, send } = useSend(environment.key);
  const snapshot = environment.snapshot;
  const assistants = snapshot?.agentAccounts.filter(assistsDrafts) ?? [];
  const [choice, setChoice] = useState<Pick<AssistantChoice, "model" | "effort">>({
    model: null,
    effort: null,
  });

  const editable = environment.state === "connected" && allows(environment, "operate");
  const job = snapshot?.draftAssists.find(
    (entry) => entry.draftId === draft.id && entry.requestId !== dismissed,
  );

  const working = job?.status === "working" || pending === "ask";
  const mission = snapshot?.missions.find((entry) => entry.id === draft.launchedMissionId);
  const [assistant] = assistants;

  const dismiss = (requestId: string) => {
    setDismissed(requestId);

    void environments
      .call(
        environment.key,
        { type: "cancel-draft-improvement", requestId },
        "draft-improvement-cancelled",
      )
      .catch(() => undefined);
  };

  const ask = async () => {
    if (!assistant || !(await flush())) return;
    const done = await send(
      {
        type: "improve-draft",
        requestId: globalThis.crypto.randomUUID(),
        draftId: draft.id,
        projectId: draft.projectId,
        agentAccountId: assistant.id,
        ...choice,
        ...contentOf(content.title, content.body),
        selection: null,
        instruction: instruction.trim(),
        context: { mentions: [], attachmentIds: [] },
      },
      "snapshot",
      { tag: "ask", timeoutMs: 60_000 },
    );

    if (!done) return;
    setInstruction("");
    setSheet(null);
  };

  const start = async () => {
    if (!(await flush())) return;
    const title = content.title.trim();

    seedMission({
      server: environment.key,
      projectId: draft.projectId,
      draftId: draft.id,
      prompt: {
        text: [title, content.body.trim()].filter(Boolean).join("\n\n"),
        mentions: [],
      },
    });

    router.push("/new");
  };

  return (
    <DraftView
      title={content.title}
      body={content.body}
      untitled={defaultDraftTitle}
      mode={view}
      saving={state}
      saved={formatCompactRelativeTime(draft.updatedAt, now)}
      editable={editable}
      working={working}
      mission={mission?.name}
      assist={job?.status}
      assistDetail={job?.status === "failed" ? job.message : job?.instruction}
      onTitle={(title) => change({ ...content, title })}
      onBody={(body) => change({ ...content, body })}
      onMode={setView}
      onRetrySave={() => void flush()}
      onAsk={assistant ? () => setSheet("ask") : undefined}
      onDelete={() => setSheet("delete")}
      onStart={() => void start()}
      onOpenMission={() => mission && openMission(environmentParam(environment), mission.id)}
      onUndoAssist={() => {
        if (job?.status !== "applied") return;
        change(job.previous);
        dismiss(job.requestId);
      }}
      onDismissAssist={() => job && dismiss(job.requestId)}
      sheets={
        <>
          <AskAiSheet
            open={sheet === "ask" || sheet === "model"}
            instruction={instruction}
            model={[
              modelLabel(catalog, choice.model),
              traitsText({ auto: false, effort: choice.effort }),
            ]
              .filter(Boolean)
              .join(", ")}
            asking={pending === "ask"}
            busy={busy}
            onInstruction={setInstruction}
            onModel={() => setSheet("model")}
            onAsk={() => void ask()}
            onClose={() => setSheet(null)}
            modelSheet={
              <ModelSheet
                open={sheet === "model"}
                catalog={{ ...catalog, hasClassifier: false }}
                choice={{ model: choice.model, traits: { effort: choice.effort, auto: false } }}
                onClose={() => setSheet("ask")}
                onChange={({ model, traits }) => setChoice({ model, effort: traits.effort })}
              />
            }
          />
          <DeleteDraftSheet
            open={sheet === "delete"}
            deleting={pending === "delete-draft"}
            onClose={() => setSheet(null)}
            onDelete={() =>
              void send({ type: "delete-draft", draftId: draft.id }, "snapshot").then((done) => {
                if (!done) return;
                goBack("/drafts");
                toast("Draft deleted", { icon: "delete" });
              })
            }
          />
        </>
      }
    />
  );
}

export default function DraftScreen() {
  const { draftId, server } = useLocalSearchParams<{ draftId: string; server: string }>();
  const environment = useEnvironment(server);
  const draft = environment?.snapshot?.drafts.find((entry) => entry.id === draftId);

  return environment && draft ? (
    <Editor key={draft.id} environment={environment} draft={draft} />
  ) : (
    <DraftNotFoundView />
  );
}
