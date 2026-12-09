import type { Workspace } from "@/domain/types";

export function WorkspaceMark({ workspace, small = false }: { workspace?: Workspace; small?: boolean }) {
  const image = workspace?.iconImage;
  return (
    <span className="ws-mark" data-small={small || undefined} style={{ backgroundColor: workspace?.color }} aria-hidden="true">
      {image && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)
        ? <img src={image} alt="" />
        : workspace?.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
