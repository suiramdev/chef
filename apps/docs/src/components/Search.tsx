"use client";

import { useStaticSearch } from "fumadocs-core/search/client";
import type { SharedProps } from "fumadocs-ui/contexts/search";

import { basePath } from "../lib/links";
import { SearchView } from "./SearchView";

export function Search(props: SharedProps) {
  const search = useStaticSearch({ from: `${basePath}/search.json` });

  return <SearchView {...search} {...props} />;
}
