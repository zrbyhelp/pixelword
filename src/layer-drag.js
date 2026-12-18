// Capture on the list so moving a row in the DOM never drops the drag.
export function layerDrag(list, save, reset) {
  let drag;
  const rows = () => Array.from(list.children);
  const ids = () =>
    rows()
      .map((row) => row.dataset.id)
      .reverse();
  function move(row, before) {
    if (before !== row && row.nextElementSibling !== before) list.insertBefore(row, before);
  }
  function handle(row, name) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'layer-handle';
    button.title = '拖动' + name + '排序，也可以按上下方向键';
    button.setAttribute('aria-label', '拖动' + name + '排序');
    button.innerHTML =
      '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M1 2h3v3H1zm7 0h3v3H8zM1 8h3v3H1zm7 0h3v3H8zM1 14h3v3H1zm7 0h3v3H8z"/></svg>';
    button.onpointerdown = (e) => {
      if (drag || e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      drag = { row, pointer: e.pointerId, original: ids(), startY: e.clientY };
      list.setPointerCapture(e.pointerId);
      row.classList.add('sorting');
    };
    button.onkeydown = (e) => {
      if (!['ArrowUp', 'ArrowDown'].includes(e.code)) return;
      e.preventDefault();
      e.stopPropagation();
      if (drag) return;
      const up = e.code === 'ArrowUp';
      const next = up ? row.previousElementSibling : row.nextElementSibling;
      if (!next) return;
      move(row, up ? next : next.nextElementSibling);
      save(ids(), row.dataset.id);
    };
    return button;
  }
  list.onpointermove = (e) => {
    if (!drag || drag.pointer !== e.pointerId || Math.abs(drag.startY - e.clientY) < 3) return;
    const box = list.parentElement;
    const bounds = box.getBoundingClientRect();
    if (e.clientY < bounds.top + 25) box.scrollTop -= 14;
    if (e.clientY > bounds.bottom - 25) box.scrollTop += 14;
    const before = rows().find((row) => {
      if (row === drag.row) return false;
      const rect = row.getBoundingClientRect();
      return e.clientY < rect.top + rect.height / 2;
    });
    move(drag.row, before ?? null);
  };
  function finish(e) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const { row, original } = drag;
    drag = null;
    row.classList.remove('sorting');
    const order = ids();
    if (e.type === 'pointerup' && order.join() !== original.join()) save(order);
    else reset();
  }
  list.onpointerup = list.onpointercancel = list.onlostpointercapture = finish;
  return {
    handle,
    cancel() {
      if (!drag) return;
      const { row, pointer } = drag;
      drag = null;
      row.classList.remove('sorting');
      if (list.hasPointerCapture(pointer)) list.releasePointerCapture(pointer);
      reset();
    },
    get active() {
      return !!drag;
    },
  };
}
