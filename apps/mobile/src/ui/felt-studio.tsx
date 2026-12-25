import { View } from "react-native";

import { keepStills, useWantedStills } from "../model/felt-stills";
import { domEngine } from "./dom-engine";
import FeltStudioDom from "./felt-studio.dom";

const keep = (stills: Record<string, string>) => {
  keepStills(stills);

  return Promise.resolve();
};

export function FeltStudio() {
  const avatars = useWantedStills();

  if (avatars.length === 0) return null;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
    >
      <FeltStudioDom
        avatars={avatars}
        onStills={keep}
        dom={{ ...domEngine, scrollEnabled: false, style: { width: 1, height: 1 } }}
      />
    </View>
  );
}
