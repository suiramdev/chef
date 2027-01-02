import type { AgentAccountProvider } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { useEffect, useRef, useState } from "react";

import { AddAccountDialog, ProviderLoginPanel } from "../../../features/connect-provider";
import { useSetupProviders } from "../../../features/setup";
import { desktop, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { ProviderLogo } from "../../../shared/ui/provider-logo";
import { useSetupNavigation } from "../model/navigation";
import { usePreviewModel } from "../model/preview-model";
import {
  ConnectedView,
  OtherProviderRowView,
  ProviderListView,
  ProviderRowView,
  ProvidersLoadingView,
} from "./ProviderStepView";
import { SetupPage } from "./SetupPage";
import { SetupFooterView, SetupNoticeView } from "./SetupPageView";
import { PreviewComposerView } from "./SetupPreviewView";

type Offer = {
  readonly providerId: string;
  readonly name: string;
  readonly description: string;
  readonly plugin?: string;
};

const offers: ReadonlyArray<Offer> = [
  { providerId: "openai", name: "ChatGPT", description: "Your Plus, Pro or Business plan" },
  {
    providerId: "claude-bridge",
    name: "Claude",
    description: "Through Claude Code on this computer",
    plugin: "npm:chef-claude-bridge",
  },
  {
    providerId: "antigravity-bridge",
    name: "Google AI",
    description: "Through Antigravity on this computer",
    plugin: "npm:chef-antigravity-bridge",
  },
  {
    providerId: "openrouter",
    name: "OpenRouter",
    description: "Many models, billed per use",
  },
];

function useProviderSetup(agentAccountId: string | null) {
  const startLogin = useEnvironmentStore((state) => state.startProviderLogin);
  const refreshProviders = useEnvironmentStore((state) => state.refreshAccountProviders);
  const refreshModels = useEnvironmentStore((state) => state.refreshAccountModels);
  const [installing, setInstalling] = useState<string>();
  const [failure, setFailure] = useState<{ providerId: string; message: string }>();

  const signIn = (providerId: string) => {
    if (!agentAccountId) return;
    setFailure(undefined);
    startLogin(agentAccountId, providerId, "oauth", { type: "new", name: "Account 1" });
  };

  const install = async (providerId: string, source: string) => {
    if (!agentAccountId || installing) return;
    setInstalling(providerId);
    setFailure(undefined);

    try {
      await desktop.changePiPackages({ type: "install-pi-package", source });
      refreshProviders(agentAccountId);
      refreshModels(agentAccountId);
    } catch (cause) {
      setFailure({ providerId, message: userMessage(cause) });
    } finally {
      setInstalling(undefined);
    }
  };

  return { installing, failure, signIn, install };
}

export function ProviderStep() {
  const { next, back } = useSetupNavigation("provider");
  const { agentAccountId, providers, connected, error } = useSetupProviders();
  const model = usePreviewModel();
  const refreshProviders = useEnvironmentStore((state) => state.refreshAccountProviders);
  const cancelLogin = useEnvironmentStore((state) => state.cancelLogin);
  const loginLoad = useEnvironmentStore((state) =>
    agentAccountId ? state.accountLogins[agentAccountId] : undefined,
  );

  const { installing, failure, signIn, install } = useProviderSetup(agentAccountId);
  const [adding, setAdding] = useState(false);
  const login = loginLoad?.login;
  const flow = login?.status === "waiting" ? login.provider : null;
  const attempted = loginLoad?.provider?.providerId;
  const loginFailure =
    loginLoad?.error ??
    (login?.status === "failed"
      ? (login.message ?? "Sign-in didn’t finish. Try again.")
      : undefined);

  const abandon = useRef<() => void>(undefined);

  abandon.current = flow && agentAccountId ? () => cancelLogin(agentAccountId) : undefined;

  useEffect(() => () => abandon.current?.(), []);

  const ready = connected.length > 0;
  const others = connected.filter(({ id }) => !offers.some(({ providerId }) => providerId === id));

  const row = (offer: Offer) => {
    const provider = providers?.find(({ id }) => id === offer.providerId);
    const isConnected = connected.some(({ id }) => id === offer.providerId);
    const signingIn = !adding && attempted === offer.providerId;
    const active = signingIn && flow?.providerId === offer.providerId ? flow : null;

    if (!provider && !offer.plugin) return null;

    return (
      <ProviderRowView
        key={offer.providerId}
        icon={<ProviderLogo providerId={offer.providerId} name={offer.name} />}
        name={offer.name}
        description={offer.description}
        action={
          isConnected ? (
            <ConnectedView />
          ) : active ? undefined : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`${provider ? "Sign in to" : "Set up"} ${offer.name}`}
              loading={
                installing === offer.providerId || (signingIn && loginLoad?.pending === "start")
              }
              disabled={installing !== undefined || flow !== null}
              onClick={() => {
                if (provider) signIn(offer.providerId);
                else if (offer.plugin) void install(offer.providerId, offer.plugin);
              }}
            >
              {provider ? "Sign in" : "Set up"}
            </Button>
          )
        }
        error={
          failure?.providerId === offer.providerId
            ? failure.message
            : signingIn && !active && !isConnected
              ? loginFailure
              : undefined
        }
      >
        {active && login && agentAccountId && (
          <ProviderLoginPanel
            agentAccountId={agentAccountId}
            login={login}
            flow={active}
            pending={loginLoad?.pending ?? null}
            error={loginLoad?.error}
            onRetry={() => signIn(offer.providerId)}
          />
        )}
      </ProviderRowView>
    );
  };

  return (
    <SetupPage
      title="Connect a model provider"
      description="Agents think with the model you choose. Connect one to start, and add more whenever you like."
      preview={{ main: <PreviewComposerView model={model} /> }}
      footer={
        <SetupFooterView onBack={back} onSkip={ready ? undefined : next}>
          <Button type="button" disabled={!ready} onClick={next}>
            Continue
          </Button>
        </SetupFooterView>
      }
    >
      {providers ? (
        <ProviderListView>
          {offers.map(row)}
          {others.map((provider: AgentAccountProvider) => (
            <ProviderRowView
              key={provider.id}
              icon={<ProviderLogo providerId={provider.id} name={provider.name} />}
              name={provider.name}
              description={provider.source ?? "Ready to use"}
              action={<ConnectedView />}
            />
          ))}
          <OtherProviderRowView disabled={flow !== null} onAdd={() => setAdding(true)} />
        </ProviderListView>
      ) : error && agentAccountId ? (
        <SetupNoticeView
          title="Couldn’t load the providers"
          message={error}
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => refreshProviders(agentAccountId)}
            >
              Try again
            </Button>
          }
        />
      ) : (
        <ProvidersLoadingView />
      )}
      {adding && providers && agentAccountId && (
        <AddAccountDialog
          agentAccountId={agentAccountId}
          providers={providers}
          target={{ kind: "add", providerId: undefined }}
          onClose={() => setAdding(false)}
        />
      )}
    </SetupPage>
  );
}
