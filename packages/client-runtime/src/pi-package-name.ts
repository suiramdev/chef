import { npmPageSource } from "@chef/domain";

export const packageName = (source: string) =>
  (npmPageSource(source) ?? source)
    .replace(/^npm:/, "")
    .replace(/^(git:|https?:\/\/|ssh:\/\/)/, "")
    .replace(/(.)@[^/@]+$/, "$1")
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean)
    .pop() ?? source;
