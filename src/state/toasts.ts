import { create } from "zustand";

export interface Toast {
  id: number;
  title: string;
  description?: string;
  tone?: "default" | "success" | "danger";
  action?: { label: string; run: () => void };
  duration?: number;
}

export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));

let seq = 0;
export function toast(t: Omit<Toast, "id">): number {
  const id = ++seq;
  // Keep at most 3 visible; newest last.
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-2), { ...t, id }] }));
  return id;
}

export function dismissToast(id: number) {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}
