import type { ReactNode } from "react";

// SAFETY: an embedded message sits inside a folded conversation between agents; it keeps the bubble but stays out of the thread's message navigation, whose entries must not come and go as folds open.
export function Message({
  from,
  label,
  author,
  context,
  actions,
  embedded = false,
  children,
}: {
  from: "user" | "assistant" | "system";
  label: string;
  embedded?: boolean;
  author?: { readonly name: string; readonly avatar: ReactNode; readonly continued?: boolean };
  context?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const bubble = (
    <div
      data-slot="message-content"
      className={`min-w-0 rounded-2xl px-3.5 py-2 ${from === "user" ? "max-w-11/12 bg-primary-tint text-primary-tint-foreground" : "max-w-full space-y-2 bg-muted"}`}
    >
      {children}
    </div>
  );

  return (
    <article
      data-slot={embedded ? "embedded-message" : "message"}
      data-from={from}
      aria-label={`${label} message`}
      className={`group/message flex w-full flex-col gap-1.5 ${embedded ? "" : "offscreen-entry"} ${from === "user" ? "items-end" : "items-start"} ${author?.continued ? "-mt-5" : ""}`}
    >
      {context}
      {author ? (
        <div className="flex w-full min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className={`mt-0.5 shrink-0 ${author.continued ? "invisible" : ""}`}
          >
            {author.avatar}
          </span>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
            {author.continued ? null : (
              <p data-slot="message-author" className="text-xs font-medium text-muted-foreground">
                {author.name}
              </p>
            )}
            {bubble}
            {actions}
          </div>
        </div>
      ) : (
        <>
          {bubble}
          {actions}
        </>
      )}
    </article>
  );
}
