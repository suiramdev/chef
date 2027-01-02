import { Button } from "@chef/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@chef/ui/components/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconUndo } from "@pixilui/icons/react/undo";
import type { ReactNode } from "react";

import { SettingsPage, SettingsCard } from "./SettingsLayout";

export function KeybindRow({
  label,
  description,
  recorder,
  onReset,
}: {
  label: string;
  description: string;
  recorder: ReactNode;
  onReset?(): void;
}) {
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <div className="weight-semibold">{label}</div>
        <div className="text-caption text-muted-foreground">{description}</div>
      </TableCell>
      <TableCell>{recorder}</TableCell>
      <TableCell>
        {onReset ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Reset ${label} shortcut`}
                  onClick={onReset}
                />
              }
            >
              <IconUndo aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Reset to default</TooltipContent>
          </Tooltip>
        ) : (
          <span aria-hidden="true" className="block size-7" />
        )}
      </TableCell>
    </TableRow>
  );
}

export function KeybindGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <TableBody>
      <TableRow>
        <TableHead colSpan={3} scope="colgroup">
          <span className="text-caption text-muted-foreground">{title}</span>
        </TableHead>
      </TableRow>
      {children}
    </TableBody>
  );
}

export function KeybindsSettingsView({
  customized,
  onResetAll,
  children,
}: {
  customized: boolean;
  onResetAll(): void;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Preferences"
      title="Keyboard shortcuts"
      description="Click a shortcut, then press the keys you want to use instead. Saved on this computer."
      actions={
        <Button variant="outline" size="sm" disabled={!customized} onClick={onResetAll}>
          Restore defaults
        </Button>
      }
    >
      <SettingsCard>
        <Table aria-label="Keyboard shortcuts">{children}</Table>
      </SettingsCard>
    </SettingsPage>
  );
}
