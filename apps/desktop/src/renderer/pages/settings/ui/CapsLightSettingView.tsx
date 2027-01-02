import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Switch } from "@chef/ui/components/switch";
import { IconKeyboard } from "@pixilui/icons/react/keyboard";

import { SettingsRow } from "./SettingsLayout";

export function CapsLightSettingView({
  enabled,
  onEnabledChange,
  onTest,
}: {
  enabled: boolean;
  onEnabledChange(enabled: boolean): void;
  onTest(): void;
}) {
  return (
    <SettingsRow
      icon={<IconKeyboard />}
      title={
        <span className="flex flex-wrap items-center gap-2">
          Blink the Caps Lock light
          <Badge variant="secondary">Experimental</Badge>
        </span>
      }
      description="Blinks twice, again and again, while an agent waits for your answer and you're not looking at it. Stops after 5 minutes. Works on the built-in keyboard, and doesn't turn Caps Lock on."
    >
      <Button variant="outline" size="sm" aria-label="Test the Caps Lock light" onClick={onTest}>
        Test
      </Button>
      <Switch
        checked={enabled}
        aria-label="Blink the Caps Lock light"
        onCheckedChange={onEnabledChange}
      />
    </SettingsRow>
  );
}
