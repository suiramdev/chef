import antigravity from "@lobehub/icons-static-svg/icons/antigravity.svg";
import claude from "@lobehub/icons-static-svg/icons/claude.svg";
import codex from "@lobehub/icons-static-svg/icons/codex.svg";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg";

// SAFETY: brand marks from lobe-icons (MIT), monochrome variants drawn black; `dark:invert` keeps them legible on the dark theme. Keyed by the daemon's provider ids, one for each agent Chef can run.
const logos: Readonly<Record<string, string>> = { antigravity, claude, codex, opencode };

export function ProviderMark({ providerId, name }: { providerId: string; name: string }) {
  const logo = logos[providerId];

  return logo ? (
    <img src={logo} alt="" aria-hidden="true" className="size-4 shrink-0 dark:invert" />
  ) : (
    <span aria-hidden="true" className="text-caption weight-semibold text-muted-foreground">
      {name.charAt(0)}
    </span>
  );
}

export function ProviderLogo({ providerId, name }: { providerId: string; name: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-8 shrink-0 place-items-center rounded-control border bg-muted/40"
    >
      <ProviderMark providerId={providerId} name={name} />
    </span>
  );
}
