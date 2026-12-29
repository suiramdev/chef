import { defaultKeybinds, sameShortcut, useKeybinds } from "../../../shared/model";
import { keybindCategories } from "../config/keybinds";
import { KeybindGroup, KeybindRow, KeybindsSettingsView } from "./KeybindsSettingsView";
import { ShortcutRecorder } from "./ShortcutRecorder";

export function KeybindsSettings() {
  const { keybinds, bind, resetAll } = useKeybinds();
  const customized = keybindCategories.some((category) =>
    category.actions.some(({ id }) => !sameShortcut(keybinds[id], defaultKeybinds[id])),
  );

  return (
    <KeybindsSettingsView customized={customized} onResetAll={resetAll}>
      {keybindCategories.map((category) => (
        <KeybindGroup key={category.title} title={category.title}>
          {category.actions.map(({ id, label, description }) => {
            const changed = !sameShortcut(keybinds[id], defaultKeybinds[id]);

            return (
              <KeybindRow
                key={id}
                label={label}
                description={description}
                recorder={
                  <ShortcutRecorder
                    label={label}
                    shortcut={keybinds[id]}
                    onRecord={(shortcut) => bind(id, shortcut)}
                  />
                }
                onReset={changed ? () => bind(id, defaultKeybinds[id]) : undefined}
              />
            );
          })}
        </KeybindGroup>
      ))}
    </KeybindsSettingsView>
  );
}
