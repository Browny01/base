import { useEffect, useState } from "react";
import Image from "@tiptap/extension-image";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { attachmentUrl, saveAttachment } from "@/data/store";
import { toast } from "@/state/toasts";

const PREFIX = "attachment:";
const MAX_BYTES = 15 * 1024 * 1024;

function ImageView({ node, selected }: NodeViewProps) {
  const src = String(node.attrs.src ?? "");
  const [url, setUrl] = useState<string | null>(src.startsWith(PREFIX) ? null : src);
  useEffect(() => {
    if (src.startsWith(PREFIX)) void attachmentUrl(src.slice(PREFIX.length)).then(setUrl);
  }, [src]);
  return (
    <NodeViewWrapper className="doc-image" data-selected={selected || undefined} data-drag-handle="">
      {url ? <img src={url} alt={String(node.attrs.alt ?? "")} draggable={false} /> : <div className="doc-image-missing">Image unavailable</div>}
    </NodeViewWrapper>
  );
}

/**
 * Images are stored as content-addressed attachments (never data URLs in the
 * document). Paste or drop an image file to insert it.
 */
export const AttachmentImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const insertFiles = (files: File[], pos?: number) => {
      const images = files.filter((f) => f.type.startsWith("image/"));
      if (!images.length) return false;
      for (const file of images) {
        if (file.size > MAX_BYTES) {
          toast({ title: "Image too large", description: "Images up to 15 MB are supported.", tone: "danger" });
          continue;
        }
        void saveAttachment(file).then((id) => {
          const content = { type: "image", attrs: { src: PREFIX + id, alt: file.name } };
          if (pos !== undefined) editor.chain().insertContentAt(pos, content).run();
          else editor.chain().focus().insertContent(content).run();
        });
      }
      return true;
    };
    return [
      new Plugin({
        key: new PluginKey("attachment-image"),
        props: {
          handlePaste: (_view, event) => insertFiles([...(event.clipboardData?.files ?? [])]),
          handleDrop: (view, event, _slice, moved) => {
            if (moved || !event.dataTransfer?.files.length) return false;
            const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            return insertFiles([...event.dataTransfer.files], pos);
          },
        },
      }),
    ];
  },
}).configure({ inline: false, allowBase64: false });

export async function pickImage(onPicked: (src: string, alt: string) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) return toast({ title: "Image too large", tone: "danger" });
    onPicked(PREFIX + (await saveAttachment(file)), file.name);
  };
  input.click();
}
