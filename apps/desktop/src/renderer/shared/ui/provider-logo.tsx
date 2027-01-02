import anthropic from "@lobehub/icons-static-svg/icons/anthropic.svg";
import antigravity from "@lobehub/icons-static-svg/icons/antigravity.svg";
import azure from "@lobehub/icons-static-svg/icons/azure.svg";
import baseten from "@lobehub/icons-static-svg/icons/baseten.svg";
import bedrock from "@lobehub/icons-static-svg/icons/bedrock.svg";
import cerebras from "@lobehub/icons-static-svg/icons/cerebras.svg";
import claude from "@lobehub/icons-static-svg/icons/claude.svg";
import cloudflare from "@lobehub/icons-static-svg/icons/cloudflare.svg";
import deepseek from "@lobehub/icons-static-svg/icons/deepseek.svg";
import fireworks from "@lobehub/icons-static-svg/icons/fireworks.svg";
import githubCopilot from "@lobehub/icons-static-svg/icons/githubcopilot.svg";
import google from "@lobehub/icons-static-svg/icons/google.svg";
import groq from "@lobehub/icons-static-svg/icons/groq.svg";
import huggingface from "@lobehub/icons-static-svg/icons/huggingface.svg";
import kimi from "@lobehub/icons-static-svg/icons/kimi.svg";
import ling from "@lobehub/icons-static-svg/icons/ling.svg";
import meta from "@lobehub/icons-static-svg/icons/meta.svg";
import minimax from "@lobehub/icons-static-svg/icons/minimax.svg";
import mistral from "@lobehub/icons-static-svg/icons/mistral.svg";
import moonshot from "@lobehub/icons-static-svg/icons/moonshot.svg";
import nvidia from "@lobehub/icons-static-svg/icons/nvidia.svg";
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg";
import openrouter from "@lobehub/icons-static-svg/icons/openrouter.svg";
import qwen from "@lobehub/icons-static-svg/icons/qwen.svg";
import together from "@lobehub/icons-static-svg/icons/together.svg";
import vercel from "@lobehub/icons-static-svg/icons/vercel.svg";
import vertexAi from "@lobehub/icons-static-svg/icons/vertexai.svg";
import xai from "@lobehub/icons-static-svg/icons/xai.svg";
import xiaomiMimo from "@lobehub/icons-static-svg/icons/xiaomimimo.svg";
import zai from "@lobehub/icons-static-svg/icons/zai.svg";

// SAFETY: brand marks from lobe-icons (MIT), monochrome variants drawn black; `dark:invert` keeps them legible on the dark theme. Keyed by Pi's provider ids; regional or plan variants share their brand's mark.
const logos: Readonly<Record<string, string>> = {
  "amazon-bedrock": bedrock,
  "ant-ling": ling,
  anthropic,
  antigravity,
  "antigravity-bridge": antigravity,
  azure,
  baseten,
  cerebras,
  "claude-bridge": claude,
  "cloudflare-ai-gateway": cloudflare,
  "cloudflare-workers-ai": cloudflare,
  deepseek,
  fireworks,
  "github-copilot": githubCopilot,
  google,
  "google-ai-ultra": google,
  "google-vertex": vertexAi,
  groq,
  huggingface,
  "kimi-coding": kimi,
  meta,
  minimax,
  "minimax-cn": minimax,
  mistral,
  moonshotai: moonshot,
  "moonshotai-cn": moonshot,
  nvidia,
  openai,
  "openai-codex": openai,
  opencode,
  "opencode-go": opencode,
  openrouter,
  "qwen-token-plan": qwen,
  "qwen-token-plan-cn": qwen,
  "qwen-token-plan-individual": qwen,
  together,
  "vercel-ai-gateway": vercel,
  xai,
  xiaomi: xiaomiMimo,
  "xiaomi-token-plan-ams": xiaomiMimo,
  "xiaomi-token-plan-cn": xiaomiMimo,
  "xiaomi-token-plan-sgp": xiaomiMimo,
  zai,
  "zai-coding-cn": zai,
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
