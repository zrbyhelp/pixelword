import {
  cell,
  defaults,
  custom,
  layerTitle,
  costOf,
  validLayer,
  planStamp,
  rangeError,
  inReach,
} from './tiles.js';
import { areaTitles, isBarrier, needsMaterial, landing, planArea } from './areas.js';
import { actor, layoutFor } from './layer-order.js';
import { layerDrag } from './layer-drag.js';
import { createSelection } from './selection.js';
import { baseId, catalog, titleOf, turn, shapeFor, pieceOf, usesTarget } from './catalog.js';
import { createPalette } from './palette.js';
import { createPlacement } from './placement.js';
import { importTile, materialImage, surface } from './materials.js';
import { mapStorage } from './tile-store.js';

const $ = (id) => document.getElementById(id);
const icon = (path) =>
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="' + path + '"/></svg>';
const eye = icon('M1 9h2V7h2V5h10v2h2v2h2v3h-2v2h-2v2H5v-2H3v-2H1zm5-2v2H4v3h2v2h8v-2h2V9h-2V7zm2 1h4v5H8z');
const closed = icon('M1 8h2v2h3v2h8v-2h3V8h2v4h-3v2h2v2h-3v-2h-4v3H9v-3H5v2H2v-2h2v-2H1z');
const stock = catalog.size.toLocaleString('zh-CN') + ' 件素材';
const touch = matchMedia('(pointer: coarse)');

export function setupEditor(world, player, art, stop, redraw, refreshAtlas, navigation) {
  const play = $('play-mode'),
    edit = $('edit-mode'),
    tools = $('tile-tools'),
    paint = $('paint');
  const toggle = $('layers-toggle'),
    layers = $('layers'),
    list = $('layer-list');
  const note = $('tile-message'),
    input = $('tile-upload');
  const playLabel = $('field').getAttribute('aria-label');
  const map = mapStorage(() => sync(true));
  const columns = new Map(),
    materials = new Map(),
    levels = new Set(defaults),
    hidden = new Set();
  const placement = createPlacement();
  let layout = layoutFor();
  const sorting = layerDrag(list, saveLayout, renderLayers);
  const palette = createPalette(choose, (e) => aimAt(e, true));
  let editing = false,
    busy = false,
    loading = false,
    ready = false,
    unavailable = false;
  let x = cell(player.x),
    y = cell(player.y),
    region = '',
    cursor = 0;
  let active = 'b0',
    brush,
    target = null,
    pending = null,
    plan = null,
    drag = null,
    pinned = false,
    ghost,
    preview,
    lastBalance = -1,
    generation = 0;
  let notice = null,
    noticeTimer;
  const get = (x, y) => columns.get(x)?.get(y);
  const selection = createSelection(get);
  const destination = () => (selection.area ? landing(selection.area, { x, y }) : (target ?? { x, y }));
  const locked = () => busy || Boolean(pending);

  function material(id) {
    if (!materials.has(id)) {
      const image = materialImage(id);
      const sprite = art.addMaterial(id, image);
      materials.set(id, { image, sprite });
      refreshAtlas();
    }
    return materials.get(id);
  }
  function thumbnail(id) {
    const canvas = surface();
    canvas.getContext('2d').drawImage(material(id).image, 0, 0);
    return canvas;
  }
  function stack(tile, previewing = false) {
    const values = previewing ? { ...tile?.layers, [active]: brush } : tile.layers;
    const below = [],
      above = [];
    const owner = tile && art.owners[tile.mine ? 'mine' : 'other'];
    const empty = !Object.values(values).some(Boolean);
    let covered = false;
    let group = below;
    for (const name of layout.order) {
      if (name === actor) {
        group = above;
        continue;
      }
      if (hidden.has(name) || !values[name]) continue;
      if (pieceOf(values[name])?.multi) covered = true;
      const sprite = previewing && name === active ? ghost : material(values[name]).sprite;
      group.push(sprite);
    }
    return { below, above, owner, empty, covered, blocked: !!tile?.blocked };
  }
  function rebuild() {
    for (const rows of columns.values()) for (const tile of rows.values()) tile.stack = stack(tile);
    redraw();
  }
  function receive(tile) {
    if (!tile || (get(tile.x, tile.y)?.revision ?? 0) >= tile.revision) return false;
    if (!columns.has(tile.x)) columns.set(tile.x, new Map());
    for (const key of Object.keys(tile.layers)) if (validLayer(key)) levels.add(key);
    tile.stack = stack(tile);
    columns.get(tile.x).set(tile.y, tile);
    return true;
  }
  function remember(result) {
    const count = levels.size;
    if (Number.isSafeInteger(result.spent)) world.spent = Math.max(world.spent, result.spent);
    let changed = receive(result.tile);
    for (const tile of result.tiles ?? []) changed = receive(tile) || changed;
    if (result.layout && result.layout.revision >= layout.revision) {
      for (const id of result.layout.order) if (validLayer(id)) levels.add(id);
    }
    const incoming = result.layout?.revision >= layout.revision ? result.layout : layout;
    const next = layoutFor(incoming, levels);
    const different = next.order.join() !== layout.order.join();
    layout = next;
    if (different) {
      // A held handle still represents the previous order. Never submit that
      // order under the revision we just received from another player.
      if (sorting.active) {
        sorting.cancel();
        status('图层顺序已变化，请重新拖动。', 'error');
      }
      rebuild();
      changed = true;
    }
    if (changed) redraw();
    return changed || count !== levels.size;
  }
  async function sync(force = false) {
    if (loading || busy || (document.hidden && !force)) return;
    loading = true;
    const rx = Math.round(x / 128) * 128,
      ry = Math.round(y / 128) * 128,
      next = rx + ',' + ry;
    try {
      const response = await map.send({ action: 'read', x: rx, y: ry, since: next === region ? cursor : 0 });
      if (response.error) throw new Error(response.error);
      const previous = get(x, y);
      const changed = remember(response);
      if (
        ready &&
        editing &&
        !busy &&
        !selection.area &&
        previous !== get(x, y) &&
        brush !== undefined &&
        !usesTarget(brush)
      ) {
        brush = undefined;
        status(
          previous?.mine && !get(x, y)?.mine
            ? '这格已被接手，请重新选择瓦片。'
            : '这格已更新，请重新选择瓦片。',
          'error',
        );
      }
      cursor = response.cursor ?? 0;
      region = next;
      const refresh = changed || !ready || unavailable;
      ready = true;
      unavailable = false;
      if (refresh && editing) update();
    } catch {
      unavailable = true;
      if (editing) update();
    } finally {
      loading = false;
    }
  }
  const status = (text, kind = '') => {
    clearTimeout(noticeTimer);
    notice = text ? { text, kind } : null;
    if (text)
      noticeTimer = setTimeout(() => {
        notice = null;
        if (editing) update();
      }, 3000);
  };

  function showLayers(value) {
    if (!value) sorting.cancel();
    layers.hidden = !value;
    toggle.setAttribute('aria-expanded', String(value));
    if (value) {
      layers.style.setProperty('--space', Math.max(60, tools.getBoundingClientRect().top - 20) + 'px');
      renderLayers();
    }
  }
  function selectLayer(id) {
    if (!editing || locked()) return;
    active = id;
    if (hidden.delete(id)) rebuild();
    showLayers(false);
    if (!usesTarget(brush) && !selection.area) brush = undefined;
    status('');
    update();
  }
  function renderLayers() {
    if (sorting.active) return;
    list.replaceChildren();
    const point = destination();
    const current = get(point.x, point.y)?.layers ?? {};
    function layerRow(id) {
      const label = layerTitle(id);
      const isHidden = hidden.has(id);
      const row = document.createElement('div');
      row.dataset.id = id;
      row.className = 'layer-row' + (id === active ? ' selected' : '') + (isHidden ? ' muted' : '');
      const pick = document.createElement('button');
      pick.className = 'layer-select';
      pick.dataset.layer = id;
      pick.setAttribute('aria-pressed', String(id === active));
      pick.setAttribute('aria-label', label);
      const thumb = current[id] ? thumbnail(current[id]) : document.createElement('span');
      if (!current[id]) thumb.className = 'slot-empty';
      pick.append(thumb, document.createTextNode(label));
      pick.onclick = () => selectLayer(id);
      const see = document.createElement('button');
      see.className = 'eye';
      see.title = (isHidden ? '显示' : '隐藏') + label + '（仅编辑时）';
      see.setAttribute('aria-label', (isHidden ? '显示' : '隐藏') + label);
      see.innerHTML = isHidden ? closed : eye;
      see.onclick = () => {
        if (locked()) return;
        if (isHidden) hidden.delete(id);
        else hidden.add(id);
        status('');
        rebuild();
        update();
      };
      const handle = sorting.handle(row, label);
      handle.disabled = pick.disabled = see.disabled = locked() || !ready;
      row.append(handle, pick, see);
      list.append(row);
    }
    for (const id of [...layout.order].reverse()) {
      if (id !== actor) {
        layerRow(id);
        continue;
      }
      const divider = document.createElement('div');
      divider.id = 'divider';
      divider.dataset.id = actor;
      divider.textContent = '人物';
      list.append(divider);
    }
    $('add-below').disabled = $('add-above').disabled = locked() || !ready;
  }
  async function saveLayout(order, focus) {
    if (!editing || locked() || !ready) {
      renderLayers();
      return;
    }
    busy = true;
    update();
    try {
      const result = await map.send({
        action: 'order',
        order,
        mode: 'edit',
        x,
        y,
        revision: layout.revision,
      });
      remember(result);
      status(result.error ?? '图层顺序已保存。', result.error ? 'error' : 'ok');
    } catch {
      status('图层排序保存失败，正在重新同步。', 'error');
      unavailable = true;
    } finally {
      busy = false;
      update();
      if (focus && !layers.hidden) list.querySelector('[data-id="' + focus + '"] .layer-handle')?.focus();
      if (unavailable) sync(true);
    }
  }
  function addLayer(side) {
    if (!editing || locked()) return;
    const next = 1 + Math.max(...[...levels].filter((id) => id[0] === side).map((id) => Number(id.slice(1))));
    const id = side + next;
    levels.add(id);
    layout = layoutFor(layout, levels);
    selectLayer(id);
    status('已选中' + layerTitle(id) + '，铺设后保存此层。');
    update();
  }
  toggle.onclick = () => showLayers(layers.hidden);
  $('close-layers').onclick = () => showLayers(false);
  $('add-above').onclick = () => addLayer('a');
  $('add-below').onclick = () => addLayer('b');
  document.addEventListener('pointerdown', (event) => {
    if (!layers.hidden && !layers.contains(event.target) && !toggle.contains(event.target)) showLayers(false);
  });

  function selectBrush(id) {
    brush = id;
    if (brush && !usesTarget(brush)) {
      ghost = art.previewMaterial(materialImage(brush));
      refreshAtlas();
    }
    if (hidden.delete(active)) rebuild();
    status('');
    update();
  }
  function choose(id, dragging = false) {
    if (!editing || locked()) return;
    showLayers(false);
    target = drag = null;
    pinned = false;
    const same = baseId(brush) === id && (!selection.area || needsMaterial(selection.op));
    if (usesTarget(id)) selection.reset();
    else if (selection.area && id === null) selection.tool('erase');
    else if (selection.area && id !== undefined && !needsMaterial(selection.op)) selection.tool('paint');
    selectBrush(same ? (dragging ? brush : undefined) : id);
  }
  function rotate(mirror) {
    if (!editing || locked()) return;
    if (selection.area && selection.op === 'paste') {
      selection.rotate(mirror);
      status('');
      update();
      return;
    }
    if (!brush || (selection.area && !needsMaterial(selection.op))) return;
    const next = turn(brush, mirror);
    if (!usesTarget(next)) target = null;
    selectBrush(next);
  }
  $('rotate').onclick = () => rotate(false);
  $('flip').onclick = () => rotate(true);

  function aimAt(e, pin) {
    if (!editing || locked() || !usesTarget(brush)) return;
    const point = navigation.locate(e);
    pinned = pin;
    if (point.x === target?.x && point.y === target?.y) return;
    target = point;
    status('');
    update();
  }
  function cancelWalk() {
    if (!pending) return;
    pending = null;
    navigation.cancel();
    status('已取消，地图未修改。');
    update();
  }
  function cancelPreview() {
    if (!editing || busy) return;
    cancelWalk();
    if (selection.area) {
      selection.reset();
      drag = null;
      status('');
      update();
    } else if (brush !== undefined) choose(undefined);
  }
  $('cancel-stamp').onclick = $('area-clear').onclick = cancelPreview;

  function changeTool(op) {
    if (!editing || locked() || !selection.area) return;
    if (op === 'paste' && !selection.hasCopy) return;
    if (needsMaterial(op) && brush === null) brush = undefined;
    selection.tool(op);
    if (!isBarrier(op) && hidden.delete(active)) rebuild();
    status('');
    update();
  }
  function copySelection() {
    if (!editing || locked() || !selection.area || $('area-copy').disabled) return;
    if (selection.copy(active)) {
      selection.tool('paste');
      status('已复制当前层，点地图选择粘贴区域的左上角。', 'ok');
    } else status('选区当前层是空的。', 'error');
    update();
  }
  function startPaste() {
    if (!editing || locked() || !selection.hasCopy) return;
    if (usesTarget(brush)) choose(undefined);
    if (!selection.area) selection.begin({ x, y }, false);
    changeTool('paste');
  }
  $('area-copy').onclick = copySelection;
  for (const button of $('area-bar').querySelectorAll('[data-op]'))
    button.onclick = () => changeTool(button.dataset.op);
  // A drag only positions the shadow. A separate click confirms the exact
  // displayed footprint and price. Touch users tap to aim, then tap to place.
  function pointerDown(e) {
    if (!editing) return;
    if (locked() || !e.isPrimary || e.button !== 0) return true;
    if (e.shiftKey && usesTarget(brush)) choose(undefined);
    const p = navigation.locate(e);
    if (!usesTarget(brush)) {
      drag = { id: e.pointerId, selecting: true };
      if (!selection.area && brush === null) selection.tool('erase');
      selection.begin(p, e.shiftKey);
      status('');
      update();
      return;
    }
    const onPreview = pinned && placement.covers(p.x, p.y);
    const discrete = pinned || e.pointerType === 'touch';
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      confirm: !discrete || onPreview,
      origin: destination(),
      start: p,
    };
    if (!discrete || !onPreview) {
      aimAt(e, discrete);
      drag.origin = destination();
    }
    return true;
  }
  function pointerMove(e) {
    if (!editing || locked() || !e.isPrimary) return;
    if (drag?.selecting && drag.id === e.pointerId) {
      if (
        document.elementFromPoint(e.clientX, e.clientY) === $('field') &&
        selection.aim(navigation.locate(e))
      ) {
        status('');
        update();
      }
      return;
    }
    if (!usesTarget(brush)) return;
    if (drag?.id === e.pointerId) {
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.moved = true;
      pinned = true;
      if (document.elementFromPoint(e.clientX, e.clientY) !== $('field')) return;
      const pos = navigation.locate(e);
      const tx = drag.origin.x + pos.x - drag.start.x,
        ty = drag.origin.y + pos.y - drag.start.y;
      if (target?.x !== tx || target?.y !== ty) {
        target = { x: tx, y: ty };
        status('');
        update();
      }
    } else if (!pinned && !drag && e.pointerType === 'mouse' && !e.buttons) aimAt(e, false);
  }
  function pointerUp(e) {
    if (e.pointerId !== drag?.id) return;
    const { moved, confirm, selecting } = drag;
    drag = null;
    if (selecting) {
      update();
      return;
    }
    if (
      e.type === 'pointerup' &&
      !moved &&
      confirm &&
      document.elementFromPoint(e.clientX, e.clientY) === $('field')
    )
      commit();
  }

  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || !editing || locked()) return;
    const token = ++generation;
    try {
      const id = await importTile(file);
      if (token !== generation || !editing || locked()) return;
      palette.setUpload(id);
      try {
        localStorage.setItem('pixelword.brush.v1', id);
      } catch {}
      brush = undefined;
      choose(id);
    } catch (error) {
      if (token === generation && editing && !locked()) {
        choose(undefined);
        status(error.message, 'error');
        update();
      }
    }
  };

  function update() {
    const area = selection.area,
      op = selection.op;
    const stamp = usesTarget(brush),
      single = !stamp && !area;
    const point = destination(),
      origin = { x, y };
    const tile = get(point.x, point.y),
      values = tile?.layers ?? {};
    const shape = stamp && shapeFor(brush);
    navigation.frame(shape || null);
    plan = stamp
      ? planStamp({ ...point, brush, layer: active }, get)
      : area
        ? planArea(selection.request(active, brush), get)
        : null;
    const far = !!(area || stamp) && (!plan || plan.cells.some((part) => !inReach(part, origin)));
    if (
      pending &&
      (!plan ||
        unavailable ||
        plan.stale ||
        far ||
        plan.cost !== pending.cost ||
        plan.cells.length !== pending.revisions.length ||
        plan.cells.some((part, i) => part.revision !== pending.revisions[i]))
    ) {
      pending = null;
      navigation.cancel();
      status(unavailable ? '地图暂不可用，已取消操作。' : '范围内的瓦片已变化，请重新确认。', 'error');
    }
    const missing = area ? needsMaterial(op) && !brush : brush === undefined;
    const price = single ? costOf(tile) : (plan?.cost ?? 0);
    const same = !missing && (single ? (values[active] ?? null) === brush : plan?.same);
    const invisible = hidden.has(active) && !(area && isBarrier(op));
    const canPreview = !missing && !same && !invisible;
    preview = canPreview && single ? stack(tile, true) : null;
    const short = world.total < price && canPreview;
    const invalid = short || unavailable || far || Boolean(plan?.stale);
    if (stamp && canPreview && editing) placement.show({ ...point, brush }, price, invalid);
    else placement.hide();
    selection.show(invisible ? null : plan, origin, invalid, locked(), far, drag?.selecting);
    const erasing = area ? op === 'erase' : brush === null;
    const action = area ? areaTitles[op] : stamp ? '放置' : erasing ? '擦除' : '铺设';
    const activeBrush = area && !needsMaterial(op) ? (erasing ? null : undefined) : brush;
    $('field').classList.toggle('placing', stamp && editing && !locked());
    $('tile-position').textContent = area
      ? '选区 ' + area.w + '×' + area.h
      : (stamp ? '落点' : '脚下') + ' (' + point.x + ', ' + point.y + ')';
    const owner = $('tile-owner');
    const mixed = area && plan?.cells.some((p) => p.current?.mine !== tile?.mine);
    owner.textContent = !ready ? '同步中' : mixed ? '混合' : tile?.mine ? '我的' : tile ? '别人的' : '无主';
    owner.className = mixed ? 'mixed' : tile?.mine ? 'mine' : tile ? 'other' : 'unowned';
    toggle.setAttribute('aria-label', '图层 · ' + layerTitle(active));
    $('layer-name').textContent = layerTitle(active);
    $('brush-name').textContent = area
      ? missing
        ? '请选择素材'
        : same
          ? '已选 ' + area.w * area.h + ' 格'
          : (needsMaterial(op) ? titleOf(brush) : action) + ' · ' + (plan?.count ?? 0) + ' 格'
      : stamp
        ? titleOf(brush) + ' · ' + shape.w + '×' + shape.h
        : canPreview
          ? '预览 · ' + titleOf(brush)
          : values[active]
            ? '当前 · ' + titleOf(values[active])
            : '当前为空';
    $('directions').hidden = !activeBrush && !(area && op === 'paste');
    $('cancel-stamp').hidden = !stamp;
    $('cancel-stamp').disabled = busy;
    $('rotate').disabled = $('flip').disabled = locked();
    paint.disabled = !pending && (!editing || !ready || busy || !canPreview || invalid);
    let label = action + (price ? ' · ' + price + ' PX' : '');
    if (same) label = area ? '无需修改' : erasing ? '此层为空' : stamp ? '已放置' : '已铺设';
    if (missing) label = area ? '选择素材' : '选择瓦片';
    if (invisible) label = '此层已隐藏';
    if (plan?.stale) label = '请重新复制';
    if (far) label = '超出 15 格';
    if (busy) label = '保存中…';
    if (unavailable) label = '未连接';
    if (pending) label = '取消前往';
    paint.textContent = label;
    paint.title = pending
      ? '取消本次操作（Esc）'
      : single
        ? '确认脚下这一格（空格键）'
        : '走到落点并' + action + '（空格键）';
    palette.setState(activeBrush, locked());
    play.disabled = edit.disabled = busy;
    toggle.disabled = locked();
    let text = stock + ' · 点选或拖动框选 · 15 格内编辑';
    if (area) {
      const stats = area.w * area.h + ' 格 · ' + (plan?.count ?? 0) + ' 格会修改';
      const hints = {
        paint: '铺满当前层',
        empty: '只填当前层的空格',
        edge: '只铺选区四周',
        erase: '只擦当前层，保留阻挡',
        block: '整格阻挡，游玩时不能通过',
        allow: '解除整格阻挡',
        paste: '点选左上角，跳过空白',
      };
      text = stats + ' · ' + hints[op];
      if (missing)
        text =
          area.w * area.h +
          ' 格 · ' +
          (op === 'paint' ? '选素材铺设，或设置阻挡' : hints[op] + '，请选择素材');
      else if (same) text = op === 'paste' ? '点击目标左上角后确认粘贴' : '选区无需修改 · ' + hints[op];
      else if (innerWidth >= 760) text += ' · 确认后自动前往';
    } else if (stamp) {
      const brief = plan.cells.length + ' 格';
      text = brief + ' · 拖动调整位置，点击' + (pinned ? '影子' : '地图') + '自动走到落点放置';
      if (touch.matches)
        text = brief + (pinned ? ' · 拖动可调整，点影子走过去放置' : ' · 点地图选落点，再点影子放置');
      if (same) text = '这里已放置相同素材，移动影子可更换落点';
      else if (innerWidth >= 720) text += ' · R 旋转 · F 翻转';
    } else if (brush !== undefined) {
      text = '按空格确认 · 拖动框选 · R 旋转 · F 翻转';
      if (custom(brush)) text = '再次点击自定义可更换 48×48 PNG';
      if (erasing) text = '只擦除选中层，保留其他图层、阻挡和所有权';
      if (!tile && !same) text = '花 1 PX 取得整格 · 拖动可批量铺设';
      if (tile && !tile.mine && !same) text = '花 1 PX 接手这格并' + action + '，其他图层保留';
      if (same) text = '切换材质或走到下一格继续编辑';
    }
    if (!area && !tile && !world.total && brush === undefined) text = '拖动框选 · 走到有金币的格子拾取 1 PX';
    if (invisible) text = '当前层已隐藏，选择素材可重新显示';
    if (short) text = '还差 ' + (price - world.total) + ' PX，移动人物可拾取金币';
    if (plan?.stale) text = '复制内容已改变，请重新复制。';
    if (far) text = rangeError;
    if (pending)
      text =
        '正在前往落点 · 到达后' +
        action +
        (area ? plan.count + ' 格' : titleOf(brush)) +
        (price ? ' · ' + price + ' PX' : '');
    if (activeBrush && !same && !locked() && !invalid && !notice && innerWidth <= 620)
      text = titleOf(brush) + ' · ' + text;
    if (unavailable) text = '地图暂不可用，正在重试。';
    note.textContent = notice?.text ?? text;
    note.dataset.kind = notice?.kind ?? (invalid ? 'error' : '');
    if (!layers.hidden) renderLayers();
    lastBalance = world.total;
    redraw();
  }

  function setMode(value) {
    if (busy || editing === value || document.querySelector('dialog[open]')) return;
    stop();
    generation++;
    editing = value;
    brush = undefined;
    target = drag = pending = preview = plan = null;
    pinned = false;
    placement.hide();
    selection.reset();
    selection.clearClipboard();
    navigation.frame(null);
    $('field').classList.remove('placing');
    status('');
    showLayers(false);
    if (hidden.size) {
      hidden.clear();
      rebuild();
    }
    document.body.classList.toggle('editing', value);
    $('field').setAttribute(
      'aria-label',
      value
        ? '像素地图编辑。点选单格或拖动框选，按 WASD、方向键或使用摇杆移动，确认后自动走到落点。'
        : playLabel,
    );
    play.setAttribute('aria-pressed', String(!value));
    edit.setAttribute('aria-pressed', String(value));
    tools.hidden = !value;
    if (!value) paint.disabled = true;
    if (value) {
      palette.home();
      update();
      sync(true);
    }
    redraw();
  }
  function commit() {
    if (!editing || paint.disabled || locked() || document.querySelector('dialog[open]')) return;
    showLayers(false);
    if (plan) {
      const point = destination();
      if (!selection.area) target = point;
      pinned = true;
      pending = {
        ...(selection.area ? selection.request(active, brush) : { action: 'stamp', layer: active, brush }),
        ...point,
        origin: { x, y },
        cost: plan.cost,
        revisions: plan.cells.map((part) => part.revision),
      };
      status('');
      navigation.walk(point);
      update();
      return;
    }
    if (cell(player.x) !== x || cell(player.y) !== y) return;
    save({ action: 'paint', x, y, layer: active, brush, revision: get(x, y)?.revision ?? 0 });
  }

  async function save(operation) {
    // Snapshot the feet and wallet without clearing held movement keys.
    const request = { ...operation, mode: 'edit', px: player.x, py: player.y, earned: world.collected };
    world.save(player.x, player.y, player.dir);
    world.flush();
    const stamp = request.action === 'stamp';
    const batch = request.action === 'batch';
    busy = true;
    generation++;
    update();
    try {
      const result = await map.send(request);
      remember(result);
      if (result.error) {
        if (!stamp && !batch) brush = undefined;
        status(result.error, 'error');
      } else {
        const message = batch
          ? (request.op === 'allow' ? '已解除阻挡' : '已' + areaTitles[request.op]) +
            ' · ' +
            result.tiles.length +
            ' 格'
          : stamp
            ? '已放置' + titleOf(request.brush)
            : request.brush === null
              ? '已擦除'
              : '已铺设' + titleOf(request.brush);
        if (stamp) {
          target = drag = null;
          brush = undefined;
          pinned = false;
        }
        if (batch && request.op === 'paste') {
          brush = undefined;
          selection.tool('paint');
        }
        status(message + (result.cost ? ' · −' + result.cost + ' PX' : ''), 'ok');
      }
    } catch {
      status('未能确认保存结果，正在重新同步。', 'error');
      unavailable = true;
    } finally {
      busy = false;
      update();
      if (unavailable) sync(true);
    }
  }
  paint.onclick = () => (pending ? cancelWalk() : commit());
  play.onclick = () => setMode(false);
  edit.onclick = () => setMode(true);
  window.addEventListener('keydown', (e) => {
    if (sorting.active) {
      if (e.code === 'Escape') {
        e.preventDefault();
        sorting.cancel();
      }
      return;
    }
    if (
      editing &&
      !locked() &&
      e.target.tagName !== 'INPUT' &&
      !e.isComposing &&
      !e.altKey &&
      !document.querySelector('dialog[open]')
    ) {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC' && selection.area) {
        e.preventDefault();
        if (!e.repeat) copySelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV' && selection.hasCopy) {
        e.preventDefault();
        if (!e.repeat) startPaste();
        return;
      }
      if (e.code === 'Delete' && selection.area) {
        e.preventDefault();
        if (!e.repeat) changeTool('erase');
        return;
      }
    }
    if (
      e.target.tagName === 'INPUT' ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.isComposing ||
      document.querySelector('dialog[open]')
    )
      return;
    if (e.code === 'KeyE') {
      e.preventDefault();
      if (!e.repeat) setMode(!editing);
    } else if (editing && !$('directions').hidden && (e.code === 'KeyR' || e.code === 'KeyF')) {
      e.preventDefault();
      if (!e.repeat) rotate(e.code === 'KeyF');
    } else if (editing && e.code === 'Escape') {
      e.preventDefault();
      if (!layers.hidden) showLayers(false);
      else if (brush !== undefined || selection.area) cancelPreview();
      else setMode(false);
    } else if (
      editing &&
      layers.hidden &&
      e.code === 'Space' &&
      (e.target === document.body ||
        e.target.id === 'field' ||
        e.target === paint ||
        e.target.closest?.('#directions, .swatch[aria-pressed=true]') ||
        ((usesTarget(brush) || selection.area) && tools.contains(e.target)))
    ) {
      e.preventDefault();
      if (!e.repeat) commit();
    }
  });
  function tick() {
    const nextX = cell(player.x),
      nextY = cell(player.y);
    if (nextX !== x || nextY !== y) {
      x = nextX;
      y = nextY;
      if (editing) {
        status('');
        update();
      }
      if (!map.local && Math.round(x / 128) * 128 + ',' + Math.round(y / 128) * 128 !== region) sync();
    } else if (editing && world.total !== lastBalance) update();
    if (pending && Math.hypot(player.x - pending.x, player.y - pending.y) < 1e-6) {
      const request = pending;
      pending = null;
      navigation.cancel();
      save(request);
    }
  }
  window.addEventListener('focus', () => sync(true));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync(true);
  });
  if (!map.local) setInterval(() => sync(), 2500);
  sync(true);
  return {
    tick,
    pointerDown,
    pointerMove,
    pointerUp,
    cancelPreview,
    cancelWalk,
    placement,
    selection,
    blocked(tx, ty) {
      return !!get(tx, ty)?.blocked;
    },
    get walking() {
      return Boolean(pending);
    },
    get selecting() {
      return !!drag?.selecting;
    },
    get editing() {
      return editing;
    },
    get busy() {
      return busy;
    },
    at(tx, ty) {
      if (preview && tx === x && ty === y) return preview;
      return get(tx, ty)?.stack;
    },
    marker() {
      if (!editing || selection.area) return null;
      return { x, y, image: brush === null ? art.remove : art.select };
    },
  };
}
