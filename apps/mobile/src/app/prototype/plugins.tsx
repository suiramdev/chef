import { router } from "expo-router";

import { useRemote } from "../../model/remote";
import { useSettingsServer } from "../../model/use-environments";
import { ServerPageScreen } from "../../settings/server-page";
import { Empty, Loading, Problem } from "../../ui/feedback";
import { Group, Note, Row } from "../../ui/list";

export default function PluginPagesPrototype() {
  const environment = useSettingsServer();
  const plugins = useRemote(environment?.key, { type: "plugins" }, "plugins");
  const shown = plugins.value?.plugins.filter(({ enabled, digest }) => enabled && digest) ?? [];

  return (
    <ServerPageScreen
      title="Plug-in pages"
      onRefresh={() => void plugins.refresh()}
      refreshing={plugins.loading && plugins.value !== undefined}
    >
      {({ environment: server }) => (
        <>
          <Note>Prototype. Each page is a desktop page in a web view, from this server.</Note>
          {plugins.error && !plugins.value ? (
            <Problem message={plugins.error} onRetry={() => void plugins.refresh()} />
          ) : !plugins.value ? (
            <Loading label="Loading plug-ins" />
          ) : shown.length === 0 ? (
            <Empty icon="puzzle" title="No plug-in has an interface part" />
          ) : (
            <Group>
              {shown.map((plugin) => (
                <Row
                  key={plugin.id}
                  icon="puzzle"
                  title={plugin.name}
                  detail={plugin.version ?? "Comes with Chef"}
                  trail="forward"
                  onPress={() =>
                    router.push({
                      pathname: "/prototype/plugin",
                      params: { server: server.key, plugin: plugin.id },
                    })
                  }
                />
              ))}
            </Group>
          )}
        </>
      )}
    </ServerPageScreen>
  );
}
