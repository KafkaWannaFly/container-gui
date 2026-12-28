import { useSize } from "ahooks";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { useKubernetesStore } from "../../../stores/kubernetesStore";
import {
  KEYBOARD_RESIZE_STEP,
  MIN_TREE_WIDTH,
  clampTreeWidth,
  defaultTreeWidth,
  maxTreeWidth,
} from "./helpers";

export function useTreeResize() {
  const storedTreeWidth = useKubernetesStore((state) => state.treeWidth);
  const setStoredTreeWidth = useKubernetesStore((state) => state.setTreeWidth);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const workspaceSize = useSize(workspaceRef);
  const workspaceWidth = workspaceSize?.width ?? 0;
  const layoutWidth = workspaceWidth > 0 ? workspaceWidth : 1400;
  const [dragTreeWidth, setDragTreeWidth] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const resizeRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    currentWidth: number;
  } | null>(null);
  const treeWidth =
    dragTreeWidth ?? clampTreeWidth(storedTreeWidth ?? defaultTreeWidth(layoutWidth), layoutWidth);

  const startResize = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: treeWidth,
      currentWidth: treeWidth,
    };
    setResizing(true);
    setDragTreeWidth(treeWidth);
  };

  const moveResize = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = resizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // Dragging left widens the tree on the right.
    const next = clampTreeWidth(drag.startWidth + drag.startX - event.clientX, layoutWidth);
    drag.currentWidth = next;
    setDragTreeWidth(next);
  };

  const endResize = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = resizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizing(false);
    setDragTreeWidth(null);
    setStoredTreeWidth(drag.currentWidth);
  };

  const handleResizeKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? KEYBOARD_RESIZE_STEP * 2 : KEYBOARD_RESIZE_STEP;
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = treeWidth + step;
        break;
      case "ArrowRight":
        next = treeWidth - step;
        break;
      case "Home":
        next = MIN_TREE_WIDTH;
        break;
      case "End":
        next = maxTreeWidth(layoutWidth);
        break;
      default:
        return;
    }
    event.preventDefault();
    setStoredTreeWidth(clampTreeWidth(next, layoutWidth));
  };

  const resetTreeWidth = () => setStoredTreeWidth(null);

  return {
    workspaceRef,
    treeWidth,
    resizing,
    startResize,
    moveResize,
    endResize,
    handleResizeKey,
    resetTreeWidth,
  };
}
