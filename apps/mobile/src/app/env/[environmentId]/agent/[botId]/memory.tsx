import type { AgentMemoryFile } from "@chef/domain";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useEnvironment } from "../../../../../model/use-environments";
import { Button, IconButton } from "../../../../../ui/controls";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { Field } from "../../../../../ui/field";
import { Group, Row } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { toast } from "../../../../../ui/toast";

export default function AgentMemoryScreen() {
  const params = useLocalSearchParams<{ environmentId: string; botId: string }>();
  const environment = useEnvironment(params.environmentId);
  const bot = environment?.snapshot?.bots.find((entry) => entry.id === params.botId);
  const remote = useRemote(
    environment?.key,
    { type: "agent-memory", botId: params.botId },
    "agent-memory",
  );

  const { busy, pending, send } = useSend(environment?.key);
  const [open, setOpen] = useState<AgentMemoryFile | null>(null);
  const [text, setText] = useState("");
  const admin = allows(environment, "admin") && environment?.state === "connected";
  const files = remote.value?.files ?? [];

  const change = async (kind: "save" | "delete") => {
    if (!open) return;
    const done =
      kind === "save"
        ? await send(
            { type: "save-agent-memory", botId: params.botId, name: open.name, content: text },
            "agent-memory",
            { tag: kind },
          )
        : await send(
            { type: "delete-agent-memory", botId: params.botId, name: open.name },
            "agent-memory",
            { tag: kind },
          );

    if (!done) return;
    await remote.refresh();
    setOpen(null);
    toast(kind === "save" ? "Saved" : "Deleted");
  };

  return (
    <Screen
      header={
        <NavBar
          title="Memory"
          subtitle={`What ${bot?.name ?? "this agent"} learned`}
          actions={
            <IconButton
              icon="regenerate"
              label="Refresh"
              busy={remote.loading}
              onPress={() => void remote.refresh()}
            />
          }
        />
      }
    >
      {remote.error ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : !remote.value ? (
        <Loading label="Loading memory" />
      ) : files.length === 0 ? (
        <Empty
          icon="memory"
          title="Nothing learned yet"
          detail="Notes the agent keeps for itself show up here."
        />
      ) : (
        <>
          <View style={styles.gap} />
          <Group>
            {files.map((file) => (
              <Row
                key={file.name}
                icon="memory"
                title={file.name}
                detail={file.content ?? "Too large to show"}
                detailLines={2}
                trail={file.content === null ? undefined : "forward"}
                onPress={
                  file.content === null
                    ? undefined
                    : () => {
                        setOpen(file);
                        setText(file.content ?? "");
                      }
                }
              />
            ))}
          </Group>
        </>
      )}
      <Sheet
        open={open !== null}
        title={open?.name}
        onClose={() => setOpen(null)}
        footer={
          admin ? (
            <>
              <Button
                label="Save"
                busy={pending === "save"}
                disabled={busy || text === open?.content}
                onPress={() => void change("save")}
              />
              <Button
                label="Delete"
                tone="destructive"
                busy={pending === "delete"}
                disabled={busy}
                onPress={() => void change("delete")}
              />
            </>
          ) : undefined
        }
      >
        <View style={styles.form}>
          <Field area editable={admin} value={text} onChangeText={setText} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { height: 8 }, form: { paddingHorizontal: 16 } });
