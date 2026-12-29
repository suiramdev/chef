import type { ReactNode } from "react";

export function ToolCardsView({ children }: { children: ReactNode }) {
  return <div className="mt-1 mb-2.5 grid min-w-0 gap-2">{children}</div>;
}

export function ToolCardView({
  pluginName,
  toolName,
  children,
}: {
  pluginName: string;
  toolName: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={`${pluginName}: ${toolName}`} className="min-w-0">
      {children}
    </section>
  );
}
