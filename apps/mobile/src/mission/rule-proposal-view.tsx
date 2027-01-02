import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { radius, themed } from "../lib/theme";
import { Button } from "../ui/controls";
import { Field } from "../ui/field";
import { Txt } from "../ui/text";

export function RuleProposalView({
  rule,
  limit,
  answerable,
  disabled = false,
  answering,
  onSave,
  onRefuse,
}: {
  readonly rule: string;
  readonly limit: number;
  readonly answerable: boolean;
  readonly disabled?: boolean;
  readonly answering?: "save" | "refuse";
  readonly onSave: (rule: string) => void;
  readonly onRefuse: () => void;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState<string | null>(null);
  const blocked = disabled || answering !== undefined;

  return (
    <View style={styles.card}>
      <Txt variant="label" accessibilityRole="header">
        Remember this for next time?
      </Txt>
      {draft === null ? (
        <Txt tone="mutedForeground">{rule}</Txt>
      ) : (
        <Field
          accessibilityLabel="Rule"
          area
          autoFocus
          maxLength={limit}
          editable={!blocked}
          value={draft}
          onChangeText={setDraft}
        />
      )}
      {answerable ? (
        <View style={styles.actions}>
          <Button
            label="Save rule"
            size="compact"
            busy={answering === "save"}
            disabled={blocked || draft?.trim() === ""}
            onPress={() => onSave(draft ?? rule)}
          />
          {draft === null ? (
            <>
              <Button
                label="Edit"
                size="compact"
                tone="outline"
                disabled={blocked}
                onPress={() => setDraft(rule)}
              />
              <Button
                label="No thanks"
                size="compact"
                tone="ghost"
                busy={answering === "refuse"}
                disabled={blocked}
                onPress={onRefuse}
              />
            </>
          ) : (
            <Button
              label="Cancel"
              size="compact"
              tone="ghost"
              disabled={blocked}
              onPress={() => setDraft(null)}
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      padding: 14,
      gap: 10,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  }),
);
