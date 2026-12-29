import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState, type ReactNode } from "react";

import { pluginIcon } from "../config/icons";
import { EntryIcon, EntryRow, EntrySection } from "./MarketplaceLayout";

export function ServerPluginsView({ children }: { children: ReactNode }) {
  return (
    <EntrySection title="On your servers" layout="list">
      {children}
    </EntrySection>
  );
}

export function PluginOfferView({
  name,
  source,
  version,
  servers,
  installing,
  onInstall,
}: {
  name: string;
  source: string;
  version: string | null;
  servers: string;
  installing: boolean;
  onInstall(): void;
}) {
  const [asking, setAsking] = useState(false);

  return (
    <>
      <EntryRow
        layout="list"
        media={<EntryIcon icon={pluginIcon()} />}
        name={name}
        description={[`On ${servers}. Install it here too to see its interface`, source, version]
          .filter(Boolean)
          .join(" · ")}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Install ${name} on this computer`}
          disabled={installing}
          onClick={() => setAsking(true)}
        >
          {installing && <Spinner data-icon="inline-start" aria-hidden />}
          {installing ? "Installing…" : "Install…"}
        </Button>
      </EntryRow>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Install {name} on this computer?</AlertDialogTitle>
            <AlertDialogDescription>
              Chef downloads it from <span className="break-all">{source}</span>, not from {servers}
              . It runs with your permissions and can change anything in Chef, including approvals,
              so only install it if you trust it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              onClick={() => {
                setAsking(false);
                onInstall();
              }}
            >
              Install
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
