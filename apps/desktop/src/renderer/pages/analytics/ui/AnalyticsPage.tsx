import { IconAgents } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgents";
import { IconChatBubble7 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChatBubble7";
import { IconCommits } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCommits";
import { IconCupHot } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCupHot";
import { IconMagicWand } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagicWand";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPencilSparkle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencilSparkle";
import { IconPieChart1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPieChart1";
import type { GenerationKind, Spending } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Skeleton } from "@chef/ui/components/skeleton";
import NumberFlow from "@number-flow/react";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";

import { desktop, useDesktopState } from "../../../shared/api";
import { coffeeComparison, facts } from "../model/facts";

import "./analytics.css";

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
    icon: IconChatBubble7,
    swatch: "bg-chart-3",
    describe: (count) => `${plural(count, "reply", "replies")} doing the real work`,
  },
  title: {
    label: "Titles and branch names",
    icon: IconPencilSparkle,
    swatch: "bg-chart-1",
    describe: (count) => `${plural(count, "mission")} named for you`,
  },
  delegation: {
    label: "Sub-agents",
    icon: IconAgents,
    swatch: "bg-chart-5",
    describe: (count) => `${plural(count, "mission")} handed off`,
  },
  rephrase: {
    label: "Rephrasing",
    icon: IconMagicWand,
    swatch: "bg-chart-2",
    describe: (count) => `${plural(count, "prompt")} polished`,
  },
  draft: {
    label: "Draft assistant",
    icon: IconNoteText,
    swatch: "bg-chart-4",
    describe: (count) => `${plural(count, "draft")} improved`,
  },
  "commit-message": {
    label: "Commit messages",
    icon: IconCommits,
    swatch: "bg-chart-1",
    describe: (count) => `${plural(count, "message")} written`,
  },
  "cook-assistant": {
    label: "Cook assistant",
    icon: IconAgents,
    swatch: "bg-chart-5",
    describe: (count) => `${plural(count, "answer")} toward a new cook`,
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

function useSpending() {
  const { view } = useDesktopState();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const missions = view.status === "ready" ? view.snapshot.missions : [];
  const revision = `${missions.length}:${missions.reduce(
    (latest, mission) => (mission.lastActivityAt > latest ? mission.lastActivityAt : latest),
    "",
  )}`;

  useEffect(() => {
    let current = true;
    setLoad((previous) => ({ status: "loading", spending: previous.spending }));
    desktop.spending().then(
      (spending) => current && setLoad({ status: "ready", spending }),
      () => current && setLoad((previous) => ({ status: "error", spending: previous.spending })),
    );

    return () => {
      current = false;
    };
  }, [revision, attempt]);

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
    <div data-rise="0" className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">Spent so far</p>
      <p className="text-5xl/none font-semibold tracking-tight tabular-nums">
        {tiny ? (
          "<$0.01"
        ) : (
          <>
            <span className="sr-only">{dollars.format(spending.costUsd)}</span>
            <NumberFlow
              aria-hidden="true"
              value={shown}
              locales={locale}
              format={{ style: "currency", currency: "USD" }}
            />
          </>
        )}
      </p>
      <p className="text-sm text-pretty text-muted-foreground">
        Across {plural(spending.missions.count, "mission")}
        {spending.since ? ` since ${sinceDay.format(new Date(spending.since))}` : ""}.
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-sm">
        <IconCupHot aria-hidden="true" className="size-4 text-muted-foreground" />
        {coffeeComparison(spending.costUsd)}
      </p>
    </div>
  );
}

function Breakdown({ spending }: { spending: Spending }) {
  const priced = spending.generations.filter((generation) => generation.costUsd > 0);

  return (
    <section data-rise="1" aria-labelledby="analytics-breakdown" className="flex flex-col gap-4">
      <h2 id="analytics-breakdown" className="text-sm font-medium">
        Where it went
      </h2>
      {priced.length > 0 && (
        <div aria-hidden="true" data-reveal className="flex h-2 gap-0.5">
          {priced.map((generation) => (
            <span
              key={generation.kind}
              className={`min-w-1.5 grow-(--share) rounded-full ${kinds[generation.kind].swatch}`}
              style={{ "--share": generation.costUsd / spending.costUsd } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
            />
          ))}
        </div>
      )}
      <ul className="flex flex-col">
        {spending.generations.map((generation) => {
          const kind = kinds[generation.kind];
          const Icon = kind.icon;
          const each =
            generation.count > 1 && generation.costUsd > 0
              ? ` · about ${money(generation.costUsd / generation.count)} each`
              : "";

          return (
            <li
              key={generation.kind}
              className="flex items-center gap-3 border-b border-border/60 py-3 last:border-b-0"
            >
              <span
                aria-hidden="true"
                className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
              >
                <Icon className="size-4" />
                <span
                  className={`absolute -end-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background ${kind.swatch}`}
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{kind.label}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {generation.count === 0
                    ? "None yet"
                    : `${kind.describe(generation.count)}${each}`}
                </p>
              </div>
              <div className="shrink-0 text-end tabular-nums">
                <p className="text-sm font-medium">{money(generation.costUsd)}</p>
                <p className="text-xs text-muted-foreground">
                  {share(generation.costUsd, spending.costUsd)}
                </p>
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
    <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-muted/60 p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-lg/tight font-semibold tracking-tight tabular-nums">{value}</dd>
      <dd className="truncate text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

function NiceToKnow({ spending }: { spending: Spending }) {
  const known = facts(spending);
  const priciest = spending.missions.priciest;

  return (
    <section data-rise="2" aria-labelledby="analytics-facts" className="flex flex-col gap-4">
      <h2 id="analytics-facts" className="text-sm font-medium">
        Nice to know
      </h2>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
      </dl>
      {priciest && (
        <Link
          to="/missions/$missionId"
          params={{ missionId: priciest.missionId }}
          data-pressable
          className="flex items-center justify-between gap-3 rounded-xl border border-border/60 p-4 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">Priciest mission</span>
            <span className="block truncate text-sm font-medium">{priciest.name}</span>
          </span>
          <span className="shrink-0 text-sm font-medium tabular-nums">
            {money(priciest.costUsd)}
          </span>
        </Link>
      )}
    </section>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-12 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-2 w-full" />
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const { load, retry } = useSpending();
  const spending = load.spending;

  return (
    <section
      aria-labelledby="analytics-title"
      aria-busy={load.status === "loading"}
      className="mx-auto flex w-full max-w-xl flex-col gap-10 px-6 pt-12 pb-16"
    >
      <h1 id="analytics-title" className="sr-only">
        Analytics
      </h1>
      {load.status === "error" && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground">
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
              <IconPieChart1 />
            </EmptyMedia>
            <EmptyTitle>Nothing spent yet</EmptyTitle>
            <EmptyDescription>
              Start a mission and its replies, titles and rephrases show up here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" render={<Link to="/" />}>
              New mission
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <Total spending={spending} />
          <Breakdown spending={spending} />
          <NiceToKnow spending={spending} />
          <p className="text-xs text-pretty text-muted-foreground">
            Estimates reported by Claude Code at API prices, not your subscription bill. Rephrases
            made before this page existed aren’t included.
          </p>
        </>
      )}
    </section>
  );
}
