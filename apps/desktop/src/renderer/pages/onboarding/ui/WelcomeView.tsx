import { Button } from "@chef/ui/components/button";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import type { ReactNode } from "react";

import chefLogo from "../../../../../assets/chef.svg";
import crew from "../../../../../assets/onboarding-crew.webp";
import { SetupPageView } from "./SetupPageView";

function Fact({ icon, title, children }: { icon: ReactNode; title: string; children: string }) {
  return (
    <li className="flex gap-3.5 [&>svg]:size-4.5 [&>svg]:shrink-0">
      {icon}
      <div>
        <p className="text-body weight-semibold">{title}</p>
        <p className="text-body text-pretty text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

export function WelcomeView({
  onStart,
  onSkip,
  onConnect,
}: {
  onStart(): void;
  onSkip(): void;
  onConnect(): void;
}) {
  return (
    <SetupPageView
      picture={
        <>
          <img
            src={crew}
            alt=""
            width={1296}
            height={1488}
            className="absolute bottom-0 left-0 h-auto w-full"
          />
        </>
      }
      footer={
        <>
          <div className="flex gap-2">
            <Button type="button" onClick={onStart}>
              Set up Chef
            </Button>
            <Button type="button" variant="ghost" onClick={onSkip}>
              Skip setup
            </Button>
          </div>
          <p className="flex flex-wrap items-center gap-1 text-caption text-muted-foreground">
            Already run Chef on another computer?
            <button
              type="button"
              onClick={onConnect}
              className="cursor-pointer rounded-control text-foreground underline underline-offset-3 outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              Connect to it
            </button>
          </p>
        </>
      }
    >
      <div className="flex flex-col gap-8 pt-12">
        <div className="flex flex-col gap-3">
          <img src={chefLogo} alt="" width={44} height={44} className="size-11 dark:invert" />
          <h1 className="pt-2 text-display weight-bold">Welcome to Chef</h1>
          <p className="text-subtitle text-pretty text-muted-foreground">
            Hand work on your code to a team of agents, then review what they made. Setup is five
            short steps, and you can skip what you don’t need yet.
          </p>
        </div>
        <ul className="flex flex-col gap-4">
          <Fact icon={<IconEdit aria-hidden="true" />} title="Describe the work">
            Each piece of work is a mission, with its own conversation.
          </Fact>
          <Fact icon={<IconGitBranch aria-hidden="true" />} title="Agents do it in a separate copy">
            They write code and run tests away from your own folder.
          </Fact>
          <Fact icon={<IconCheck aria-hidden="true" />} title="You decide what ships">
            Read the changes, ask for more, then commit or open a pull request.
          </Fact>
        </ul>
      </div>
    </SetupPageView>
  );
}
