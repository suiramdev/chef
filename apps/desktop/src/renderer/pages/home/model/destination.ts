import { Option, Schema } from "effect";
import { useState } from "react";

import { localServerId } from "../../../shared/api";

const Destination = Schema.Struct({
  serverId: Schema.String,
  projects: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
});

type Destination = typeof Destination.Type;

const StoredDestination = Schema.fromJsonString(Destination);
const storageKey = "chef.new-mission-destination";

function readDestination(): Destination {
  return Option.getOrElse(
    Schema.decodeUnknownOption(StoredDestination)(localStorage.getItem(storageKey)),
    () => ({ serverId: localServerId, projects: {} }),
  );
}

export function useDestination() {
  const [destination, setDestination] = useState(readDestination);

  function remember(serverId: string, projectId?: string | null) {
    const { projects } = readDestination();
    const next = {
      serverId,
      projects: projectId === undefined ? projects : { ...projects, [serverId]: projectId },
    };

    localStorage.setItem(storageKey, JSON.stringify(next));
    setDestination(next);
  }

  return { destination, remember };
}
