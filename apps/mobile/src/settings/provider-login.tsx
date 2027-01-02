import { plural } from "@chef/client-runtime/plural";
import { isInstalled } from "@chef/client-runtime/provider-setup";
import type {
  AgentAccountLogin,
  AgentAccountLoginPrompt,
  AgentAccountProvider,
  ModelProviderLoginMethod,
  ProviderAccount,
} from "@chef/domain";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Linking } from "react-native";

import { environments } from "../model/environments";
import { messageOf } from "../model/remote";
import { Row } from "../ui/list";
import { ProviderLogo } from "../ui/provider-logo";
import { toast } from "../ui/toast";
import {
  LoginAnswerView,
  LoginChoiceView,
  LoginProgressView,
  NewAccountView,
  ProviderLoginView,
  ProviderSearchView,
  SignInAgainView,
} from "./provider-login-view";

export type LoginTarget =
  | { readonly kind: "add" }
  | {
      readonly kind: "sign-in";
      readonly provider: AgentAccountProvider;
      readonly account: ProviderAccount;
    };

function Prompt({
  prompt,
  busy,
  onAnswer,
}: {
  readonly prompt: AgentAccountLoginPrompt;
  readonly busy: boolean;
  readonly onAnswer: (value: string) => void;
}) {
  if (prompt.kind === "select")
    return (
      <LoginChoiceView message={prompt.message}>
        {prompt.options.map((option) => (
          <Row
            key={option.id}
            title={option.label}
            detail={option.description}
            trail="forward"
            onPress={busy ? undefined : () => onAnswer(option.id)}
          />
        ))}
      </LoginChoiceView>
    );

  return (
    <LoginAnswerView
      message={prompt.message}
      kind={prompt.kind}
      placeholder={prompt.placeholder}
      busy={busy}
      onAnswer={onAnswer}
    />
  );
}

export function ProviderLoginSheet({
  environmentKey,
  agentAccountId,
  providers,
  target,
  onClose,
}: {
  readonly environmentKey: string;
  readonly agentAccountId: string;
  readonly providers: ReadonlyArray<AgentAccountProvider>;
  readonly target: LoginTarget;
  readonly onClose: (changed: boolean) => void;
}) {
  const [provider, setProvider] = useState(target.kind === "sign-in" ? target.provider : null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<ModelProviderLoginMethod>("oauth");
  const [login, setLogin] = useState<AgentAccountLogin | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const method: ModelProviderLoginMethod =
    target.kind === "sign-in"
      ? target.account.method
      : !provider?.oauth
        ? "api_key"
        : !provider.apiKey
          ? "oauth"
          : chosen;

  const existing = provider?.accounts?.length ?? 0;
  const flow = login?.status === "waiting" ? login.provider : null;
  const failure =
    error ??
    (login?.status === "failed" ? (login.message ?? "Sign-in didn’t complete. Try again.") : null);

  useEffect(
    () =>
      environments.onPush(environmentKey, (push) => {
        if (
          push.type === "agent-account-login-changed" &&
          push.login.agentAccountId === agentAccountId
        )
          setLogin((current) => (current ? push.login : current));
      }),
    [agentAccountId, environmentKey],
  );

  const completed = login?.status === "completed";

  useEffect(() => {
    if (!completed) return;
    toast("Account connected");
    onClose(true);
  }, [completed, onClose]);

  const attempt = async (work: () => Promise<{ readonly login: AgentAccountLogin }>) => {
    setBusy(true);
    setError(null);

    try {
      setLogin((await work()).login);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (!provider) return;

    void attempt(() =>
      environments.call(
        environmentKey,
        {
          type: "start-agent-account-login",
          agentAccountId,
          provider: { providerId: provider.id, method },
          account:
            target.kind === "sign-in"
              ? { type: "existing", id: target.account.id }
              : { type: "new", name: name.trim() || `Account ${existing + 1}` },
        },
        "agent-account-login",
        60_000,
      ),
    );
  };

  const close = () => {
    if (flow)
      void environments
        .call(
          environmentKey,
          { type: "cancel-agent-account-login", agentAccountId },
          "agent-account-login",
        )
        .catch(() => undefined);

    onClose(false);
  };

  const listed = providers.filter(
    (entry) =>
      (entry.oauth || entry.apiKey || !isInstalled(entry)) &&
      entry.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <ProviderLoginView
      title={
        target.kind === "sign-in"
          ? `Sign in to ${target.account.name}`
          : provider
            ? `Connect to ${provider.name}`
            : "Add an account"
      }
      failure={failure}
      action={method === "api_key" ? "Enter API key" : "Sign in"}
      busy={busy}
      onStart={provider && !flow ? start : undefined}
      onClose={close}
    >
      {!provider ? (
        <ProviderSearchView query={query} onQuery={setQuery}>
          {listed.map((entry) => (
            <Row
              key={entry.id}
              media={<ProviderLogo provider={entry.id} />}
              title={entry.name}
              detail={
                !isInstalled(entry)
                  ? "Not installed on the server"
                  : entry.accounts?.length
                    ? plural(entry.accounts.length, "account")
                    : undefined
              }
              tone={isInstalled(entry) ? "default" : "dim"}
              trail={isInstalled(entry) ? "forward" : undefined}
              onPress={isInstalled(entry) ? () => setProvider(entry) : undefined}
            />
          ))}
        </ProviderSearchView>
      ) : !flow ? (
        target.kind === "sign-in" ? (
          <SignInAgainView provider={provider.name} />
        ) : (
          <NewAccountView
            method={method}
            onMethod={provider.oauth && provider.apiKey ? setChosen : undefined}
            name={name}
            onName={setName}
            placeholder={`Account ${existing + 1}`}
          />
        )
      ) : (
        <LoginProgressView
          instructions={flow.instructions}
          code={flow.deviceCode?.userCode}
          progress={
            flow.progress || (!flow.prompt && !login?.url && !flow.deviceCode)
              ? (flow.progress ?? `Connecting to ${flow.providerName}`)
              : null
          }
          onOpen={login?.url ? () => login.url && void Linking.openURL(login.url) : undefined}
          onCopyCode={() => {
            const { userCode, verificationUri } = flow.deviceCode ?? {};

            if (userCode && verificationUri)
              void Clipboard.setStringAsync(userCode).then(() => Linking.openURL(verificationUri));
          }}
          links={
            flow.links.length > 0
              ? flow.links.map((link) => (
                  <Row
                    key={link.url}
                    title={link.label ?? link.url}
                    trail="open"
                    onPress={() => void Linking.openURL(link.url)}
                  />
                ))
              : null
          }
        >
          {flow.prompt ? (
            <Prompt
              key={flow.prompt.id}
              prompt={flow.prompt}
              busy={busy}
              onAnswer={(value) => {
                const promptId = flow.prompt?.id;

                if (promptId)
                  void attempt(() =>
                    environments.call(
                      environmentKey,
                      {
                        type: "answer-agent-account-login-prompt",
                        agentAccountId,
                        promptId,
                        value,
                      },
                      "agent-account-login",
                      60_000,
                    ),
                  );
              }}
            />
          ) : null}
        </LoginProgressView>
      )}
    </ProviderLoginView>
  );
}
