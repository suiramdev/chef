import type { ReactNode } from "react";

export function Message({
  from,
  label,
  context,
  children,
}: {
  from: "user" | "assistant" | "system";
  label: string;
  context?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article
      data-slot="message"
      data-from={from}
      aria-label={`${label} message`}
      className={`flex w-full flex-col gap-1.5 ${from === "user" ? "items-end" : "items-start"}`}
    >
      {context}
      <div
        data-slot="message-content"
        className={`min-w-0 ${from === "user" ? "max-w-11/12 rounded-xl bg-muted px-3 py-1.5" : "w-full space-y-2"}`}
      >
        {children}
      </div>
    </article>
  );
}
