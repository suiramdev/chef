import { plural } from "@chef/client-runtime/plural";
import type {
  AgentAccountLogin,
  AgentAccountLoginPrompt,
  AgentAccountProvider,
  ModelProviderLoginMethod,
  ProviderAccount,
} from "@chef/domain";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { environments } from "../model/environments";
import { messageOf } from "../model/remote";
import { Button, Segmented, Spinner } from "../ui/controls";
import { Banner } from "../ui/feedback";
import { Field, SearchField } from "../ui/field";
import { Group, PlainRows, Row } from "../ui/list";
import { ProviderLogo } from "../ui/provider-logo";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toast } from "../ui/toast";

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
  const [value, setValue] = useState("");

  if (prompt.kind === "select")
    return (
      <>
        <Txt variant="label" style={styles.words}>
          {prompt.message}
        </Txt>
        <Group>
          {prompt.options.map((option) => (
            <Row
              key={option.id}
              title={option.label}
              detail={option.description}
              trail="forward"
              onPress={busy ? undefined : () => onAnswer(option.id)}
            />
          ))}
        </Group>
      </>
    );

  return (
    <View style={styles.form}>
      <Field
        label={prompt.message}
        value={value}
        onChangeText={setValue}
        placeholder={prompt.placeholder ?? undefined}
        secureTextEntry={prompt.kind === "secret"}
        autoCapitalize="none"
        autoCorrect={false}
        help={
          prompt.kind === "manual_code"
            ? "If the page can’t load after you sign in, copy its whole address and paste it here."
            : undefined
        }
      />
      <Button
        label="Continue"
        busy={busy}
        disabled={prompt.kind !== "text" && !value.trim()}
        onPress={() => onAnswer(value)}
      />
    </View>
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
      (entry.oauth || entry.apiKey) &&
      entry.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Sheet
      open
      title={
        target.kind === "sign-in"
          ? `Sign in to ${target.account.name}`
          : provider
            ? `Connect to ${provider.name}`
            : "Add an account"
      }
      onClose={close}
      footer={
        provider && !flow ? (
          <Button
            label={failure ? "Try again" : method === "api_key" ? "Enter API key" : "Sign in"}
            busy={busy}
            onPress={start}
          />
        ) : undefined
      }
    >
      {failure ? (
        <View style={styles.form}>
          <Banner tone="bad" icon="warning" title="Couldn’t connect" detail={failure} />
        </View>
      ) : null}
      {!provider ? (
        <>
          <SearchField value={query} onChangeText={setQuery} placeholder="Search providers" />
          <PlainRows>
            {listed.map((entry) => (
              <Row
                key={entry.id}
                media={<ProviderLogo provider={entry.id} />}
                title={entry.name}
                detail={
                  entry.accounts?.length ? plural(entry.accounts.length, "account") : undefined
                }
                trail="forward"
                onPress={() => setProvider(entry)}
              />
            ))}
          </PlainRows>
        </>
      ) : !flow ? (
        target.kind === "sign-in" ? (
          <Txt tone="mutedForeground" style={styles.words}>
            {`${provider.name}. Its name and place in the order stay the same.`}
          </Txt>
        ) : (
          <>
            {provider.oauth && provider.apiKey ? (
              <Segmented
                value={method}
                onChange={setChosen}
                options={[
                  { id: "oauth", label: "Sign in" },
                  { id: "api_key", label: "API key" },
                ]}
              />
            ) : null}
            <View style={styles.form}>
              <Field
                label="Name"
                value={name}
                onChangeText={setName}
                maxLength={64}
                placeholder={`Account ${existing + 1}`}
                help="It tells this account apart from the others."
              />
            </View>
          </>
        )
      ) : (
        <>
          {login?.url ? (
            <View style={styles.form}>
              <Button
                label="Open sign-in page"
                icon="arrow-up-right"
                tone="secondary"
                onPress={() => login.url && void Linking.openURL(login.url)}
              />
              {flow.instructions ? (
                <Txt variant="small" tone="mutedForeground">
                  {flow.instructions}
                </Txt>
              ) : null}
            </View>
          ) : null}
          {flow.deviceCode ? (
            <View style={styles.form}>
              <Txt variant="display" selectable style={styles.code}>
                {flow.deviceCode.userCode}
              </Txt>
              <Button
                label="Copy code and open page"
                tone="secondary"
                onPress={() => {
                  const { userCode, verificationUri } = flow.deviceCode ?? {};

                  if (userCode && verificationUri)
                    void Clipboard.setStringAsync(userCode).then(() =>
                      Linking.openURL(verificationUri),
                    );
                }}
              />
            </View>
          ) : null}
          {flow.progress || (!flow.prompt && !login?.url && !flow.deviceCode) ? (
            <View style={styles.progress}>
              <Spinner size={16} />
              <Txt variant="small" tone="mutedForeground">
                {flow.progress ?? `Connecting to ${flow.providerName}`}
              </Txt>
            </View>
          ) : null}
          {flow.links.length > 0 ? (
            <Group>
              {flow.links.map((link) => (
                <Row
                  key={link.url}
                  title={link.label ?? link.url}
                  trail="open"
                  onPress={() => void Linking.openURL(link.url)}
                />
              ))}
            </Group>
          ) : null}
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
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 10 },
  code: { textAlign: "center" },
  progress: { flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingVertical: 12 },
});
