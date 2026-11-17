import type { Command } from "@chef/protocol";

const defaultTimeout = 10_000;

// SAFETY: each budget outlasts the daemon's own limit for the work behind the command (forge CLIs, git push, model calls, the skills CLI), so a request isn't given up while the daemon is still allowed to finish it.
const timeouts: Partial<Record<Command["type"], number>> = {
  "delete-project": 120_000,
  "prune-archived-missions": 120_000,
  "delete-mission": 120_000,
  "delete-archived-missions": 120_000,
  "forge-repositories": 30_000,
  "relocate-repository": 30_000,
  "forge-status": 50_000,
  "forge-items": 60_000,
  "mission-pull-requests": 60_000,
  "pull-request-branches": 60_000,
  "update-pull-request": 60_000,
  "merge-pull-request": 60_000,
  "create-pull-request": 180_000,
  "repository-branches": 30_000,
  "rephrase-prompt": 120_000,
  "generate-commit-message": 120_000,
  "cook-assistant-turn": 150_000,
  "install-skill": 180_000,
  "update-skills": 180_000,
  "remove-skill": 180_000,
  "agent-account-status": 30_000,
  "agent-account-models": 30_000,
  "start-agent-account-login": 30_000,
  "cancel-agent-account-login": 30_000,
  "agent-account-providers": 30_000,
  "sign-out-agent-account-provider": 30_000,
  "start-mission": 30_000,
  "send-message": 30_000,
  "cancel-run": 30_000,
  "rewind-thread": 30_000,
};

export function requestTimeout(command: Command): number {
  const clones =
    command.type === "create-project" || command.type === "attach-repositories"
      ? command.sources.filter((source) => source.type === "clone").length
      : 0;

  if (clones > 0) return 60_000 + 120_000 * Math.ceil(clones / 3);

  return timeouts[command.type] ?? defaultTimeout;
}
