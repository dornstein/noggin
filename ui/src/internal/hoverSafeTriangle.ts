// Pure safe-triangle (aim cone) geometry used by overflow collaborator hover
// cards so moving diagonally from a list row toward an open card beside it
// keeps the card open instead of immediately switching to brushed rows.

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Rect2D {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export type SafeTriangleSide = 'left' | 'right' | 'top' | 'bottom';

function cross(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** True when `p` lies inside (or on the boundary of) triangle `(a, b, c)`. */
export function isPointInTriangle(p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const d1 = cross(p, a, b);
  const d2 = cross(p, b, c);
  const d3 = cross(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * True when `point` is moving from `origin` toward `targetRect` along `side`
 * within the aim cone bounded by the target's near corners (padded by `pad` px).
 */
export function isPointAimingAtRect(
  point: Point2D,
  origin: Point2D,
  targetRect: Rect2D,
  side: SafeTriangleSide,
  pad = 16,
): boolean {
  if (targetRect.width <= 0 || targetRect.height <= 0) return false;

  // Already inside the padded target rectangle.
  if (
    point.x >= targetRect.left - 4
    && point.x <= targetRect.right + 4
    && point.y >= targetRect.top - 4
    && point.y <= targetRect.bottom + 4
  ) {
    return true;
  }

  let corner1: Point2D;
  let corner2: Point2D;
  if (side === 'right') {
    if (point.x <= origin.x) return false;
    corner1 = { x: targetRect.left, y: targetRect.top - pad };
    corner2 = { x: targetRect.left, y: targetRect.bottom + pad };
  } else if (side === 'left') {
    if (point.x >= origin.x) return false;
    corner1 = { x: targetRect.right, y: targetRect.top - pad };
    corner2 = { x: targetRect.right, y: targetRect.bottom + pad };
  } else if (side === 'bottom') {
    if (point.y <= origin.y) return false;
    corner1 = { x: targetRect.left - pad, y: targetRect.top };
    corner2 = { x: targetRect.right + pad, y: targetRect.top };
  } else {
    if (point.y >= origin.y) return false;
    corner1 = { x: targetRect.left - pad, y: targetRect.bottom };
    corner2 = { x: targetRect.right + pad, y: targetRect.bottom };
  }

  return isPointInTriangle(point, origin, corner1, corner2);
}
