import type { RephraseSettings } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { modelLabel, traitsText, useModels } from "../../model/models";
import { SwitchRow, useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Button } from "../../ui/controls";
import { Field } from "../../ui/field";
import { Group, Row } from "../../ui/list";
import { ModelSheet } from "../../ui/model-sheet";

function Rephrase({ environment, snapshot, editable }: ServerPage) {
  const settings = snapshot.rephraseSettings;
  const catalog = useModels(environment);
  const [choosing, setChoosing] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const { busy, save } = useSave(environment.key);
  const instructions = text ?? settings.instructions;
  const change = (patch: Partial<RephraseSettings>) =>
    save({ type: "set-rephrase-settings", settings: { ...settings, ...patch } });

  return (
    <>
      <View style={styles.gap} />
      <Group>
        <SwitchRow
          title="Rephrase prompts"
          detail="Rewrite a prompt with AI before you send it"
          value={settings.enabled}
          disabled={!editable}
          onChange={(enabled) => change({ enabled })}
        />
        <SwitchRow
          title="Include attached images"
          detail="So the rewrite can refer to what they show"
          value={settings.includeImages}
          disabled={!editable || !settings.enabled}
          onChange={(includeImages) => change({ includeImages })}
        />
        <Row
          title="Model"
          value={[
            modelLabel(catalog, settings.model),
            traitsText({ auto: false, effort: settings.effort }),
          ]
            .filter(Boolean)
            .join(", ")}
          trail={editable ? "choose" : undefined}
          onPress={editable && settings.enabled ? () => setChoosing(true) : undefined}
        />
      </Group>
      <View style={styles.form}>
        <Field
          label="Instructions"
          area
          value={instructions}
          editable={editable && settings.enabled}
          onChangeText={setText}
          placeholder="Always write the prompt in English and end with acceptance criteria."
          help="Added to every rephrase."
        />
        {instructions === settings.instructions ? null : (
          <Button
            label="Save instructions"
            busy={busy}
            onPress={() => void change({ instructions }).then((done) => done && setText(null))}
          />
        )}
      </View>
      <ModelSheet
        open={choosing}
        catalog={{ ...catalog, hasClassifier: false }}
        choice={{ model: settings.model, traits: { effort: settings.effort, auto: false } }}
        onClose={() => setChoosing(false)}
        onChange={({ model, traits }) => void change({ model, effort: traits.effort })}
      />
    </>
  );
}

export default function RephraseScreen() {
  return <ServerPageScreen title="Rephrase">{(page) => <Rephrase {...page} />}</ServerPageScreen>;
}

const styles = StyleSheet.create({ gap: { height: 6 }, form: { padding: 16, gap: 12 } });
