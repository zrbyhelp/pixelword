import { shapeFor } from './catalog.js';
import { materialImage } from './materials.js';
import { TILE } from './art.js';

// Draw an entire stamp once per change of orientation and use the same camera
// transform as the field. Browsing a thousand items won't fill the GPU atlas.
export function createPlacement() {
  const root = document.getElementById('placement');
  const ghost = document.getElementById('stamp-ghost');
  const price = document.getElementById('stamp-price');
  let shape, invalid, x, y, mask;

  function paint() {
    const { w, h, cells, ax, ay } = shape;
    ghost.width = w * TILE;
    ghost.height = h * TILE;
    // Scale around the landing point. The canvas origin is not the anchor,
    // particularly after rotating a building or fitting it to a small screen.
    const originX = (ax + 0.5) * TILE,
      originY = (ay + 0.5) * TILE;
    ghost.style.left = -originX + 'px';
    ghost.style.top = -originY + 'px';
    ghost.style.transformOrigin = originX + 'px ' + originY + 'px';
    const ctx = ghost.getContext('2d');
    const accent = invalid ? '#ff705c' : '#5ef2d2';
    mask = new Uint8Array(w * h);
    for (const { dx, dy } of cells) mask[(dy + ay) * w + dx + ax] = 1;
    for (const { dx, dy, brush } of cells) {
      const col = dx + ax,
        row = dy + ay,
        offset = row * w + col;
      ctx.save();
      ctx.translate(col * TILE, row * TILE);
      ctx.fillStyle = invalid ? '#b4373040' : '#09454135';
      ctx.fillRect(0, 0, TILE, TILE);
      ctx.globalAlpha = 0.76;
      ctx.drawImage(materialImage(brush), 0, 0);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = invalid ? '#ff897c88' : '#f0fff548';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, TILE - 1, TILE - 1);
      ctx.fillStyle = accent;
      if (!col || !mask[offset - 1]) ctx.fillRect(0, 0, 2, TILE);
      if (col === w - 1 || !mask[offset + 1]) ctx.fillRect(TILE - 2, 0, 2, TILE);
      if (!mask[offset - w]) ctx.fillRect(0, 0, TILE, 2);
      if (!mask[offset + w]) ctx.fillRect(0, TILE - 2, TILE, 2);
      ctx.restore();
    }
    ctx.translate((ax + 0.5) * TILE, (ay + 0.5) * TILE);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#1e263b';
      ctx.fillRect(-22, -22, 15, 5);
      ctx.fillRect(-22, -22, 5, 15);
      ctx.fillStyle = invalid ? '#ff9683' : '#ffe477';
      ctx.fillRect(-22, -22, 14, 3);
      ctx.fillRect(-22, -22, 3, 14);
      ctx.rotate(Math.PI / 2);
    }
  }
  return {
    hide() {
      root.hidden = true;
    },
    show(request, cost, insufficient) {
      x = request.x;
      y = request.y;
      const next = shapeFor(request.brush);
      if (next !== shape || invalid !== insufficient) {
        shape = next;
        invalid = insufficient;
        paint();
      }
      root.hidden = false;
      root.classList.toggle('insufficient', invalid);
      price.textContent = cost ? cost + ' PX' : '';
      price.hidden = !cost;
    },
    covers(tx, ty) {
      if (root.hidden) return false;
      const col = tx - x + shape.ax,
        row = ty - y + shape.ay;
      return col >= 0 && col < shape.w && row >= 0 && row < shape.h && mask[row * shape.w + col];
    },
    project(ox, oy, tx, ty, zoom, toolTop) {
      if (root.hidden) return;
      const sx = (ox + (x - tx) * TILE) * zoom,
        sy = (oy + (y - ty) * TILE) * zoom;
      const tile = TILE * zoom;
      root.style.transform = 'translate3d(' + sx + 'px,' + sy + 'px,0)';
      ghost.style.transform = 'scale(' + zoom + ')';
      const below = (shape.h - shape.ay - 0.5) * tile + 5;
      const above = -(shape.ay + 0.5) * tile - 31;
      const top =
        sy + below + 30 < toolTop
          ? below
          : sy + above > 6
            ? above
            : sy + tile / 2 + 34 < toolTop
              ? tile / 2 + 5
              : -tile / 2 - 30;
      price.style.top = top + 'px';
      const middle = top === above || top === below ? ((shape.w - 1) / 2 - shape.ax) * tile : 0;
      price.style.left = Math.max(39 - sx, Math.min(innerWidth - sx - 39, middle)) + 'px';
    },
  };
}
