import React, { useRef, useState } from "react";

type Pill = {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
};

const MIN_PILL_SIZE = 40;
const MIN_PART_SIZE = 20;
const BORDER_RADIUS = 20;
const BORDER_WIDTH = 4;

const randomColor = () => {
  const letters = "0123456789ABCDEF";
  let c = "#";
  for (let i = 0; i < 6; i++) c += letters[Math.floor(Math.random() * 16)];
  return c;
};

const rectsIntersect = (
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
) => {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
};

const App: React.FC = () => {
  const [pills, setPills] = useState<Pill[]>([]);
  const pillId = useRef(1);

  
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [isDrawingPill, setIsDrawingPill] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(
    null
  );

  // selection rectangle 
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectRect, setSelectRect] = useState<
    { x: number; y: number; w: number; h: number } | null
  >(null);
  const selectStart = useRef<{ x: number; y: number } | null>(null);

  // dragging single
  const [draggingIds, setDraggingIds] = useState<number[]>([]);
  const dragOffsets = useRef<Record<number, { x: number; y: number }>>({});

  // selected pills 
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  
  const onMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const cx = e.clientX;
    const cy = e.clientY;
    setMousePos({ x: cx, y: cy });

    // If dragging pills -> move them
    if (draggingIds.length > 0) {
      setPills((prev) =>
        prev.map((p) =>
          draggingIds.includes(p.id)
            ? {
                ...p,
                x: cx - (dragOffsets.current[p.id]?.x ?? 0),
                y: cy - (dragOffsets.current[p.id]?.y ?? 0),
              }
            : p
        )
      );
      return;
    }

    // If drawing a pill -> update last dummy pill to have proper rect (live preview)
    if (isDrawingPill && drawStart) {
      const w = Math.abs(cx - drawStart.x);
      const h = Math.abs(cy - drawStart.y);
      const left = Math.min(cx, drawStart.x);
      const top = Math.min(cy, drawStart.y);

      setPills((prev) => {
        if (prev.length === 0) return prev;
        // last item is always the dummy pill
        const last = prev[prev.length - 1];
        if (!last) return prev;
        const newLast = { ...last, x: left, y: top, width: w, height: h };
        return [...prev.slice(0, -1), newLast];
      });
      return;
    }

    // If selecting (shift+drag), update rectangle
    if (isSelecting && selectStart.current) {
      const sx = selectStart.current.x;
      const sy = selectStart.current.y;
      const rx = Math.min(cx, sx);
      const ry = Math.min(cy, sy);
      const rw = Math.abs(cx - sx);
      const rh = Math.abs(cy - sy);
      setSelectRect({ x: rx, y: ry, w: rw, h: rh });
      return;
    }
  };

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Left button only
    if (e.button !== 0) return;

    // If clicked on a pill element, handlers are managed in pill event (stopPropagation used there).
    // Here we only handle empty-space actions => drawing or selection
    const isShift = e.shiftKey;

    if (isShift) {
      // Start selection rectangle (shift+drag)
      setIsSelecting(true);
      selectStart.current = { x: e.clientX, y: e.clientY };
      setSelectRect({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
      // clear previous selection unless shift-click intended to add; we'll overwrite selection on mouseup
      // (Alternatively you can merge; for simplicity we replace)
      setSelectedIds([]);
    } else {
      // Start drawing a pill
      setIsDrawingPill(true);
      const pos = { x: e.clientX, y: e.clientY };
      setDrawStart(pos);
      // put a dummy pill so we have something to update on mousemove
      const dummy: Pill = {
        id: pillId.current++,
        x: pos.x,
        y: pos.y,
        width: 0,
        height: 0,
        color: randomColor(),
      };
      setPills((prev) => [...prev, dummy]);
    }
  };

  const onMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    // If we were dragging pills -> stop dragging
    if (draggingIds.length > 0) {
      setDraggingIds([]);
      // clear offsets
      dragOffsets.current = {};
      return;
    }

    // Finish drawing pill: only keep if >= MIN_PILL_SIZE
    if (isDrawingPill) {
      setIsDrawingPill(false);
      setDrawStart(null);
      setPills((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        // if size too small -> remove dummy
        if (last.width < MIN_PILL_SIZE || last.height < MIN_PILL_SIZE) {
          return prev.slice(0, -1);
        }
        // otherwise keep as final pill
        return prev;
      });
      return;
    }

    // Finish selection rectangle (Shift+drag) => split pills inside selection using current cursor lines
    if (isSelecting) {
      setIsSelecting(false);
      const rect = selectRect;
      setSelectRect(null);
      selectStart.current = null;

      if (rect) {
        // find pills whose bounding box intersects the selection rectangle
        const hitIds: number[] = [];
        pills.forEach((p) => {
          if (rectsIntersect(p.x, p.y, p.width, p.height, rect.x, rect.y, rect.w, rect.h)) {
            hitIds.push(p.id);
          }
        });

        if (hitIds.length > 0) {
          // perform split for each hit pill using the current mouse cursor split lines
          // split-lines are at mousePos.x and mousePos.y
          splitPillsByLines(hitIds, mousePos.x, mousePos.y);
        }
      }
    }
  };

  /* ---------- Pill interactions (mouse down / click) ---------- */

  const onPillMouseDown = (e: React.MouseEvent<HTMLDivElement>, pill: Pill) => {
    // stop propagation so container doesn't start draw/select
    e.stopPropagation();

    // left button only
    if (e.button !== 0) return;

    // If pill isn't selected and SHIFT is pressed -> add to selected
    if (e.shiftKey) {
      setSelectedIds((prev) => {
        if (prev.includes(pill.id)) return prev;
        return [...prev, pill.id];
      });
    } else {
      // if clicked on a pill without shift -> make it the only selected pill
      setSelectedIds([pill.id]);
    }

    // Start dragging: decide which pills to drag
    const toDrag = selectedIds.includes(pill.id) ? selectedIds : [pill.id];
    // If selectedIds hasn't updated yet (since setState async), ensure pill.id included
    const finalToDrag = toDrag.includes(pill.id) ? toDrag : Array.from(new Set([...toDrag, pill.id]));

    setDraggingIds(finalToDrag);

    // compute offsets for each dragged pill
    finalToDrag.forEach((id) => {
      const p = pills.find((x) => x.id === id);
      if (!p) return;
      dragOffsets.current[id] = { x: e.clientX - p.x, y: e.clientY - p.y };
    });
  };

  // Single click on pill => split pill into 4 using pill-center as split lines
  const onPillClick = (e: React.MouseEvent<HTMLDivElement>, pill: Pill) => {
    e.stopPropagation();
    // If user was dragging (i.e., they clicked then moved) we may get click — guard against tiny drags:
    // But simplest: perform center-split on click.
    const vLine = pill.x + pill.width / 2;
    const hLine = pill.y + pill.height / 2;
    splitPillsByLines([pill.id], vLine, hLine);
  };

  /* ---------- Splitting logic (core) ---------- */

  /**
   * Splits pills whose ids are in `ids` along the verticalLineX and horizontalLineY.
   * This is the same algorithm that was in your older code, adapted to a function.
   */
  const splitPillsByLines = (ids: number[], verticalLineX: number, horizontalLineY: number) => {
    setPills((prevPills) => {
      const newPills: Pill[] = [];

      prevPills.forEach((pill) => {
        if (!ids.includes(pill.id)) {
          // unchanged
          newPills.push(pill);
          return;
        }

        // check intersections
        const intersectsVertical = verticalLineX > pill.x && verticalLineX < pill.x + pill.width;
        const intersectsHorizontal = horizontalLineY > pill.y && horizontalLineY < pill.y + pill.height;

        if (!intersectsVertical && !intersectsHorizontal) {
          // doesn't intersect with lines -> keep as-is
          newPills.push(pill);
          return;
        }

        // Both lines intersect -> attempt 4-way split
        if (intersectsVertical && intersectsHorizontal) {
          const leftWidth = verticalLineX - pill.x;
          const rightWidth = pill.x + pill.width - verticalLineX;
          const topHeight = horizontalLineY - pill.y;
          const bottomHeight = pill.y + pill.height - horizontalLineY;

          // if any part too small, move part to bigger side
          if (
            leftWidth < MIN_PART_SIZE ||
            rightWidth < MIN_PART_SIZE ||
            topHeight < MIN_PART_SIZE ||
            bottomHeight < MIN_PART_SIZE
          ) {
            // Decide by largest quadrant area roughly
            const leftArea = leftWidth * pill.height;
            const rightArea = rightWidth * pill.height;
            const topArea = pill.width * topHeight;
            const bottomArea = pill.width * bottomHeight;

            // choose the largest area — move whole pill to that side (approx)
            const maxArea = Math.max(leftArea, rightArea, topArea, bottomArea);
            if (maxArea === leftArea) {
              newPills.push({ ...pill, width: pill.width, height: pill.height });
            } else if (maxArea === rightArea) {
              newPills.push({ ...pill, x: verticalLineX, width: rightWidth, height: pill.height });
            } else if (maxArea === topArea) {
              newPills.push({ ...pill, width: pill.width, height: topHeight });
            } else {
              newPills.push({
                ...pill,
                x: verticalLineX,
                y: horizontalLineY,
                width: rightWidth,
                height: bottomHeight,
              });
            }
          } else {
            // proper 4 parts
            newPills.push(
              {
                id: pillId.current++,
                x: pill.x,
                y: pill.y,
                width: leftWidth,
                height: topHeight,
                color: pill.color,
              },
              {
                id: pillId.current++,
                x: verticalLineX,
                y: pill.y,
                width: rightWidth,
                height: topHeight,
                color: pill.color,
              },
              {
                id: pillId.current++,
                x: pill.x,
                y: horizontalLineY,
                width: leftWidth,
                height: bottomHeight,
                color: pill.color,
              },
              {
                id: pillId.current++,
                x: verticalLineX,
                y: horizontalLineY,
                width: rightWidth,
                height: bottomHeight,
                color: pill.color,
              }
            );
          }
          return;
        }

        // Only vertical intersects => split vertically (2 parts)
        if (intersectsVertical) {
          const leftWidth = verticalLineX - pill.x;
          const rightWidth = pill.x + pill.width - verticalLineX;

          if (leftWidth < MIN_PART_SIZE) {
            // move pill to right side
            newPills.push({ ...pill, x: verticalLineX, width: rightWidth });
          } else if (rightWidth < MIN_PART_SIZE) {
            // move pill to left side
            newPills.push({ ...pill, width: leftWidth });
          } else {
            newPills.push(
              {
                id: pillId.current++,
                x: pill.x,
                y: pill.y,
                width: leftWidth,
                height: pill.height,
                color: pill.color,
              },
              {
                id: pillId.current++,
                x: verticalLineX,
                y: pill.y,
                width: rightWidth,
                height: pill.height,
                color: pill.color,
              }
            );
          }
          return;
        }

        // Only horizontal intersects => split horizontally (2 parts)
        if (intersectsHorizontal) {
          const topHeight = horizontalLineY - pill.y;
          const bottomHeight = pill.y + pill.height - horizontalLineY;

          if (topHeight < MIN_PART_SIZE) {
            newPills.push({ ...pill, y: horizontalLineY, height: bottomHeight });
          } else if (bottomHeight < MIN_PART_SIZE) {
            newPills.push({ ...pill, height: topHeight });
          } else {
            newPills.push(
              {
                id: pillId.current++,
                x: pill.x,
                y: pill.y,
                width: pill.width,
                height: topHeight,
                color: pill.color,
              },
              {
                id: pillId.current++,
                x: pill.x,
                y: horizontalLineY,
                width: pill.width,
                height: bottomHeight,
                color: pill.color,
              }
            );
          }
          return;
        }
      });

      return newPills;
    });
  };

  /* ---------- Utility: render pill part style ---------- */
  const pillStyle = (p: Pill): React.CSSProperties => ({
    left: p.x,
    top: p.y,
    width: Math.max(0, p.width),
    height: Math.max(0, p.height),
    backgroundColor: p.color,
    borderRadius: BORDER_RADIUS,
    borderWidth: BORDER_WIDTH,
    borderStyle: "solid",
    borderColor: "rgba(0,0,0,0.9)",
    position: "absolute",
    boxSizing: "border-box",
    cursor: "grab",
    userSelect: "none",
  });

  /* ---------- Small helper: on container click to split intersecting pills ---------- */

  const onContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // If clicked on a pill, we skip here (pill has its own onClick)
    if ((e.target as HTMLElement).dataset.type === "pill") return;

    // If we were drawing a pill (click-drag), ignore single click
    // But onMouseUp we already handled drawing completion. Here just a simple click -> split intersecting pills
    const vX = mousePos.x;
    const hY = mousePos.y;
    // gather pills that intersect lines
    const hitIds: number[] = [];
    pills.forEach((p) => {
      const intersectsVertical = vX > p.x && vX < p.x + p.width;
      const intersectsHorizontal = hY > p.y && hY < p.y + p.height;
      if (intersectsVertical || intersectsHorizontal) hitIds.push(p.id);
    });
    if (hitIds.length > 0) splitPillsByLines(hitIds, vX, hY);
    // else do nothing (user required: blank click shows nothing)
  };

  /* ---------- JSX ---------- */
  return (
    <div
      className="w-screen h-screen bg-white relative overflow-hidden"
      onMouseMove={onMouseMove}
      onMouseDown={onMouseDown}
      onMouseUp={onMouseUp}
      onClick={onContainerClick}
      style={{ userSelect: "none", touchAction: "none" }}
    >
      {/* Vertical and Horizontal split lines that follow cursor */}
      <div
        style={{
          position: "absolute",
          left: mousePos.x - 1,
          top: 0,
          width: 2,
          height: "100%",
          background: "rgba(220,20,60,0.95)",
          pointerEvents: "none",
          zIndex: 50,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: mousePos.y - 1,
          left: 0,
          height: 2,
          width: "100%",
          background: "rgba(220,20,60,0.95)",
          pointerEvents: "none",
          zIndex: 50,
        }}
      />

      {/* Selection rectangle (Shift+drag) */}
      {selectRect && (
        <div
          style={{
            position: "absolute",
            left: selectRect.x,
            top: selectRect.y,
            width: selectRect.w,
            height: selectRect.h,
            background: "rgba(0, 120, 255, 0.12)",
            border: "2px dashed rgba(0,120,255,0.8)",
            zIndex: 60,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Pills */}
      {pills.map((p) => (
        <div
          key={p.id}
          data-type="pill"
          data-pill-id={p.id}
          onMouseDown={(e) => onPillMouseDown(e, p)}
          onClick={(e) => onPillClick(e, p)}
          style={{
            ...pillStyle(p),
            zIndex: selectedIds.includes(p.id) ? 70 : 40,
            boxShadow: selectedIds.includes(p.id)
              ? "0 6px 18px rgba(0,0,0,0.25)"
              : undefined,
            transition: "box-shadow 120ms ease",
          }}
        />
      ))}

      {/* Tiny helper UI (top-left) to show simple instructions */}
      <div
        style={{
          position: "fixed",
          left: 12,
          top: 12,
          background: "rgba(255,255,255,0.92)",
          padding: "8px 10px",
          borderRadius: 8,
          border: "1px solid rgba(0,0,0,0.06)",
          fontSize: 13,
          zIndex: 200,
        }}
      >
      </div>
    </div>
  );
};

export default App;
