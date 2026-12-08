import { Dialog, Kbd } from "@/design/ui";
import { useUi } from "@/state/ui";
import { SHORTCUTS, type ShortcutDef } from "../shortcuts";

const GROUPS: ShortcutDef["group"][] = ["General", "Create", "Navigation", "Layout", "Lists", "Agents"];

export function ShortcutsDialog() {
  const open = useUi((s) => s.shortcutsOpen);
  return (
    <Dialog open={open} onOpenChange={(o) => useUi.setState({ shortcutsOpen: o })} title="Keyboard shortcuts" className="shortcuts-dialog">
      <div className="dialog-body">
        <div className="shortcuts-grid">
          {GROUPS.map((g) => (
            <section key={g} className="shortcuts-group">
              <h3>{g}</h3>
              {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                <div key={s.id} className="shortcut-row">
                  <span>{s.label}</span>
                  <span className="alts">
                    {s.keys.slice(0, 2).map((k) => <Kbd key={k} keys={k} />)}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
