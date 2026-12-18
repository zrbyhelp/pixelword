import { cell } from './tiles.js';

// Each frame advances less than a third of a cell. Constrain a blocked
// axis at its grid line while preserving motion along the free axis.
export function slide(x, y, dx, dy, blocked) {
  const cx = cell(x),
    cy = cell(y);
  const nx = cell(x + dx),
    ny = cell(y + dy);
  const edgeX = cx + Math.sign(dx) * 0.499999;
  const edgeY = cy + Math.sign(dy) * 0.499999;
  let stopX = nx !== cx && blocked(nx, cy);
  let stopY = ny !== cy && blocked(cx, ny);
  if (!stopX && !stopY && nx !== cx && ny !== cy && blocked(nx, ny)) {
    if ((edgeX - x) / dx < (edgeY - y) / dy) stopY = true;
    else stopX = true;
  }
  return { x: stopX ? edgeX : x + dx, y: stopY ? edgeY : y + dy };
}
