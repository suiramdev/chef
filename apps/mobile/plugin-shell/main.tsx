import "./shell.css";
import type {
  ButtonPlace,
  ChefApp,
  ChefDestination,
  Command,
  Json,
  PluginMissionTab,
  PluginPage,
  PluginSetup,
  PluginToolCard,
  Reply,
  Snapshot,
  ToolCall,
} from "@chef/plugin-sdk/app";
import * as sdk from "@chef/plugin-sdk/app";
import * as React from "react";
import * as ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as jsxRuntime from "react/jsx-runtime";
import ui from "virtual:chef-ui-modules";

import { applyStyles, ownAttribute, ownStyleSheet, styleSheet } from "./styles";

type View =
  | { readonly kind: "page"; readonly id: string | null; readonly path: string }
  | { readonly kind: "tool"; readonly call: ToolCall; readonly missionId: string | null };

type Look = { readonly dark: boolean; readonly fontScale: number; readonly bottom: number };

type Start = {
  readonly type: "start";
  readonly pluginId: string;
  readonly code: string;
  readonly view: View;
  readonly look: Look;
  readonly snapshot: Snapshot | null;
};

type FromPhone =
  | Start
  | { readonly type: "snapshot"; readonly snapshot: Snapshot | null }
  | { readonly type: "look"; readonly look: Look }
  | { readonly type: "call"; readonly call: ToolCall }
  | { readonly type: "event"; readonly event: string; readonly data: string }
  | {
      readonly type: "answer";
      readonly id: number;
      readonly value?: unknown;
      readonly error?: string;
    };

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
    chefPhone?: (message: FromPhone) => void;
  }
}

const began = performance.now();
const post = (message: object) => window.ReactNativeWebView?.postMessage(JSON.stringify(message));
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const waiting = new Map<number, { resolve(value: unknown): void; reject(cause: Error): void }>();

let sequence = 0;

function ask(message: object): Promise<unknown> {
  sequence += 1;
  const id = sequence;

  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    post({ ...message, id });
  });
}

const listeners = new Set<() => void>();
let snapshot: Snapshot | null = null;

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => void listeners.delete(listener);
};

const useSnapshot = () => React.useSyncExternalStore(subscribe, () => snapshot);

const events = new Map<string, Set<(data: Json) => void>>();

type CreateElement = (type: unknown, props: unknown, ...rest: ReadonlyArray<unknown>) => unknown;

const owning =
  (pluginId: string, create: CreateElement): CreateElement =>
  (type, props, ...rest) => {
    const given = typeof props === "object" && props !== null ? props : {};
    const own = typeof type === "string" || ("className" in given && given.className);

    return create(type, own ? { ...given, [ownAttribute]: pluginId } : props, ...rest);
  };

const makers = new Set(["createElement", "jsx", "jsxs", "jsxDEV"]);

function owned(pluginId: string, exports: object) {
  const copy = Object.fromEntries(
    Object.entries(exports).map(([key, value]) => [
      key,
      makers.has(key) ? owning(pluginId, value) : value,
    ]),
  );

  return { ...copy, default: copy };
}

const registry = Symbol.for("chef.shared-modules");

function moduleUrl(name: string, exports: object): string {
  const names = Object.keys(exports).filter(
    (key) => key !== "default" && /^[A-Za-z_$][\w$]*$/.test(key),
  );

  const source = [
    `const shared = globalThis[Symbol.for("chef.shared-modules")].get(${JSON.stringify(name)});`,
    `export default "default" in shared ? shared.default : shared;`,
    ...names.map((key, index) => `const v${index} = shared[${JSON.stringify(key)}];`),
    `export { ${names.map((key, index) => `v${index} as ${key}`).join(", ")} };`,
  ].join("\n");

  return `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`;
}

function shareModules(pluginId: string, code: string): void {
  const all = new Map<string, object>([
    ["react", owned(pluginId, React)],
    ["react/jsx-runtime", owned(pluginId, jsxRuntime)],
    ["react/jsx-dev-runtime", owned(pluginId, jsxDevRuntime)],
    ["react-dom", ReactDOM],
    ["@chef/plugin-sdk/app", sdk],
    ...[...ui].filter(([name]) => code.includes(name)),
  ]);

  Object.defineProperty(globalThis, registry, { value: all });
  const script = document.createElement("script");

  script.type = "importmap";
  script.nonce = document.querySelector("script")?.nonce;
  script.textContent = JSON.stringify({
    imports: Object.fromEntries(
      [...all].map(([name, exports]) => [name, moduleUrl(name, exports)]),
    ),
  });

  document.head.append(script);
}

const pages: PluginPage[] = [];
const cards: PluginToolCard[] = [];
const tabs: PluginMissionTab[] = [];
const sheets: CSSStyleSheet[] = [];
const missing: string[] = [];

const skip = (kind: string) => (address: string) => void missing.push(`${kind} ${address}`);

function connect(pluginId: string): ChefApp {
  const controller = new AbortController();
  const call: ChefApp["call"] = async (method, input) => {
    const output = await ask({ type: "call", method, input: JSON.stringify(input ?? null) });

    // SAFETY: a plug-in's method answers with JSON, and the SDK leaves its shape to the plug-in's own types.
    return output as Json;
  };

  const on: ChefApp["on"] = (event, listener) => {
    const known = events.get(event) ?? new Set();

    known.add(listener);
    events.set(event, known);

    return () => void known.delete(listener);
  };

  return {
    pluginId,
    signal: controller.signal,
    component: skip("component"),
    element: skip("element"),
    press: skip("press"),
    function: skip("function"),
    page: (page) => void pages.push(page),
    toolCard: (card) => void cards.push(card),
    missionTab: (tab) => void tabs.push(tab),
    button: (place: ButtonPlace, button) => void missing.push(`button ${place}/${button.id}`),
    styles: (css) => void sheets.push(ownStyleSheet(css, location.href, pluginId)),
    globalStyles: (css) => void sheets.push(styleSheet(css, location.href)),
    useSnapshot,
    useSnapshots: () => {
      const current = useSnapshot();

      return React.useMemo(() => (current ? [current] : []), [current]);
    },
    request: async (command: Command) => {
      const reply = await ask({ type: "request", command });

      // SAFETY: the phone only answers with a reply it decoded itself, never with an error reply.
      return reply as Exclude<Reply, { type: "error" }>;
    },
    open: (destination) => post({ type: "open", destination }),
    href: (destination) => `#chef=${encodeURIComponent(JSON.stringify(destination))}`,
    AgentAvatar: ({ className }) => <span className={className}>●</span>,
    call,
    on,
    server: () => ({ call, on, idThere: (id) => id, idHere: (id) => id }),
    onDispose: () => {},
  };
}

function followLinks(event: MouseEvent): void {
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  const href = link?.getAttribute("href");

  if (!href) return;
  event.preventDefault();

  if (!href.startsWith("#chef=")) return post({ type: "open-url", url: href });
  // SAFETY: this only undoes `href` above; the phone decodes the destination before it uses it.
  const destination = JSON.parse(decodeURIComponent(href.slice(6))) as ChefDestination;

  post({ type: "open", destination });
}

function applyLook({ dark, fontScale, bottom }: Look): void {
  const root = document.documentElement;

  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  root.style.fontSize = `${16 * fontScale}px`;
  document.body.style.paddingBottom = `${bottom}px`;
}

class Boundary extends React.Component<
  { readonly children: React.ReactNode },
  { readonly problem: string | null }
> {
  override state = { problem: null };
  static getDerivedStateFromError(cause: unknown) {
    return { problem: messageOf(cause) };
  }
  override render() {
    return this.state.problem ? (
      <p role="alert" className="p-4 text-sm">
        This plug-in stopped working: {this.state.problem}
      </p>
    ) : (
      this.props.children
    );
  }
}

let changeCall: (call: ToolCall) => void = () => {};

function Card({ view }: { readonly view: Extract<View, { kind: "tool" }> }) {
  const [call, setCall] = React.useState(view.call);
  changeCall = setCall;
  const Content = cards.find(({ tool }) => tool === call.tool)?.component;

  return Content ? <Content call={call} missionId={view.missionId} /> : null;
}

function Content({ view }: { readonly view: View }) {
  if (view.kind === "tool") return <Card view={view} />;
  const Page = (pages.find(({ id }) => id === view.id) ?? pages[0])?.component;

  return Page ? (
    <Page path={view.path} />
  ) : (
    <p className="p-4 text-sm">This plug-in has no page.</p>
  );
}

async function start({ pluginId, code, view, look, snapshot: first }: Start): Promise<void> {
  const received = performance.now();

  snapshot = first;
  applyLook(look);
  shareModules(pluginId, code);
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  // SAFETY: the check below proves the only export that is used.
  const module = (await import(url)) as { default?: PluginSetup };

  URL.revokeObjectURL(url);

  if (typeof module.default !== "function")
    throw new Error("Its interface file has no default export.");

  await module.default(connect(pluginId));
  applyStyles(sheets);
  const root = document.getElementById("root")!;

  document.addEventListener("click", followLinks);
  new ResizeObserver(() => post({ type: "height", height: root.offsetHeight })).observe(root);
  createRoot(root).render(
    <Boundary>
      <Content view={view} />
    </Boundary>,
  );

  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      post({
        type: "shown",
        title: (pages.find(({ id }) => view.kind === "page" && id === view.id) ?? pages[0])?.title,
        pages: pages.map(({ id, title }) => ({ id, title })),
        tools: cards.map(({ tool }) => tool),
        tabs: tabs.map(({ title }) => title),
        missing,
        shellMs: Math.round(began),
        pluginMs: Math.round(performance.now() - received),
      }),
    ),
  );
}

Object.defineProperty(window, "chefPhone", {
  value: (message: FromPhone) => {
    if (message.type === "start")
      void start(message).catch((cause: unknown) =>
        post({ type: "failed", message: messageOf(cause) }),
      );
    else if (message.type === "snapshot") {
      snapshot = message.snapshot;

      for (const listener of listeners) listener();
    } else if (message.type === "look") applyLook(message.look);
    else if (message.type === "call") changeCall(message.call);
    else if (message.type === "event")
      for (const listener of events.get(message.event) ?? []) listener(JSON.parse(message.data));
    else {
      const pending = waiting.get(message.id);

      waiting.delete(message.id);

      if (message.error === undefined) pending?.resolve(message.value);
      else pending?.reject(new Error(message.error));
    }
  },
});

window.addEventListener("error", ({ message }) => post({ type: "failed", message }));

window.addEventListener("unhandledrejection", ({ reason }) =>
  post({ type: "failed", message: messageOf(reason) }),
);

post({ type: "ready" });
