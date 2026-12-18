import { inReach } from './tiles.js';
import { rectangle, snapshot, validRect, needsMaterial, isBarrier, landing } from './areas.js';
import { materialImage } from './materials.js';
import { TILE } from './art.js';
import { composeDirection } from './catalog.js';

const $ = (id) => document.getElementById(id);
const equalArea = (a, b) => a === b || (a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

export function createSelection(get) {
  const frame = $('area-preview'),
    canvas = $('area-ghost'),
    bar = $('area-bar');
  const controls = bar.querySelectorAll('[data-op]');
  let area = null,
    op = 'paint',
    corner = null,
    clipboard;
  let last;
  function setArea(next) {
    if (equalArea(next, area)) return false;
    area = next;
    last = null;
    return true;
  }
  function reset() {
    setArea(null);
    corner = null;
    op = 'paint';
    frame.hidden = bar.hidden = true;
  }
  function aim(point) {
    if (op === 'paste' && clipboard) {
      const swap = clipboard.direction & 1;
      return setArea({ ...point, w: swap ? clipboard.h : clipboard.w, h: swap ? clipboard.w : clipboard.h });
    }
    return setArea(rectangle(corner, point));
  }
  function begin(point, extend) {
    if (!extend || !corner) corner = point;
    return aim(point);
  }
  function copy(layer) {
    if (!area || !validRect(area)) return false;
    const source = snapshot(area, layer, get);
    if (
      !source.revisions.some(
        (_, i) => get(area.x + (i % area.w), area.y + Math.floor(i / area.w))?.layers[layer],
      )
    )
      return false;
    clipboard = source;
    return true;
  }
  function tool(next) {
    if (next === 'paste' && !clipboard) return;
    op = next;
    if (op === 'paste' && area) {
      corner = { x: area.x, y: area.y };
      aim(corner);
    }
  }
  function request(layer, brush) {
    return {
      action: 'batch',
      area,
      op,
      layer,
      brush: needsMaterial(op) ? brush : undefined,
      source: op === 'paste' ? clipboard : undefined,
    };
  }
  function paint(plan, origin, invalid) {
    const w = area.w * TILE,
      h = area.h * TILE;
    frame.style.width = w + 'px';
    frame.style.height = h + 'px';
    frame.classList.toggle('invalid', invalid);
    canvas.hidden = !plan;
    if (!plan) return;
    const ctx = canvas.getContext('2d');
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    } else ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    const images = new Map();
    for (const part of plan.cells) {
      const x = (part.x - area.x) * TILE,
        y = (part.y - area.y) * TILE;
      const far = !inReach(part, origin);
      ctx.fillStyle = far
        ? '#cc353b80'
        : invalid
          ? '#c447392c'
          : part.skip
            ? '#1ab3c021'
            : op === 'block' || op === 'erase'
              ? '#db3a475c'
              : '#26daab45';
      ctx.fillRect(x, y, TILE, TILE);
      if (!part.skip && part.brush) {
        if (!images.has(part.brush)) images.set(part.brush, materialImage(part.brush));
        ctx.globalAlpha = 0.72;
        ctx.drawImage(images.get(part.brush), x, y);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = invalid ? '#ff988699' : '#ebffff75';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      if (part.skip || (!isBarrier(op) && op !== 'erase')) continue;
      ctx.beginPath();
      if (op === 'allow') {
        ctx.moveTo(x + 14, y + 24);
        ctx.lineTo(x + 21, y + 31);
        ctx.lineTo(x + 35, y + 16);
      } else if (op === 'erase') {
        ctx.moveTo(x + 15, y + 15);
        ctx.lineTo(x + 33, y + 33);
        ctx.moveTo(x + 15, y + 33);
        ctx.lineTo(x + 33, y + 15);
      } else {
        ctx.arc(x + 24, y + 24, 12, 0, 2 * Math.PI);
        ctx.moveTo(x + 16, y + 24);
        ctx.lineTo(x + 32, y + 24);
      }
      ctx.lineWidth = 7;
      ctx.strokeStyle = op === 'allow' ? '#19594e' : '#833041';
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = op === 'allow' ? '#94ffe1' : '#ffccbc';
      ctx.stroke();
    }
  }
  function show(plan, origin, invalid, locked, far, selecting) {
    frame.hidden = !area;
    // Do not slide a new toolbar underneath an active pointer or finger.
    if (!selecting || !area) bar.hidden = !area;
    if (!area) return;
    const lockedCopy = locked || far;
    const anchor = landing(area, origin);
    frame.style.setProperty('--ax', (anchor.x - area.x) * TILE + 'px');
    frame.style.setProperty('--ay', (anchor.y - area.y) * TILE + 'px');
    $('area-copy').disabled = lockedCopy;
    $('area-clear').disabled = locked;
    $('area-count').textContent =
      area.w * area.h + ' 格' + (plan?.blockedCount ? ' · ' + plan.blockedCount + ' 阻挡' : '');
    for (const el of controls) {
      el.disabled = locked || (el.dataset.op === 'paste' && !clipboard);
      el.setAttribute('aria-pressed', String(op === el.dataset.op));
    }
    // Walking changes the landing point but usually leaves the preview unchanged.
    if (
      last &&
      last.op === op &&
      last.invalid === invalid &&
      !far &&
      !last.far &&
      plan &&
      plan.cells.every(
        (p, i) =>
          p.revision === last.cells[i]?.revision &&
          p.brush === last.cells[i].brush &&
          p.skip === last.cells[i].skip,
      )
    )
      return;
    paint(plan, origin, invalid);
    last = plan ? { cells: plan.cells, invalid, op, far } : null;
  }
  return {
    get area() {
      return area;
    },
    get op() {
      return op;
    },
    get hasCopy() {
      return Boolean(clipboard);
    },
    begin,
    aim,
    tool,
    rotate(mirror) {
      clipboard = { ...clipboard, direction: composeDirection(clipboard.direction ?? 0, mirror ? 4 : 1) };
      tool('paste');
    },
    copy,
    request,
    show,
    reset,
    clearClipboard() {
      clipboard = null;
    },
    covers(x, y) {
      return !!area && !!last && x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h;
    },
    project(ox, oy, tx, ty, zoom) {
      if (frame.hidden || !area) return;
      const left = (ox + (area.x - tx - 0.5) * TILE) * zoom,
        top = (oy + (area.y - ty - 0.5) * TILE) * zoom;
      frame.style.transform = 'translate3d(' + left + 'px,' + top + 'px,0) scale(' + zoom + ')';
      frame.style.setProperty('--edge', Math.max(1, 2 / zoom) + 'px');
    },
  };
}
