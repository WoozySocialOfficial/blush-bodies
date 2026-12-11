import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from "react";
import { Animated, type LayoutRectangle, type ScrollView, type View } from "react-native";
import { sameSequenceSection, type PlanMovement } from "./planning";

type Row = { id: string; layout: LayoutRectangle };
type Drag = {
  order: PlanMovement[];
  from: number;
  to: number;
  first: number;
  rows: LayoutRectangle[];
  startY: number;
  pointerY: number;
  startOffset: number;
  viewport?: { top: number; height: number };
};

export function useSequenceDrag(
  movements: PlanMovement[],
  filter: string,
  scrollView: RefObject<ComponentRef<typeof ScrollView> | null>,
  move: (from: number, to: number) => void,
) {
  const viewport = useRef<ComponentRef<typeof View>>(null);
  const layouts = useRef(new Map<number, Row>());
  const offset = useRef(0);
  const contentHeight = useRef(0);
  const drag = useRef<Drag | null>(null);
  const frame = useRef<number | null>(null);
  const translation = useRef(new Animated.Value(0)).current;
  const [position, setPosition] = useState<{ from: number; to: number } | null>(null);

  const clearDrag = useCallback(() => {
    drag.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    translation.setValue(0);
  }, [translation]);

  useEffect(() => {
    setPosition(null);
    return clearDrag;
  }, [filter, movements, clearDrag]);

  const update = (active: Drag) => {
    const delta = active.pointerY - active.startY + offset.current - active.startOffset;
    translation.setValue(delta);
    const center = (row: LayoutRectangle) => row.y + row.height / 2;
    const movedCenter = center(active.rows[active.from - active.first]) + delta;
    let to = active.from;
    if (delta < 0) {
      while (to > active.first && movedCenter < center(active.rows[to - active.first - 1])) to--;
    } else {
      while (to < active.first + active.rows.length - 1 &&
        movedCenter > center(active.rows[to - active.first + 1])) to++;
    }
    if (to !== active.to) {
      active.to = to;
      setPosition({ from: active.from, to });
    }
  };

  const start = (from: number, pointerY: number, startY: number) => {
    if (drag.current || !movements[from]) return;
    const movement = movements[from];
    let first = from;
    let last = from;
    while (sameSequenceSection(movement, movements[first - 1])) first--;
    while (sameSequenceSection(movement, movements[last + 1])) last++;
    const rows: LayoutRectangle[] = [];
    for (let index = first; index <= last; index++) {
      const row = layouts.current.get(index);
      if (!row || row.id !== movements[index].id) return;
      rows.push(row.layout);
    }
    if (rows.length < 2) return;

    const active: Drag = {
      order: movements,
      from,
      to: from,
      first,
      rows,
      startY,
      pointerY,
      startOffset: offset.current,
    };
    drag.current = active;
    setPosition({ from, to: from });
    viewport.current?.measureInWindow((_x, top, _width, height) => {
      if (drag.current === active && height > 0) active.viewport = { top, height };
    });

    let previousTime: number | undefined;
    let edgeDirection = 0;
    let edgeEnteredAt = 0;
    const animate = (now: number) => {
      if (drag.current !== active) return;
      const elapsed = previousTime === undefined ? 0 : Math.min(0.04, (now - previousTime) / 1000);
      previousTime = now;
      if (active.viewport) {
        const { top, height } = active.viewport;
        const edge = Math.min(84, height / 4);
        const y = active.pointerY - top;
        const pressure = y < edge ? -(edge - y) / edge :
          y > height - edge ? (y - height + edge) / edge : 0;
        const direction = Math.sign(pressure);
        if (direction !== edgeDirection) {
          edgeDirection = direction;
          edgeEnteredAt = now;
        }
        // Let instructors drop on a visible edge row before scrolling it away.
        const speed = now - edgeEnteredAt >= 250 ? Math.max(-1, Math.min(1, pressure)) * 760 : 0;
        const lastRow = rows[rows.length - 1];
        const upper = Math.max(0, rows[0].y - edge);
        const lower = Math.min(Math.max(0, contentHeight.current - height),
          lastRow.y + lastRow.height - height + edge);
        const current = offset.current;
        const next = speed < 0 && current > upper ? Math.max(upper, current + speed * elapsed)
          : speed > 0 && current < lower ? Math.min(lower, current + speed * elapsed)
          : current;
        if (next !== current) {
          offset.current = next;
          scrollView.current?.scrollTo({ y: next, animated: false });
        }
      }
      update(active);
      frame.current = requestAnimationFrame(animate);
    };
    update(active);
    frame.current = requestAnimationFrame(animate);
  };

  return {
    viewport,
    position,
    translation,
    layout: (index: number, id: string, layout: LayoutRectangle) => {
      layouts.current.set(index, { id, layout });
    },
    scroll: (y: number) => { offset.current = y; },
    resize: (height: number) => { contentHeight.current = height; },
    start,
    track: (from: number, y: number) => {
      const active = drag.current;
      if (active?.from === from) active.pointerY = y;
    },
    end: (from: number, y: number, canceled: boolean) => {
      const active = drag.current;
      if (active?.from !== from) return;
      active.pointerY = y;
      if (!canceled) update(active);
      clearDrag();
      setPosition(null);
      if (!canceled && active.order === movements && active.from !== active.to)
        move(active.from, active.to);
    },
  };
}
