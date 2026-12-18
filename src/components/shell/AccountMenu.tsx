"use client";

import { signOut } from "@/app/actions/auth";
import { Icon } from "@/components/icons/Icon";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/overlays";

/**
 * "My account" menu (brief §6.9). M1 ships profile + sign out; notes font, text size,
 * appearance, template editor, shared links and import/export arrive in M5.
 */
export function AccountMenu({ name, email }: { name: string; email: string }) {
  return (
    <Menu>
      <MenuTrigger className="flex items-center gap-1.5 px-1.5 py-1 text-label text-chrome-fg hover:bg-chrome-2 data-[state=open]:bg-chrome-2">
        <Icon name="user" size={16} />
        My account
        <Icon name="chevron-down" size={12} />
      </MenuTrigger>
      <MenuContent align="end" className="w-[280px]">
        <div className="border-b border-line px-3 py-2.5">
          <p className="text-title">{name}</p>
          <p className="truncate text-caption text-fg-3">{email}</p>
        </div>
        <MenuItem
          icon="settings"
          title="Notes font, text size, appearance"
          description="Coming in a later milestone"
          disabled
        />
        <MenuItem icon="task" title="Entry template" description="Coming in a later milestone" disabled />
        <MenuItem icon="link" title="Shared links" description="Coming in a later milestone" disabled />
        <MenuItem icon="import" title="Import & export" description="Coming in a later milestone" disabled />
        <MenuSeparator />
        <MenuItem icon="arrow-left" title="Sign out" onSelect={() => void signOut()} />
      </MenuContent>
    </Menu>
  );
}

export function AccountMenuSkeleton() {
  return (
    <span className="flex items-center gap-1.5 px-1.5 py-1 text-label text-chrome-muted">
      <Icon name="user" size={16} />
      My account
    </span>
  );
}
