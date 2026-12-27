import {
  forgeItemMention,
  type MentionData,
  type MentionedValue,
  payloadOf,
} from "@chef/client-runtime/mentions";
import { type AgentAvatarId, botAvatar, piAvatar, type Repository } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { useCallback, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { useTheme } from "../lib/theme";
import type { Attachment } from "../model/attachments";
import { useFeltStills } from "../model/felt-stills";
import { editorValue, type MentionQuery, type Prompt, promptOf, samePrompt } from "../model/prompt";
import ComposerEditorDom, { type EditorDraft } from "./composer-editor.dom";
import { domEngine } from "./dom-engine";
import { Txt } from "./text";

const settled = Promise.resolve();
const noRepositories: ReadonlyArray<Repository> = [];

export function ComposerEditor({
  prompt,
  inserts,
  blurs,
  attachments,
  snapshot,
  onPrompt,
  onQuery,
  onFocused,
  onHeight,
  ...look
}: {
  readonly prompt: Prompt;
  readonly inserts: ReadonlyArray<MentionData>;
  readonly blurs: number;
  readonly attachments: ReadonlyArray<Attachment>;
  readonly snapshot: Snapshot | null;
  readonly placeholder: string;
  readonly open: boolean;
  readonly disabled: boolean;
  readonly autoFocus: boolean;
  readonly wave: "idle" | "working" | "landed";
  readonly onPrompt: (prompt: Prompt) => void;
  readonly onQuery: (query: MentionQuery | null) => void;
  readonly onFocused: (focused: boolean) => void;
  readonly onHeight: (height: number) => void;
}) {
  const { dark } = useTheme();
  const [ready, setReady] = useState(false);
  const [restarts, setRestarts] = useState(0);
  const repositories = useMemo(
    () => snapshot?.projects.flatMap((project) => project.repositories) ?? noRepositories,
    [snapshot],
  );

  const known = useRef<{ prompt: Prompt; draft: EditorDraft } | null>(null);

  if (known.current?.prompt !== prompt)
    known.current = {
      prompt,
      draft: {
        revision: (known.current?.draft.revision ?? 0) + 1,
        value: editorValue(prompt, repositories, attachments),
      },
    };

  const targets = useMemo(
    () => [
      ...prompt.mentions.map(({ target }) => target),
      ...inserts.map((mention) => payloadOf(mention).target),
    ],
    [inserts, prompt.mentions],
  );

  const bots = useMemo(
    () =>
      targets.flatMap((target) =>
        target.type === "bot" ? (snapshot?.bots.filter(({ id }) => id === target.botId) ?? []) : [],
      ),
    [snapshot, targets],
  );

  const avatars = useMemo<ReadonlyArray<AgentAvatarId>>(
    () => [piAvatar, ...bots.map(botAvatar)],
    [bots],
  );

  const stills = useFeltStills(avatars);

  const pictures = useMemo(() => {
    const found: Record<string, string | null | undefined> = { "agent:pi": stills[piAvatar] };

    for (const bot of bots) found[`agent:${bot.id}`] = bot.image ?? stills[botAvatar(bot)];

    for (const target of targets)
      if (target.type === "project")
        found[`project:${target.projectId}`] = snapshot?.projects.find(
          ({ id }) => id === target.projectId,
        )?.image;

    return Object.fromEntries(
      Object.entries(found).flatMap(([key, source]) => (source ? [[key, source]] : [])),
    );
  }, [bots, snapshot, stills, targets]);

  const forgeItems = useMemo(
    () =>
      Object.fromEntries(
        targets.flatMap((target) =>
          target.type === "forge-item"
            ? [
                [
                  forgeItemMention(target).key,
                  { kind: target.kind, state: target.state, draft: target.draft },
                ],
              ]
            : [],
        ),
      ),
    [targets],
  );

  const { draft } = known.current;

  const change = useCallback(
    (revision: number, value: MentionedValue) => {
      const next = promptOf(value);

      if (known.current?.draft.revision === revision && !samePrompt(known.current.prompt, next)) {
        known.current = { prompt: next, draft: known.current.draft };
        onPrompt(next);
      }

      return settled;
    },
    [onPrompt],
  );

  const query = useCallback(
    (next: MentionQuery | null) => {
      onQuery(next);

      return settled;
    },
    [onQuery],
  );

  const focus = useCallback(
    (next: boolean) => {
      onFocused(next);

      return settled;
    },
    [onFocused],
  );

  const measure = useCallback(
    (height: number) => {
      onHeight(Math.ceil(height));
      setReady(true);

      return settled;
    },
    [onHeight],
  );

  return (
    <View style={StyleSheet.absoluteFill}>
      {ready || prompt.text ? null : (
        <Txt tone="mutedForeground" numberOfLines={1} style={styles.waiting}>
          {look.placeholder}
        </Txt>
      )}
      <ComposerEditorDom
        key={restarts}
        draft={draft}
        inserts={inserts}
        blurs={blurs}
        pictures={pictures}
        forgeItems={forgeItems}
        dark={dark}
        {...look}
        onChange={change}
        onTrigger={query}
        onFocused={focus}
        onHeight={measure}
        dom={{
          ...domEngine,
          scrollEnabled: false,
          bounces: false,
          hideKeyboardAccessoryView: true,
          keyboardDisplayRequiresUserAction: false,
          automaticallyAdjustContentInsets: false,
          contentInsetAdjustmentBehavior: "never",
          onContentProcessDidTerminate: () => {
            known.current = null;
            setRestarts((count) => count + 1);
          },
          style: styles.editor,
          containerStyle: styles.editor,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { flex: 1, backgroundColor: "transparent" },
  waiting: { position: "absolute", top: 13, left: 48, right: 48 },
});
