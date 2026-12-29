import { StyleSheet, View } from "react-native";

import { Button } from "../ui/controls";
import { Banner } from "../ui/feedback";

export function SafeModeBannerView({
  server,
  detail,
  busy,
  onTurnOn,
}: {
  readonly server: string;
  readonly detail: string;
  readonly busy?: boolean;
  readonly onTurnOn?: () => void;
}) {
  return (
    <View style={styles.banner}>
      <Banner tone="warn" icon="warning" title={`Plug-ins are off on ${server}`} detail={detail} />
      {onTurnOn ? (
        <Button label="Turn plug-ins back on" tone="secondary" busy={busy} onPress={onTurnOn} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
});
