import { forgeRepositoryKey } from "@chef/client-runtime/forge-repository";
import type { ForgeRepositoryChoices, ForgeRepositoryTarget } from "@chef/domain";
import { useCallback, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { requestCache } from "../../../shared/lib/request-cache";

export type RepositoryChoicesLoad = {
  repository: string;
  loading: boolean;
  choices?: ForgeRepositoryChoices;
  error?: string;
};

const freshFor = 5 * 60_000;
const cache = requestCache<ForgeRepositoryChoices>();

export function useRepositoryChoices() {
  const [load, setLoad] = useState<RepositoryChoicesLoad>();
  const latest = useRef(0);

  const read = useCallback((target: ForgeRepositoryTarget) => {
    const repository = forgeRepositoryKey(target);
    const request = ++latest.current;
    const { provider, hostname } = target;

    setLoad((current) =>
      current?.repository === repository
        ? { ...current, loading: true, error: undefined }
        : { repository, loading: true },
    );

    cache
      .read(repository, freshFor, () =>
        desktop.forgeRepositoryChoices({ provider, hostname, repository: target.repository }),
      )
      .then(
        (choices) => {
          if (request === latest.current) setLoad({ repository, loading: false, choices });
        },
        (failure) => {
          if (request === latest.current)
            setLoad({ repository, loading: false, error: userMessage(failure) });
        },
      );
  }, []);

  return { load, read };
}
