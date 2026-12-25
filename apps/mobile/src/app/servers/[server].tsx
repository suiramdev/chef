import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { environments } from "../../model/environments";
import { overlayDomains } from "../../model/pairing";
import { displayAddress, networkLabel, networkOf } from "../../model/pairing-input";
import { setPreferences } from "../../model/preferences";
import { useEnvironment } from "../../model/use-environments";
import { Button, Switch } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { AccessRows } from "../../ui/pairing/steps";
import { goBack, NavBar, Screen } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";
import { ServerState } from "./index";

export default function ServerScreen() {
  const { server } = useLocalSearchParams<{ server: string }>();
  const environment = useEnvironment(server);
  const [name, setName] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  if (!environment)
    return (
      <Screen header={<NavBar title="Server" />}>
        <Empty icon="server-off" title="This server isn’t paired with this phone" />
      </Screen>
    );

  const lost = environment.state === "revoked" || environment.state === "unauthorized";

  return (
    <Screen
      header={
        <NavBar title={environment.label} detail={<ServerState environment={environment} />} />
      }
    >
      {environment.enabled &&
      environment.state !== "connected" &&
      environment.state !== "connecting" ? (
        <View style={styles.banner}>
          <Banner
            icon={lost ? "lock" : environment.state === "incompatible" ? "upgrade" : "server-off"}
            tone={lost ? "bad" : environment.state === "incompatible" ? "warn" : "neutral"}
            title={
              lost
                ? "This phone lost its access"
                : environment.state === "incompatible"
                  ? `Update Chef on ${environment.label}`
                  : "It isn’t answering"
            }
            detail={
              environment.state === "incompatible"
                ? `${environment.detail ?? ""} On a server, run the install script again.`.trim()
                : environment.detail
            }
            action={
              <Button
                label={lost ? "Pair again" : "Try again"}
                size="sm"
                tone="secondary"
                onPress={() => (lost ? router.push("/pair") : environments.retry(environment.key))}
              />
            }
          />
        </View>
      ) : null}
      <View style={styles.gap} />
      <Group>
        <Row
          title="Use this server"
          detail="Off keeps it paired but disconnected"
          control={
            <Switch
              label="Use this server"
              value={environment.enabled}
              onChange={(enabled) => void environments.setEnabled(environment.key, enabled)}
            />
          }
        />
        <Row
          title="Name"
          detail="Shown on this phone only"
          value={environment.label}
          trail="forward"
          onPress={() => setName(environment.name ?? environment.label)}
        />
        <Row title="Address" value={displayAddress(environment.url)} />
        <Row title="Network" value={networkLabel(networkOf(environment.url, overlayDomains))} />
        {environment.hello ? <Row title="Chef" value={environment.hello.daemonVersion} /> : null}
      </Group>
      {environment.hello ? (
        <>
          <SectionHeader title="Access" />
          <AccessRows scopes={environment.hello.scopes} />
          <Note>To change it, make a new code on the server and scan it here.</Note>
        </>
      ) : null}
      <View style={styles.gap} />
      <Group>
        <Row
          icon="settings"
          title={`Settings on ${environment.label}`}
          trail="forward"
          onPress={() => {
            setPreferences({ settingsServer: environment.key });
            router.push("/settings");
          }}
        />
        <Row
          icon="qr-code"
          title="Pair again"
          trail="forward"
          onPress={() => router.push("/pair")}
        />
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row title="Remove server" tone="destructive" onPress={() => setRemoving(true)} />
      </Group>
      <Sheet
        open={name !== null}
        title="Name of this server"
        onClose={() => setName(null)}
        footer={
          <Button
            label="Save"
            onPress={() => {
              void environments.rename(environment.key, name?.trim() || null);
              setName(null);
            }}
          />
        }
      >
        <View style={styles.form}>
          <Field
            label="Name"
            autoFocus
            value={name ?? ""}
            onChangeText={setName}
            maxLength={64}
            help="Leave it empty to use the server’s own name."
          />
        </View>
      </Sheet>
      <Sheet
        open={removing}
        title={`Remove ${environment.label}?`}
        onClose={() => setRemoving(false)}
        footer={
          <Button
            label="Remove server"
            tone="destructive"
            onPress={() => {
              setRemoving(false);
              void environments.remove(environment.key);
              goBack("/servers");
            }}
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          Its missions leave this phone and keep running there. The phone stays listed on the server
          until you revoke it under Settings, Devices.
        </Txt>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { height: 14 },
  banner: { paddingHorizontal: 16, paddingTop: 6 },
  form: { paddingHorizontal: 16 },
  words: { paddingHorizontal: 20, paddingBottom: 12 },
});
