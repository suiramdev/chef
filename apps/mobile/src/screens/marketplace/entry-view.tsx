import { Image } from "expo-image";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "../../ui/controls";
import { Banner, Empty, Loading, Problem } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Icon } from "../../ui/icon";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { Markdown } from "../../ui/markdown";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";

const missing = {
  agent: { icon: "chef-hat", title: "Agent not found" },
  skill: { icon: "skill", title: "Skill not found" },
  connector: { icon: "tool", title: "Connector not found" },
  plugin: { icon: "artifact", title: "Plug-in not found" },
} as const;

export function MissingEntryView({ kind }: { readonly kind: keyof typeof missing }) {
  return <Empty icon={missing[kind].icon} title={missing[kind].title} />;
}

export function EntryStatusView({
  error,
  onRetry,
}: {
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  return error ? <Problem message={error} onRetry={onRetry} /> : <Loading label="Loading" />;
}

export function EntryIconView({ icon }: { readonly icon: "artifact" | "skill" | "tool" }) {
  return <Icon icon={icon} size={44} />;
}

export function EntryLogoView({ source }: { readonly source: string }) {
  return <Image source={source} style={styles.logo} contentFit="contain" />;
}

export function EntryHeadView({
  media,
  title,
  detail,
  children,
}: {
  readonly media: ReactNode;
  readonly title: string;
  readonly detail?: string;
  readonly children?: ReactNode;
}) {
  return (
    <View style={styles.head}>
      {media}
      <Txt variant="heading" style={styles.center}>
        {title}
      </Txt>
      {detail ? (
        <Txt variant="small" tone="mutedForeground" style={styles.center}>
          {detail}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

export function RemoveEntryView({
  title,
  detail,
  label = "Remove",
  open,
  busy,
  onClose,
  onRemove,
}: {
  readonly title: string;
  readonly detail: string;
  readonly label?: string;
  readonly open: boolean;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onRemove: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      footer={<Button label={label} tone="destructive" busy={busy} onPress={onRemove} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        {detail}
      </Txt>
    </Sheet>
  );
}

export function AboutView({ text }: { readonly text: string }) {
  return text.trim() ? (
    <View style={styles.about}>
      <Markdown text={text} />
    </View>
  ) : null;
}

export function EntryNoticeView({
  tone,
  icon,
  title,
  detail,
  action,
  secondary = false,
  busy,
  onAction,
  children,
}: {
  readonly tone?: "bad" | "warn";
  readonly icon: "warning" | "lock" | "upgrade";
  readonly title: string;
  readonly detail?: string;
  readonly action?: string;
  readonly secondary?: boolean;
  readonly busy?: boolean;
  readonly onAction?: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <View style={styles.banner}>
      <Banner
        tone={tone}
        icon={icon}
        title={title}
        detail={detail}
        action={
          action && onAction ? (
            <Button
              label={action}
              size="sm"
              tone={secondary ? "secondary" : "primary"}
              busy={busy}
              onPress={onAction}
            />
          ) : undefined
        }
      />
      {children}
    </View>
  );
}

export function UpdateSheetView({
  open,
  version,
  edited,
  agent,
  onKeep,
  onReplace,
  onClose,
}: {
  readonly open: boolean;
  readonly version: string;
  readonly edited: string;
  readonly agent: boolean;
  readonly onKeep: () => void;
  readonly onReplace: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={`Update to ${version}?`} onClose={onClose}>
      <Txt tone="mutedForeground" style={styles.words}>
        {`You changed ${edited}.`}
      </Txt>
      <Group>
        <Row
          title={agent ? "Keep my changes" : "Keep a copy of mine"}
          detail={
            agent ? "Updates everything else." : "Saves your version as a skill ending in -edited."
          }
          onPress={onKeep}
        />
        <Row
          title="Use the new version"
          detail="Your changes are lost."
          tone="destructive"
          onPress={onReplace}
        />
      </Group>
    </Sheet>
  );
}

export function InstallAgentView({
  open,
  agent,
  name,
  taken,
  alsoAdds,
  busy,
  onName,
  onInstall,
  onClose,
}: {
  readonly open: boolean;
  readonly agent: string;
  readonly name: string;
  readonly taken: boolean;
  readonly alsoAdds?: string;
  readonly busy?: boolean;
  readonly onName: (name: string) => void;
  readonly onInstall: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Install ${agent}`}
      onClose={onClose}
      footer={
        <Button label="Install" busy={busy} disabled={!name.trim() || taken} onPress={onInstall} />
      }
    >
      <View style={styles.form}>
        <Field
          label="Name"
          maxLength={64}
          value={name}
          onChangeText={onName}
          error={taken ? "You already have an agent with this name." : null}
          help={`Mention it as @${name.trim()}.`}
        />
        {alsoAdds === undefined ? null : (
          <Txt variant="small" tone="mutedForeground">
            {`Also adds ${alsoAdds}, which it needs.`}
          </Txt>
        )}
      </View>
    </Sheet>
  );
}

export function AgentEntryView({
  head,
  notice,
  about,
  version,
  author,
  skills,
  instructions,
  sheets,
  onEdit,
  onRemove,
}: {
  readonly head: ReactNode;
  readonly notice?: ReactNode;
  readonly about: string;
  readonly version: string;
  readonly author: string;
  readonly skills: string;
  readonly instructions: string;
  readonly sheets?: ReactNode;
  readonly onEdit?: () => void;
  readonly onRemove?: () => void;
}) {
  return (
    <>
      {head}
      {notice}
      <AboutView text={about} />
      <Group>
        <Row title="Version" value={version} />
        <Row title="Made by" value={author} />
        <Row title="Skills it needs" value={skills || "None"} />
      </Group>
      <SectionHeader title="Instructions" />
      <AboutView text={instructions} />
      {onEdit && onRemove ? (
        <Group>
          <Row title="Edit" icon="edit" trail="forward" onPress={onEdit} />
          <Row title="Remove" icon="delete" tone="destructive" onPress={onRemove} />
        </Group>
      ) : null}
      {sheets}
    </>
  );
}

export function SkillFileView({
  path,
  text,
  error,
  onRetry,
  onClose,
}: {
  readonly path: string;
  readonly text?: string;
  readonly error?: string | null;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open title={path} onClose={onClose}>
      {error ? (
        <Problem message={error} onRetry={onRetry} />
      ) : text === undefined ? (
        <Loading label="Reading the file" />
      ) : (
        <AboutView text={text} />
      )}
    </Sheet>
  );
}

export function SkillEntryView({
  head,
  notice,
  about,
  version,
  author,
  license,
  usedBy,
  source,
  contents,
  count,
  toggle,
  sheets,
  onSource,
  onRemove,
  children,
}: {
  readonly head: ReactNode;
  readonly notice?: ReactNode;
  readonly about: string;
  readonly version: string;
  readonly author: string;
  readonly license: string;
  readonly usedBy?: string;
  readonly source?: string;
  readonly contents: "Skills" | "Files";
  readonly count: number;
  readonly toggle?: ReactNode;
  readonly sheets?: ReactNode;
  readonly onSource: () => void;
  readonly onRemove?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      {head}
      {notice}
      <AboutView text={about} />
      <Group>
        <Row title="Version" value={version} />
        <Row title="Made by" value={author} />
        <Row title="License" value={license} />
        {usedBy === undefined ? null : <Row title="Used by" value={usedBy} />}
        {source === undefined ? null : (
          <Row title="Source" detail={source} trail="open" onPress={onSource} />
        )}
      </Group>
      <SectionHeader title={contents} count={count} />
      <Group>{children}</Group>
      {onRemove ? (
        <>
          <View style={styles.gap} />
          <Group>
            {toggle}
            <Row title="Remove" icon="delete" tone="destructive" onPress={onRemove} />
          </Group>
        </>
      ) : null}
      {sheets}
    </>
  );
}

export function OwnSkillView({
  head,
  toggle,
  folder,
  project,
  instructions,
  origin,
  updating = false,
  sheets,
  onEdit,
  onUpdate,
  onRemove,
}: {
  readonly head: ReactNode;
  readonly toggle: ReactNode;
  readonly folder: string;
  readonly project?: string;
  readonly instructions?: string;
  readonly origin?: "mine" | "shared";
  readonly updating?: boolean;
  readonly sheets?: ReactNode;
  readonly onEdit?: () => void;
  readonly onUpdate: () => void;
  readonly onRemove: () => void;
}) {
  return (
    <>
      {head}
      <Group>
        {toggle}
        <Row title="Folder" detail={folder} />
        {project === undefined ? null : <Row title="Project" value={project} />}
      </Group>
      {instructions === undefined ? null : (
        <>
          <SectionHeader title="Instructions" />
          <AboutView text={instructions} />
        </>
      )}
      {origin ? (
        <>
          <View style={styles.gap} />
          <Group>
            {origin === "mine" ? (
              <Row
                title="Edit"
                icon="edit"
                trail="forward"
                tone={onEdit ? "default" : "dim"}
                onPress={onEdit}
              />
            ) : (
              <Row
                title={updating ? "Updating…" : "Update from skills.sh"}
                icon="regenerate"
                onPress={onUpdate}
              />
            )}
            <Row
              title={origin === "shared" ? "Remove" : "Delete"}
              icon="delete"
              tone="destructive"
              onPress={onRemove}
            />
          </Group>
        </>
      ) : null}
      {sheets}
    </>
  );
}

export function ConnectorServerView({
  notices,
  toggle,
  status,
  address,
  toolCount,
  tools,
  sheet,
  onSignOut,
  onRemove,
}: {
  readonly notices?: ReactNode;
  readonly toggle: ReactNode;
  readonly status?: string;
  readonly address: string;
  readonly toolCount?: number;
  readonly tools?: ReactNode;
  readonly sheet?: ReactNode;
  readonly onSignOut?: () => void;
  readonly onRemove?: () => void;
}) {
  return (
    <>
      {notices}
      <Group>
        {toggle}
        <Row title="Status" value={status} />
        <Row title="Address" detail={address} />
        {onSignOut ? <Row title="Sign out" icon="lock" onPress={onSignOut} /> : null}
        {onRemove ? (
          <Row title="Remove" icon="delete" tone="destructive" onPress={onRemove} />
        ) : null}
      </Group>
      {tools ? (
        <>
          <SectionHeader title="Tools" count={toolCount} />
          <Group>{tools}</Group>
        </>
      ) : null}
      {sheet}
    </>
  );
}

export function ConnectorEntryView({
  head,
  setup,
  about,
  author,
  address,
  children,
}: {
  readonly head: ReactNode;
  readonly setup?: string | null;
  readonly about: string;
  readonly author: string;
  readonly address?: string;
  readonly children?: ReactNode;
}) {
  return (
    <>
      {head}
      {setup ? <Note>{setup}</Note> : null}
      <AboutView text={about} />
      {children}
      <View style={styles.gap} />
      <Group>
        <Row title="Made by" value={author} />
        {address === undefined ? null : <Row title="Address" detail={address} />}
      </Group>
    </>
  );
}

export function PluginEntryView({
  head,
  notices,
  about,
  toggles,
  source,
  version,
  parts,
  access,
  sheets,
  onRemove,
}: {
  readonly head: ReactNode;
  readonly notices?: ReactNode;
  readonly about?: string;
  readonly toggles?: ReactNode;
  readonly source?: string;
  readonly version?: string | null;
  readonly parts?: ReactNode;
  readonly access: string;
  readonly sheets?: ReactNode;
  readonly onRemove?: () => void;
}) {
  return (
    <>
      {head}
      {notices}
      {about ? <AboutView text={about} /> : null}
      <Group>
        {toggles}
        {source === undefined ? (
          <Row title="Comes with Chef" detail="You can turn it off, but not remove it." />
        ) : (
          <Row title="Package" detail={source} />
        )}
        {version ? <Row title="Version" value={version} /> : null}
        {onRemove ? (
          <Row title="Remove" icon="delete" tone="destructive" onPress={onRemove} />
        ) : null}
      </Group>
      {parts ? (
        <>
          <SectionHeader title="What it has" />
          <Group>{parts}</Group>
        </>
      ) : null}
      <Note>{access}</Note>
      {sheets}
    </>
  );
}

export function InstallPluginView({
  open,
  title,
  detail,
  busy,
  onInstall,
  onClose,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly detail: string;
  readonly busy?: boolean;
  readonly onInstall: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Install ${title}?`}
      onClose={onClose}
      footer={<Button label="Install" busy={busy} onPress={onInstall} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        {detail}
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: "center", gap: 8, paddingHorizontal: 24, paddingBottom: 16 },
  center: { textAlign: "center" },
  about: { paddingHorizontal: 20, paddingBottom: 16 },
  banner: { paddingHorizontal: 16, paddingBottom: 12 },
  form: { paddingHorizontal: 16, gap: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 12 },
  gap: { height: 14 },
  logo: { width: 56, height: 56 },
});
