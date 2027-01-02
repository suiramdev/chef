import amp from "@lobehub/icons-static-svg/icons/amp.svg";
import antigravity from "@lobehub/icons-static-svg/icons/antigravity.svg";
import claude from "@lobehub/icons-static-svg/icons/claude.svg";
import cline from "@lobehub/icons-static-svg/icons/cline.svg";
import codex from "@lobehub/icons-static-svg/icons/codex.svg";
import cursor from "@lobehub/icons-static-svg/icons/cursor.svg";
import devin from "@lobehub/icons-static-svg/icons/devin.svg";
import gemini from "@lobehub/icons-static-svg/icons/geminicli.svg";
import copilot from "@lobehub/icons-static-svg/icons/githubcopilot.svg";
import goose from "@lobehub/icons-static-svg/icons/goose.svg";
import grok from "@lobehub/icons-static-svg/icons/grok.svg";
import junie from "@lobehub/icons-static-svg/icons/junie.svg";
import kilo from "@lobehub/icons-static-svg/icons/kilocode.svg";
import kimi from "@lobehub/icons-static-svg/icons/kimi.svg";
import kiro from "@lobehub/icons-static-svg/icons/kiro.svg";
import vibe from "@lobehub/icons-static-svg/icons/mistral.svg";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg";
import qoder from "@lobehub/icons-static-svg/icons/qoder.svg";
import qwen from "@lobehub/icons-static-svg/icons/qwen.svg";

// SAFETY: brand marks from lobe-icons (MIT), monochrome variants drawn black; `dark:invert` keeps them legible on the dark theme. Keyed by the daemon's provider ids, with the initial shown for an agent lobe-icons has no mark for.
const logos: Readonly<Record<string, string>> = {
  amp,
  antigravity,
  claude,
  cline,
  codex,
  copilot,
  cursor,
  devin,
  gemini,
  goose,
  grok,
  junie,
  kilo,
  kimi,
  kiro,
  opencode,
  qoder,
  qwen,
  vibe,
};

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
