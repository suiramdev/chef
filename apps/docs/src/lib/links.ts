export const repository = "https://github.com/suiramdev/chef";

export const landing = process.env.NEXT_PUBLIC_LANDING_URL ?? "/";

export const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const editPage = (file: string) =>
  `${repository}/blob/dev/apps/docs/content/docs/${encodeURI(file)}`;
