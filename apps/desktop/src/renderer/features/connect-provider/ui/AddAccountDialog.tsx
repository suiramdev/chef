import { isInstalled } from "@chef/client-runtime/provider-setup";
import type { AgentAccountProvider, ModelProviderLoginMethod, ProviderAccount } from "@chef/domain";
import { useEffect, useState } from "react";

import { useEnvironmentStore } from "../../../shared/model";
import { AddAccountDialogView } from "./AddAccountDialogView";
import { ProviderLoginPanel } from "./ProviderLogin";

export type AccountDialogTarget =
  | { kind: "add"; providerId: string | undefined }
  | { kind: "sign-in"; provider: AgentAccountProvider; account: ProviderAccount };

export function AddAccountDialog({
  agentAccountId,
  providers,
  target,
  onClose,
}: {
  agentAccountId: string;
  providers: ReadonlyArray<AgentAccountProvider>;
  target: AccountDialogTarget;
  onClose(): void;
}) {
  const loginLoad = useEnvironmentStore((state) => state.accountLogins[agentAccountId]);
  const startProviderLogin = useEnvironmentStore((state) => state.startProviderLogin);
  const cancelLogin = useEnvironmentStore((state) => state.cancelLogin);
  const connectable = providers.filter((item) => isInstalled(item) && (item.oauth || item.apiKey));
  const [provider, setProvider] = useState<AgentAccountProvider | null>(() =>
    target.kind === "sign-in"
      ? target.provider
      : (connectable.find((item) => item.id === target.providerId) ?? null),
  );

  const [name, setName] = useState("");
  const [chosenMethod, setMethod] = useState<ModelProviderLoginMethod>("oauth");
  const [started, setStarted] = useState(target.kind === "sign-in");
  const method: ModelProviderLoginMethod =
    target.kind === "sign-in"
      ? target.account.method
      : !provider?.oauth
        ? "api_key"
        : !provider.apiKey
          ? "oauth"
          : chosenMethod;

  const existing = provider?.accounts?.length ?? 0;
  const fallbackName = `Account ${existing + 1}`;
  const login = loginLoad?.login;
  const pending = loginLoad?.pending ?? null;
  const flow = login?.status === "waiting" ? login.provider : null;
  const active = started && flow?.providerId === provider?.id ? flow : null;
  const settled = started && pending === null && login?.provider?.providerId === provider?.id;
  const completed = settled && login?.status === "completed";
  const failure = !started
    ? undefined
    : pending === null && loginLoad?.error
      ? loginLoad.error
      : settled && login?.status === "failed"
        ? (login.message ?? "Sign-in didn't complete. Try again.")
        : undefined;

  useEffect(() => {
    if (completed) onClose();
  }, [completed, onClose]);

  const start = () => {
    if (!provider) return;
    setStarted(true);
    startProviderLogin(
      agentAccountId,
      provider.id,
      method,
      target.kind === "sign-in"
        ? { type: "existing", id: target.account.id }
        : { type: "new", name: name.trim() || fallbackName },
    );
  };

  const close = () => {
    if (flow || pending === "start") cancelLogin(agentAccountId);
    onClose();
  };

  const showForm = target.kind === "add" && !active;

  return (
    <AddAccountDialogView
      title={
        target.kind === "sign-in"
          ? target.account.method === "api_key"
            ? `New key for ${target.account.name}`
            : `Sign in to ${target.account.name}`
          : active && provider
            ? `Connect to ${provider.name}`
            : "Add an account"
      }
      description={
        target.kind === "sign-in"
          ? `${target.provider.name}. Its name and place in the order stay the same.`
          : "Add as many as you like, even for the same agent."
      }
      showForm={showForm}
      providerIds={connectable.map((item) => item.id)}
      providerId={provider?.id ?? null}
      providerName={provider?.name ?? null}
      providerLabel={(providerId) =>
        connectable.find((item) => item.id === providerId)?.name ?? provider?.name ?? providerId
      }
      existing={existing}
      name={name}
      fallbackName={fallbackName}
      oauthLabel={provider?.oauth && provider.apiKey ? (provider.oauthLabel ?? "Sign in") : null}
      method={method}
      failure={failure}
      starting={pending === "start"}
      switchAccounts={existing > 0 && method === "oauth" && target.kind === "add"}
      login={
        active &&
        login && (
          <ProviderLoginPanel
            agentAccountId={agentAccountId}
            login={login}
            flow={active}
            pending={pending}
            error={loginLoad?.error}
            onRetry={start}
          />
        )
      }
      onProviderChange={(providerId) =>
        setProvider(connectable.find((item) => item.id === providerId) ?? null)
      }
      onNameChange={setName}
      onMethodChange={setMethod}
      onSubmit={start}
      onClose={close}
    />
  );
}
