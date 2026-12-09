import { createContext, useContext, useEffect } from "react";

/** What the keyboard can do to the selected item. */
export interface ItemActions {
  pick?: (n: number) => void;
  reply?: () => void;
  done?: () => void;
  open?: () => void;
}

export interface BoardCtx {
  actions: Map<string, ItemActions>;
  selected: string | null;
  select: (key: string) => void;
}

export const BoardContext = createContext<BoardCtx>({ actions: new Map(), selected: null, select: () => {} });

/** Registers an item's keyboard actions for as long as it is mounted. */
export function useItemActions(key: string, actions: ItemActions) {
  const { actions: map } = useContext(BoardContext);
  map.set(key, actions);
  useEffect(() => () => void map.delete(key), [map, key]);
}

export function useSelected(key: string) {
  const { selected, select } = useContext(BoardContext);
  return { selected: selected === key, select: () => select(key) };
}
