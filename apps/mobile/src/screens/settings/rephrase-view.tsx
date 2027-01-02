import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { SwitchRow } from "../../settings/parts";
import { Button } from "../../ui/controls";
import { Field } from "../../ui/field";
import { Group, Row } from "../../ui/list";

export function RephraseView({
  enabled,
  automatic,
  images,
  model,
  editable,
  instructions,
  changed,
  saving = false,
  onEnabled,
  onAutomatic,
  onImages,
  onModel,
  onInstructions,
  onSave,
  sheet,
}: {
  readonly enabled: boolean;
  readonly automatic: boolean;
  readonly images: boolean;
  readonly model: string;
  readonly editable: boolean;
  readonly instructions: string;
  readonly changed: boolean;
  readonly saving?: boolean;
  readonly onEnabled: (enabled: boolean) => Promise<boolean>;
  readonly onAutomatic: (automatic: boolean) => Promise<boolean>;
  readonly onImages: (images: boolean) => Promise<boolean>;
  readonly onModel: () => void;
  readonly onInstructions: (instructions: string) => void;
  readonly onSave: () => void;
  readonly sheet?: ReactNode;
}) {
  return (
    <>
      <View style={styles.gap} />
      <Group>
        <SwitchRow
          title="Rephrase prompts"
          detail="Rewrite a prompt with AI before you send it"
          value={enabled}
          disabled={!editable}
          onChange={onEnabled}
        />
        <SwitchRow
          title="Rephrase when you send"
          detail="Rewrites each message, then sends the new version"
          value={automatic}
          disabled={!editable || !enabled}
          onChange={onAutomatic}
        />
        <SwitchRow
          title="Include attached images"
          detail="So the rewrite can refer to what they show"
          value={images}
          disabled={!editable || !enabled}
          onChange={onImages}
        />
        <Row
          title="Model"
          value={model}
          trail={editable ? "choose" : undefined}
          onPress={editable && enabled ? onModel : undefined}
        />
      </Group>
      <View style={styles.form}>
        <Field
          label="Instructions"
          area
          value={instructions}
          editable={editable && enabled}
          onChangeText={onInstructions}
          placeholder="Always write the prompt in English and end with acceptance criteria."
          help="Added to every rephrase."
        />
        {changed ? <Button label="Save instructions" busy={saving} onPress={onSave} /> : null}
      </View>
      {sheet}
    </>
  );
}

const styles = StyleSheet.create({ gap: { height: 6 }, form: { padding: 16, gap: 12 } });
