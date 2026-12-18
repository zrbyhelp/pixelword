import { baseId, groups, catalog, shapeFor, usesTarget } from './catalog.js';
import { custom, validBrush } from './tiles.js';
import { materialImage, thumbnail } from './materials.js';

const $ = (id) => document.getElementById(id);
const upload = 'M8 2h4v2h2v2h2v2h-4v5H8V8H4V6h2V4h2zM2 12h2v4h12v-4h2v6H2z';
const eraser = 'M11 2h3l5 5v3l-6 6h5v2H5l-4-4v-3zm-5 7-3 3v1l3 3h4l1-2z';
const covers = {
  地面: '草地',
  植物: '阔叶树',
  建筑: '红顶木屋',
  街区: '红谷仓农场',
  水域: '草岸池塘',
  山石: '青石堆',
  道路: '原木桥',
  庭院: '朱红鸟居',
  围栏: '木板栅栏',
  农场: '玻璃温室',
  动物: '棕马',
  美食: '双层汉堡',
  家具: '双排书架',
  摆件: '陶罐',
  构件: '铁栅拱门',
  城市: '绿篷摊位',
  交通: '橙车向左',
  地牢: '银锁宝箱',
  工业: '地面起重机',
  科幻: '蓝翼飞船',
  微缩: '城池',
  海岛: '热带环岛',
};

export function createPalette(choose, drag) {
  const grid = $('palette'),
    header = $('library-line'),
    search = $('brush-search');
  const prev = $('prev-page'),
    next = $('next-page');
  const expand = $('expand-palette');
  let category,
    page = 0,
    expanded = false,
    size,
    uploaded,
    selected,
    sourceKey,
    locked = false;
  try {
    const saved = localStorage.getItem('pixelword.brush.v1');
    if (custom(saved) && validBrush(saved)) uploaded = saved;
  } catch {}

  function dimensions() {
    const wide = innerWidth >= 770,
      short = innerHeight <= 510 && innerWidth > innerHeight;
    const columns = wide ? 10 : innerWidth >= 620 ? 8 : short ? 7 : innerWidth >= 440 ? 6 : 4;
    const compact = short || innerWidth >= 620 ? 1 : 2;
    const cardHeight = short ? 55 : innerWidth >= 620 ? 90 : innerHeight < 640 ? 60 : 72;
    const large = Math.max(compact + 1, Math.min(6, Math.floor((innerHeight * 0.72 - 130) / cardHeight)));
    return { columns, rows: expanded ? large : compact };
  }

  // Keep the selected card in sync with the actual orientation and footprint.
  // Redraw only when a brush changes, never on every pointer move.
  function updateCard(el, id) {
    if (!id || el.previewId === id) return;
    el.previewId = id;
    if (custom(id)) {
      el.firstChild.querySelector('canvas')?.remove();
      el.firstChild.prepend(materialImage(id));
      return;
    }
    const item = catalog.get(baseId(id));
    const { w, h } = shapeFor(id);
    const dims = w + '×' + h;
    el.firstChild.replaceChildren(thumbnail(item, id));
    el.querySelector('.swatch-label').textContent = item.name;
    el.title = item.name + ' · ' + dims;
    el.setAttribute('aria-label', el.title);
    el.querySelector('small')?.remove();
    if (item.multi) {
      const badge = document.createElement('small');
      badge.textContent = dims;
      el.append(badge);
    }
  }

  function setState(id, disabled) {
    selected = id;
    locked = disabled;
    let key = id === null ? 'erase' : custom(id) ? 'upload' : baseId(id);
    // A hand-drawn view of a vehicle may be on another page.
    if (sourceKey && usesTarget(id) && !grid.querySelector('[data-brush="' + key + '"]')) key = sourceKey;
    for (const el of grid.children) {
      if (el.tagName !== 'BUTTON') continue;
      if (el.disabled !== locked) el.disabled = locked;
      const brush = el.dataset.brush;
      if (brush) {
        const active = key === brush;
        if (el.getAttribute('aria-pressed') !== String(active))
          el.setAttribute('aria-pressed', String(active));
        if (brush !== 'erase') updateCard(el, active ? id : brush === 'upload' ? uploaded : brush);
      }
    }
    for (const el of [$('back-groups'), expand, search]) el.disabled = locked;
  }

  function selectCard(button, dragging = false) {
    sourceKey = button.dataset.brush;
    const active = button.getAttribute('aria-pressed') === 'true';
    choose(active ? baseId(selected) : sourceKey, dragging);
  }

  function swatch(label, graphic, hint, action) {
    const button = document.createElement('button');
    button.className = 'swatch cut';
    button.title = hint;
    button.setAttribute('aria-label', hint);
    const frame = document.createElement('span');
    frame.className = 'brush-icon';
    if (typeof graphic === 'string') {
      frame.innerHTML =
        '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill-rule="evenodd" d="' + graphic + '"/></svg>';
    } else if (graphic) frame.append(graphic);
    const name = document.createElement('span');
    name.className = 'swatch-label';
    name.textContent = label;
    button.append(frame, name);
    grid.append(button);
    let start,
      suppress = false;
    button.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0 || locked) return;
      start = { id: e.pointerId, x: e.clientX, y: e.clientY };
      suppress = false;
      button.setPointerCapture(e.pointerId);
    };
    button.onpointermove = (e) => {
      if (start?.id !== e.pointerId || locked) return;
      const brush = button.dataset.brush;
      if (!usesTarget(brush) || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      if (document.elementFromPoint(e.clientX, e.clientY) !== $('field')) return;
      if (!start.dragging) {
        selectCard(button, true);
        start.dragging = true;
        suppress = true;
      }
      drag(e);
    };
    button.onpointerup = (e) => {
      if (start?.id !== e.pointerId) return;
      const dx = e.clientX - start.x,
        dy = e.clientY - start.y;
      if (start.dragging && expanded) {
        collapse(button);
      } else if (category && !start.dragging && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        suppress = true;
        changePage(dx < 0 ? 1 : -1);
      } else if (Math.hypot(dx, dy) > 12) suppress = true;
      start = null;
    };
    button.onlostpointercapture = () => {
      start = null;
    };
    button.onclick = (e) => {
      if (!locked && (!suppress || e.detail === 0)) action();
      suppress = false;
    };
    return button;
  }

  function open(name) {
    page = 0;
    sourceKey = undefined;
    expanded = false;
    category = name;
    search.value = '';
    render();
  }
  function home() {
    open(null);
  }
  function collapse(button) {
    if (!expanded) return;
    const index = page * size + Array.prototype.indexOf.call(grid.children, button);
    expanded = false;
    const { columns, rows } = dimensions();
    page = Math.floor(index / (columns * rows));
    render();
  }
  function render() {
    grid.replaceChildren();
    header.hidden = !category;
    grid.classList.toggle('categories', !category);
    if (!category) {
      grid.setAttribute('aria-label', '素材分类');
      for (const [name, image] of Object.entries(covers)) {
        const items = groups.get(name);
        const cover = items.find((item) => item.name === image) ?? items[0];
        const el = swatch(name, thumbnail(cover), name + ' · ' + items.length + ' 件', () => {
          choose(undefined);
          open(name);
        });
        el.dataset.group = name;
        const total = document.createElement('span');
        total.className = 'group-size';
        total.textContent = items.length;
        el.lastChild.append(total);
      }
      const importer = swatch(uploaded ? '自定义' : '导入', upload, '导入 48×48 PNG 瓦片', () => {
        if (!uploaded || baseId(selected) === uploaded) $('tile-upload').click();
        else choose(uploaded);
      });
      if (uploaded) importer.firstChild.classList.add('custom-icon');
      importer.dataset.brush = 'upload';
      importer.classList.add('utility');
      const erase = swatch('擦除', eraser, '擦除当前层', () => choose(null));
      erase.dataset.brush = 'erase';
      erase.classList.add('utility');
    } else {
      search.placeholder = innerWidth < 430 ? '搜索' : '搜索名称或尺寸';
      expand.title = expanded ? '收起素材库' : '展开素材库';
      expand.setAttribute('aria-label', expand.title);
      expand.setAttribute('aria-expanded', String(expanded));
      const { columns, rows } = dimensions();
      size = columns * rows;
      grid.style.setProperty('--cols', columns);
      grid.style.setProperty('--rows', rows);
      const q = search.value.trim().toLowerCase();
      const items = groups
        .get(category)
        .filter((item) => item.name.includes(q) || item.w + '×' + item.h === q.replace(/[x*]/, '×'));
      const pages = Math.max(1, Math.ceil(items.length / size));
      page = Math.min(page, pages - 1);
      prev.disabled = !page;
      next.disabled = page >= pages - 1;
      $('page-count').textContent = page + 1 + ' / ' + pages;
      $('group-title').textContent = category + ' · ' + items.length;
      grid.setAttribute('aria-label', category + '素材');
      for (const item of items.slice(page * size, (page + 1) * size)) {
        const el = swatch(item.name, null, item.name, () => {
          selectCard(el);
          collapse(el);
        });
        el.dataset.brush = item.id;
        if (usesTarget(item.id)) el.classList.add('draggable');
      }
      if (!items.length) {
        const empty = document.createElement('span');
        empty.className = 'no-results';
        empty.textContent = '本类没有匹配的素材';
        grid.append(empty);
      }
    }
    setState(selected, locked);
  }
  expand.onclick = () => {
    expanded = !expanded;
    const { columns, rows } = dimensions();
    page = Math.floor((page * size) / (columns * rows));
    render();
  };
  function changePage(delta) {
    if (locked || !category || (delta < 0 ? prev.disabled : next.disabled)) return;
    page += delta;
    render();
  }
  prev.onclick = () => changePage(-1);
  next.onclick = () => changePage(1);
  $('back-groups').onclick = () => {
    choose(undefined);
    home();
  };
  search.oninput = () => {
    page = 0;
    render();
  };
  search.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      search.value = '';
      search.oninput();
      search.blur();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      search.blur();
      grid.querySelector('button')?.focus();
    }
  };
  let last = -Infinity;
  grid.onwheel = (e) => {
    if (!category || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY || e.deltaX;
    if (delta && performance.now() - last > 150) {
      last = performance.now();
      changePage(Math.sign(delta));
    }
  };
  window.addEventListener('resize', () => {
    if (!category) return;
    const { columns, rows } = dimensions();
    const newSize = columns * rows;
    if (size !== newSize) page = Math.floor((page * size) / newSize);
    render();
  });
  return {
    setState,
    home,
    setUpload(id) {
      uploaded = id;
      home();
    },
  };
}
