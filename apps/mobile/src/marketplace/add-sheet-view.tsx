import { StyleSheet, View } from "react-native";

import { Button, Segmented } from "../ui/controls";
import { Field } from "../ui/field";
import { Sheet } from "../ui/sheet";

export type SkillSource = "source" | "folder" | "write";

export type ConnectorKind = "http" | "stdio";

const plain = { autoCapitalize: "none", autoCorrect: false } as const;

export function SkillSheetView({
  editing,
  kind,
  text,
  name,
  description,
  descriptionLimit,
  content,
  missingNpx = false,
  busy,
  disabled,
  onKind,
  onText,
  onName,
  onDescription,
  onContent,
  onSave,
  onClose,
}: {
  readonly editing?: string;
  readonly kind: SkillSource;
  readonly text: string;
  readonly name: string;
  readonly description: string;
  readonly descriptionLimit: number;
  readonly content: string;
  readonly missingNpx?: boolean;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly onKind: (kind: SkillSource) => void;
  readonly onText: (text: string) => void;
  readonly onName: (name: string) => void;
  readonly onDescription: (description: string) => void;
  readonly onContent: (content: string) => void;
  readonly onSave: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open
      title={editing === undefined ? "Add a skill" : `Edit ${editing}`}
      onClose={onClose}
      footer={
        <Button
          label={editing === undefined ? "Add" : "Save"}
          busy={busy}
          disabled={disabled}
          onPress={onSave}
        />
      }
    >
      {editing === undefined ? (
        <Segmented
          value={kind}
          onChange={onKind}
          options={[
            { id: "source", label: "skills.sh or Git" },
            { id: "folder", label: "Folder" },
            { id: "write", label: "Write" },
          ]}
        />
      ) : null}
      <View style={styles.form}>
        {kind === "write" ? (
          <>
            {editing === undefined ? (
              <Field
                label="Name"
                {...plain}
                maxLength={64}
                value={name}
                onChangeText={onName}
                placeholder="write-release-notes"
                help="Small letters, numbers and hyphens."
              />
            ) : null}
            <Field
              label="Description"
              value={description}
              maxLength={descriptionLimit}
              onChangeText={onDescription}
              placeholder="When an agent should use it"
            />
            <Field
              label="Instructions"
              area
              value={content}
              onChangeText={onContent}
              placeholder="Markdown works here"
            />
          </>
        ) : (
          <Field
            label={kind === "source" ? "Source" : "Folder on the server"}
            mono
            {...plain}
            value={text}
            onChangeText={onText}
            placeholder={kind === "source" ? "owner/repo" : "~/skills/my-skill"}
            error={
              kind === "source" && missingNpx
                ? "This needs npx, which comes with Node.js, on the server."
                : null
            }
          />
        )}
      </View>
    </Sheet>
  );
}

export function PluginSheetView({
  source,
  startsAtOnce,
  busy,
  disabled,
  onSource,
  onAdd,
  onClose,
}: {
  readonly source: string;
  readonly startsAtOnce?: boolean;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly onSource: (source: string) => void;
  readonly onAdd: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open
      title="Add a plug-in"
      onClose={onClose}
      footer={<Button label="Add" busy={busy} disabled={disabled} onPress={onAdd} />}
    >
      <View style={styles.form}>
        <Field
          label="Package"
          mono
          {...plain}
          value={source}
          onChangeText={onSource}
          placeholder="npm:chef-plugin-name"
          help={
            startsAtOnce
              ? "From npm, Git or a folder on the server. Plug-ins run with full access there and start at once, so add only ones you trust."
              : "From npm, Git or a folder on the server. Plug-ins run with full access there, so add only ones you trust."
          }
        />
      </View>
    </Sheet>
  );
}

export function ConnectorSheetView({
  kind,
  name,
  description,
  address,
  args,
  secretName,
  secret,
  busy,
  disabled,
  onKind,
  onName,
  onDescription,
  onAddress,
  onArgs,
  onSecretName,
  onSecret,
  onAdd,
  onClose,
}: {
  readonly kind: ConnectorKind;
  readonly name: string;
  readonly description: string;
  readonly address: string;
  readonly args: string;
  readonly secretName: string;
  readonly secret: string;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly onKind: (kind: ConnectorKind) => void;
  readonly onName: (name: string) => void;
  readonly onDescription: (description: string) => void;
  readonly onAddress: (address: string) => void;
  readonly onArgs: (args: string) => void;
  readonly onSecretName: (name: string) => void;
  readonly onSecret: (secret: string) => void;
  readonly onAdd: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open
      title="Add a connector"
      onClose={onClose}
      footer={<Button label="Add" busy={busy} disabled={disabled} onPress={onAdd} />}
    >
      <Segmented
        value={kind}
        onChange={onKind}
        options={[
          { id: "http", label: "Address" },
          { id: "stdio", label: "Command" },
        ]}
      />
      <View style={styles.form}>
        <Field
          label="Name"
          {...plain}
          maxLength={64}
          value={name}
          onChangeText={onName}
          placeholder="my-server"
          help="Letters, numbers, - and _."
        />
        <Field
          label="Description"
          maxLength={512}
          value={description}
          onChangeText={onDescription}
          placeholder="What agents can do with it"
        />
        <Field
          label={kind === "http" ? "Address" : "Command on the server"}
          mono
          {...plain}
          value={address}
          onChangeText={onAddress}
          placeholder={kind === "http" ? "https://example.com/mcp" : "npx"}
        />
        {kind === "stdio" ? (
          <Field
            label="Arguments, one per line"
            area
            mono
            {...plain}
            value={args}
            onChangeText={onArgs}
          />
        ) : null}
        <Field
          label={kind === "http" ? "Header" : "Variable"}
          mono
          {...plain}
          value={secretName}
          onChangeText={onSecretName}
          placeholder={kind === "http" ? "Authorization" : "API_KEY"}
        />
        {secretName.trim() ? (
          <Field
            label="Value"
            mono
            {...plain}
            secureTextEntry
            value={secret}
            onChangeText={onSecret}
            help="It stays on the server and isn’t shown again."
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ form: { paddingHorizontal: 16, paddingTop: 8, gap: 14 } });
