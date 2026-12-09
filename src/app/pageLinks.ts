import { getRecord, switchWorkspace, useData, whenHydrated } from "@/data/store";
import { toast } from "@/state/toasts";
import { navigate } from "@/state/ui";

const validId = /^[a-z0-9]{21}$/;

export function pageLink(workspace: string, page: string) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("workspace", workspace);
  url.searchParams.set("page", page);
  return url.href;
}

export async function openPageLink() {
  const { searchParams } = new URL(location.href);
  const workspace = searchParams.get("workspace");
  const page = searchParams.get("page");
  if (!workspace || !validId.test(workspace) || !page || !validId.test(page)) return;
  const state = useData.getState();
  if (state.activeWorkspaceId !== workspace && state.workspaces.some((item) => item.id === workspace)) {
    await switchWorkspace(workspace);
  }
  await whenHydrated();
  if (useData.getState().activeWorkspaceId === workspace) {
    const record = getRecord("pages", page);
    if (record && !record.deletedAt && !record.private) {
      navigate({ kind: "page", id: page });
      return;
    }
  }
  toast({ title: "Page unavailable", description: "Open its workspace on this device to use the link." });
}
