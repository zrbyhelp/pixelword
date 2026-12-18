import { atlas, displayTotal, TILE } from './art.js';
import { createSurface } from './surface.js';
import { World } from './world.js';
import { setupCharacters } from './characters.js';
import { startWeather } from './weather.js';
import { cell } from './tiles.js';
import { slide } from './collision.js';
import { setupEditor } from './editor.js';
import { loadMaterials } from './materials.js';

const canvas = document.getElementById('field');
const guide = document.getElementById('guide');
const chooser = document.getElementById('characters');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const speed = 3.8;
// The 48px asset is the default size on every display. Wheel stops have
// integral tile widths so the grid is crisp after a smooth transition.
const zoomStops = [0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const keys = new Set();
const bindings = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
};

async function start() {
  const [art] = await Promise.all([atlas(), loadMaterials()]);
  let editor;
  const screen = createSurface(canvas, art.image);
  const draw = screen.draw;
  const world = new World();
  const player = { ...world.start };
  const camera = { x: player.x, y: player.y };
  let viewW, viewH, width, height, cx, cy, halfW, halfH;
  let zoom = 1,
    targetZoom = 1,
    wheelStep = zoomStops.indexOf(1);
  let goal = null,
    pointer = null,
    lastTime = 0,
    lastDraw = -Infinity,
    moving = false,
    distance = 0;
  let previousTotal = -1,
    dirty = true;
  const effects = [];
  const foreground = [];
  const tools = document.getElementById('tile-tools');
  const counter = document.getElementById('counter');
  const links = document.getElementById('world-links');
  let toolTop = Infinity;
  let frame = null,
    fit = false,
    manualZoom = 1,
    frameBounds;

  // Reserve room for a complete stamp at the player's feet. This is a
  // temporary view only. User-controlled wheel zoom always takes precedence.
  function frameView() {
    targetZoom = manualZoom;
    if (fit && frame) {
      const left = counter.getBoundingClientRect(),
        right = links.getBoundingClientRect();
      const bottom = Math.min(viewH, toolTop) - 10;
      // Wide buildings fit below the controls. Tall ones can also use the
      // corridor between the wallet and the weather display.
      const lower = { left: 8, right: viewW - 8, top: Math.max(left.bottom, right.bottom) + 6, bottom };
      const middle = { left: left.right + 6, right: right.left - 6, top: 10, bottom };
      const size = (box) =>
        Math.min(
          manualZoom * TILE,
          Math.floor(Math.min((box.right - box.left) / frame.w, (box.bottom - box.top) / frame.h)),
        );
      frameBounds = size(middle) > size(lower) ? middle : lower;
      targetZoom = Math.min(manualZoom, Math.max(10, size(frameBounds)) / TILE);
    }
    project();
  }

  function project() {
    width = viewW / zoom;
    height = viewH / zoom;
    screen.project(width, height);
    cx = Math.floor(viewW / 2) / zoom;
    let anchorY = Math.min(Math.floor(viewH / 2) + 21, toolTop - 8 - 28 * zoom);
    if (editor?.selecting) anchorY = cy * zoom;
    if (fit && frame) {
      const tile = TILE * zoom;
      const left = frameBounds.left + (frame.ax + 0.5) * tile;
      const right = frameBounds.right - (frame.w - frame.ax - 0.5) * tile;
      const top = frameBounds.top + (frame.ay + 0.5) * tile;
      const bottom = frameBounds.bottom - (frame.h - frame.ay - 0.5) * tile;
      if (right >= left) cx = Math.max(left, Math.min(right, cx * zoom)) / zoom;
      if (bottom >= top) anchorY = Math.max(top, Math.min(bottom, anchorY));
    }
    cy = Math.max(0, anchorY) / zoom;
    halfW = Math.ceil(Math.max(cx, width - cx) / TILE) + 2;
    halfH = Math.ceil(Math.max(cy, height - cy) / TILE) + 2;
    dirty = true;
  }
  function resize() {
    viewW = Math.max(1, canvas.clientWidth);
    viewH = Math.max(1, canvas.clientHeight);
    screen.resize(viewW, viewH);
    toolTop = tools.hidden ? Infinity : tools.getBoundingClientRect().top;
    frameView();
  }
  resize();
  window.addEventListener('resize', resize);
  new ResizeObserver(() => {
    toolTop = tools.hidden ? Infinity : tools.getBoundingClientRect().top;
    frameView();
  }).observe(tools);

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 3 : e.deltaMode === 2 ? 1 : 100;
      const d = e.deltaY / unit;
      const steps = Math.abs(d) >= 0.8 ? Math.round(d) : d;
      wheelStep = Math.max(0, Math.min(zoomStops.length - 1, wheelStep - steps));
      const i = Math.floor(wheelStep);
      const next = zoomStops[i + 1] ?? zoomStops[i];
      fit = false;
      manualZoom = zoomStops[i] + (next - zoomStops[i]) * (wheelStep - i);
      frameView();
    },
    { passive: false },
  );

  function zoomView(dt) {
    if (zoom === targetZoom) return;
    zoom += (targetZoom - zoom) * (1 - Math.exp(-dt * 25));
    if (reduced || Math.abs(zoom - targetZoom) < 0.0001) zoom = targetZoom;
    project();
  }

  function keyDown(k) {
    for (const key of keys) if (bindings[key] === k) return true;
    return false;
  }
  window.addEventListener('keydown', (e) => {
    if (
      e.target.tagName === 'INPUT' ||
      e.isComposing ||
      document.querySelector('dialog[open]') ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
    if (bindings[e.code]) {
      e.preventDefault();
      if (editor.walking && e.repeat) return;
      editor.cancelWalk();
      keys.add(e.code);
      pointer = null;
      goal = null;
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  // The map always selects in edit mode. Touch movement has a separate
  // control and only starts after a deliberate drag.
  const stick = document.getElementById('walk-stick');
  let steering = null;
  function resetStick(e) {
    if (e && e.pointerId !== steering?.id) return;
    steering = null;
    stick.lastElementChild.style.transform = '';
  }
  stick.onpointerdown = (e) => {
    if (!editor.editing || !e.isPrimary || e.button !== 0) return;
    stick.setPointerCapture(e.pointerId);
    steering = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
  };
  stick.onpointermove = (e) => {
    if (e.pointerId !== steering?.id) return;
    const dx = e.clientX - steering.x,
      dy = e.clientY - steering.y,
      r = Math.hypot(dx, dy);
    steering.dx = r < 5 ? 0 : dx / r;
    steering.dy = r < 5 ? 0 : dy / r;
    if (r >= 5) editor.cancelWalk();
    const distance = Math.min(10, r);
    stick.lastElementChild.style.transform =
      'translate(' + steering.dx * distance + 'px,' + steering.dy * distance + 'px)';
  };
  stick.onpointerup = stick.onpointercancel = stick.onlostpointercapture = resetStick;

  const targetFor = (clientX, clientY) => ({
    x: camera.x + (clientX / zoom - cx) / TILE,
    y: camera.y + (clientY / zoom - cy) / TILE,
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    if (editor.editing) {
      editor.pointerDown(e);
      return;
    }
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, start: performance.now() };
    const dest = targetFor(pointer.x, pointer.y);
    goal = { x: cell(dest.x), y: cell(dest.y) };
  });
  canvas.addEventListener('pointermove', (e) => {
    editor.pointerMove(e);
    if (e.pointerId !== pointer?.id) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  });
  function release(e) {
    editor.pointerUp(e);
    if (pointer?.id !== e.pointerId) return;
    if (performance.now() - pointer.start >= 240 || e.type !== 'pointerup') goal = null;
    pointer = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    editor.cancelPreview();
  });

  function stop() {
    editor?.cancelWalk();
    resetStick();
    pointer = null;
    goal = null;
    keys.clear();
    dirty = true;
    lastTime = 0;
    world.save(player.x, player.y, player.dir);
    world.flush();
  }
  window.addEventListener('blur', stop);
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  setupCharacters(chooser, art.body, stop, (sheet) => {
    art.setHero(sheet);
    screen.updateAtlas();
    dirty = true;
  });
  const weather = startWeather(stop, (colors) => {
    art.setGround(colors);
    screen.updateAtlas();
    dirty = true;
  });
  editor = setupEditor(
    world,
    player,
    art,
    stop,
    () => {
      dirty = true;
    },
    () => {
      screen.updateAtlas();
      dirty = true;
    },
    {
      frame(shape) {
        if (frame === shape) return;
        frame = shape;
        fit = Boolean(frame);
        frameView();
      },
      locate(e) {
        const p = targetFor(e.clientX, e.clientY);
        return { x: cell(p.x), y: cell(p.y) };
      },
      walk(point) {
        resetStick();
        pointer = null;
        goal = point;
        dirty = true;
      },
      cancel() {
        goal = null;
        dirty = true;
      },
    },
  );

  function move(dt, now) {
    let dx = Number(keyDown('right')) - Number(keyDown('left'));
    let dy = Number(keyDown('down')) - Number(keyDown('up'));
    if (steering && (steering.dx || steering.dy)) {
      dx = steering.dx;
      dy = steering.dy;
    }
    if (editor.walking) dx = dy = 0;
    let step = dt * speed;
    if (pointer && now - pointer.start >= 240) {
      pointer.steering = true;
      goal = targetFor(pointer.x, pointer.y);
    }
    if (!dx && !dy && goal) {
      dx = goal.x - player.x;
      dy = goal.y - player.y;
      const len = Math.hypot(dx, dy);
      if (len <= step) {
        step = len;
        goal = null;
        dirty = true;
      }
    }
    const length = Math.hypot(dx, dy);
    const fromX = player.x,
      fromY = player.y;
    if (length) {
      const mx = (dx / length) * step,
        my = (dy / length) * step;
      const next = editor.editing
        ? { x: fromX + mx, y: fromY + my }
        : slide(fromX, fromY, mx, my, editor.blocked);
      player.x = next.x;
      player.y = next.y;
    }
    const travel = Math.hypot(player.x - fromX, player.y - fromY);
    if (travel < 1e-9) {
      // Mode switches reset the frame clock. A zero-time frame is not a wall.
      if (dt > 0 && goal && !editor.walking && !pointer?.steering) {
        goal = null;
        dirty = true;
      }
      if (moving) {
        world.save(player.x, player.y, player.dir);
        moving = false;
        distance = 0;
        dirty = true;
      }
      return;
    }
    if (!moving) guide.classList.add('gone');
    moving = true;
    // Keep the current facing axis close to a diagonal. Tiny pointer movements
    // there should not alternate horizontal and vertical walking sprites.
    const wasSideways = player.dir === 1 || player.dir === 2;
    const sideways = Math.abs(dx) - Math.abs(dy) > (wasSideways ? -0.04 : 0.04) * length;
    player.dir = sideways ? (dx > 0 ? 2 : 1) : dy > 0 ? 0 : 3;
    const oldX = cell(fromX),
      oldY = cell(fromY);
    distance += travel;
    const x = cell(player.x),
      y = cell(player.y);
    if (x === oldX && y === oldY) return;
    // A short diagonal step can enter two tiles in one frame. If both
    // borders cross at exactly the same corner only the diagonal tile counts.
    if (x !== oldX && y !== oldY) {
      const crossX = ((x + oldX) * 0.5 - fromX) / (player.x - fromX);
      const crossY = ((y + oldY) * 0.5 - fromY) / (player.y - fromY);
      if (crossX < crossY - 1e-8) collect(x, oldY, now);
      if (crossY < crossX - 1e-8) collect(oldX, y, now);
    }
    collect(x, y, now);
    world.save(player.x, player.y, player.dir);
  }

  function collect(x, y, now) {
    if (world.visit(x, y) && !reduced) effects.push({ x, y, since: now });
  }

  // Exact exponential follow for a target moving linearly during the frame.
  // The steady-state lead is independent of the frame interval.
  function follow(dt, startX, startY) {
    if (
      dt <= 0 ||
      (startX === player.x && startY === player.y && camera.x === player.x && camera.y === player.y)
    )
      return;
    const k = dt * 12;
    const decay = reduced ? 0 : Math.exp(-k);
    const lag = reduced ? 0 : -Math.expm1(-k) / k;
    camera.x = player.x - ((startX - camera.x) * decay + (player.x - startX) * lag);
    camera.y = player.y - ((startY - camera.y) * decay + (player.y - startY) * lag);
    if (Math.abs(player.x - camera.x) < 0.00001) camera.x = player.x;
    if (Math.abs(player.y - camera.y) < 0.00001) camera.y = player.y;
    dirty = true;
  }

  function render(now) {
    foreground.length = 0;
    const tx = cell(camera.x),
      ty = cell(camera.y);
    const ox = cx + (tx - camera.x) * TILE,
      oy = cy + (ty - camera.y) * TILE;
    // Position and collision are defined at the feet. Upright sprites extend
    // above their ground point while the ground grid stays square.
    const px = cx + (player.x - camera.x) * TILE,
      py = cy + (player.y - camera.y) * TILE;
    for (let j = -halfH; j <= halfH; j++)
      for (let i = -halfW; i <= halfW; i++) {
        const x = tx + i,
          y = ty + j;
        const sx = ox + i * TILE,
          sy = oy + j * TILE;
        if (sx < -24 || sy < -24 || sx >= width + 24 || sy >= height + 24) continue;
        draw(art.tiles[(x + y) & 1], sx - 24, sy - 24);
        const stack = editor.at(x, y);
        if (stack) {
          for (const sprite of stack.below) draw(sprite, sx - 24, sy - 24);
          for (const sprite of stack.above) foreground.push(sprite, sx - 24, sy - 24);
          if (editor.editing && stack.owner) {
            if (stack.empty) draw(stack.owner.fill, sx - 24, sy - 24);
            foreground.push(stack.owner.mark, sx + 8, sy + 8);
            if (stack.blocked) foreground.push(art.blocked, sx - 20, sy - 20);
          }
        }
        // Keep multi-tile artwork readable. The coins underneath can still be collected.
        if (
          stack?.covered ||
          editor.placement.covers(x, y) ||
          editor.selection.covers(x, y) ||
          !world.hasCoin(x, y) ||
          (Math.abs(px - sx) < 7 && Math.abs(py - sy) < 6)
        )
          continue;
        // Desynchronise glints, so the entire grid never flashes at once.
        const seed = ((Math.imul(x, 17911) ^ Math.imul(y, 57947)) >>> 0) % 6317;
        const beat = reduced ? 1200 : (now + seed) % 6300;
        const offset = reduced ? 0 : Math.sin((now + seed) / 470);
        const frame = beat < 360 ? Math.floor(beat / 60) : 0;
        draw(art.coinShadow, sx - 7, sy + 1);
        draw(art.coins[frame], sx - 7, sy - 17 + offset);
        if (frame === 3 || frame === 4) draw(art.sparkle, sx + 3, sy - 18 + offset);
      }
    // During continuous steering there is no fixed destination to highlight.
    if (goal && !pointer?.steering) {
      const gx = ox + (cell(goal.x) - tx) * TILE,
        gy = oy + (cell(goal.y) - ty) * TILE;
      draw(art.focus, gx - 24, gy - 24);
    }
    draw(art.footShadow, px - 16, py - 5);
    const pose = moving ? [1, 0, 1, 2][Math.floor(distance * 3) & 3] : 1;
    draw(art.hero[player.dir * 3 + pose], px - 24, py - 46);
    for (let i = 0; i < foreground.length; i += 3) draw(foreground[i], foreground[i + 1], foreground[i + 2]);
    const marker = editor.marker();
    if (marker) draw(marker.image, ox + (marker.x - tx) * TILE - 24, oy + (marker.y - ty) * TILE - 24);
    for (let i = effects.length - 1; i >= 0; i--) {
      const { x, y, since } = effects[i];
      const t = (now - since) / 410;
      if (t >= 1) {
        effects.splice(i, 1);
        continue;
      }
      const sx = ox + (x - tx) * TILE,
        sy = oy + (y - ty) * TILE;
      if (t < 0.58) {
        for (const side of [-1, 1]) draw(art.sparkle, sx + side * (8 + t * 15) - 3, sy - 7 - t * 14);
      }
      if (i === effects.length - 1) draw(art.plus, px + 16, py - 34 - 17 * t);
    }
    screen.present();
    editor.placement.project(ox, oy, tx, ty, zoom, toolTop);
    editor.selection.project(ox, oy, tx, ty, zoom);
    dirty = false;
  }
  function tick(now) {
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.08) : 0;
    lastTime = now;
    const startX = player.x,
      startY = player.y;
    move(dt, now);
    editor.tick();
    follow(dt, startX, startY);
    zoomView(dt);
    weather.tick(now);
    if (world.total !== previousTotal) {
      displayTotal(world.total, !reduced && previousTotal >= 0 && world.total > previousTotal);
      previousTotal = world.total;
      dirty = true;
    }
    if (dirty || moving || effects.length || (!reduced && now - lastDraw > 65)) {
      render(now);
      lastDraw = now;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
start().catch((err) => {
  console.error(err);
  document.getElementById('warning').hidden = false;
});
