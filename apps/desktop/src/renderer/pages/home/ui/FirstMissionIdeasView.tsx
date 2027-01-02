import { Elevated } from "@chef/ui/fluid/elevated";
import type { ReactNode } from "react";

export function FirstMissionIdeasView({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Ideas for your first mission"
      className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pb-6"
    >
      <p className="text-center text-body text-muted-foreground">
        Start your first mission with an idea, or write your own.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{children}</div>
    </section>
  );
}

export function IdeaView({
  icon,
  title,
  description,
  onChoose,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onChoose(): void;
}) {
  return (
    <Elevated offset={2} shadowLevel={2} className="rounded-container">
      <button
        type="button"
        onClick={onChoose}
        className="flex h-full w-full cursor-pointer flex-col gap-1 rounded-container p-3.5 text-left outline-none hover:bg-hover focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="flex h-6 items-center text-muted-foreground [&_svg]:size-5">{icon}</span>
        <span className="text-body weight-semibold">{title}</span>
        <span className="text-caption text-pretty text-muted-foreground">{description}</span>
      </button>
    </Elevated>
  );
}
