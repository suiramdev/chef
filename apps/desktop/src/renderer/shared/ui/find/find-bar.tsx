import { IconChevronDownMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownMedium";
import { IconChevronTopMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronTopMedium";
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@chef/ui/components/input-group";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { findText, highlightMatches, matchFrom, matchInView, revealMatch } from "./find-text";

const refreshDelay = 150;

const noMatches: { ranges: ReadonlyArray<Range>; index: number } = { ranges: [], index: 0 };

const nothing = () => {};

export function FindBar({
  label,
  request,
  getTarget,
  onScroll = nothing,
  onClose,
}: {
  label: string;
  request: number;
  getTarget(): HTMLElement | null;
  onScroll?(): void;
  onClose(current: Range | undefined): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const stopReveal = useRef(nothing);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState(noMatches);
  const { ranges, index } = matches;
  const targetOf = useRef(getTarget);

  useLayoutEffect(() => {
    targetOf.current = getTarget;
  });

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [request]);

  useLayoutEffect(() => highlightMatches(ranges, index), [ranges, index]);

  useEffect(() => () => stopReveal.current(), []);

  useEffect(() => {
    const target = targetOf.current();

    if (!target || !query) return;

    let timer: number | undefined;

    const refresh = () => {
      timer = undefined;
      setMatches((previous) => {
        const found = findText(target, query);
        const current = previous.ranges[previous.index];

        return {
          ranges: found,
          index: current ? matchFrom(found, current) : matchInView(found, target),
        };
      });
    };

    const observer = new MutationObserver(() => {
      timer ??= window.setTimeout(refresh, refreshDelay);
    });

    observer.observe(target, { childList: true, characterData: true, subtree: true });

    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [query]);

  function show(next: typeof matches) {
    const match = next.ranges[next.index];

    stopReveal.current();
    stopReveal.current = match ? revealMatch(match, onScroll) : nothing;
    setMatches(next);
  }

  function search(text: string) {
    const target = getTarget();

    setQuery(text);

    if (!target) return;

    const found = findText(target, text);
    const current = ranges[index];

    show({
      ranges: found,
      index: current ? matchFrom(found, current) : matchInView(found, target),
    });
  }

  function move(step: 1 | -1) {
    if (ranges.length > 0) show({ ranges, index: (index + step + ranges.length) % ranges.length });
  }

  return (
    <div
      role="search"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onClose(ranges[index]);
      }}
    >
      <InputGroup size="compact">
        <InputGroupAddon>
          <IconMagnifyingGlass aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          ref={input}
          value={query}
          placeholder={label}
          aria-label={label}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => search(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            move(event.shiftKey ? -1 : 1);
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText role="status">
            {!query.trim()
              ? ""
              : ranges.length > 0
                ? `${index + 1} of ${ranges.length}`
                : "No results"}
          </InputGroupText>
          <InputGroupButton
            size="icon-xs"
            aria-label="Previous match"
            disabled={ranges.length === 0}
            onClick={() => move(-1)}
          >
            <IconChevronTopMedium aria-hidden="true" />
          </InputGroupButton>
          <InputGroupButton
            size="icon-xs"
            aria-label="Next match"
            disabled={ranges.length === 0}
            onClick={() => move(1)}
          >
            <IconChevronDownMedium aria-hidden="true" />
          </InputGroupButton>
          <InputGroupButton
            size="icon-xs"
            aria-label="Close search"
            onClick={() => onClose(ranges[index])}
          >
            <IconCrossMedium aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}
