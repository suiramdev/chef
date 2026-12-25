import { assistsDrafts, type AssistantChoice } from "@chef/client-runtime/drafts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { defaultDraftTitle, type Draft } from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { useNow } from "../../model/clock";
import { environments, type EnvironmentView } from "../../model/environments";
import { modelLabel, traitsText, useModels } from "../../model/models";
import { seedMission } from "../../model/new-mission";
import { useSend } from "../../model/remote";
import { allows, environmentParam, useEnvironment } from "../../model/use-environments";
import { openMission } from "../../model/use-mission-actions";
import { Button, IconButton, Segmented, Spinner } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Row } from "../../ui/list";
import { Markdown } from "../../ui/markdown";
import { ModelSheet } from "../../ui/model-sheet";
import { goBack, NavBar, Screen } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";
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
    <Screen
      header={
        <NavBar
          title="Draft"
          subtitle={
            state === "failed"
              ? "Couldn’t save"
              : state === "saving"
                ? "Saving…"
                : `Saved ${formatCompactRelativeTime(draft.updatedAt, now)}`
          }
          actions={
            editable ? (
              <>
                {assistant ? (
                  <IconButton
                    icon="enhance"
                    label="Ask AI"
                    disabled={working}
                    onPress={() => setSheet("ask")}
                  />
                ) : null}
                <IconButton icon="delete" label="Delete draft" onPress={() => setSheet("delete")} />
              </>
            ) : null
          }
        />
      }
      footer={
        <Button
          label={mission ? "Start another mission" : "Start mission"}
          tone={mission ? "secondary" : "primary"}
          disabled={!editable || working || !`${content.title}${content.body}`.trim()}
          onPress={() => void start()}
        />
      }
    >
      <View style={styles.banners}>
        {state === "failed" ? (
          <Banner
            tone="bad"
            icon="warning"
            title="Couldn’t save the draft"
            detail="Your changes are still on this phone."
            action={<Button label="Retry" size="sm" onPress={() => void flush()} />}
          />
        ) : null}
        {mission ? (
          <Banner
            icon="message-done"
            title="Started as a mission"
            detail={mission.name}
            action={
              <Button
                label="Open"
                size="sm"
                tone="secondary"
                onPress={() => openMission(environmentParam(environment), mission.id)}
              />
            }
          />
        ) : null}
        {job?.status === "working" ? (
          <Banner
            media={<Spinner size={18} />}
            title="Working on the draft"
            detail={job.instruction}
            action={
              <Button
                label="Stop"
                size="sm"
                tone="secondary"
                onPress={() => dismiss(job.requestId)}
              />
            }
          />
        ) : job?.status === "applied" ? (
          <Banner
            tone="good"
            icon="check"
            title="Applied"
            detail={job.instruction}
            action={
              <View style={styles.row}>
                <Button
                  label="Undo"
                  size="sm"
                  tone="ghost"
                  onPress={() => {
                    change(job.previous);
                    dismiss(job.requestId);
                  }}
                />
                <Button
                  label="Keep"
                  size="sm"
                  tone="secondary"
                  onPress={() => dismiss(job.requestId)}
                />
              </View>
            }
          />
        ) : job?.status === "failed" ? (
          <Banner
            tone="bad"
            icon="warning"
            title="Couldn’t change the draft"
            detail={job.message}
            action={
              <Button
                label="Dismiss"
                size="sm"
                tone="secondary"
                onPress={() => dismiss(job.requestId)}
              />
            }
          />
        ) : null}
      </View>
      <Segmented
        value={view}
        onChange={setView}
        options={[
          { id: "write", label: "Write" },
          { id: "read", label: "Read" },
        ]}
      />
      {view === "write" ? (
        <View style={styles.form}>
          <Field
            label="Title"
            value={content.title}
            editable={editable && !working}
            placeholder={defaultDraftTitle}
            onChangeText={(title) => change({ ...content, title })}
          />
          <Field
            label="What should be done"
            area
            value={content.body}
            editable={editable && !working}
            placeholder="Markdown works here"
            onChangeText={(body) => change({ ...content, body })}
          />
        </View>
      ) : (
        <View style={styles.form}>
          <Txt variant="display">{content.title || defaultDraftTitle}</Txt>
          {content.body.trim() ? (
            <Markdown text={content.body} />
          ) : (
            <Txt tone="mutedForeground">Nothing written yet.</Txt>
          )}
        </View>
      )}
      <Sheet
        open={sheet === "ask" || sheet === "model"}
        title="Ask AI"
        onClose={() => setSheet(null)}
        footer={
          <Button
            label="Ask AI"
            busy={pending === "ask"}
            disabled={busy || !instruction.trim()}
            onPress={() => void ask()}
          />
        }
      >
        <View style={styles.form}>
          <Field
            area
            autoFocus
            label="What should change?"
            value={instruction}
            onChangeText={setInstruction}
            placeholder="For example: cover the edge cases"
            help="It can read this project’s code."
          />
        </View>
        <View style={styles.gap} />
        <Group>
          <Row
            title="Model"
            value={[
              modelLabel(catalog, choice.model),
              traitsText({ auto: false, effort: choice.effort }),
            ]
              .filter(Boolean)
              .join(", ")}
            trail="choose"
            onPress={() => setSheet("model")}
          />
        </Group>
        <ModelSheet
          open={sheet === "model"}
          catalog={{ ...catalog, hasClassifier: false }}
          choice={{ model: choice.model, traits: { effort: choice.effort, auto: false } }}
          onClose={() => setSheet("ask")}
          onChange={({ model, traits }) => setChoice({ model, effort: traits.effort })}
        />
      </Sheet>
      <Sheet
        open={sheet === "delete"}
        title="Delete this draft?"
        onClose={() => setSheet(null)}
        footer={
          <Button
            label="Delete draft"
            tone="destructive"
            busy={pending === "delete-draft"}
            onPress={() =>
              void send({ type: "delete-draft", draftId: draft.id }, "snapshot").then((done) => {
                if (!done) return;
                goBack("/drafts");
                toast("Draft deleted", { icon: "delete" });
              })
            }
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          This can’t be undone. A mission started from it stays.
        </Txt>
      </Sheet>
    </Screen>
  );
}

export default function DraftScreen() {
  const { draftId, server } = useLocalSearchParams<{ draftId: string; server: string }>();
  const environment = useEnvironment(server);
  const draft = environment?.snapshot?.drafts.find((entry) => entry.id === draftId);

  return environment && draft ? (
    <Editor key={draft.id} environment={environment} draft={draft} />
  ) : (
    <Screen header={<NavBar title="Draft" />}>
      <Empty icon="note" title="Draft not found" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  banners: { paddingHorizontal: 16, gap: 8, paddingBottom: 10 },
  row: { flexDirection: "row", gap: 4 },
  form: { paddingHorizontal: 16, gap: 16, paddingTop: 10 },
  gap: { height: 14 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
