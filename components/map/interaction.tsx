"use client";

import { createContext, useContext } from "react";
import type { Dispatch, FocusEvent } from "react";
import type { Highlight, MapEvent, MapState } from "@/graph/state.mts";
import type { ModuleView, SelectionContext } from "@/graph/scene.mts";

export interface MapInteraction extends SelectionContext {
  state: MapState;
  send: Dispatch<MapEvent>;
  categoryMatches: ReadonlySet<string> | null;
  descriptions: ReadonlyMap<string, string>;
  ensureVisible: (event: FocusEvent<HTMLElement>, folder: ModuleView) => void;
}

export const MapInteractionContext = createContext<MapInteraction | null>(null);

export function useMapInteraction(): MapInteraction {
  const value = useContext(MapInteractionContext);
  if (!value) throw new Error("Module nodes require map interaction context");
  return value;
}

export function highlightHandlers(send: Dispatch<MapEvent>, origin: Highlight["origin"], target: Highlight["target"]) {
  const highlight = { origin, target };
  return {
    onPointerEnter: () => send({ type: "highlight.enter", channel: "pointerHighlight", highlight }),
    onPointerLeave: () => send({ type: "highlight.leave", channel: "pointerHighlight", highlight }),
    onFocus: () => send({ type: "highlight.enter", channel: "focusHighlight", highlight }),
    onBlur: () => send({ type: "highlight.leave", channel: "focusHighlight", highlight }),
  };
}
