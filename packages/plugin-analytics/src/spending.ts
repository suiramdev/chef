import type { ChefApp } from "@usechef/plugin-sdk/app";

type Reply = Awaited<ReturnType<ChefApp["request"]>>;

export type Spending = Extract<Reply, { type: "spending" }>["spending"];

export type GenerationKind = Spending["generations"][number]["kind"];

const families = ["opus", "sonnet", "haiku", "fable"] as const;
const lattePriceUsd = 4.5;
const tokensPerPage = 650;
const missionKinds: ReadonlySet<GenerationKind> = new Set(["reply", "title", "delegation"]);

function modelName(model: string): string {
  const id = model.toLowerCase().replace(/\[.*\]$/, "");
  const family = families.find((name) => id.includes(name));

  if (!family) return model;
  const label = family[0]!.toUpperCase() + family.slice(1);
  const after = id.match(new RegExp(`${family}-(\\d+)(?:-(\\d{1,2})(?!\\d))?`));
  const before = id.match(new RegExp(`claude-(\\d+)(?:-(\\d{1,2}))?-${family}`));
  const version = after ?? before;

  return version ? `${label} ${version[1]}${version[2] ? `.${version[2]}` : ""}` : label;
}

export function coffeeComparison(costUsd: number): string {
  const lattes = costUsd / lattePriceUsd;

  if (lattes < 0.5) return "Less than a latte, so far";
  if (lattes < 1.5) return "About one latte’s worth";

  return `About ${Math.round(lattes).toLocaleString("en-US")} lattes’ worth`;
}

export function facts(spending: Spending) {
  const { tokens, missions, models } = spending;
  const missionCost = spending.generations
    .filter((generation) => missionKinds.has(generation.kind))
    .reduce((sum, generation) => sum + generation.costUsd, 0);

  const input = tokens.inputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens;
  const [top] = models;

  return {
    averageMissionUsd: missions.count > 0 ? missionCost / missions.count : null,
    favoriteModel:
      top && top.costUsd > 0 && spending.costUsd > 0
        ? { name: modelName(top.model), share: top.costUsd / spending.costUsd }
        : null,
    cacheShare: input > 0 ? tokens.cacheReadTokens / input : null,
    pagesWritten: Math.round(tokens.outputTokens / tokensPerPage),
  };
}
