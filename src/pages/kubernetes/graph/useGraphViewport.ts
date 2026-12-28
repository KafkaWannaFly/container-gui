import { useSize } from "ahooks";
import {
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useKubernetesStore } from "../../../stores/kubernetesStore";
import { PAN_THRESHOLD, ZOOM_PERSIST_DELAY_MS } from "./constants";
import { clampZoom } from "./layout";

function useGraphZoom(
  scrollRef: RefObject<HTMLDivElement | null>,
  stageRef: RefObject<HTMLDivElement | null>,
  hasGraph: boolean,
) {
  const storedZoom = useKubernetesStore((state) => state.graphZoom);
  const setStoredZoom = useKubernetesStore((state) => state.setGraphZoom);
  const [zoom, setZoom] = useState(storedZoom);
  const zoomRef = useRef(storedZoom);
  const zoomCommitRef = useRef<number | null>(null);
  // Pointer anchor kept across the zoom re-render so the point under the
  // cursor stays put. Content coordinates are unscaled graph units.
  const anchorRef = useRef<{ clientX: number; clientY: number; x: number; y: number } | null>(null);

  const applyZoom = useCallback(
    (next: number) => {
      if (next === zoomRef.current) return;
      zoomRef.current = next;
      setZoom(next);
      if (zoomCommitRef.current != null) window.clearTimeout(zoomCommitRef.current);
      zoomCommitRef.current = window.setTimeout(() => {
        zoomCommitRef.current = null;
        setStoredZoom(next);
      }, ZOOM_PERSIST_DELAY_MS);
    },
    [setStoredZoom],
  );

  useEffect(
    () => () => {
      if (zoomCommitRef.current != null) {
        window.clearTimeout(zoomCommitRef.current);
        setStoredZoom(zoomRef.current);
      }
    },
    [setStoredZoom],
  );

  // Ctrl+wheel zooms around the pointer; Shift+wheel pans horizontally. Plain
  // wheel keeps the native vertical scroll, so the listener must be non-passive
  // only for the modifiers it actually handles. React registers wheel as
  // passive, hence the native listener.
  useEffect(() => {
    if (!hasGraph) return;
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const unit = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const delta = event.deltaY * unit;
        const current = zoomRef.current;
        const next = clampZoom(current * Math.exp(-delta * 0.002));
        if (next === current) return;
        const stage = stageRef.current;
        const rect = stage?.getBoundingClientRect();
        anchorRef.current = rect
          ? {
              clientX: event.clientX,
              clientY: event.clientY,
              x: (event.clientX - rect.left) / current,
              y: (event.clientY - rect.top) / current,
            }
          : null;
        applyZoom(next);
        return;
      }
      if (event.shiftKey && !event.altKey) {
        // Some platforms already swap deltas for Shift; use whichever axis has
        // the movement so a wheel notch always pans sideways exactly once.
        const delta = (event.deltaX || event.deltaY) * unit;
        if (delta !== 0) {
          event.preventDefault();
          el.scrollLeft += delta;
        }
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyZoom, hasGraph, scrollRef, stageRef]);

  // The stage has its new size only after the zoom render: nudge the native
  // scroll so the anchored graph point lands back under the pointer.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    const el = scrollRef.current;
    const stage = stageRef.current;
    if (!anchor || !el || !stage) return;
    const rect = stage.getBoundingClientRect();
    el.scrollLeft += rect.left + anchor.x * zoom - anchor.clientX;
    el.scrollTop += rect.top + anchor.y * zoom - anchor.clientY;
  }, [zoom, scrollRef, stageRef]);

  return { zoom, applyZoom };
}

function useGraphPan(scrollRef: RefObject<HTMLDivElement | null>, onClear: () => void) {
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
    active: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  // Drag to pan. Tracking starts on press but only becomes a pan after the
  // pointer travels a few pixels, so plain clicks on nodes still select them.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      const el = scrollRef.current;
      if (!el) return;
      if ((event.buttons & 1) === 0) {
        // The button was released where we never saw the pointerup.
        panRef.current = null;
        setPanning(false);
        return;
      }
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      if (!pan.active) {
        if (Math.abs(dx) < PAN_THRESHOLD && Math.abs(dy) < PAN_THRESHOLD) return;
        pan.active = true;
        setPanning(true);
      }
      event.preventDefault();
      el.scrollLeft = pan.left - dx;
      el.scrollTop = pan.top - dy;
    };
    const onUp = (event: PointerEvent) => {
      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      if (pan.active) {
        // The press ended as a drag, not a click: drop the click that follows
        // so the node it happened to end over is not selected.
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      panRef.current = null;
      setPanning(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [scrollRef]);

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
    const el = scrollRef.current;
    if (!el) return;
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
      active: false,
    };
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    // The click that ends a pan selects and clears nothing.
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const el = event.currentTarget;
    const target = event.target as Element;
    // Tooltips are portals, so their clicks arrive here without being inside the graph.
    if (!el.contains(target) || target.closest(".k8s-gnode")) return;
    const rect = el.getBoundingClientRect();
    const onScrollbar =
      event.clientX - rect.left >= el.clientWidth || event.clientY - rect.top >= el.clientHeight;
    if (!onScrollbar) onClear();
  };

  return { panning, startPan, handleClick };
}

export function useGraphViewport({
  hasGraph,
  selectedId,
  onClear,
}: {
  hasGraph: boolean;
  selectedId: string | null;
  onClear: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const size = useSize(() => scrollRef.current);
  const { zoom, applyZoom } = useGraphZoom(scrollRef, stageRef, hasGraph);
  const { panning, startPan, handleClick } = useGraphPan(scrollRef, onClear);

  useEffect(() => {
    if (!selectedId) return;
    scrollRef.current
      ?.querySelector(".k8s-gnode.sel")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedId]);

  return {
    scrollRef,
    stageRef,
    viewportWidth: size?.width,
    zoom,
    applyZoom,
    panning,
    startPan,
    handleClick,
  };
}
