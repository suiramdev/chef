import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";

import type { PiAgentSession } from "./PiRuntime";

export type PiDialogRequest =
  | {
      readonly kind: "select";
      readonly title: string;
      readonly options: readonly string[];
      readonly timeout?: number;
      readonly signal?: AbortSignal;
    }
  | {
      readonly kind: "confirm";
      readonly title: string;
      readonly message: string;
      readonly timeout?: number;
      readonly signal?: AbortSignal;
    }
  | {
      readonly kind: "input";
      readonly title: string;
      readonly placeholder?: string;
      readonly timeout?: number;
      readonly signal?: AbortSignal;
    }
  | {
      readonly kind: "editor";
      readonly title: string;
      readonly prefill?: string;
      readonly timeout?: number;
      readonly signal?: AbortSignal;
    };

// SAFETY: an answered dialog resolves to the user's text (a select's chosen option, a confirm's confirmYes or confirmNo); undefined means cancelled, which is what Pi's own headless modes return.
export type PiDialogHandler = (request: PiDialogRequest) => Promise<string | undefined>;

export const confirmYes = "Yes";
export const confirmNo = "No";

// SAFETY: mirrors Pi's own RPC mode: a timeout or an aborted signal dismisses the dialog with its cancelled outcome instead of leaving the extension awaiting forever.
function askDialog(
  dialog: PiDialogHandler | undefined,
  request: PiDialogRequest,
): Promise<string | undefined> {
  if (!dialog || request.signal?.aborted) return Promise.resolve(undefined);

  const pending = dialog(request).catch(() => undefined);

  if (request.timeout === undefined && !request.signal) return pending;

  const { promise, resolve } = Promise.withResolvers<string | undefined>();

  // SAFETY: every path is idempotent, so the first outcome (dialog, timeout, or abort) wins and the later ones are no-ops.
  const finish = (outcome: string | undefined) => {
    clearTimeout(timer);
    request.signal?.removeEventListener("abort", onAbort);
    resolve(outcome);
  };

  const onAbort = () => finish(undefined);
  const timer =
    request.timeout === undefined
      ? undefined
      : setTimeout(() => finish(undefined), request.timeout);

  request.signal?.addEventListener("abort", onAbort, { once: true });
  void pending.then(finish);

  return promise;
}

export interface PiExtensionUiOptions {
  readonly session: PiAgentSession;
  readonly notify: (message: string, type?: "info" | "warning" | "error") => void;
  readonly dialog?: PiDialogHandler;
}

// SAFETY: the runner's current UI context (Pi's no-op headless context until something binds) supplies every TUI-only method and the default theme, exactly like Pi's own RPC mode leaves them; Chef only replaces the four dialogs and notify, so an extension sees hasUI with the RPC contract: dialogs answer, custom components return undefined.
export const piExtensionUiContext = ({
  session,
  notify,
  dialog,
}: PiExtensionUiOptions): ExtensionUIContext => ({
  ...session.extensionRunner.getUIContext(),
  select: (title, options, opts) =>
    askDialog(dialog, {
      kind: "select",
      title,
      options,
      timeout: opts?.timeout,
      signal: opts?.signal,
    }),
  confirm: async (title, message, opts) =>
    (await askDialog(dialog, {
      kind: "confirm",
      title,
      message,
      timeout: opts?.timeout,
      signal: opts?.signal,
    })) === confirmYes,
  input: (title, placeholder, opts) =>
    askDialog(dialog, {
      kind: "input",
      title,
      placeholder,
      timeout: opts?.timeout,
      signal: opts?.signal,
    }),
  editor: (title, prefill) => askDialog(dialog, { kind: "editor", title, prefill }),
  notify,
});
