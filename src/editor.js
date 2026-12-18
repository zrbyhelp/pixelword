import { cell, defaults, tileNames, custom, layerOrder, layerTitle, costOf, validLayer } from './tiles.js';
import { importTile, materialImage, surface } from './materials.js';
import { mapStorage } from './tile-store.js';

const $ = (id) => document.getElementById(id);
const icon = (path) =>
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="' + path + '"/></svg>';
const eye = icon('M1 9h2V7h2V5h10v2h2v2h2v3h-2v2h-2v2H5v-2H3v-2H1zm5-2v2H4v3h2v2h8v-2h2V9h-2V7zm2 1h4v5H8z');
const closed = icon('M1 8h2v2h3v2h8v-2h3V8h2v4h-3v2h2v2h-3v-2h-4v3H9v-3H5v2H2v-2h2v-2H1z');
const upload = icon('M8 2h4v2h2v2h2v2h-4v5H8V8H4V6h2V4h2zM2 12h2v4h12v-4h2v6H2z');
const eraser = icon('M11 2h3l5 5v3l-6 6h5v2H5l-4-4v-3zm-5 7-3 3v1l3 3h4l1-2z');
const titleOf = (id) => (id === null ? '擦除' : (tileNames[id] ?? '自定义'));
const compare = (a, b) => layerOrder(b, a);

export function setupEditor(world, player, art, stop, redraw, refreshAtlas) {
  const play = $('play-mode'),
    edit = $('edit-mode'),
    tools = $('tile-tools'),
    paint = $('paint');
  const toggle = $('layers-toggle'),
    layers = $('layers'),
    list = $('layer-list'),
    palette = $('palette');
  const note = $('tile-message'),
    input = $('tile-upload');
  const map = mapStorage(() => sync(true));
  const columns = new Map(),
    materials = new Map(),
    levels = new Set(defaults),
    hidden = new Set();
  const brushes = new Map();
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
    uploaded,
    ghost,
    preview,
    lastBalance = -1,
    generation = 0;
  let notice = null,
    noticeTimer;
  const get = (x, y) => columns.get(x)?.get(y);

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
    for (const name of Object.keys(values).sort(layerOrder)) {
      if (hidden.has(name) || !values[name]) continue;
      const sprite = previewing && name === active ? ghost : material(values[name]).sprite;
      (name[0] === 'a' ? above : below).push(sprite);
    }
    return { below, above, owner, empty };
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
    for (const name of result.levels ?? []) if (validLayer(name)) levels.add(name);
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
      if (ready && editing && !busy && previous !== get(x, y) && brush !== undefined) {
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
    layers.hidden = !value;
    toggle.setAttribute('aria-expanded', String(value));
    if (value) renderLayers();
  }
  function selectLayer(id) {
    if (!editing || busy) return;
    active = id;
    if (hidden.delete(id)) rebuild();
    showLayers(false);
    brush = undefined;
    status('');
    update();
  }
  function renderLayers() {
    list.replaceChildren();
    const current = get(x, y)?.layers ?? {};
    function layerRow(id) {
      const label = layerTitle(id);
      const isHidden = hidden.has(id);
      const row = document.createElement('div');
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
        if (busy) return;
        if (isHidden) hidden.delete(id);
        else hidden.add(id);
        status('');
        rebuild();
        update();
      };
      row.append(pick, see);
      list.append(row);
    }
    const ordered = [...levels].sort(compare);
    ordered.filter((id) => id[0] === 'a').forEach(layerRow);
    const divider = document.createElement('div');
    divider.id = 'divider';
    divider.textContent = '人物';
    list.append(divider);
    ordered.filter((id) => id[0] === 'b').forEach(layerRow);
  }
  function addLayer(side) {
    if (!editing || busy) return;
    const next = 1 + Math.max(...[...levels].filter((id) => id[0] === side).map((id) => Number(id.slice(1))));
    const id = side + next;
    levels.add(id);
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

  function choose(id) {
    if (!editing || busy) return;
    showLayers(false);
    brush = brush === id ? undefined : id;
    if (brush) {
      ghost = art.previewMaterial(material(brush).image);
      refreshAtlas();
    }
    if (hidden.delete(active)) rebuild();
    status('');
    update();
  }
  function swatch(key, label, graphic) {
    const button = document.createElement('button');
    button.className = 'swatch' + (graphic ? ' utility' : '');
    button.dataset.brush = key;
    button.title = label;
    const frame = document.createElement('span');
    frame.className = 'brush-icon cut';
    if (graphic) frame.innerHTML = graphic;
    else frame.append(thumbnail(key));
    const caption = document.createElement('span');
    caption.textContent = label;
    button.append(frame, caption);
    button.onclick = () => {
      if (key === 'upload') {
        if (!uploaded || brush === uploaded) input.click();
        else choose(uploaded);
      } else choose(key === 'erase' ? null : key);
    };
    palette.append(button);
    brushes.set(key, button);
  }
  function showUploaded(id) {
    uploaded = id;
    const button = brushes.get('upload');
    const frame = button.firstElementChild;
    frame.classList.add('custom-icon');
    frame.querySelector('canvas')?.remove();
    frame.prepend(thumbnail(id));
    button.lastElementChild.textContent = '自定义';
    button.title = '选择自定义瓦片，再点一次更换 48×48 PNG';
  }
  function createPalette() {
    for (const [id, name] of Object.entries(tileNames)) swatch(id, name);
    swatch('upload', '导入', upload);
    brushes.get('upload').title = '导入一张 48×48 PNG 瓦片';
    swatch('erase', '擦除', eraser);
    try {
      const id = localStorage.getItem('pixelword.brush.v1');
      if (custom(id)) showUploaded(id);
    } catch {}
  }
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || !editing || busy) return;
    const token = ++generation;
    try {
      const id = await importTile(file);
      if (token !== generation || !editing || busy) return;
      showUploaded(id);
      try {
        localStorage.setItem('pixelword.brush.v1', id);
      } catch {}
      brush = undefined;
      choose(id);
    } catch (error) {
      if (token === generation && editing) {
        brush = undefined;
        status(error.message, 'error');
        update();
      }
    }
  };

  function update() {
    const tile = get(x, y),
      values = tile?.layers ?? {};
    const owner = $('tile-owner');
    const price = costOf(tile);
    const same = brush !== undefined && (values[active] ?? null) === brush;
    const canPreview = brush !== undefined && !same && !hidden.has(active);
    preview = canPreview ? stack(tile, true) : null;
    const erasing = brush === null;
    const action = erasing ? '擦除' : '铺设';
    $('tile-position').textContent = '脚下 (' + x + ', ' + y + ')';
    owner.textContent = !ready ? '同步中' : tile?.mine ? '我的' : tile ? '别人的' : '无主';
    owner.className = tile?.mine ? 'mine' : tile ? 'other' : 'unowned';
    toggle.setAttribute('aria-label', '图层 · ' + layerTitle(active));
    $('layer-name').textContent = layerTitle(active);
    $('brush-name').textContent = canPreview
      ? '预览 · ' + titleOf(brush)
      : values[active]
        ? '当前 · ' + titleOf(values[active])
        : '当前为空';
    paint.disabled = !editing || !ready || unavailable || busy || !canPreview || world.total < price;
    let label = action + (price ? ' · 1 PX' : '');
    if (same) label = erasing ? '此层为空' : '已铺设';
    if (brush === undefined) label = '选择瓦片';
    if (hidden.has(active)) label = '此层已隐藏';
    if (busy) label = '保存中…';
    if (unavailable) label = '未连接';
    paint.textContent = label;
    for (const [key, button] of brushes) {
      const selected =
        brush !== undefined &&
        (key === 'upload' ? brush === uploaded : key === 'erase' ? erasing : key === brush);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = busy;
    }
    play.disabled = edit.disabled = toggle.disabled = busy;
    let text = '仅修改脚下这格 · 空格键确认 · 可导入 48×48 PNG';
    if (brush !== undefined) {
      text = '再次点选取消预览 · 只改当前层';
      if (custom(brush)) text = '再次点击自定义可更换 48×48 PNG';
      if (erasing) text = '只擦除选中层，保留其他图层和整格所有权';
      if (!tile && !same) text = '花 1 PX 取得整格，之后可修改各层';
      if (tile && !tile.mine && !same) text = '花 1 PX 接手这格并' + action + '，其他图层保留';
      if (same) text = '切换材质或走到下一格继续编辑';
      if (!same && price > world.total) text = '余额不足，走到有金币的格子拾取 1 PX。';
    }
    if (!tile && !world.total && brush === undefined) text = '走到有金币的格子拾取 1 PX，然后选择瓦片';
    if (hidden.has(active)) text = '当前层已隐藏，选择素材可重新显示';
    if (brush !== undefined && !same && !busy && !unavailable && !notice && innerWidth <= 620)
      text = titleOf(brush) + ' · ' + text;
    if (unavailable) text = '地图暂不可用，正在重试。';
    note.textContent = notice?.text ?? text;
    note.dataset.kind = notice?.kind ?? (unavailable ? 'error' : '');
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
    preview = null;
    status('');
    showLayers(false);
    if (hidden.size) {
      hidden.clear();
      rebuild();
    }
    document.body.classList.toggle('editing', value);
    play.setAttribute('aria-pressed', String(!value));
    edit.setAttribute('aria-pressed', String(value));
    tools.hidden = !value;
    if (!value) paint.disabled = true;
    if (value) {
      if (!brushes.size) createPalette();
      update();
      sync(true);
    }
    redraw();
  }
  async function commit() {
    if (!editing || paint.disabled || busy || document.querySelector('dialog[open]')) return;
    if (cell(player.x) !== x || cell(player.y) !== y) return;
    stop();
    showLayers(false);
    busy = true;
    generation++;
    const request = {
      action: 'paint',
      mode: 'edit',
      x,
      y,
      px: player.x,
      py: player.y,
      layer: active,
      brush,
      revision: get(x, y)?.revision ?? 0,
      earned: world.collected,
    };
    update();
    try {
      const result = await map.send(request);
      remember(result);
      if (result.error) {
        brush = undefined;
        status(result.error, 'error');
      } else {
        status(
          (brush === null ? '已擦除' : '已铺设' + titleOf(brush)) +
            (result.cost ? ' · −1 PX，整格归你所有' : ''),
          'ok',
        );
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
  paint.onclick = commit;
  play.onclick = () => setMode(false);
  edit.onclick = () => setMode(true);
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.isComposing || document.querySelector('dialog[open]')) return;
    if (e.code === 'KeyE') {
      e.preventDefault();
      if (!e.repeat) setMode(!editing);
    } else if (editing && e.code === 'Escape') {
      e.preventDefault();
      if (!layers.hidden) showLayers(false);
      else setMode(false);
    } else if (
      editing &&
      layers.hidden &&
      e.code === 'Space' &&
      (e.target === document.body ||
        e.target.id === 'field' ||
        e.target === paint ||
        e.target.closest?.('.swatch[aria-pressed=true]'))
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
  }
  window.addEventListener('focus', () => sync(true));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync(true);
  });
  if (!map.local) setInterval(() => sync(), 2500);
  sync(true);
  return {
    tick,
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
      if (!editing) return null;
      return { x, y, image: brush === null ? art.remove : art.select };
    },
  };
}
