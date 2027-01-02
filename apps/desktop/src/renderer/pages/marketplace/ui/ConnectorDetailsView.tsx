import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconInfo } from "@pixilui/icons/react/info";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import {
  BackLabel,
  ConnectorIcon,
  DetailPage,
  DetailSection,
  EntrySection,
  Fact,
  UpdateNotice,
} from "./MarketplaceLayout";

export function RetiredConnector() {
  return (
    <Alert role="note">
      <IconInfo aria-hidden="true" />
      <AlertTitle>No longer in the Marketplace</AlertTitle>
      <AlertDescription>
        Your connection keeps working, but Chef doesn’t update it anymore. If you remove it, you
        can’t connect it from here again.
      </AlertDescription>
    </Alert>
  );
}

export function EditedConnector() {
  return (
    <Alert role="note">
      <IconInfo aria-hidden="true" />
      <AlertTitle>You edited this connector</AlertTitle>
      <AlertDescription>
        Chef doesn’t update it. To get updates again, remove it, then connect it from here.
      </AlertDescription>
    </Alert>
  );
}

export function AddressChange({ url }: { url: string }) {
  return <p>Its address changes to {url}.</p>;
}

export function HostChange({ from, to, url }: { from: string; to: string; url: string }) {
  return (
    <p>
      It moves from {from} to {to}. Agents will send your data to {url}. Your saved sign-in is
      deleted, not sent there.
    </p>
  );
}

export function SignInChange({ signIn }: { signIn: boolean }) {
  return (
    <p>
      {signIn
        ? "It now asks you to sign in with your browser."
        : "It no longer asks you to sign in."}
    </p>
  );
}

export function ConnectorUpdateNotice({
  name,
  disabled,
  onAccept,
  children,
}: {
  name: string;
  disabled: boolean;
  onAccept(): void;
  children: ReactNode;
}) {
  return (
    <UpdateNotice
      title={`Review the ${name} update`}
      action={
        <Button type="button" size="sm" disabled={disabled} onClick={onAccept}>
          Accept update
        </Button>
      }
    >
      {children}
      <p>Nothing changes until you accept.</p>
    </UpdateNotice>
  );
}

export function ConnectorDetailsView({
  logo,
  name,
  summary,
  description,
  author,
  account,
  address,
  setup,
  signIn,
  actions,
  notice,
  connection,
}: {
  logo: string | undefined;
  name: string;
  summary: string;
  description: string;
  author: string;
  account: boolean;
  address: string;
  setup: string | undefined;
  signIn: boolean;
  actions: ReactNode;
  notice?: ReactNode;
  connection?: ReactNode;
}) {
  return (
    <DetailPage
      back={
        <Link to="/marketplace/connectors">
          <BackLabel>Connectors</BackLabel>
        </Link>
      }
      media={<ConnectorIcon logo={logo} large />}
      name={name}
      summary={summary}
      actions={actions}
      notice={notice}
      facts={
        <>
          <Fact label="Made by">{author}</Fact>
          <Fact label="Account">{account ? "Sign in with your browser" : "Not needed"}</Fact>
          <Fact label="MCP server">{address}</Fact>
        </>
      }
    >
      <DetailSection title="What it does">
        <p className="text-body">{description}</p>
      </DetailSection>
      {setup && (
        <Alert role="note">
          <IconInfo aria-hidden="true" />
          <AlertTitle>Before you connect</AlertTitle>
          <AlertDescription>{setup}</AlertDescription>
        </Alert>
      )}
      {connection && (
        <EntrySection title="Connection" layout="list">
          {connection}
        </EntrySection>
      )}
      {signIn && (
        <Alert role="note">
          <IconGuardrail aria-hidden="true" />
          <AlertTitle>Agents act with your account</AlertTitle>
          <AlertDescription>
            They can read and change what you can in {name}. Each tool call follows your approval
            settings.
          </AlertDescription>
        </Alert>
      )}
    </DetailPage>
  );
}
