import { EyeOff } from "lucide-react";
import { Button, EmptyState } from "@/design/ui";
import { moduleById } from "@/app/modules";
import { toggleModuleHidden, navigate } from "@/state/ui";
import { PaneBody, PaneHeader } from "@/app/shell/Pane";

/** Honest placeholder for modules on the roadmap. Not presented as working functionality. */
export default function PlannedView({ id, scrollKey }: { id: string; scrollKey: string }) {
  const m = moduleById(id);
  if (!m) return null;
  return (
    <>
      <PaneHeader />
      <PaneBody scrollKey={scrollKey}>
        <EmptyState
          icon={m.icon}
          title={`${m.label} isn't built yet`}
          actions={
            <Button
              variant="ghost"
              onClick={() => {
                toggleModuleHidden(m.id);
                navigate({ kind: "home" });
              }}
            >
              <EyeOff strokeWidth={1.75} /> Hide from sidebar
            </Button>
          }
        >
          <p>{m.description}</p>
          <p className="planned-meta">
            Planned for phase {m.phase}
            {m.connects && <> · connects to {m.connects.join(", ")}</>}
          </p>
        </EmptyState>
      </PaneBody>
    </>
  );
}
