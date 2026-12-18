import { TILE } from './art.js';
import { landscape } from './landscape.js';

const $ = (id) => document.getElementById(id);
const sheetW = TILE * 3,
  sheetH = TILE * 4;

// Characters and the selected ID share one transaction, separate from coins.
function openLibrary() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pixelword.characters', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('people');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('人物库暂时不可用'));
  });
}

function access(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('people', mode);
    const result = fn(tx.objectStore('people'));
    tx.oncomplete = () => resolve(result?.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function decoded(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

const rows = ['向下', '向左', '向右', '向上'];
const poses = ['迈步', '站立', '迈步'];

async function readFile(file) {
  const header = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  if (header.length < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => header[i] === n))
    throw new Error('只支持透明 PNG 格式的单人行走图。');
  const view = new DataView(header.buffer);
  const w = view.getUint32(16),
    h = view.getUint32(20);
  if (w !== sheetW || h !== sheetH)
    throw new Error('当前图片是 ' + w + ' × ' + h + ' px，请上传 144 × 192 px 的单人行走图。');
  const url = URL.createObjectURL(file);
  let image;
  try {
    image = await decoded(url);
  } catch {
    throw new Error('PNG 文件无法读取，请重新导出。');
  } finally {
    URL.revokeObjectURL(url);
  }
  if (image.naturalWidth !== sheetW || image.naturalHeight !== sheetH)
    throw new Error('请将图片方向调整为宽 144、高 192 像素。');

  // Inspect the source at 1:1. Never resize, tile, or synthesize missing poses.
  const sheet = document.createElement('canvas');
  sheet.width = sheetW;
  sheet.height = sheetH;
  const c = sheet.getContext('2d', { willReadFrequently: true });
  c.drawImage(image, 0, 0);
  const pixels = c.getImageData(0, 0, sheetW, sheetH).data;
  const visible = Array(12).fill(false);
  let transparent = false;
  for (let y = 0; y < sheetH; y++)
    for (let x = 0; x < sheetW; x++) {
      const alpha = pixels[(y * sheetW + x) * 4 + 3];
      if (alpha === 0) transparent = true;
      if (alpha > 0) visible[Math.floor(y / TILE) * 3 + Math.floor(x / TILE)] = true;
    }
  const empty = visible.indexOf(false);
  if (empty !== -1) {
    const row = Math.floor(empty / 3),
      col = empty % 3;
    throw new Error(
      '第 ' +
        (row + 1) +
        ' 行第 ' +
        (col + 1) +
        ' 列（' +
        rows[row] +
        '，' +
        poses[col] +
        '）为空。请按图例提供完整的 12 帧。',
    );
  }
  if (!transparent) throw new Error('背景不透明，请将人物以外的部分设为透明并导出 PNG。');
  const name =
    file.name
      .replace(/\.png$/i, '')
      .replace(/^\$/, '')
      .trim()
      .slice(0, 64) || '自定义人物';
  return { name, src: sheet.toDataURL('image/png'), image: sheet };
}

export function setupCharacters(dialog, original, stop, replace) {
  const base = { id: 'default', name: '默认人物', src: original.src, image: original };
  const people = [base];
  const button = $('characters-button'),
    input = $('character-file');
  $('sheet-example').src = original.src;
  $('template').href = original.src;
  const preview = $('preview').getContext('2d'),
    portrait = $('portrait').getContext('2d');
  const tip = $('character-tip'),
    error = $('character-error');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let db,
    active = base,
    selected = base,
    draft,
    choices,
    generation = 0,
    busy = false;
  let facing = 0,
    step = 0,
    timer;
  function showPortrait(image) {
    // Frame the upper part of the standing sprite. Custom characters can
    // have different amounts of transparent space above their heads.
    const frame = document.createElement('canvas');
    frame.width = frame.height = TILE;
    const ctx = frame.getContext('2d');
    ctx.drawImage(image, TILE, 0, TILE, TILE, 0, 0, TILE, TILE);
    const { data } = ctx.getImageData(0, 0, TILE, TILE);
    let top = TILE,
      left = TILE,
      right = 0;
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        if (!data[(y * TILE + x) * 4 + 3]) continue;
        top = Math.min(top, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    const crop = (n) => Math.max(0, Math.min(TILE - 32, n));
    portrait.clearRect(0, 0, 32, 32);
    portrait.drawImage(frame, crop(Math.round((left + right) / 2) - 16), crop(top - 2), 32, 32, 0, 0, 32, 32);
  }
  function equip(person) {
    active = person;
    showPortrait(person.image);
    replace(person.image);
  }
  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
    if (message) error.scrollIntoView({ block: 'nearest' });
  }
  function drawPreview() {
    landscape(preview);
    const frame = !reduced ? [1, 0, 1, 2][step % 4] : 1;
    preview.drawImage(
      selected.image,
      frame * TILE,
      [0, 1, 3, 2][facing] * TILE,
      TILE,
      TILE,
      66,
      13,
      TILE,
      TILE,
    );
  }
  function setBusy(value) {
    busy = value;
    for (const id of ['upload', 'apply', 'remove', 'confirm-remove', 'keep']) $(id).disabled = value;
  }
  function confirm(value) {
    $('remove-actions').hidden = !value;
    $('character-actions').hidden = value;
    $('remove').hidden = value || !!draft || selected === base;
    $('sheet-spec').hidden = value || !!draft;
    $('people').hidden = value || choices.length < 2;
    $('remove-tip').textContent =
      selected === active ? '移除后将使用默认人物，确定移除吗？' : '要从本机移除这个人物吗？';
  }
  function update() {
    selected = choices.includes(selected) ? selected : choices[0];
    const equipped = selected === active;
    $('characters-heading').textContent = draft ? '上传人物' : '更换人物';
    $('person-name').textContent = selected.name;
    $('person-name').title = selected.name;
    $('current').hidden = !equipped;
    $('apply').hidden = equipped;
    $('apply').textContent = draft ? '保存并使用' : '使用人物';
    $('upload').classList.toggle('primary', equipped);
    $('upload').querySelector('span').textContent = draft ? '重新选择' : '上传人物';
    tip.textContent = !db
      ? '本地存储不可用，人物仅在本次打开时有效。'
      : draft
        ? '点击左右箭头，检查四个方向的行走动作。'
        : '人物只保存在本机的当前浏览器中';
    const list = $('people');
    list.replaceChildren();
    if (choices.length > 1)
      for (const person of choices) {
        const item = document.createElement('button');
        item.className = 'choice cut' + (person === active ? ' equipped' : '');
        item.title = person.name;
        item.setAttribute('aria-label', person.name);
        item.setAttribute('aria-pressed', String(person === selected));
        const frame = document.createElement('span');
        const image = new Image();
        image.src = person.src;
        image.alt = '';
        frame.append(image);
        item.append(frame);
        item.onclick = async () => {
          if (busy) return;
          const token = ++generation;
          try {
            person.image ??= await decoded(person.src);
            if (token !== generation || !dialog.open) return;
            selected = person;
            showError();
            update();
            list.children[choices.indexOf(person)]?.focus({ preventScroll: true });
          } catch {
            if (token === generation) showError('无法读取这个人物，请重新上传。');
          }
        };
        list.append(item);
      }
    confirm(false);
    const chosen = list.children[choices.indexOf(selected)];
    if (chosen)
      list.scrollTop = Math.max(
        0,
        chosen.offsetTop - list.offsetTop - list.clientHeight / 2 + chosen.clientHeight / 2,
      );
    facing = step = 0;
    drawPreview();
  }
  function library() {
    draft = null;
    choices = people;
    selected = active;
    showError();
    update();
  }
  button.onclick = () => {
    stop();
    dialog.showModal();
    library();
    if (!reduced)
      timer = setInterval(() => {
        step++;
        drawPreview();
      }, 158);
  };
  dialog.addEventListener('close', () => {
    clearInterval(timer);
    generation++;
    draft = null;
    choices = people;
    selected = active;
    input.value = '';
    $('people').replaceChildren();
    setBusy(false);
  });
  dialog.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault();
    else if (!$('remove-actions').hidden) {
      e.preventDefault();
      confirm(false);
    } else if (draft) {
      e.preventDefault();
      library();
    }
  });
  dialog.onclick = (e) => {
    if (!busy && (e.target === dialog || e.target.closest('.close'))) dialog.close();
  };
  for (const [id, dir] of [
    ['turn-left', 1],
    ['turn-right', -1],
  ])
    $(id).onclick = () => {
      facing = (facing + dir + 4) % 4;
      drawPreview();
    };
  $('upload').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    if (!file || busy) return;
    input.value = '';
    const token = ++generation;
    setBusy(true);
    try {
      const next = await readFile(file);
      if (token !== generation || !dialog.open) return;
      draft = next;
      choices = [draft];
      showError();
      update();
    } catch (e) {
      if (token === generation) {
        library();
        showError(e.message);
      }
    } finally {
      if (token === generation) setBusy(false);
    }
  };
  $('remove').onclick = () => confirm(true);
  $('keep').onclick = () => confirm(false);
  async function save(remove = false) {
    if (busy || (remove && selected === base)) return;
    setBusy(true);
    generation++;
    try {
      const existing = people.find((p) => p.src === selected.src);
      const creating = !!draft && !existing;
      let next = existing;
      if (remove) next = selected === active ? base : active;
      else if (creating) {
        const id = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
        next = { ...selected, id };
      } else next.image ??= selected.image;
      if (db)
        await access(db, 'readwrite', (store) => {
          if (remove) store.delete(selected.id);
          if (creating) {
            const { id, name, src } = next;
            store.put({ id, name, src }, id);
          }
          store.put({ active: next.id }, 'active');
        });
      if (creating) people.push(next);
      if (remove) people.splice(people.indexOf(selected), 1);
      equip(next);
      if (remove) library();
      else dialog.close();
    } catch {
      showError('保存失败，请检查浏览器的本地存储空间。');
    } finally {
      setBusy(false);
    }
  }
  $('apply').onclick = () => save();
  $('confirm-remove').onclick = () => save(true);
  showPortrait(original);
  async function restore() {
    try {
      db = await openLibrary();
      const records = await access(db, 'readonly', (store) => store.getAll());
      const id = records.find((item) => item.active)?.active;
      people.push(
        ...records.filter(
          (item) => item.id && item.src?.startsWith('data:image/png;base64,') && item.animated !== false,
        ),
      );
      const person = people.find((p) => p.id === id);
      if (person && person !== base) {
        person.image = await decoded(person.src);
        equip(person);
      }
    } catch {
      db = null;
    }
    button.disabled = false;
  }
  restore();
}
