import { Icon } from "@/components/icons/Icon";
import { ButtonLink } from "@/components/ui/Button";

export default function EditorPaperNotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="flex h-[52px] shrink-0 items-center bg-chrome px-4">
        <p className="text-title text-chrome-fg">Research Atlas</p>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-24 text-center">
        <Icon name="file" size={32} className="text-fg-3" />
        <h1 className="text-heading">Paper not found</h1>
        <p className="max-w-[360px] text-body-sm text-fg-3">
          There are no notes to edit here. The paper may have been deleted, or the link is for a paper in someone else’s
          library.
        </p>
        <ButtonLink href="/library" icon="arrow-left" className="mt-2">
          Back to library
        </ButtonLink>
      </div>
    </div>
  );
}
