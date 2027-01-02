import type { RephraseSettings } from "@chef/domain";
import { useState } from "react";

import { modelLabel, traitsText, useModels } from "../../model/models";
import { RephraseView } from "../../screens/settings/rephrase-view";
import { useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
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
    <RephraseView
      enabled={settings.enabled}
      automatic={settings.automatic}
      images={settings.includeImages}
      model={[
        modelLabel(catalog, settings.model),
        traitsText({ auto: false, effort: settings.effort }),
      ]
        .filter(Boolean)
        .join(", ")}
      editable={editable}
      instructions={instructions}
      changed={instructions !== settings.instructions}
      saving={busy}
      onEnabled={(enabled) => change({ enabled })}
      onAutomatic={(automatic) => change({ automatic })}
      onImages={(includeImages) => change({ includeImages })}
      onModel={() => setChoosing(true)}
      onInstructions={setText}
      onSave={() => void change({ instructions }).then((done) => done && setText(null))}
      sheet={
        <ModelSheet
          open={choosing}
          catalog={{ ...catalog, hasClassifier: false }}
          choice={{ model: settings.model, traits: { effort: settings.effort, auto: false } }}
          onClose={() => setChoosing(false)}
          onChange={({ model, traits }) => void change({ model, effort: traits.effort })}
        />
      }
    />
  );
}

export default function RephraseScreen() {
  return <ServerPageScreen title="Rephrase">{(page) => <Rephrase {...page} />}</ServerPageScreen>;
}
