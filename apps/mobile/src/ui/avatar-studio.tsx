import { View } from "react-native";

import { keepStills, useWantedStills } from "../model/avatar-stills";
import AvatarStudioDom from "./avatar-studio.dom";
import { domEngine } from "./dom-engine";

const keep = (stills: Record<string, string>) => {
  keepStills(stills);

  return Promise.resolve();
};

export function AvatarStudio() {
  const avatars = useWantedStills();

  if (avatars.length === 0) return null;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
    >
      <AvatarStudioDom
        avatars={avatars}
        onStills={keep}
        dom={{ ...domEngine, scrollEnabled: false, style: { width: 1, height: 1 } }}
      />
    </View>
  );
}
