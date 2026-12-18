import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/icons/Icon";

export default function PaperNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-24 text-center">
      <Icon name="file" size={32} className="text-fg-3" />
      <h1 className="text-heading">Paper not found</h1>
      <p className="max-w-[360px] text-body-sm text-fg-3">
        It may have been deleted, or the link is for a paper in someone else’s library.
      </p>
      <ButtonLink href="/library" icon="arrow-left" className="mt-2">
        Back to library
      </ButtonLink>
    </div>
  );
}
