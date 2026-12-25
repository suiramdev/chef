import { skillDescriptionLimit } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Segmented } from "../ui/controls";
import { Field } from "../ui/field";
import { Sheet } from "../ui/sheet";
import type { Market } from "./use-marketplace";

export type SkillText = {
  readonly name: string;
  readonly description: string;
  readonly content: string;
};

type Kind = "source" | "folder" | "write";

const plain = { autoCapitalize: "none", autoCorrect: false } as const;
const skillName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function SkillSheet({
  market,
  editing,
  onClose,
}: {
  readonly market: Market;
  readonly editing?: SkillText;
  readonly onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>(editing ? "write" : "source");
  const [text, setText] = useState("");
  const [skill, setSkill] = useState<SkillText>(
    editing ?? { name: "", description: "", content: "" },
  );

  const missing = market.skills?.skillsCli === "missing";
  const valid =
    kind === "write"
      ? skillName.test(skill.name) && skill.description.trim() !== "" && skill.content.trim() !== ""
      : text.trim() !== "" && !(kind === "source" && missing);

  const save = async () => {
    const command =
      kind === "write"
        ? ({
            type: editing ? "update-skill" : "create-skill",
            name: skill.name,
            description: skill.description.trim(),
            content: skill.content,
          } as const)
        : kind === "source"
          ? ({ type: "install-skill", source: text.trim() } as const)
          : ({ type: "add-skill-folder", path: text.trim() } as const);

    if (await market.run("add", command, "skill-catalog", editing ? "Saved" : "Skill added"))
      onClose();
  };

  return (
    <Sheet
      open
      title={editing ? `Edit ${editing.name}` : "Add a skill"}
      onClose={onClose}
      footer={
        <Button
          label={editing ? "Save" : "Add"}
          busy={market.pending === "add"}
          disabled={!valid}
          onPress={() => void save()}
        />
      }
    >
      {editing ? null : (
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { id: "source", label: "skills.sh or Git" },
            { id: "folder", label: "Folder" },
            { id: "write", label: "Write" },
          ]}
        />
      )}
      <View style={styles.form}>
        {kind === "write" ? (
          <>
            {editing ? null : (
              <Field
                label="Name"
                {...plain}
                maxLength={64}
                value={skill.name}
                onChangeText={(name) => setSkill({ ...skill, name })}
                placeholder="write-release-notes"
                help="Small letters, numbers and hyphens."
              />
            )}
            <Field
              label="Description"
              value={skill.description}
              maxLength={skillDescriptionLimit}
              onChangeText={(description) => setSkill({ ...skill, description })}
              placeholder="When an agent should use it"
            />
            <Field
              label="Instructions"
              area
              value={skill.content}
              onChangeText={(content) => setSkill({ ...skill, content })}
              placeholder="Markdown works here"
            />
          </>
        ) : (
          <Field
            label={kind === "source" ? "Source" : "Folder on the server"}
            mono
            {...plain}
            value={text}
            onChangeText={setText}
            placeholder={kind === "source" ? "owner/repo" : "~/skills/my-skill"}
            error={
              kind === "source" && missing
                ? "This needs npx, which comes with Node.js, on the server."
                : null
            }
          />
        )}
      </View>
    </Sheet>
  );
}

export function PluginSheet({
  market,
  onClose,
}: {
  readonly market: Market;
  readonly onClose: () => void;
}) {
  const [source, setSource] = useState("");
  const value = source.trim();

  return (
    <Sheet
      open
      title="Add a plug-in"
      onClose={onClose}
      footer={
        <Button
          label="Add"
          busy={market.pending === "add"}
          disabled={!value || /\s/.test(value)}
          onPress={() =>
            void market
              .run(
                "add",
                { type: "install-pi-package", source: value },
                "pi-extension-catalog",
                "Plug-in added",
              )
              .then((done) => done && onClose())
          }
        />
      }
    >
      <View style={styles.form}>
        <Field
          label="Pi package"
          mono
          {...plain}
          value={source}
          onChangeText={setSource}
          placeholder="npm:my-pi-package"
          help="From npm, Git or a folder on the server. Plug-ins run with full access there, so add only ones you trust."
        />
      </View>
    </Sheet>
  );
}

export function ConnectorSheet({
  market,
  onClose,
}: {
  readonly market: Market;
  readonly onClose: () => void;
}) {
  const [kind, setKind] = useState<"http" | "stdio">("http");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [args, setArgs] = useState("");
  const [secretName, setSecretName] = useState("");
  const [secret, setSecret] = useState("");
  const valid =
    /^[A-Za-z0-9_-]+$/.test(name) &&
    (kind === "http" ? /^https?:\/\/\S+$/.test(address.trim()) : address.trim() !== "");

  const secrets = secretName.trim() ? [{ name: secretName.trim(), value: secret }] : [];
  const add = async () => {
    const done = await market.run(
      "add",
      {
        type: "create-mcp-server",
        name,
        description: description.trim(),
        exposure: "codemode",
        enabled: true,
        transport:
          kind === "http"
            ? { type: "http", url: address.trim(), headers: secrets }
            : {
                type: "stdio",
                command: address.trim(),
                args: args.split("\n").filter((line) => line.trim() !== ""),
                cwd: null,
                env: secrets,
              },
      },
      "mcp-servers",
      `${name} added`,
    );

    if (done) onClose();
  };

  return (
    <Sheet
      open
      title="Add a connector"
      onClose={onClose}
      footer={
        <Button
          label="Add"
          busy={market.pending === "add"}
          disabled={!valid}
          onPress={() => void add()}
        />
      }
    >
      <Segmented
        value={kind}
        onChange={setKind}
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
          onChangeText={setName}
          placeholder="my-server"
          help="Letters, numbers, - and _."
        />
        <Field
          label="Description"
          maxLength={512}
          value={description}
          onChangeText={setDescription}
          placeholder="What agents can do with it"
        />
        <Field
          label={kind === "http" ? "Address" : "Command on the server"}
          mono
          {...plain}
          value={address}
          onChangeText={setAddress}
          placeholder={kind === "http" ? "https://example.com/mcp" : "npx"}
        />
        {kind === "stdio" ? (
          <Field
            label="Arguments, one per line"
            area
            mono
            {...plain}
            value={args}
            onChangeText={setArgs}
          />
        ) : null}
        <Field
          label={kind === "http" ? "Header" : "Variable"}
          mono
          {...plain}
          value={secretName}
          onChangeText={setSecretName}
          placeholder={kind === "http" ? "Authorization" : "API_KEY"}
        />
        {secretName.trim() ? (
          <Field
            label="Value"
            mono
            {...plain}
            secureTextEntry
            value={secret}
            onChangeText={setSecret}
            help="It stays on the server and isn’t shown again."
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ form: { paddingHorizontal: 16, paddingTop: 8, gap: 14 } });
