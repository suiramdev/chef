import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { Button } from "@chef/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@chef/ui/components/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";

import { defaultKeybinds, sameShortcut, useKeybinds } from "../../../shared/model";
import { keybindCategories } from "../config/keybinds";
import { SettingsPage, settingsCard } from "./SettingsLayout";
import { ShortcutRecorder } from "./ShortcutRecorder";

export function KeybindsSettings() {
  const { keybinds, bind, resetAll } = useKeybinds();
  const customized = keybindCategories.some((category) =>
    category.actions.some(({ id }) => !sameShortcut(keybinds[id], defaultKeybinds[id])),
  );

  return (
    <SettingsPage
      eyebrow="Preferences"
      title="Keyboard shortcuts"
      description="Click a shortcut, then press the keys you want to use instead. Saved on this computer."
      actions={
        <Button variant="outline" size="sm" disabled={!customized} onClick={resetAll}>
          Restore defaults
        </Button>
      }
    >
      <div className={settingsCard}>
        <Table aria-label="Keyboard shortcuts">
          {keybindCategories.map((category) => (
            <TableBody key={category.title}>
              <TableRow>
                <TableHead colSpan={3} scope="colgroup">
                  <span className="text-xs text-muted-foreground">{category.title}</span>
                </TableHead>
              </TableRow>
              {category.actions.map(({ id, label, description }) => {
                const changed = !sameShortcut(keybinds[id], defaultKeybinds[id]);

                return (
                  <TableRow key={id}>
                    <TableCell className="whitespace-normal">
                      <div className="font-medium">{label}</div>
                      <div className="text-xs text-muted-foreground">{description}</div>
                    </TableCell>
                    <TableCell>
                      <ShortcutRecorder
                        label={label}
                        shortcut={keybinds[id]}
                        onRecord={(shortcut) => bind(id, shortcut)}
                      />
                    </TableCell>
                    <TableCell>
                      {changed ? (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Reset ${label} shortcut`}
                                onClick={() => bind(id, defaultKeybinds[id])}
                              />
                            }
                          >
                            <IconArrowRotateCounterClockwise aria-hidden="true" />
                          </TooltipTrigger>
                          <TooltipContent>Reset to default</TooltipContent>
                        </Tooltip>
                      ) : (
                        <span aria-hidden="true" className="block size-7" />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          ))}
        </Table>
      </div>
    </SettingsPage>
  );
}
