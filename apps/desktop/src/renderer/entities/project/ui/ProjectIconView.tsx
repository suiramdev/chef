import type { ReactNode } from "react";

export function ProjectIconView({
  image,
  children,
}: {
  image: string | null;
  children: ReactNode;
}) {
  if (!image) return children;

  return <img src={image} alt="" className="size-5 shrink-0 rounded-sm object-cover" />;
}
