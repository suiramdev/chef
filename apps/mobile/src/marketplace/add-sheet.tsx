import { isPluginPackageSource, skillDescriptionLimit } from "@chef/domain";
import { useState } from "react";

import {
  type ConnectorKind,
  ConnectorSheetView,
  PluginSheetView,
  SkillSheetView,
  type SkillSource,
} from "./add-sheet-view";
import type { Market } from "./use-marketplace";

export type SkillText = {
  readonly name: string;
  readonly description: string;
  readonly content: string;
};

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
  const [kind, setKind] = useState<SkillSource>(editing ? "write" : "source");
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
    <SkillSheetView
      editing={editing?.name}
      kind={kind}
      text={text}
      name={skill.name}
      description={skill.description}
      descriptionLimit={skillDescriptionLimit}
      content={skill.content}
      missingNpx={missing}
      busy={market.pending === "add"}
      disabled={!valid}
      onKind={setKind}
      onText={setText}
      onName={(name) => setSkill({ ...skill, name })}
      onDescription={(description) => setSkill({ ...skill, description })}
      onContent={(content) => setSkill({ ...skill, content })}
      onSave={() => void save()}
      onClose={onClose}
    />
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
    <PluginSheetView
      source={source}
      startsAtOnce={market.chefPlugins}
      busy={market.pending === "add"}
      disabled={!isPluginPackageSource(value)}
      onSource={setSource}
      onAdd={() =>
        void market
          .run(
            "add",
            { type: "install-plugin-package", source: value },
            "plugin-catalog",
            "Plug-in added",
          )
          .then((done) => done && onClose())
      }
      onClose={onClose}
    />
  );
}

export function ConnectorSheet({
  market,
  onClose,
}: {
  readonly market: Market;
  readonly onClose: () => void;
}) {
  const [kind, setKind] = useState<ConnectorKind>("http");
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
    <ConnectorSheetView
      kind={kind}
      name={name}
      description={description}
      address={address}
      args={args}
      secretName={secretName}
      secret={secret}
      busy={market.pending === "add"}
      disabled={!valid}
      onKind={setKind}
      onName={setName}
      onDescription={setDescription}
      onAddress={setAddress}
      onArgs={setArgs}
      onSecretName={setSecretName}
      onSecret={setSecret}
      onAdd={() => void add()}
      onClose={onClose}
    />
  );
}
