import { useEffect, useState } from "react";

import { useCapsLightSettings } from "../../../shared/model";
import { CapsLightSettingView } from "./CapsLightSettingView";

export function CapsLightSetting() {
  const { enabled, setEnabled } = useCapsLightSettings();
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    let active = true;

    void window.chef.capsLightSupported().then((next) => {
      if (active) setSupported(next);
    });

    return () => {
      active = false;
    };
  }, []);

  return supported ? (
    <CapsLightSettingView
      enabled={enabled}
      onEnabledChange={setEnabled}
      onTest={() => window.chef.setCapsLight("test")}
    />
  ) : null;
}
