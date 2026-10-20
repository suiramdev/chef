import type { AgentHarnessId } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState } from "react";

import { useEnvironmentStore } from "../../../shared/model";

export function ProviderSignIn({
  target,
  accountName,
  autoFocus = false,
}: {
  target:
    | { kind: "account"; accountId: string }
    | { kind: "new"; slot: `new:${string}`; harnessId: AgentHarnessId };
  accountName: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const key = target.kind === "account" ? target.accountId : target.slot;
  const load = useEnvironmentStore((state) => state.accountLogins[key]);
  const startLogin = useEnvironmentStore((state) => state.startLogin);
  const startNewLogin = useEnvironmentStore((state) => state.startNewLogin);
  const submitLoginCode = useEnvironmentStore((state) => state.submitLoginCode);
  const [startedHere, setStartedHere] = useState(false);
  const cancelLogin = useEnvironmentStore((state) => state.cancelLogin);
  const [code, setCode] = useState("");
  const login = load?.login;
  const pending = load?.pending ?? null;
  const problem = load?.error ?? (login?.status === "failed" ? login.message : null);

  if (login?.status !== "waiting")
    return (
      <div className="space-y-2">
        <Button
          type="button"
          size="sm"
          autoFocus={autoFocus}
          disabled={pending !== null}
          aria-describedby={`${id}-help`}
          onClick={() => {
            setCode("");
            setStartedHere(true);

            if (target.kind === "account") startLogin(target.accountId);
            else startNewLogin(target.slot, target.harnessId, accountName);
          }}
        >
          {pending === "start" && <Spinner />}Sign in with Claude
        </Button>
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {target.kind === "account"
            ? `Opens your browser to sign in to ${accountName} with a Claude subscription.`
            : `Opens your browser to sign in with a Claude subscription. ${accountName} is added once you're signed in.`}
        </p>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
      </div>
    );

  return (
    <div className="space-y-3">
      <p role="status" className="text-sm">
        <ThinkingShimmer>
          {pending === "code" ? "Verifying code…" : "Waiting for the browser sign-in…"}
        </ThinkingShimmer>
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        autoFocus={startedHere}
        disabled={pending === "cancel"}
        onClick={() => cancelLogin(key)}
      >
        Cancel sign-in
      </Button>
      <Collapsible>
        <CollapsibleTrigger render={<Button type="button" variant="link" size="sm" />}>
          Browser didn’t open?
        </CollapsibleTrigger>
        <CollapsibleContent>
          <form
            className="space-y-2 pt-2"
            onSubmit={(event) => {
              event.preventDefault();

              if (code.trim()) submitLoginCode(key, code);
            }}
          >
            <p className="text-sm">
              {login.url ? (
                <>
                  <a
                    href={login.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    Open the Claude sign-in page
                  </a>
                  , then paste the code it shows.
                </>
              ) : (
                "Claude Code hasn’t provided a sign-in page yet. Paste a code if it asked for one."
              )}
            </p>
            <Label htmlFor={`${id}-code`}>Authentication code</Label>
            <div className="flex gap-2">
              <Input
                id={`${id}-code`}
                className="min-w-0 flex-1"
                name="authenticationCode"
                autoComplete="off"
                spellCheck={false}
                maxLength={4096}
                value={code}
                disabled={pending !== null}
                onChange={(event) => setCode(event.target.value.replace(/[\r\n]/g, ""))}
              />
              <Button type="submit" size="sm" disabled={!code.trim() || pending !== null}>
                {pending === "code" && <Spinner />}Submit code
              </Button>
            </div>
          </form>
        </CollapsibleContent>
      </Collapsible>
      {load?.error && (
        <p role="alert" className="text-sm text-destructive">
          {load.error}
        </p>
      )}
    </div>
  );
}
