import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Slider } from "@chef/ui/components/slider";
import { Switch } from "@chef/ui/components/switch";
import { IconDownload } from "@pixilui/icons/react/download";
import { IconKeyboard } from "@pixilui/icons/react/keyboard";
import { IconNotify } from "@pixilui/icons/react/notify";
import { IconVolumeLow } from "@pixilui/icons/react/volume-low";
import { IconWaveform } from "@pixilui/icons/react/waveform";
import { type ReactNode, type Ref, useId } from "react";

import { SettingsRow } from "./SettingsLayout";

export function UpdateSoundRowView({
  inputRef,
  accept,
  loading,
  sounds,
  soundName,
  sound,
  onImport,
  onSoundChange,
  onFile,
}: {
  inputRef?: Ref<HTMLInputElement>;
  accept: string;
  loading: boolean;
  sounds: ReadonlyArray<string>;
  soundName(sound: string): string;
  sound: string;
  onImport(): void;
  onSoundChange(sound: string): void;
  onFile(file: File | undefined): void;
}) {
  const id = useId();

  return (
    <SettingsRow
      icon={<IconNotify />}
      title={<label htmlFor={`${id}-update`}>Update sound</label>}
      description="Plays when a mission gets a reply you haven’t read, or when an agent needs you, even while Chef is in the background."
    >
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="outline" size="sm" disabled={loading} onClick={onImport}>
          <IconDownload aria-hidden="true" />
          Import…
        </Button>
        <Select
          items={sounds.map((item) => ({ value: item, label: soundName(item) }))}
          value={sound}
          onValueChange={(next) => {
            if (next !== null) onSoundChange(next);
          }}
        >
          <SelectTrigger id={`${id}-update`} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sounds.map((item) => (
              <SelectItem key={item} value={item} data-sound="off">
                {soundName(item)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </SettingsRow>
  );
}

export function SoundSettingsView({
  packs,
  packName,
  pack,
  silent,
  volume,
  typing,
  typingDisabled,
  updateSound,
  onPackChange,
  onTypingChange,
  onVolumeChange,
  onVolumeCommitted,
}: {
  packs: ReadonlyArray<string>;
  packName(pack: string): string;
  pack: string;
  silent: boolean;
  volume: number;
  typing: boolean;
  typingDisabled: boolean;
  updateSound: ReactNode;
  onPackChange(pack: string): void;
  onTypingChange(typing: boolean): void;
  onVolumeChange(volume: number): void;
  onVolumeCommitted(): void;
}) {
  const id = useId();

  return (
    <>
      <SettingsRow
        icon={<IconWaveform />}
        title={<label htmlFor={`${id}-pack`}>Sound pack</label>}
        description="Plays a short sound when you use buttons, menus, and toggles."
      >
        <Select
          items={packs.map((item) => ({ value: item, label: packName(item) }))}
          value={pack}
          onValueChange={(next) => {
            if (next !== null) onPackChange(next);
          }}
        >
          <SelectTrigger id={`${id}-pack`} className="w-48 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {packs.map((item) => (
              <SelectItem key={item} value={item} data-sound="off">
                {packName(item)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow
        icon={<IconKeyboard />}
        title="Typing sounds"
        description={
          typingDisabled
            ? "Choose a sound pack to hear typing sounds."
            : "Plays a soft sound as you type, except in passwords, the terminal, and the code editor."
        }
      >
        <Switch
          checked={typing}
          disabled={typingDisabled}
          aria-label="Typing sounds"
          onCheckedChange={onTypingChange}
        />
      </SettingsRow>
      {updateSound}
      <SettingsRow
        icon={<IconVolumeLow />}
        title={<span id={`${id}-volume`}>Volume</span>}
        description={
          silent ? "Choose a sound pack or an update sound to adjust the volume." : undefined
        }
      >
        <div className="w-48 shrink-0">
          <Slider
            aria-labelledby={`${id}-volume`}
            min={0}
            max={100}
            step={5}
            disabled={silent}
            value={[volume]}
            onValueChange={(value) => onVolumeChange([value].flat()[0] ?? 0)}
            onValueCommitted={() => onVolumeCommitted()}
          />
        </div>
      </SettingsRow>
    </>
  );
}
