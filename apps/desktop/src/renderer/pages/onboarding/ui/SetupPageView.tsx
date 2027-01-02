import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { useEffect, useRef, type ReactNode } from "react";

export function OnboardingView({ sky, children }: { sky: ReactNode; children: ReactNode }) {
  return (
    <div className="relative h-svh bg-background text-foreground">
      <div className="absolute inset-y-2 right-2 left-126 hidden overflow-hidden rounded-container lg:block">
        {sky}
      </div>
      {children}
    </div>
  );
}

export function SetupPageView({
  steps,
  footer,
  picture,
  children,
}: {
  steps?: ReactNode;
  footer: ReactNode;
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative flex h-full justify-center">
      <div data-title-bar className="absolute inset-x-0 top-0 h-10" />
      <main
        id="main-content"
        tabIndex={-1}
        aria-busy="false"
        className="flex w-126 min-w-0 shrink-0 flex-col pt-12 outline-none"
      >
        {steps && <div className="px-10 pb-3">{steps}</div>}
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-10 pt-6 pb-6">{children}</div>
        </ScrollArea>
        <footer className="flex flex-col gap-4 px-10 pt-3 pb-6">{footer}</footer>
      </main>
      <div className="relative my-2 mr-2 hidden min-w-0 flex-1 overflow-hidden rounded-container border lg:block">
        {picture}
      </div>
    </div>
  );
}

export function SetupHeadingView({ title, description }: { title: string; description: string }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), []);

  return (
    <header className="flex flex-col gap-2">
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-display weight-bold text-balance outline-none"
      >
        {title}
      </h1>
      <p className="text-body text-pretty text-muted-foreground">{description}</p>
    </header>
  );
}

export function SetupFooterView({
  children,
  onBack,
  onSkip,
}: {
  children: ReactNode;
  onBack(): void;
  onSkip?(): void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="ghost" onClick={onBack}>
        Back
      </Button>
      <div className="ml-auto flex items-center gap-2">
        {onSkip && (
          <Button type="button" variant="ghost" onClick={onSkip}>
            Skip for now
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}

export function SetupHintView({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex gap-2 text-caption text-pretty text-muted-foreground [&>svg]:size-3.5 [&>svg]:shrink-0">
      {icon}
      <span>{children}</span>
    </p>
  );
}

export function SetupNoticeView({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <Alert variant="warning">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      {action && <AlertAction>{action}</AlertAction>}
    </Alert>
  );
}
