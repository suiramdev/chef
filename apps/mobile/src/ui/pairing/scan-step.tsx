import { type BarcodeScanningResult, CameraView, useCameraPermissions } from "expo-camera";
import * as Linking from "expo-linking";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet } from "react-native";

import { type PairingTarget, readScannedCode } from "../../model/pairing-input";
import { ScanStepView } from "./scan-step-view";

type Camera = "checking" | "ready" | "denied" | "unavailable";

const web = process.env.EXPO_OS === "web";

export function ScanStep({
  onTarget,
  onManual,
  onClose,
}: {
  readonly onTarget: (target: PairingTarget) => void;
  readonly onManual: () => void;
  readonly onClose: () => void;
}) {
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

  return (
    <ScanStepView
      camera={camera}
      picture={
        camera === "ready" ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={scanned}
            enableTorch={torch}
            onMountError={() => setAvailable(false)}
          />
        ) : null
      }
      torch={torch}
      foreign={foreign}
      onTorch={() => setTorch((on) => !on)}
      onOpenSettings={() => void Linking.openSettings()}
      onManual={onManual}
      onClose={onClose}
    />
  );
}
