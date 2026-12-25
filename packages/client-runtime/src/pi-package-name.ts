export const packageName = (source: string) =>
  source
    .replace(/^npm:/, "")
    .replace(/^(git:|https?:\/\/|ssh:\/\/)/, "")
    .replace(/(.)@[^/@]+$/, "$1")
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean)
    .pop() ?? source;
