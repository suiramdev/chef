import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { environments } from "../../model/environments";
import { overlayDomains } from "../../model/pairing";
import { displayAddress, networkLabel, networkOf } from "../../model/pairing-input";
import { setPreferences } from "../../model/preferences";
import { useEnvironment } from "../../model/use-environments";
import {
  RemoveServerSheet,
  ServerNameSheet,
  ServerView,
  UnknownServerView,
} from "../../screens/servers/server-view";
import { goBack } from "../../ui/screen";

export default function ServerScreen() {
  const { server } = useLocalSearchParams<{ server: string }>();
  const environment = useEnvironment(server);
  const [name, setName] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  if (!environment) return <UnknownServerView />;

  const lost = environment.state === "revoked" || environment.state === "unauthorized";

  return (
    <ServerView
      name={environment.label}
      state={environment.state}
      enabled={environment.enabled}
      problem={environment.detail}
      address={displayAddress(environment.url)}
      network={networkLabel(networkOf(environment.url, overlayDomains))}
      version={environment.hello?.daemonVersion}
      scopes={environment.hello?.scopes}
      onRecover={() => (lost ? router.push("/pair") : environments.retry(environment.key))}
      onEnabled={(enabled) => void environments.setEnabled(environment.key, enabled)}
      onName={() => setName(environment.name ?? environment.label)}
      onSettings={() => {
        setPreferences({ settingsServer: environment.key });
        router.push("/settings");
      }}
      onPair={() => router.push("/pair")}
      onRemove={() => setRemoving(true)}
      sheets={
        <>
          <ServerNameSheet
            open={name !== null}
            name={name ?? ""}
            onName={setName}
            onClose={() => setName(null)}
            onSave={() => {
              void environments.rename(environment.key, name?.trim() || null);
              setName(null);
            }}
          />
          <RemoveServerSheet
            open={removing}
            name={environment.label}
            onClose={() => setRemoving(false)}
            onRemove={() => {
              setRemoving(false);
              void environments.remove(environment.key);
              goBack("/servers");
            }}
          />
        </>
      }
    />
  );
}
