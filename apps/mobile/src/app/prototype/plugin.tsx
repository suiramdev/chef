import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useRemote } from "../../model/remote";
import { useEnvironment } from "../../model/use-environments";
import {
  forgetPluginCode,
  type PluginSight,
  PluginView,
  type Shown,
} from "../../prototype/plugin-view";
import { Chip, ChipStrip, IconButton } from "../../ui/controls";
import { Empty, Loading } from "../../ui/feedback";
import { NavBar, Screen } from "../../ui/screen";

export default function PluginPagePrototype() {
  const {
    server,
    plugin: id,
    page,
    path = "",
  } = useLocalSearchParams<{
    server: string;
    plugin: string;
    page?: string;
    path?: string;
  }>();

  const environment = useEnvironment(server);
  const insets = useSafeAreaInsets();
  const plugins = useRemote(server, { type: "plugins" }, "plugins");
  const found = plugins.value?.plugins.find((entry) => entry.id === id);
  const [shown, setShown] = useState<Shown | null>(null);
  const [loads, setLoads] = useState(0);
  const sight = useMemo<PluginSight>(
    () => ({ kind: "page", id: page ?? null, path }),
    [page, path],
  );

  return (
    <Screen
      scroll={false}
      header={
        <>
          <NavBar
            title={shown?.title ?? found?.name ?? "Plug-in"}
            subtitle={`Prototype · ${environment?.label ?? "server"}${shown ? ` · ${shown.totalMs} ms (${shown.readyMs} + ${shown.pluginMs})` : ""}`}
            actions={
              <IconButton
                icon="rewind"
                label="Load again"
                onPress={() => {
                  forgetPluginCode();
                  setShown(null);
                  setLoads((count) => count + 1);
                }}
              />
            }
          />
          {shown && shown.pages.length > 1 ? (
            <ChipStrip>
              {shown.pages.map((entry, index) => (
                <Chip
                  key={entry.id}
                  label={entry.title}
                  active={page ? entry.id === page : index === 0}
                  onPress={() => router.setParams({ page: entry.id, path: "" })}
                />
              ))}
            </ChipStrip>
          ) : null}
        </>
      }
    >
      {!found ? (
        plugins.value ? (
          <Empty icon="puzzle" title="This plug-in isn’t on the server anymore" />
        ) : (
          <Loading label="Loading the plug-in" />
        )
      ) : (
        <PluginView
          key={`${page ?? ""}/${path}/${loads}`}
          environmentKey={server}
          plugin={found}
          sight={sight}
          bottom={insets.bottom}
          style={styles.fill}
          onShown={setShown}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
