import NumberFlow from "@number-flow/react";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconAiCheck } from "@pixilui/icons/react/ai-check";
import { IconBookOpen } from "@pixilui/icons/react/book-open";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconCoffee } from "@pixilui/icons/react/coffee";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconGitCommit } from "@pixilui/icons/react/git-commit";
import { IconImprove } from "@pixilui/icons/react/improve";
import { IconNote } from "@pixilui/icons/react/note";
import { IconPieChart } from "@pixilui/icons/react/pie-chart";
import type { ChefApp } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader } from "@usechef/ui/components/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@usechef/ui/components/empty";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@usechef/ui/components/item";
import { Skeleton } from "@usechef/ui/components/skeleton";
import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";

import { coffeeComparison, facts, type GenerationKind, type Spending } from "./spending";

const locale = "en-US";

const counts = new Intl.NumberFormat(locale);
const dollars = new Intl.NumberFormat(locale, { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });

const sinceDay = new Intl.DateTimeFormat(locale, {
  month: "long",
  day: "numeric",
  year: "numeric",
});

const kinds: Record<
  GenerationKind,
  {
    label: string;
    icon: ComponentType<{ className?: string }>;
    swatch: string;
    describe(count: number): string;
  }
> = {
  reply: {
    label: "Mission replies",
    icon: IconChat,
    swatch: "var(--chart-3)",
    describe: (count) => `${plural(count, "reply", "replies")} doing the real work`,
  },
  title: {
    label: "Titles and branch names",
    icon: IconImprove,
    swatch: "var(--chart-1)",
    describe: (count) => `${plural(count, "mission")} named for you`,
  },
  delegation: {
    label: "Sub-agents",
    icon: IconAgentTeam,
    swatch: "var(--chart-5)",
    describe: (count) => `${plural(count, "sub-agent")} started`,
  },
  rephrase: {
    label: "Rephrasing",
    icon: IconEnhance,
    swatch: "var(--chart-2)",
    describe: (count) => `${plural(count, "prompt")} polished`,
  },
  draft: {
    label: "Draft assistant",
    icon: IconNote,
    swatch: "var(--chart-4)",
    describe: (count) => `${plural(count, "draft")} improved`,
  },
  "commit-message": {
    label: "Commit messages",
    icon: IconGitCommit,
    swatch: "var(--chart-1)",
    describe: (count) => `${plural(count, "message")} written`,
  },
  "cook-assistant": {
    label: "Cook assistant",
    icon: IconAgentTeam,
    swatch: "var(--chart-5)",
    describe: (count) => `${plural(count, "answer")} toward a new cook`,
  },
  "prompt-suggestion": {
    label: "Prompt suggestions",
    icon: IconEnhance,
    swatch: "var(--chart-2)",
    describe: (count) => `${plural(count, "next prompt")} suggested`,
  },
  "ai-review": {
    label: "AI reviews",
    icon: IconAiCheck,
    swatch: "var(--chart-4)",
    describe: (count) => `${plural(count, "review")} of a pull request`,
  },
  "reading-guide": {
    label: "Reading guides",
    icon: IconBookOpen,
    swatch: "var(--chart-3)",
    describe: (count) => `${plural(count, "run")} for guides and their questions`,
  },
};

function plural(count: number, word: string, many = `${word}s`) {
  return `${counts.format(count)} ${count === 1 ? word : many}`;
}

function money(amount: number) {
  if (amount === 0) return dollars.format(0);
  if (amount < 0.01) return `${(amount * 100).toFixed(amount < 0.001 ? 2 : 1)}¢`;

  return dollars.format(amount);
}

function share(part: number, whole: number) {
  if (whole === 0 || part === 0) return "";
  const ratio = part / whole;

  return ratio < 0.01 ? "<1%" : percent.format(ratio);
}

type Load =
  | { status: "loading"; spending?: Spending }
  | { status: "ready"; spending: Spending }
  | { status: "error"; spending?: Spending };

function useSpending(chef: ChefApp) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const missions = chef.useSnapshot()?.missions ?? [];
  const revision = `${missions.length}:${missions.reduce(
    (latest, mission) => (mission.lastActivityAt > latest ? mission.lastActivityAt : latest),
    "",
  )}`;

  useEffect(() => {
    let current = true;
    setLoad((previous) => ({ status: "loading", spending: previous.spending }));
    chef.request({ type: "spending" }).then(
      (reply) =>
        current &&
        reply.type === "spending" &&
        setLoad({ status: "ready", spending: reply.spending }),
      () => current && setLoad((previous) => ({ status: "error", spending: previous.spending })),
    );

    return () => {
      current = false;
    };
  }, [chef, revision, attempt]);

  return { load, retry: () => setAttempt((value) => value + 1) };
}

function useCountUpFromZero(value: number) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(value));

    return () => cancelAnimationFrame(frame);
  }, [value]);

  return shown;
}

function Total({ spending }: { spending: Spending }) {
  const shown = useCountUpFromZero(spending.costUsd);
  const tiny = spending.costUsd > 0 && spending.costUsd < 0.01;

  return (
    <div className="total rise">
      <p>Spent so far</p>
      <p className="amount">
        {tiny ? (
          "<$0.01"
        ) : (
          <>
            <span className="unseen">{dollars.format(spending.costUsd)}</span>
            <NumberFlow
              aria-hidden="true"
              value={shown}
              locales={locale}
              format={{ style: "currency", currency: "USD" }}
            />
          </>
        )}
      </p>
      <p className="pretty">
        Across {plural(spending.missions.count, "mission")}
        {spending.since ? ` since ${sinceDay.format(new Date(spending.since))}` : ""}.
      </p>
      <p className="coffee">
        <IconCoffee aria-hidden="true" />
        {coffeeComparison(spending.costUsd)}
      </p>
    </div>
  );
}

function Breakdown({ spending }: { spending: Spending }) {
  const priced = spending.generations.filter((generation) => generation.costUsd > 0);

  return (
    <section aria-labelledby="analytics-breakdown" className="part rise second">
      <h2 id="analytics-breakdown">Where it went</h2>
      {priced.length > 0 && (
        <div aria-hidden="true" className="shares reveal">
          {priced.map((generation) => (
            <span
              key={generation.kind}
              style={
                {
                  "--share": generation.costUsd / spending.costUsd,
                  "--swatch": kinds[generation.kind].swatch,
                } as CSSProperties // SAFETY: CSSProperties omits custom properties.
              }
            />
          ))}
        </div>
      )}
      <ul className="kinds">
        {spending.generations.map((generation) => {
          const kind = kinds[generation.kind];
          const Icon = kind.icon;
          const each =
            generation.count > 1 && generation.costUsd > 0
              ? ` · about ${money(generation.costUsd / generation.count)} each`
              : "";

          return (
            <li key={generation.kind}>
              <span
                aria-hidden="true"
                className="kind"
                style={{ "--swatch": kind.swatch } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
              >
                <Icon />
                <span />
              </span>
              <div className="about">
                <p className="name one-line">{kind.label}</p>
                <p className="note one-line">
                  {generation.count === 0
                    ? "None yet"
                    : `${kind.describe(generation.count)}${each}`}
                </p>
              </div>
              <div className="spent">
                <p className="cost">{money(generation.costUsd)}</p>
                <p className="note">{share(generation.costUsd, spending.costUsd)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Fact({ label, value, note }: { label: string; value: ReactNode; note: ReactNode }) {
  return (
    <Card border="outlined" role="group" aria-label={label}>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="value one-line">{value}</p>
        <p className="note one-line">{note}</p>
      </CardContent>
    </Card>
  );
}

function NiceToKnow({ chef, spending }: { chef: ChefApp; spending: Spending }) {
  const known = facts(spending);
  const priciest = spending.missions.priciest;

  return (
    <section aria-labelledby="analytics-facts" className="part rise third">
      <h2 id="analytics-facts">Nice to know</h2>
      <div className="facts">
        <Fact
          label="A typical mission"
          value={known.averageMissionUsd === null ? "—" : money(known.averageMissionUsd)}
          note="Replies, titles and sub-agents included"
        />
        <Fact
          label="Favorite model"
          value={known.favoriteModel?.name ?? "—"}
          note={
            known.favoriteModel
              ? `${share(known.favoriteModel.share, 1)} of your spend`
              : "No model reported yet"
          }
        />
        <Fact
          label="Read from cache"
          value={known.cacheShare === null ? "—" : share(known.cacheShare, 1) || "0%"}
          note="Of input tokens, the cheap kind"
        />
        <Fact
          label="Written for you"
          value={plural(known.pagesWritten, "page")}
          note={`${counts.format(spending.tokens.outputTokens)} output tokens`}
        />
      </div>
      {priciest && (
        <Item
          variant="outline"
          render={<a href={chef.href({ type: "mission", missionId: priciest.missionId })} />}
        >
          <ItemContent className="about">
            <ItemDescription>Priciest mission</ItemDescription>
            <ItemTitle>{priciest.name}</ItemTitle>
          </ItemContent>
          <ItemActions>
            <span className="figure">{money(priciest.costUsd)}</span>
          </ItemActions>
        </Item>
      )}
    </section>
  );
}

function Loading() {
  return (
    <div className="loading">
      <div>
        <Skeleton className="bar short" />
        <Skeleton className="bar big" />
        <Skeleton className="bar long" />
      </div>
      <div>
        <Skeleton className="bar thin" />
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="bar row" />
        ))}
      </div>
    </div>
  );
}

export const analyticsPage = (chef: ChefApp) =>
  function AnalyticsPage() {
    const { load, retry } = useSpending(chef);
    const spending = load.spending;

    return (
      <section
        aria-labelledby="analytics-title"
        aria-busy={load.status === "loading"}
        className="page"
      >
        <h1 id="analytics-title" className="unseen">
          Analytics
        </h1>
        {load.status === "error" && (
          <div role="alert" className="failure">
            <p>
              {spending
                ? "Couldn’t refresh your analytics. Showing the last numbers."
                : "Couldn’t load your analytics."}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </div>
        )}
        {!spending ? (
          load.status === "loading" && <Loading />
        ) : spending.costUsd === 0 && spending.missions.count === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconPieChart />
              </EmptyMedia>
              <EmptyTitle>Nothing spent yet</EmptyTitle>
              <EmptyDescription>
                Start a mission and its replies, titles and rephrases show up here.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                size="sm"
                render={<a href={chef.href({ type: "new-mission" })} />}
              >
                New mission
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <Total spending={spending} />
            <Breakdown spending={spending} />
            <NiceToKnow chef={chef} spending={spending} />
            <p className="note pretty">
              Estimates reported by Pi at API prices, not your provider bill. Rephrases made before
              this page existed aren’t included.
            </p>
          </>
        )}
      </section>
    );
  };
