import { listedMissions } from "@chef/client-runtime/listed-missions";
import { router } from "expo-router";

import type { EnvironmentView } from "../../model/environments";
import { overlayDomains } from "../../model/pairing";
import { networkLabel, networkOf } from "../../model/pairing-input";
import { useEnvironments } from "../../model/use-environments";
import { ServerRowView, ServersView } from "../../screens/servers/index-view";

export function ServerRow({ environment }: { readonly environment: EnvironmentView }) {
  return (
    <ServerRowView
      name={environment.label}
      linux={environment.platform === "linux"}
      network={networkLabel(networkOf(environment.url, overlayDomains))}
      missions={environment.snapshot ? listedMissions(environment.snapshot).length : null}
      state={environment.state}
      onPress={() =>
        router.push({ pathname: "/servers/[server]", params: { server: environment.key } })
      }
    />
  );
}

export default function ServersScreen() {
  const all = useEnvironments();

  return (
    <ServersView
      onAdd={() => router.push("/pair")}
      onScan={() => router.push("/pair")}
      onEnterAddress={() => router.push({ pathname: "/pair", params: { by: "address" } })}
    >
      {all.length > 0
        ? all.map((environment) => <ServerRow key={environment.key} environment={environment} />)
        : null}
    </ServersView>
  );
}
