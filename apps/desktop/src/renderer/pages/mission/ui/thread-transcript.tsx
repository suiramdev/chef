import type { ReactNode } from "react";

// SAFETY: chat layout. The user's messages sit right; every agent reply sits left in its own bubble, with the author's avatar and name beside it when known. A bubble that continues the same author's run of messages keeps the avatar's room but shows neither, so a burst of messages reads as one voice.
export function Message({
  from,
  label,
  author,
  context,
  actions,
  children,
}: {
  from: "user" | "assistant" | "system";
  label: string;
  author?: { readonly name: string; readonly avatar: ReactNode; readonly continued?: boolean };
  context?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const bubble = (
    <div
      data-slot="message-content"
      className={`min-w-0 rounded-2xl bg-muted px-3.5 py-2 ${from === "user" ? "max-w-11/12" : "max-w-full space-y-2"}`}
    >
      {children}
    </div>
  );

  return (
    <article
      data-slot="message"
      data-from={from}
      aria-label={`${label} message`}
      className={`group/message flex w-full flex-col gap-1.5 offscreen-entry ${from === "user" ? "items-end" : "items-start"} ${author?.continued ? "-mt-5" : ""}`}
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
