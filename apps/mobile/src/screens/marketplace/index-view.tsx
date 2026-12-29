import { Image } from "expo-image";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, ChipStrip, TabStrip } from "../../ui/controls";
import { Banner, Empty, Loading, Pill, Problem, type Tone } from "../../ui/feedback";
import { SearchField } from "../../ui/field";
import { PlainRows, Row, SectionHeader } from "../../ui/list";

export type MarketSection = "agents" | "skills" | "connectors" | "plugins";

const nouns: Record<MarketSection, string> = {
  agents: "agents",
  skills: "skills",
  connectors: "connectors",
  plugins: "plug-ins",
};

const addLabels: Record<MarketSection, string> = {
  agents: "Create an agent",
  skills: "Add your own skill",
  connectors: "Add your own connector",
  plugins: "Add your own plug-in",
};

export function MarketStatusView({
  error,
  onRetry,
}: {
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  return error ? (
    <Problem message={error} onRetry={onRetry} />
  ) : (
    <Loading label="Loading the Marketplace" />
  );
}

export function ConnectorLogoView({ source }: { readonly source: string }) {
  return <Image source={source} style={styles.logo} contentFit="contain" />;
}

export function OldCatalogView({
  retrying,
  onRetry,
}: {
  readonly retrying?: boolean;
  readonly onRetry: () => void;
}) {
  return (
    <View style={styles.banner}>
      <Banner
        icon="wifi-off"
        title="Showing what came with Chef"
        detail="The server couldn’t load the latest catalog."
        action={
          <Button label="Retry" size="sm" tone="secondary" busy={retrying} onPress={onRetry} />
        }
      />
    </View>
  );
}

export function MarketItemView({
  media,
  title,
  detail,
  state,
  tone,
  onOpen,
}: {
  readonly media: ReactNode;
  readonly title: string;
  readonly detail: string;
  readonly state?: string;
  readonly tone?: Tone;
  readonly onOpen: () => void;
}) {
  return (
    <Row
      media={<View style={styles.media}>{media}</View>}
      title={title}
      detail={detail}
      detailLines={2}
      control={state === undefined ? undefined : <Pill label={state} tone={tone} />}
      onPress={onOpen}
    />
  );
}

export function MarketGroupView({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <View>
      {title ? <SectionHeader title={title} /> : null}
      <PlainRows>{children}</PlainRows>
    </View>
  );
}

export function MarketView({
  section,
  query,
  filters,
  notices,
  empty = false,
  sheet,
  onSection,
  onQuery,
  onAdd,
  children,
}: {
  readonly section: MarketSection;
  readonly query: string;
  readonly filters: ReactNode;
  readonly notices?: ReactNode;
  readonly empty?: boolean;
  readonly sheet?: ReactNode;
  readonly onSection: (section: MarketSection) => void;
  readonly onQuery: (query: string) => void;
  readonly onAdd?: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <>
      <TabStrip<MarketSection>
        active={section}
        onChange={onSection}
        tabs={[
          { id: "agents", label: "Agents" },
          { id: "skills", label: "Skills" },
          { id: "connectors", label: "Connectors" },
          { id: "plugins", label: "Plug-ins" },
        ]}
      />
      <SearchField value={query} onChangeText={onQuery} placeholder={`Search ${nouns[section]}`} />
      <ChipStrip>{filters}</ChipStrip>
      {notices}
      {empty ? <Empty icon="store" title={`No ${nouns[section]} match`} /> : children}
      {onAdd ? (
        <View style={styles.add}>
          <Button label={addLabels[section]} icon="add" tone="secondary" onPress={onAdd} />
        </View>
      ) : null}
      {sheet}
    </>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16, paddingBottom: 6 },
  media: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  logo: { width: 30, height: 30 },
  add: { padding: 16 },
});
