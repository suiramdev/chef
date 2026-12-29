import type {
  AgentAccountLogin,
  AgentAccountLoginPrompt,
  AgentAccountProviderLogin,
} from "@chef/domain";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useEnvironmentStore, type AgentAccountLoginLoad } from "../../../shared/model";
import {
  CancelSignIn,
  ProviderLoginLink,
  ProviderLoginOption,
  ProviderLoginPrompt,
  ProviderLoginView,
} from "./ProviderLoginView";

export function ProviderLoginPanel({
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
    <CancelSignIn
      autoFocus={!flow.prompt}
      busy={pending !== null}
      cancelling={pending === "cancel"}
      onCancel={() => cancelLogin(agentAccountId)}
    />
  );

  return (
    <ProviderLoginView
      ref={panel}
      prompt={
        flow.prompt && (
          <PromptForm
            key={flow.prompt.id}
            prompt={flow.prompt}
            pending={pending}
            onAnswer={(promptId, value) => answerLoginPrompt(agentAccountId, promptId, value)}
            cancel={cancel}
          />
        )
      }
      waiting={
        login.url || deviceCode || flow.progress
          ? null
          : pending === "answer"
            ? "Checking…"
            : `Connecting to ${flow.providerName}…`
      }
      url={login.url}
      instructions={flow.instructions}
      userCode={deviceCode?.userCode ?? null}
      verificationUrl={deviceCode?.verificationUri ?? null}
      progress={flow.progress}
      links={
        flow.links.length > 0 &&
        flow.links.map((link) => (
          <ProviderLoginLink key={link.url} url={link.url} label={link.label} />
        ))
      }
      error={error}
      busy={pending !== null}
      cancel={cancel}
      onRetry={onRetry}
    />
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
  const [value, setValue] = useState("");
  const firstOption = useRef<HTMLButtonElement>(null);
  const ready = prompt.kind === "text" || value.trim() !== "";

  useEffect(() => {
    if (prompt.kind === "select") firstOption.current?.focus();
  }, [prompt.kind]);

  return (
    <ProviderLoginPrompt
      kind={prompt.kind}
      message={prompt.message}
      placeholder={prompt.kind === "select" ? undefined : (prompt.placeholder ?? undefined)}
      value={value}
      ready={ready}
      busy={pending !== null}
      answering={pending === "answer"}
      cancel={cancel}
      onValueChange={setValue}
      onSubmit={() => {
        onAnswer(prompt.id, value);
        setValue("");
      }}
    >
      {prompt.kind === "select" &&
        prompt.options.map((option, index) => (
          <ProviderLoginOption
            key={option.id}
            ref={index === 0 ? firstOption : undefined}
            value={option.id}
            label={option.label}
            description={option.description}
          />
        ))}
    </ProviderLoginPrompt>
  );
}
