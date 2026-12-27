import type { InstalledPlugin } from "@chef/domain";
import type { ToolCall } from "@chef/plugin-sdk/app";
import { Asset } from "expo-asset";
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";
import { router } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import {
  type ComponentType,
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type StyleProp, useWindowDimensions, View, type ViewStyle } from "react-native";
import type { AndroidWebViewProps, IOSWebViewProps } from "react-native-webview/lib/WebViewTypes";

import { useTheme } from "../lib/theme";
import { environments } from "../model/environments";
import { messageOf } from "../model/remote";
import { environmentParam, useEnvironment } from "../model/use-environments";
import { openMission } from "../model/use-mission-actions";
import { Problem } from "../ui/feedback";
import { allowedCommand, fromPlugin, type FromPlugin, pluginOrigin } from "./bridge";

type Web = { injectJavaScript(script: string): void };

const WebView: ComponentType<
  Omit<IOSWebViewProps, keyof AndroidWebViewProps> & AndroidWebViewProps & { ref?: Ref<Web> }
> = require("react-native-webview").WebView;

export type PluginSight =
  | { readonly kind: "page"; readonly id: string | null; readonly path: string }
  | { readonly kind: "tool"; readonly call: ToolCall; readonly missionId: string | null };

export type Shown = Extract<FromPlugin, { type: "shown" }> & {
  readonly totalMs: number;
  readonly readyMs: number;
};

let shell: Promise<string> | null = null;

const readShell = () => {
  shell ??= Asset.fromModule(require("../../assets/plugin-shell.html"))
    .downloadAsync()
    .then((asset) => new File(asset.localUri ?? asset.uri).text());

  return shell;
};

const codes = new Map<string, Promise<string>>();

function readCode(key: string, plugin: InstalledPlugin): Promise<string> {
  const { id, digest } = plugin;

  if (digest === null) return Promise.reject(new Error("This plug-in has no interface part."));
  const name = `${key}/${id}/${digest}`;
  const known = codes.get(name);

  if (known) return known;

  const read = environments
    .call(key, { type: "plugin-file", id, digest, path: "app.js" }, "plugin-file", 30_000)
    .then(({ content }) =>
      new TextDecoder().decode(Uint8Array.from(atob(content), (letter) => letter.charCodeAt(0))),
    );

  codes.set(name, read);
  read.catch(() => codes.delete(name));

  return read;
}

const noWebRtc = `for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel"]) {
  delete window[name];
  Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });
}
true;`;

export const forgetPluginCode = () => codes.clear();

export function PluginView({
  environmentKey,
  plugin,
  sight,
  style,
  bottom = 0,
  scrollEnabled = true,
  onShown,
  onHeight,
}: {
  readonly environmentKey: string;
  readonly plugin: InstalledPlugin;
  readonly sight: PluginSight;
  readonly style?: StyleProp<ViewStyle>;
  readonly bottom?: number;
  readonly scrollEnabled?: boolean;
  readonly onShown?: (shown: Shown) => void;
  readonly onHeight?: (height: number) => void;
}) {
  const web = useRef<Web>(null);
  const began = useRef(performance.now());
  const readyAt = useRef(0);
  const running = useRef(false);
  const drawn = useRef(false);
  const environment = useEnvironment(environmentKey);
  const { dark, colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [html, setHtml] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const origin = pluginOrigin(environmentKey, plugin.id);
  const snapshot = environment?.snapshot ?? null;
  const look = useMemo(() => ({ dark, fontScale, bottom }), [bottom, dark, fontScale]);

  const tell = useCallback((message: object) => {
    web.current?.injectJavaScript(`window.chefPhone?.(${JSON.stringify(message)});true;`);
  }, []);

  useEffect(() => {
    void readCode(environmentKey, plugin).catch(() => undefined);
    readShell().then(
      (text) => setHtml(text.replaceAll("__NONCE__", randomUUID())),
      (cause: unknown) => setProblem(messageOf(cause)),
    );
  }, [environmentKey, plugin]);

  useEffect(() => {
    if (running.current) tell({ type: "snapshot", snapshot });
  }, [snapshot, tell]);

  useEffect(() => {
    if (running.current) tell({ type: "look", look });
  }, [look, tell]);

  useEffect(() => {
    if (running.current && sight.kind === "tool") tell({ type: "call", call: sight.call });
  }, [sight, tell]);

  useEffect(
    () =>
      environments.onPush(environmentKey, (push) => {
        if (push.type === "plugin-event" && push.plugin === plugin.id)
          tell({ type: "event", event: push.event, data: push.data });
      }),
    [environmentKey, plugin.id, tell],
  );

  const answer = (id: number, work: () => Promise<unknown>) =>
    void (async () => work())().then(
      (value) => tell({ type: "answer", id, value }),
      (cause: unknown) => tell({ type: "answer", id, error: messageOf(cause) }),
    );

  const receive = (message: FromPlugin) => {
    switch (message.type) {
      case "ready":
        readyAt.current = performance.now();
        readCode(environmentKey, plugin).then(
          (code) => {
            running.current = true;
            tell({ type: "start", pluginId: plugin.id, code, view: sight, look, snapshot });
          },
          (cause: unknown) => setProblem(messageOf(cause)),
        );

        return;
      case "shown": {
        drawn.current = true;
        const shown = {
          ...message,
          totalMs: Math.round(performance.now() - began.current),
          readyMs: Math.round(readyAt.current - began.current),
        };

        console.log(`[plugin-prototype] ${plugin.id} ${JSON.stringify(shown)}`);
        onShown?.(shown);

        return;
      }
      case "failed":
        console.log(`[plugin-prototype] ${plugin.id} failed: ${message.message}`);

        if (!drawn.current) setProblem(message.message);

        return;
      case "height":
        onHeight?.(Math.min(4000, Math.max(0, Math.ceil(message.height))));

        return;
      case "open": {
        const { destination } = message;

        if (destination.type === "new-mission") router.push("/new");
        else if (destination.type === "mission") {
          if (environment && snapshot?.missions.some(({ id }) => id === destination.missionId))
            openMission(environmentParam(environment), destination.missionId);
        } else
          router.push({
            pathname: "/prototype/plugin",
            params: {
              server: environmentKey,
              plugin: plugin.id,
              page: destination.id,
              path: destination.path ?? "",
            },
          });

        return;
      }
      case "open-url":
        if (/^https?:\/\//i.test(message.url)) void openBrowserAsync(message.url);

        return;
      case "request":
        answer(message.id, async () => {
          const command = allowedCommand(message.command);
          const connection = environments.connection(environmentKey);

          if (!connection) throw new Error("This server isn’t paired with this phone.");
          const reply = await connection.request(command);

          if (reply.type === "error") throw new Error(reply.message);

          return reply;
        });

        return;
      case "call":
        answer(message.id, async () => {
          const { output } = await environments.call(
            environmentKey,
            {
              type: "call-plugin",
              id: plugin.id,
              method: message.method,
              input: message.input,
              version: plugin.version ?? undefined,
            },
            "plugin-result",
            30_000,
          );

          return output === "" ? null : JSON.parse(output);
        });
    }
  };

  if (problem)
    return (
      <Problem
        message={problem}
        onRetry={() => {
          running.current = false;
          drawn.current = false;
          setProblem(null);
          setAttempt((count) => count + 1);
        }}
      />
    );

  if (html === null) return <View style={style} />;

  return (
    <WebView
      key={attempt}
      ref={web}
      testID="plugin-web-view"
      source={{ html, baseUrl: origin }}
      style={[{ backgroundColor: colors.background }, style]}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={({ url }) => {
        const own = !running.current && (url === origin || url === "about:blank");

        if (!own) console.log(`[plugin-prototype] ${plugin.id} kept from opening ${url}`);

        return own;
      }}
      onMessage={({ nativeEvent }) => {
        const message = fromPlugin(nativeEvent.data);

        if (message) receive(message);
        else console.log(`[plugin-prototype] ${plugin.id} sent a message Chef doesn’t know`);
      }}
      onContentProcessDidTerminate={() => setProblem("This page used too much memory.")}
      onRenderProcessGone={() => setProblem("This page used too much memory.")}
      injectedJavaScriptBeforeContentLoaded={noWebRtc}
      injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
      incognito
      cacheEnabled={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      domStorageEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      allowsBackForwardNavigationGestures={false}
      allowsLinkPreview={false}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      geolocationEnabled={false}
      mediaCapturePermissionGrantType="deny"
      mixedContentMode="never"
      webviewDebuggingEnabled={__DEV__}
      textZoom={100}
      scrollEnabled={scrollEnabled}
      hideKeyboardAccessoryView
      contentInsetAdjustmentBehavior="never"
    />
  );
}
