"use client";

import clsx from "clsx";
import { Icon } from "@/components/icons/Icon";
import { Menu, MenuContent, MenuFooter, MenuHeader, MenuItem, MenuTrigger } from "@/components/ui/overlays";
import { STATUSES, statusMeta, type PaperStatus } from "@/lib/domain";
import { useStatus } from "./usePaperActions";

/** Manual status dropdown (design 69:1549). Status never changes on its own. */
export function StatusSelect({ paperId, status: initial }: { paperId: string; status: PaperStatus }) {
  const { status, change } = useStatus(paperId, initial);
  const meta = statusMeta(status);
  return (
    <Menu>
      <MenuTrigger
        aria-label={`Status: ${meta.label}. Change status`}
        className="flex shrink-0 items-center gap-1.5 border border-line-strong bg-surface py-[3px] pr-1.5 pl-2 text-label hover:bg-subtle data-[state=open]:bg-subtle"
      >
        <span className={clsx("size-2", meta.marker)} aria-hidden />
        {meta.label}
        <Icon name="chevron-down" size={12} />
      </MenuTrigger>
      <MenuContent className="w-[300px]">
        <MenuHeader>Set status</MenuHeader>
        {STATUSES.map((s) => (
          <MenuItem
            key={s.value}
            title={s.label}
            description={s.description}
            checked={s.value === status}
            marker={<span className={clsx("size-2", s.marker)} />}
            onSelect={() => change(s.value)}
          />
        ))}
        <MenuFooter>
          <p className="text-caption text-fg-3">
            Shown on your library tiles. You set it — it never changes on its own.
          </p>
        </MenuFooter>
      </MenuContent>
    </Menu>
  );
}
