import { installUrl, isInstalled, suggestedFirst } from "@chef/client-runtime/provider-setup";
import type { AgentAccountProvider } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  AddAccountDialog,
  InstallAgentLink,
  ProviderLoginPanel,
} from "../../../features/connect-provider";
import { useSetupProviders } from "../../../features/setup";
import { useEnvironmentStore } from "../../../shared/model";
import { ProviderLogo } from "../../../shared/ui/provider-logo";
import { useSetupNavigation } from "../model/navigation";
import { usePreviewModel } from "../model/preview-model";
import {
  CheckAgainRowView,
  MoreAgentsRowView,
  ConnectedView,
  ApiKeyRowView,
  ProviderListView,
  ProviderRowView,
  ProvidersLoadingView,
} from "./ProviderStepView";
import { SetupPage } from "./SetupPage";
import { SetupFooterView, SetupNoticeView } from "./SetupPageView";
import { PreviewComposerView } from "./SetupPreviewView";

const plans: Readonly<Record<string, string>> = {
  claude: "Your Claude plan, or an Anthropic API key",
  codex: "Your ChatGPT plan, or an OpenAI API key",
  opencode: "The providers you set up in OpenCode",
  antigravity: "Your Google AI plan",
};

export function ProviderStep() {
  const { next, back } = useSetupNavigation("provider");
  const { agentAccountId, providers, connected, error, loading } = useSetupProviders();
  const model = usePreviewModel();
  const refreshProviders = useEnvironmentStore((state) => state.refreshAccountProviders);
  const refreshModels = useEnvironmentStore((state) => state.refreshAccountModels);
  const startLogin = useEnvironmentStore((state) => state.startProviderLogin);
  const cancelLogin = useEnvironmentStore((state) => state.cancelLogin);
  const loginLoad = useEnvironmentStore((state) =>
    agentAccountId ? state.accountLogins[agentAccountId] : undefined,
  );

  const [adding, setAdding] = useState(false);
  const [showsAll, setShowsAll] = useState(false);
  const { shown, more } = suggestedFirst(providers ?? []);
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
  const missing = providers?.some((provider) => !isInstalled(provider)) ?? false;
  const takesKeys = providers?.some((provider) => isInstalled(provider) && provider.apiKey);

  const checkAgain = useCallback(() => {
    if (!agentAccountId) return;
    refreshProviders(agentAccountId);
    refreshModels(agentAccountId);
  }, [agentAccountId, refreshProviders, refreshModels]);

  useEffect(() => {
    if (!missing) return;
    window.addEventListener("focus", checkAgain);

    return () => window.removeEventListener("focus", checkAgain);
  }, [missing, checkAgain]);

  const signIn = (providerId: string) => {
    if (agentAccountId)
      startLogin(agentAccountId, providerId, "oauth", { type: "new", name: "Account 1" });
  };

  const row = (provider: AgentAccountProvider) => {
    const { id, name, configured, source } = provider;
    const installed = isInstalled(provider);
    const url = installUrl(provider);
    const signingIn = !adding && attempted === id;
    const active = signingIn && flow?.providerId === id ? flow : null;

    return (
      <ProviderRowView
        key={id}
        icon={<ProviderLogo providerId={id} name={name} />}
        name={name}
        description={
          installed ? (source ?? plans[id] ?? "Ready to use") : "Not installed on this computer"
        }
        action={
          configured ? (
            <ConnectedView />
          ) : url ? (
            <InstallAgentLink name={name} url={url} />
          ) : !installed || active ? undefined : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Sign in to ${name}`}
              loading={signingIn && loginLoad?.pending === "start"}
              disabled={flow !== null}
              onClick={() => signIn(id)}
            >
              Sign in
            </Button>
          )
        }
        error={signingIn && !active && !configured ? loginFailure : undefined}
      >
        {active && login && agentAccountId && (
          <ProviderLoginPanel
            agentAccountId={agentAccountId}
            login={login}
            flow={active}
            pending={loginLoad?.pending ?? null}
            error={loginLoad?.error}
            onRetry={() => signIn(id)}
          />
        )}
      </ProviderRowView>
    );
  };

  return (
    <SetupPage
      title="Connect a coding agent"
      description="Chef runs the coding agents installed on this computer. Install one or sign in to start, and add more whenever you like."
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
          {(showsAll ? [...shown, ...more] : shown).map(row)}
          {!showsAll && more.length > 0 && (
            <MoreAgentsRowView count={more.length} onShow={() => setShowsAll(true)} />
          )}
          {takesKeys && <ApiKeyRowView disabled={flow !== null} onAdd={() => setAdding(true)} />}
          {missing && <CheckAgainRowView loading={loading} onCheck={checkAgain} />}
        </ProviderListView>
      ) : error && agentAccountId ? (
        <SetupNoticeView
          title="Couldn’t look for your coding agents"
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
