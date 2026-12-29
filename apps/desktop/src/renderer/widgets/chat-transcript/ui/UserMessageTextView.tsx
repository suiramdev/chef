import type { ReactNode } from "react";

export function UserMessageTextView({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-6 whitespace-pre-wrap break-words">{children}</p>;
}
