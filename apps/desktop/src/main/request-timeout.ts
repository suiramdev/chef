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
  "search-forge-items": 60_000,
  "forge-item": 90_000,
  "forge-item-files": 90_000,
  "forge-check-log": 60_000,
  "act-on-forge-item": 90_000,
  "start-ai-review": 90_000,
  "publish-ai-review": 90_000,
  "write-reading-guide": 90_000,
  "ask-reading-guide": 90_000,
  "forge-repository-choices": 90_000,
  "compare-forge-branches": 60_000,
  "open-pull-request": 240_000,
  "write-pull-request": 150_000,
  "mission-pull-requests": 60_000,
  "pull-request-branches": 60_000,
  "update-pull-request": 60_000,
  "merge-pull-request": 60_000,
  "create-pull-request": 180_000,
  "repository-branches": 30_000,
  "read-workspace-file": 30_000,
  "write-workspace-file": 30_000,
  "rephrase-prompt": 120_000,
  listen: 90_000,
  "prepare-speech": 90_000,
  "speech-server-models": 65_000,
  "search-speech-models": 45_000,
  "add-speech-model": 45_000,
  speak: 90_000,
  "suggest-prompt": 75_000,
  "generate-commit-message": 120_000,
  "cook-assistant-turn": 150_000,
  "install-skill": 180_000,
  "update-skills": 180_000,
  "remove-skill": 180_000,
  "add-skill-folder": 30_000,
  marketplace: 30_000,
  "install-marketplace-entry": 60_000,
  "update-marketplace-entry": 60_000,
  "remove-marketplace-entry": 60_000,
  "plugin-catalog": 30_000,
  "install-plugin-package": 180_000,
  "set-plugin-enabled": 30_000,
  "set-plugin-order": 30_000,
  "set-plugin-safe-mode": 30_000,
  "plugin-updates": 180_000,
  "call-plugin": 300_000,
  "update-plugin-packages": 180_000,
  "check-plugin-updates": 60_000,
  "agent-account-status": 30_000,
  "agent-account-models": 30_000,
  "start-agent-account-login": 30_000,
  "cancel-agent-account-login": 30_000,
  "agent-account-providers": 30_000,
  "sign-out-agent-account-provider": 30_000,
  "refresh-provider-usage": 30_000,
  "save-custom-agent": 30_000,
  "remove-custom-agent": 30_000,
  "start-mission": 30_000,
  "send-message": 30_000,
  "react-to-message": 30_000,
  "cancel-run": 30_000,
  "rewind-thread": 30_000,
  "fork-mission": 150_000,
};

export function requestTimeout(command: Command): number {
  const clones =
    command.type === "create-project" || command.type === "attach-repositories"
      ? command.sources.filter((source) => source.type === "clone").length
      : 0;

  if (clones > 0) return 60_000 + 120_000 * Math.ceil(clones / 3);

  return timeouts[command.type] ?? defaultTimeout;
}
