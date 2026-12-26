import { type BarcodeScanningResult, CameraView, useCameraPermissions } from "expo-camera";
import * as Linking from "expo-linking";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { radius } from "../../lib/theme";
import { themeColors } from "../../lib/theme-colors";
import { type PairingTarget, readScannedCode } from "../../model/pairing-input";
import { Button, IconButton } from "../controls";
import { Icon } from "../icon";
import { Txt } from "../text";

type Camera = "checking" | "ready" | "denied" | "unavailable";

const night = themeColors.dark;
const web = process.env.EXPO_OS === "web";

function Viewfinder() {
  return (
    <View style={styles.finder}>
      <View style={[styles.corner, styles.topLeft]} />
      <View style={[styles.corner, styles.topRight]} />
      <View style={[styles.corner, styles.bottomLeft]} />
      <View style={[styles.corner, styles.bottomRight]} />
    </View>
  );
}

export function ScanStep({
  onTarget,
  onManual,
  onClose,
}: {
  readonly onTarget: (target: PairingTarget) => void;
  readonly onManual: () => void;
  readonly onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission, readPermission] = useCameraPermissions();
  const [available, setAvailable] = useState<boolean | null>(web ? null : true);
  const [torch, setTorch] = useState(false);
  const [foreign, setForeign] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const handled = useRef(false);

  useEffect(() => {
    if (!web) return;
    void CameraView.isAvailableAsync()
      .catch(() => false)
      .then(setAvailable);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void readPermission();
    });

    return () => subscription.remove();
  }, [readPermission]);

  useEffect(() => {
    if (asked || !available || !permission || permission.granted || !permission.canAskAgain) return;
    setAsked(true);
    void requestPermission().catch(() => null);
  }, [asked, available, permission, requestPermission]);

  const camera: Camera =
    available === false
      ? "unavailable"
      : available === null || !permission
        ? "checking"
        : permission.granted
          ? "ready"
          : permission.canAskAgain
            ? "checking"
            : web
              ? "unavailable"
              : "denied";

  const scanned = ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;
    const code = readScannedCode(data);

    if (code.kind === "foreign") {
      setForeign(code.data);

      return;
    }

    handled.current = true;
    onTarget(code.target);
  };

  const blocked = camera === "denied" || camera === "unavailable";

  return (
    <View style={styles.screen}>
      {camera === "ready" ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={scanned}
          enableTorch={torch}
          onMountError={() => setAvailable(false)}
        />
      ) : null}
      <View style={[styles.nav, { marginTop: insets.top }]}>
        <View style={styles.button}>
          <IconButton icon="close" label="Close" onPress={onClose} tone="solid" ink="background" />
        </View>
        <Txt variant="title" accessibilityRole="header" style={styles.light}>
          Add a server
        </Txt>
        <View style={styles.button}>
          {camera === "ready" ? (
            <IconButton
              icon={torch ? "flash-off" : "flashlight"}
              label={torch ? "Turn off the flashlight" : "Turn on the flashlight"}
              tone="solid"
              ink="background"
              onPress={() => setTorch((on) => !on)}
            />
          ) : (
            <View style={styles.button} />
          )}
        </View>
      </View>
      <View style={styles.middle}>
        {blocked ? (
          <View style={styles.blocked}>
            <Icon icon="camera-off" size={34} color={night.foreground} />
            <Txt variant="display" style={[styles.light, styles.blockedTitle]}>
              {camera === "denied" ? "Camera access is off" : "No camera here"}
            </Txt>
            <Txt style={styles.dim}>
              {camera === "denied"
                ? "Chef uses the camera only to read pairing codes. Turn it on in Settings, or type the address instead."
                : "Type the address and the code instead."}
            </Txt>
            {camera === "denied" ? (
              <View style={styles.settings}>
                <Button
                  label="Open Settings"
                  tone="outline"
                  onPress={() => void Linking.openSettings()}
                />
              </View>
            ) : null}
          </View>
        ) : (
          <Viewfinder />
        )}
        {foreign && camera === "ready" ? (
          <View style={styles.foreign} accessibilityRole="alert">
            <Txt variant="label" style={styles.light}>
              This isn’t a Chef pairing code
            </Txt>
            <Txt variant="caption" style={styles.dim} numberOfLines={2}>
              It opens {foreign}
            </Txt>
          </View>
        ) : null}
      </View>
      <View style={[styles.panel, { paddingBottom: Math.max(insets.bottom, 12) + 12 }]}>
        <Txt variant="heading" style={styles.light}>
          Point at the code on your computer
        </Txt>
        <Txt variant="small" style={styles.dim}>
          In Chef: Settings, Connections, Pair a device. On a server without a screen, run
          chef-daemon pair.
        </Txt>
        <View style={styles.enter}>
          <Button label="Enter address" icon="keyboard" onPress={onManual} />
        </View>
      </View>
    </View>
  );
}

const corner = 44;
const stroke = 4;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0c0c0c" },
  light: { color: night.foreground },
  dim: { color: night.mutedForeground },
  nav: {
    height: 52,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  button: { width: 44, height: 44 },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  finder: { width: 248, height: 248 },
  corner: { position: "absolute", width: corner, height: corner, borderColor: "#ffffff" },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: stroke,
    borderLeftWidth: stroke,
    borderTopLeftRadius: 22,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: stroke,
    borderRightWidth: stroke,
    borderTopRightRadius: 22,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: stroke,
    borderLeftWidth: stroke,
    borderBottomLeftRadius: 22,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: stroke,
    borderRightWidth: stroke,
    borderBottomRightRadius: 22,
  },
  blocked: { paddingHorizontal: 24, gap: 8, alignSelf: "stretch" },
  blockedTitle: { marginTop: 12 },
  settings: { marginTop: 16, backgroundColor: night.foreground, borderRadius: radius.field },
  foreign: {
    position: "absolute",
    top: 8,
    left: 16,
    right: 16,
    padding: 14,
    gap: 2,
    borderRadius: radius.card,
    backgroundColor: night.card,
  },
  panel: {
    paddingTop: 22,
    paddingHorizontal: 20,
    gap: 6,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: night.card,
  },
  enter: { marginTop: 14 },
});
