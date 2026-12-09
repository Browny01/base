import { useRef, useState } from "react";
import { Button } from "@/design/ui";
import { updateWorkspace } from "@/data/store";
import { toast } from "@/state/toasts";
import type { Workspace } from "@/domain/types";

async function workspaceImage(file: File) {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG, WebP or GIF up to 10 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing is unavailable.");
    const side = Math.min(bitmap.width, bitmap.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 128, 128);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export function WorkspaceIconControl({ workspace }: { workspace: Workspace }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function save(file: File | null) {
    setBusy(true);
    try {
      await updateWorkspace(workspace.id, { iconImage: file ? await workspaceImage(file) : null });
    } catch (error) {
      toast({ title: "Couldn’t save workspace icon", description: error instanceof Error ? error.message : String(error), tone: "danger" });
    } finally {
      setBusy(false);
    }
  }

  return <>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
      aria-label={`Image for ${workspace.name}`} onChange={(event) => {
        const file = event.currentTarget.files?.item(0);
        event.currentTarget.value = "";
        if (file) void save(file);
      }} />
    <Button size="sm" onClick={() => input.current?.click()} disabled={busy}>Upload icon</Button>
    {workspace.iconImage && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>Remove icon</Button>}
  </>;
}
