"use client";

import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { posKey } from "../extensions/pendingEdit";
import { PageField } from "./PageField";
import { usePendingEdit } from "./usePendingEdit";
import { focusDocument } from "./focus";

/** Inline "p. 4" chip; click (or select + Enter) to change the page or remove the chip. */
export function PageChipView({ node, editor, getPos, updateAttributes, deleteNode }: ReactNodeViewProps) {
  const openToken = usePendingEdit(editor, posKey(getPos()));

  const caretAfter = () => {
    const pos = getPos();
    focusDocument(editor, pos === undefined ? undefined : { text: pos + node.nodeSize });
  };

  return (
    <NodeViewWrapper as="span" className="mx-0.5">
      <PageField
        page={node.attrs.page}
        autoOpenToken={openToken}
        onChange={(page) => page && updateAttributes({ page })}
        onRemove={deleteNode}
        onClosed={caretAfter}
      />
    </NodeViewWrapper>
  );
}
