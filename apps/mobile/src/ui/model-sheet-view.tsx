import type { ReactNode } from "react";
import { View } from "react-native";

import { ChipStrip } from "./controls";
import { Loading, Problem } from "./feedback";
import { SearchField } from "./field";
import { Icon } from "./icon";
import { Group, Note, Row, SectionHeader } from "./list";
import { ProviderLogo } from "./provider-logo";
import { Sheet } from "./sheet";

export function ModelSheetView({
  open,
  title,
  efforts,
  auto = false,
  searchable = false,
  query = "",
  onQuery,
  problem,
  onRetry,
  loading = false,
  empty,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly efforts?: ReactNode;
  readonly auto?: boolean;
  readonly searchable?: boolean;
  readonly query?: string;
  readonly onQuery: (query: string) => void;
  readonly problem?: string | null;
  readonly onRetry: () => void;
  readonly loading?: boolean;
  readonly empty?: string | null;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      {efforts ? (
        <>
          <ChipStrip>{efforts}</ChipStrip>
          <Note>
            {auto
              ? "Auto picks the effort from what you ask."
              : "How long the model thinks before it answers."}
          </Note>
        </>
      ) : null}
      {searchable ? (
        <SearchField value={query} onChangeText={onQuery} placeholder="Search models" />
      ) : (
        <View style={{ height: 8 }} />
      )}
      {problem ? <Problem message={problem} onRetry={onRetry} /> : null}
      {loading ? <Loading label="Loading models" /> : null}
      <Group>{children}</Group>
      {empty ? <SectionHeader title={empty} /> : null}
    </Sheet>
  );
}

export function ModelRowView({
  name,
  detail,
  provider,
  favorite = false,
  chosen = false,
  onPress,
}: {
  readonly name: string;
  readonly detail: string;
  readonly provider: string;
  readonly favorite?: boolean;
  readonly chosen?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Row
      media={<ProviderLogo provider={provider} />}
      title={name}
      detail={detail}
      detailLines={1}
      control={favorite ? <Icon icon="star" size={17} /> : undefined}
      trail={chosen ? "check" : undefined}
      onPress={onPress}
    />
  );
}
