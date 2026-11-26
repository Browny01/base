import { forwardRef, useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import * as RTooltip from "@radix-ui/react-tooltip";
import * as RDropdown from "@radix-ui/react-dropdown-menu";
import * as RContext from "@radix-ui/react-context-menu";
import * as RDialog from "@radix-ui/react-dialog";
import { Check as CheckIcon, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatKeys, shortcutById } from "@/app/shortcuts";
import { dismissToast, useToasts } from "@/state/toasts";
import type { Priority } from "@/domain/types";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
export { cx };

// ---- Button -------------------------------------------------------------

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "ghost" | "secondary" | "primary" | "danger";
  size?: "sm" | "md";
};

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "ghost", size = "md", className, type = "button", ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={cx("btn", `btn-${variant}`, size === "sm" && "btn-sm", className)} {...rest} />;
});

type IconBtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon;
  label: string;
  size?: "sm" | "md";
  shortcut?: string;
  tooltip?: boolean;
};

export const IconButton = forwardRef<HTMLButtonElement, IconBtnProps>(function IconButton(
  { icon: Icon, label, size = "md", className, shortcut, tooltip = true, type = "button", ...rest },
  ref,
) {
  const btn = (
    <button ref={ref} type={type} aria-label={label} className={cx("icon-btn", size === "sm" && "icon-btn-sm", className)} {...rest}>
      <Icon strokeWidth={1.75} />
    </button>
  );
  if (!tooltip) return btn;
  return (
    <Tooltip content={label} shortcut={shortcut}>
      {btn}
    </Tooltip>
  );
});

// ---- Keyboard hints -------------------------------------------------------

export function Kbd({ keys }: { keys: string }) {
  return (
    <span className="kbd-group" aria-hidden>
      {formatKeys(keys).map((k, i) =>
        k === "then" ? (
          <span key={i} className="kbd-then">then</span>
        ) : (
          <kbd key={i} className="kbd">{k}</kbd>
        ),
      )}
    </span>
  );
}

export function ShortcutHint({ id }: { id: string }) {
  const s = shortcutById(id);
  return s ? <Kbd keys={s.keys[0]!} /> : null;
}

// ---- Tooltip ------------------------------------------------------------

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <RTooltip.Provider delayDuration={500} skipDelayDuration={300}>
      {children}
    </RTooltip.Provider>
  );
}

export function Tooltip({
  content,
  shortcut,
  side = "bottom",
  children,
}: {
  content: ReactNode;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  children: ReactNode;
}) {
  const s = shortcut ? shortcutById(shortcut) : undefined;
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content className="tooltip" side={side} sideOffset={6} collisionPadding={8}>
          <span>{content}</span>
          {s && <Kbd keys={s.keys[0]!} />}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

// ---- Menus (shared item model for dropdown and context menus) -----------

export type MenuEntry =
  | {
      type?: "item";
      label: string;
      icon?: LucideIcon;
      hint?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }
  | { type: "separator" }
  | { type: "label"; label: string }
  | { type: "submenu"; label: string; icon?: LucideIcon; items: MenuEntry[] };

function renderEntries(entries: MenuEntry[], P: typeof RDropdown | typeof RContext): ReactNode {
  return entries.map((e, i) => {
    if (e.type === "separator") return <P.Separator key={i} className="menu-sep" />;
    if (e.type === "label") return <P.Label key={i} className="menu-label">{e.label}</P.Label>;
    if (e.type === "submenu") {
      const Icon = e.icon;
      return (
        <P.Sub key={i}>
          <P.SubTrigger className="menu-item">
            {Icon && <Icon strokeWidth={1.75} />}
            <span className="grow truncate">{e.label}</span>
            <span className="menu-hint">›</span>
          </P.SubTrigger>
          <P.Portal>
            <P.SubContent className="menu" sideOffset={4} alignOffset={-4} collisionPadding={8}>
              {renderEntries(e.items, P)}
            </P.SubContent>
          </P.Portal>
        </P.Sub>
      );
    }
    const Icon = e.icon;
    return (
      <P.Item key={i} className="menu-item" disabled={e.disabled} data-danger={e.danger || undefined} onSelect={e.onSelect}>
        {Icon && <Icon strokeWidth={1.75} />}
        <span className="grow truncate">{e.label}</span>
        {e.checked && <CheckIcon className="menu-check" size={14} />}
        {e.hint && <span className="menu-hint">{e.hint}</span>}
      </P.Item>
    );
  });
}

export function DropdownMenu({
  trigger,
  items,
  align = "start",
  side = "bottom",
  width,
}: {
  trigger: ReactNode;
  items: MenuEntry[];
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
  width?: number;
}) {
  return (
    <RDropdown.Root modal={false}>
      <RDropdown.Trigger asChild>{trigger}</RDropdown.Trigger>
      <RDropdown.Portal>
        <RDropdown.Content className="menu" align={align} side={side} sideOffset={4} collisionPadding={8} style={width ? { width } : undefined}>
          {renderEntries(items, RDropdown)}
        </RDropdown.Content>
      </RDropdown.Portal>
    </RDropdown.Root>
  );
}

export function ContextMenu({ items, children }: { items: MenuEntry[] | (() => MenuEntry[]); children: ReactNode }) {
  return (
    <RContext.Root modal={false}>
      <RContext.Trigger asChild>{children}</RContext.Trigger>
      <RContext.Portal>
        <RContext.Content className="menu" collisionPadding={8}>
          {renderEntries(typeof items === "function" ? items() : items, RContext)}
        </RContext.Content>
      </RContext.Portal>
    </RContext.Root>
  );
}

// ---- Dialog -------------------------------------------------------------

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
  hideHeader,
  initialFocus,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  hideHeader?: boolean;
  initialFocus?: () => HTMLElement | null;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="dialog-overlay" />
        <RDialog.Content
          className={cx("dialog", className)}
          aria-describedby={description ? undefined : undefined}
          onOpenAutoFocus={(e) => {
            const el = initialFocus?.();
            if (el) {
              e.preventDefault();
              el.focus();
            }
          }}
        >
          {hideHeader ? (
            <RDialog.Title className="sr-only">{title}</RDialog.Title>
          ) : (
            <div className="dialog-header">
              <RDialog.Title className="dialog-title">{title}</RDialog.Title>
              <RDialog.Close asChild>
                <IconButton icon={X} label="Close" size="sm" tooltip={false} />
              </RDialog.Close>
            </div>
          )}
          <RDialog.Description className="sr-only">{description ?? title}</RDialog.Description>
          {children}
          {footer && <div className="dialog-footer">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

// ---- Task checkbox --------------------------------------------------------

export function TaskCheck({
  checked,
  priority = 0,
  status,
  onToggle,
  label,
}: {
  checked: boolean;
  priority?: Priority;
  status?: string;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className="check"
      data-checked={checked}
      data-priority={priority}
      data-status={status}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.5 6.2l2.3 2.3 4.7-5" />
      </svg>
    </button>
  );
}

// ---- Priority -------------------------------------------------------------

export function PriorityIcon({ level }: { level: Priority }) {
  if (level === 1) return <span className="priority-urgent" aria-label="Urgent">!</span>;
  if (level === 0) return <span className="priority" data-level={0} aria-label="No priority"><span /><span /><span /></span>;
  return (
    <span className="priority" data-level={level} aria-label={["", "", "High", "Medium", "Low"][level]}>
      <span />
      <span />
      <span />
    </span>
  );
}

// ---- Segmented / switch ----------------------------------------------------

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />;
}

// ---- Empty state ------------------------------------------------------------

export function EmptyState({
  icon: Icon,
  title,
  children,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon strokeWidth={1.75} />
      </div>
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}

// ---- Toasts ---------------------------------------------------------------

function ToastItem({ id, title, description, tone, action, duration = 5000 }: ReturnType<typeof useToasts.getState>["toasts"][number]) {
  useEffect(() => {
    const t = setTimeout(() => dismissToast(id), duration);
    return () => clearTimeout(t);
  }, [id, duration]);
  return (
    <div className="toast" role="status" data-tone={tone}>
      <span className="toast-dot" />
      <div className="grow">
        <div className="toast-title">{title}</div>
        {description && <div className="toast-desc">{description}</div>}
      </div>
      {action && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            action.run();
            dismissToast(id);
          }}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <ToastItem key={t.id} {...t} />
      ))}
    </div>
  );
}
