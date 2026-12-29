import { Button } from "@chef/ui/components/button";
import { IconCompass } from "@pixilui/icons/react/compass";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <section className="m-auto flex max-w-sm flex-col items-center px-6 py-16 text-center">
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center rounded-lg border bg-card text-muted-foreground [&_svg]:size-5"
      >
        {icon}
      </span>
      <h1 className="mt-4 text-base font-semibold">{title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
      <div className="mt-5">{action}</div>
    </section>
  );
}

export function NotFoundPageView() {
  return (
    <EmptyState
      icon={<IconCompass />}
      title="Page not found"
      description="This destination isn’t available."
      action={
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          Go home
        </Button>
      }
    />
  );
}

export function HomePageView({
  hero,
  composer,
  activity,
}: {
  hero: ReactNode;
  composer: ReactNode;
  activity?: ReactNode;
}) {
  return (
    <div className="relative flex flex-1 flex-col">
      {hero}
      {composer}
      {activity}
    </div>
  );
}
