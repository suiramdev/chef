import type {
  AgentAccountLogin,
  AgentAccountLoginPrompt,
  AgentAccountProviderLogin,
} from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { InputCopy } from "@chef/ui/components/input-copy";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useEnvironmentStore, type AgentAccountLoginLoad } from "../../../shared/model";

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
          <InputCopy
            variant="button"
            label="Verification code"
            value={deviceCode.userCode}
            className="max-w-64"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<a href={deviceCode.verificationUri} target="_blank" rel="noreferrer" />}
            >
              Open verification page
              <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
            </Button>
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
