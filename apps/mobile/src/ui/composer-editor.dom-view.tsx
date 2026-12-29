import { ComposerWave } from "@chef/ui/components/composer";
import { FluidProvider } from "@chef/ui/fluid/provider";
import type { ReactNode, Ref } from "react";

export function ComposerEditorDomView({
  open,
  wave,
  boxRef,
  onEmptyClick,
  onFocused,
  children,
}: {
  readonly open: boolean;
  readonly wave: "idle" | "working" | "landed";
  readonly boxRef?: Ref<HTMLDivElement>;
  readonly onEmptyClick: () => void;
  readonly onFocused: (focused: boolean) => void;
  readonly children: ReactNode;
}) {
  return (
    <FluidProvider>
      <div
        style={{ position: "absolute", inset: 0 }}
        onClick={(event) => {
          if (event.target === event.currentTarget) onEmptyClick();
        }}
      >
        <div
          ref={boxRef}
          style={{ paddingLeft: open ? 0 : 32, paddingRight: open ? 0 : 40 }}
          onFocus={() => onFocused(true)}
          onBlur={() => onFocused(false)}
        >
          {children}
        </div>
        <ComposerWave state={wave} />
      </div>
    </FluidProvider>
  );
}
