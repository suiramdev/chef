import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import type {
  AgentAccountLogin,
  AgentAccountLoginPrompt,
  AgentAccountProvider,
  AgentAccountProviderLogin,
  ModelProviderLoginMethod,
} from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { Toggle } from "@chef/ui/components/toggle";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useEnvironmentStore, type AgentAccountLoginLoad } from "../../../shared/model";
import { ProviderLogo } from "../../../shared/ui/provider-logo";
import { SettingsSection, settingsCard } from "./SettingsLayout";

export function PiModelProviders({
  agentAccountId,
  description,
}: {
  agentAccountId: string;
  description?: string;
}) {
  const load = useEnvironmentStore((state) => state.accountProviders[agentAccountId]);
  const loginLoad = useEnvironmentStore((state) => state.accountLogins[agentAccountId]);
  const loadAccountProviders = useEnvironmentStore((state) => state.loadAccountProviders);
  const refreshAccountProviders = useEnvironmentStore((state) => state.refreshAccountProviders);
  const [search, setSearch] = useState("");
  const [connectedOnly, setConnectedOnly] = useState(false);

  useEffect(() => {
    loadAccountProviders(agentAccountId);
  }, [agentAccountId, loadAccountProviders]);

  const providers = load?.providers?.providers ?? [];
  const login = loginLoad?.login;
  const waitingFor = login?.status === "waiting" ? login.provider?.providerId : undefined;
  const query = search.trim().toLowerCase();
  const shown = providers.filter(
    (provider) =>
      provider.id === waitingFor ||
      ((!connectedOnly || provider.configured) &&
        (!query ||
          provider.name.toLowerCase().includes(query) ||
          provider.id.toLowerCase().includes(query))),
  );

  const configured = providers.filter((provider) => provider.configured).length;
  const filters = [
    { connected: false, label: "All" },
    { connected: true, label: `Connected (${configured})` },
  ];

  return (
    <SettingsSection
      title="Model providers"
      description={description}
      action={
        providers.length > 0 ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            {configured} of {providers.length} configured
          </span>
        ) : undefined
      }
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            aria-label="Search providers"
            placeholder="Search providers"
            className="max-w-64"
            autoComplete="off"
            spellCheck={false}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div
            role="group"
            aria-label="Show providers"
            className="flex shrink-0 gap-0.5 rounded-lg border bg-background p-0.5"
          >
            {filters.map((filter) => (
              <Toggle
                key={filter.label}
                size="sm"
                pressed={connectedOnly === filter.connected}
                onPressedChange={() => setConnectedOnly(filter.connected)}
              >
                {filter.label}
              </Toggle>
            ))}
          </div>
        </div>
        <div className={settingsCard}>
          {!load?.providers && (!load || load.loading) ? (
            <div role="status" className="flex items-center px-3 py-2.5 text-sm">
              <ThinkingShimmer>Loading providers…</ThinkingShimmer>
            </div>
          ) : (
            load?.error && (
              <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">Unable to load providers. {load.error}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={load.loading}
                  onClick={() => refreshAccountProviders(agentAccountId)}
                >
                  {load.loading && <Spinner />}Try again
                </Button>
              </div>
            )
          )}
          {providers.length > 0 && shown.length === 0 && (
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm text-muted-foreground">
              {query ? (
                <>
                  <span className="min-w-0 flex-1">No providers match “{search.trim()}”.</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setSearch("")}>
                    Clear search
                  </Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1">
                    No provider connected yet. Sign in or add an API key below.
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConnectedOnly(false)}
                  >
                    Show all providers
                  </Button>
                </>
              )}
            </div>
          )}
          {load?.providers && providers.length === 0 && !load.error && (
            <div className="px-3 py-2.5 text-sm text-muted-foreground">
              Pi has no model providers available.
            </div>
          )}
          {shown.length > 0 && (
            <ScrollArea className="flex max-h-160 flex-col">
              <ul aria-label="Model providers" className="divide-y">
                {shown.map((provider) => (
                  <ProviderRow
                    key={provider.id}
                    agentAccountId={agentAccountId}
                    provider={provider}
                    loginLoad={loginLoad}
                    signingOut={load?.signingOut ?? null}
                    signOutError={
                      load?.signOutError?.providerId === provider.id
                        ? load.signOutError.message
                        : undefined
                    }
                  />
                ))}
              </ul>
            </ScrollArea>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

function ProviderRow({
  agentAccountId,
  provider,
  loginLoad,
  signingOut,
  signOutError,
}: {
  agentAccountId: string;
  provider: AgentAccountProvider;
  loginLoad: AgentAccountLoginLoad | undefined;
  signingOut: string | null;
  signOutError: string | undefined;
}) {
  const startProviderLogin = useEnvironmentStore((state) => state.startProviderLogin);
  const signOutProvider = useEnvironmentStore((state) => state.signOutProvider);
  const apiKeyButton = useRef<HTMLButtonElement>(null);
  const signInButton = useRef<HTMLButtonElement>(null);
  const wasWaiting = useRef(false);
  const login = loginLoad?.login;
  const pending = loginLoad?.pending ?? null;
  const attempt = loginLoad?.provider;
  const attemptMethod = attempt?.providerId === provider.id ? attempt.method : undefined;
  const flow = login?.provider?.providerId === provider.id ? login.provider : null;
  const waiting = login?.status === "waiting" && flow !== null;
  const loginError = waiting
    ? null
    : attemptMethod && loginLoad?.error
      ? { message: loginLoad.error, method: attemptMethod }
      : login?.status === "failed" && flow
        ? {
            message: login.message ?? `Unable to sign in to ${provider.name}.`,
            method: flow.method,
          }
        : null;

  useEffect(() => {
    if (waiting) {
      wasWaiting.current = true;

      return;
    }

    if (!wasWaiting.current) return;
    wasWaiting.current = false;

    if (document.activeElement && document.activeElement !== document.body) return;
    (attemptMethod === "api_key" ? apiKeyButton : signInButton).current?.focus();
  }, [waiting, attemptMethod]);

  const start = (method: ModelProviderLoginMethod) =>
    startProviderLogin(agentAccountId, provider.id, method);

  const status = provider.configured
    ? provider.source
      ? `Configured · ${provider.source}`
      : "Configured"
    : "Not set up";

  const locked = pending !== null || waiting || signingOut === provider.id;

  return (
    <li aria-label={provider.name} className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <ProviderLogo providerId={provider.id} name={provider.name} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium wrap-anywhere">{provider.name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">{status}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {provider.apiKey && (
            <Button
              ref={apiKeyButton}
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Add API key for ${provider.name}`}
              disabled={locked}
              onClick={() => start("api_key")}
            >
              {pending === "start" && attemptMethod === "api_key" && <Spinner />}
              Add API key
            </Button>
          )}
          {provider.oauth && (
            <Button
              ref={signInButton}
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Sign in to ${provider.name}`}
              disabled={locked}
              onClick={() => start("oauth")}
            >
              {pending === "start" && attemptMethod === "oauth" && <Spinner />}
              {provider.oauthLabel ?? "Sign in"}
            </Button>
          )}
          {provider.signedIn && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Sign out of ${provider.name}`}
              disabled={signingOut !== null || waiting}
              onClick={() => signOutProvider(agentAccountId, provider.id)}
            >
              {signingOut === provider.id && <Spinner />}Sign out
            </Button>
          )}
        </div>
      </div>
      {waiting && login && flow && (
        <LoginPanel
          agentAccountId={agentAccountId}
          login={login}
          flow={flow}
          pending={pending}
          error={loginLoad?.error}
          onRetry={() => start(flow.method)}
        />
      )}
      {loginError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{loginError.message}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending !== null}
            onClick={() => start(loginError.method)}
          >
            Try again
          </Button>
        </div>
      )}
      {signOutError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{signOutError}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={signingOut !== null}
            onClick={() => signOutProvider(agentAccountId, provider.id)}
          >
            Try again
          </Button>
        </div>
      )}
    </li>
  );
}

function LoginPanel({
  agentAccountId,
  login,
  flow,
  pending,
  error,
  onRetry,
}: {
  agentAccountId: string;
  login: AgentAccountLogin;
  flow: AgentAccountProviderLogin;
  pending: AgentAccountLoginLoad["pending"];
  error: string | undefined;
  onRetry: () => void;
}) {
  const answerLoginPrompt = useEnvironmentStore((state) => state.answerLoginPrompt);
  const cancelLogin = useEnvironmentStore((state) => state.cancelLogin);
  const panel = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  const deviceCode = flow.deviceCode;

  useEffect(() => {
    const node = panel.current;

    if (!node) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || pending !== null) return;
      event.preventDefault();
      event.stopPropagation();
      cancelLogin(agentAccountId);
    };

    node.addEventListener("keydown", onKeyDown);

    return () => node.removeEventListener("keydown", onKeyDown);
  }, [agentAccountId, cancelLogin, pending]);

  const cancel = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      autoFocus={!flow.prompt}
      disabled={pending !== null}
      onClick={() => cancelLogin(agentAccountId)}
    >
      {pending === "cancel" && <Spinner />}Cancel sign-in
    </Button>
  );

  return (
    <div ref={panel} className="space-y-3 rounded-md border p-3">
      {flow.prompt ? (
        <PromptForm
          key={flow.prompt.id}
          prompt={flow.prompt}
          pending={pending}
          onAnswer={(promptId, value) => answerLoginPrompt(agentAccountId, promptId, value)}
          cancel={cancel}
        />
      ) : (
        !login.url &&
        !deviceCode &&
        !flow.progress && (
          <p role="status" className="text-sm">
            <ThinkingShimmer>
              {pending === "answer" ? "Checking…" : `Connecting to ${flow.providerName}…`}
            </ThinkingShimmer>
          </p>
        )
      )}
      {login.url && (
        <div className="space-y-1">
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<a href={login.url} target="_blank" rel="noreferrer" />}
          >
            Open sign-in page
            <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
          </Button>
          {flow.instructions && (
            <p className="text-xs text-muted-foreground">{flow.instructions}</p>
          )}
        </div>
      )}
      {deviceCode && (
        <div className="space-y-2">
          <p className="text-sm">Enter this code on the verification page:</p>
          <p className="font-mono text-base font-medium">{deviceCode.userCode}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                void navigator.clipboard.writeText(deviceCode.userCode).then(
                  () => setCopied("copied"),
                  () => setCopied("failed"),
                )
              }
            >
              Copy code
            </Button>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<a href={deviceCode.verificationUri} target="_blank" rel="noreferrer" />}
            >
              Open verification page
              <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
            </Button>
            <span role="status" className="text-xs text-muted-foreground">
              {copied === "copied"
                ? "Code copied."
                : copied === "failed"
                  ? "Unable to copy. Select the code and copy it."
                  : ""}
            </span>
          </div>
        </div>
      )}
      {flow.progress && (
        <p role="status" className="text-sm">
          {flow.progress}
        </p>
      )}
      {flow.links.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {flow.links.map((link) => (
            <Button
              key={link.url}
              variant="link"
              size="sm"
              nativeButton={false}
              render={<a href={link.url} target="_blank" rel="noreferrer" />}
            >
              {link.label ?? link.url}
            </Button>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{error}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending !== null}
            onClick={onRetry}
          >
            Try again
          </Button>
        </div>
      )}
      {!flow.prompt && cancel}
    </div>
  );
}

function PromptForm({
  prompt,
  pending,
  onAnswer,
  cancel,
}: {
  prompt: AgentAccountLoginPrompt;
  pending: AgentAccountLoginLoad["pending"];
  onAnswer: (promptId: string, value: string) => void;
  cancel: ReactNode;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const firstOption = useRef<HTMLButtonElement>(null);
  const ready = prompt.kind === "text" || value.trim() !== "";

  useEffect(() => {
    if (prompt.kind === "select") firstOption.current?.focus();
  }, [prompt.kind]);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (!ready || pending !== null) return;
        onAnswer(prompt.id, value);
        setValue("");
      }}
    >
      {prompt.kind === "select" ? (
        <>
          <p id={`${id}-label`} className="text-sm font-medium">
            {prompt.message}
          </p>
          <RadioGroup
            aria-labelledby={`${id}-label`}
            value={value}
            disabled={pending !== null}
            onValueChange={(next) => setValue(String(next))}
          >
            {prompt.options.map((option, index) => (
              <div key={option.id} className="flex items-center gap-3 rounded-lg border p-3">
                <RadioGroupItem
                  ref={index === 0 ? firstOption : undefined}
                  id={`${id}-option-${index}`}
                  value={option.id}
                  aria-labelledby={`${id}-option-${index}-name`}
                  aria-describedby={option.description ? `${id}-option-${index}-help` : undefined}
                />
                <Label htmlFor={`${id}-option-${index}`} className="flex-1">
                  <span>
                    <span id={`${id}-option-${index}-name`} className="block">
                      {option.label}
                    </span>
                    {option.description && (
                      <span
                        id={`${id}-option-${index}-help`}
                        className="mt-1 block text-xs font-normal text-muted-foreground"
                      >
                        {option.description}
                      </span>
                    )}
                  </span>
                </Label>
              </div>
            ))}
          </RadioGroup>
        </>
      ) : (
        <div className="space-y-2">
          <Label htmlFor={`${id}-answer`}>{prompt.message}</Label>
          <Input
            autoFocus
            id={`${id}-answer`}
            type={prompt.kind === "secret" ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            maxLength={65_536}
            placeholder={prompt.placeholder ?? undefined}
            value={value}
            disabled={pending !== null}
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!ready || pending !== null}>
          {pending === "answer" && <Spinner />}Continue
        </Button>
        {cancel}
      </div>
    </form>
  );
}
