"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { createNotes } from "@/app/actions/papers";
import { Icon } from "@/components/icons/Icon";
import { Menu, MenuContent, MenuFooter, MenuItem, MenuTrigger } from "@/components/ui/overlays";
import { useToast } from "@/components/ui/toast";
import { autoSectionFor } from "@/lib/notes/builders";

/** "Create notes ▾" for papers without notes (design 71:1818). */
export function CreateNotesMenu({ paperId, template }: { paperId: string; template: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  const written = template.filter((t) => !autoSectionFor(t));
  const preview = written.slice(0, 4).join(", ");
  const more = template.length - Math.min(4, written.length);
  const description = `Paper template · ${template.length} sections: ${preview}${more > 0 ? `, +${more} more` : ""}`;

  // No success toast: the editor opens instead (it has its own layout and toasts).
  const create = (mode: "blank" | "template") =>
    startTransition(async () => {
      const result = await createNotes(paperId, mode);
      if (result.ok) router.push(`/papers/${paperId}/edit`);
      else toast.error("Couldn't create notes", result.error);
    });

  return (
    <Menu>
      <MenuTrigger
        disabled={pending}
        className="inline-flex items-center gap-1.5 border border-teal bg-teal px-2.5 py-[5px] text-label text-on-accent hover:border-teal-hover hover:bg-teal-hover disabled:opacity-60"
      >
        <Icon name="plus" size={14} />
        {pending ? "Creating…" : "Create notes"}
        <Icon name="chevron-down" size={12} />
      </MenuTrigger>
      <MenuContent align="end" className="w-[320px]">
        <MenuItem
          icon="file"
          title="Blank notes"
          description="Start with an empty page"
          onSelect={() => create("blank")}
        />
        <MenuItem icon="task" title="From template" description={description} onSelect={() => create("template")} />
        <MenuFooter>
          <span className="text-body-sm text-fg-3" title="The template editor arrives in M5">
            Edit templates
          </span>
        </MenuFooter>
      </MenuContent>
    </Menu>
  );
}
