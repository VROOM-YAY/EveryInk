/* EveryInk rail: the left list, in categories the person arranges themselves.
 * An item is either a tool kit section ('kit-image': always somewhere in the rail) or one single
 * tool the person put there ('t:<tool id>': any tool of the kit, as many as they like).
 * - Click a category name to fold it, drag it to reorder.
 * - Drag an item to another place or another category.
 * - Drag any tool card from a tool list into a category (or onto "New category") to keep it at hand.
 * - Right-click (or the "..." button) for rename, delete, move, remove from the sidebar.
 * The layout is saved in settings.json through /api/rail, because the window's address
 * (and so its localStorage) changes on every start. */

const eiRail = (() => {
  const DEFAULT = [
    { name: 'Pictures',               items: ['kit-image', 'kit-effects', 'kit-draw', 'kit-colors'] },
    { name: 'Files and media',        items: ['kit-files', 'kit-anim'] },
    { name: 'Text, code and numbers', items: ['kit-text', 'kit-code', 'kit-numbers', 'kit-time', 'kit-random'] },
  ];
  const PINNED = 'kit-all';                 // always first, outside the categories
  const TEMPLATES = ['Favourites', 'Everyday', 'Work', 'School', 'Design', 'Game dev', 'Social media', 'Audio & video', 'Writing', 'Coding'];
  const MAX_NAME = 32;

  let groups = [];
  let saveTimer = null;
  let suppressClick = false;

  const $ = id => document.getElementById(id);
  const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...kids.filter(Boolean));
    return node;
  };
  const icon = name => el('i', { class: `fa-solid ${name}`, 'aria-hidden': 'true' });
  // Sections every layout must hold, and single tools it may hold
  const sections = () => Object.keys(EI_TOOLS).filter(id => EI_TOOLS[id].panel === 'kit' && id !== PINNED);
  const isTool = key => typeof key === 'string' && key.startsWith('t:');
  const kitTool = key => (isTool(key) && window.EIKit && EIKit.byId[key.slice(2)]) || null;
  const valid = key => (isTool(key) ? !!kitTool(key) : sections().includes(key));
  const label = key => (isTool(key) ? kitTool(key).name : EI_TOOLS[key].label || EI_TOOLS[key].title);
  const iconOf = key => {
    if (!isTool(key)) return EI_TOOLS[key].icon || 'fa-toolbox';
    const big = EI_TOOLS[key.slice(2)];
    return (big && big.icon) || (EIKit.CATS[kitTool(key).cat] || {}).icon || 'fa-toolbox';
  };

  // ------------------------------------------------------------------ model
  function defaults() {
    return DEFAULT.map(g => ({ id: newId(), name: g.name, collapsed: false, items: g.items.slice() }));
  }

  /** Drop unknown items and repeats; put sections the saved layout does not know (new in an update) where the default has them. */
  function normalise(raw) {
    if (!Array.isArray(raw) || !raw.length) return defaults();
    const known = new Set(sections());
    const seen = new Set();
    const out = raw.filter(g => g && typeof g === 'object').map(g => {
      const had = Array.isArray(g.items) ? g.items : [];
      const items = had.filter(t => valid(t) && !seen.has(t) && seen.add(t));
      return {
        id: typeof g.id === 'string' && g.id ? g.id : newId(),
        name: String(g.name || '').trim().slice(0, MAX_NAME) || 'Category',
        collapsed: !!g.collapsed,
        items,
        // Older layouts listed the big tools (Remove background, Convert files ...) as rail items.
        // They live in the tool kit now; a category that only held those goes with them.
        gone: had.length > 0 && !items.length,
      };
    }).filter(g => !g.gone).map(({ gone, ...g }) => g);
    if (!out.length) return defaults();
    for (const id of known) {
      if (seen.has(id)) continue;
      const home = DEFAULT.find(d => d.items.includes(id));
      const target = (home && out.find(g => g.name.toLowerCase() === home.name.toLowerCase())) || out[out.length - 1];
      target.items.push(id);
    }
    return out;
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fetch('/api/rail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rail: groups }),
      }).catch(() => {});
    }, 250);
  }

  const groupOf = toolId => groups.find(g => g.items.includes(toolId));
  const byId = gid => groups.find(g => g.id === gid);

  function moveTool(toolId, gid, index) {
    const from = groupOf(toolId);
    const to = byId(gid);
    if (!to) return;
    if (from) {
      const at = from.items.indexOf(toolId);
      from.items.splice(at, 1);
      if (from === to && index != null && at < index) index--;
    }
    if (index == null || index > to.items.length) index = to.items.length;
    to.items.splice(index, 0, toolId);
    commit();
  }

  /** Take a single tool out of the sidebar. It stays in the tool kit. */
  function removeTool(key) {
    const from = groupOf(key);
    if (!from || !isTool(key)) return;
    from.items.splice(from.items.indexOf(key), 1);
    commit();
    eiToast(`"${label(key)}" removed from the sidebar`, { label: 'Undo', run: () => { if (byId(from.id)) moveTool(key, from.id); } });
  }

  function moveGroup(gid, index) {
    const at = groups.findIndex(g => g.id === gid);
    if (at < 0) return;
    const [g] = groups.splice(at, 1);
    if (at < index) index--;
    groups.splice(Math.max(0, Math.min(groups.length, index)), 0, g);
    commit();
  }

  function commit() { render(); save(); }

  // ----------------------------------------------------------------- render
  function toolButton(id) {
    return el('button', {
      type: 'button', class: 'ei-nav-item', 'data-tool': id, title: label(id),
      onclick: () => { if (!suppressClick) eiOpenTool(id); },
    }, icon(iconOf(id)), el('span', { text: label(id) }));
  }

  function render() {
    const nav = $('eiNav');
    if (!nav) return;
    nav.textContent = '';
    if (EI_TOOLS[PINNED]) nav.append(toolButton(PINNED));

    groups.forEach(g => {
      const items = el('div', { class: 'ei-group-items', id: `eiGroupItems-${g.id}` });
      if (g.items.length) g.items.forEach(id => items.append(toolButton(id)));
      else items.append(el('p', { class: 'ei-group-empty', text: 'Drag any tool here' }));

      const head = el('div', { class: 'ei-group-head' },
        el('button', {
          type: 'button', class: 'ei-group-toggle', 'aria-expanded': String(!g.collapsed), 'aria-controls': `eiGroupItems-${g.id}`,
          title: g.collapsed ? 'Show these tools' : 'Hide these tools',
          onclick: () => { if (suppressClick) return; g.collapsed = !g.collapsed; commit(); },
        }, icon('fa-chevron-down'), el('span', { text: g.name })),
        el('button', {
          type: 'button', class: 'ei-group-more', 'aria-label': `Options for ${g.name}`, 'aria-haspopup': 'menu', title: 'Category options',
          onclick: e => { const r = e.currentTarget.getBoundingClientRect(); groupMenu(g.id, r.left, r.bottom + 4); },
        }, icon('fa-ellipsis')));

      nav.append(el('section', { class: `ei-group${g.collapsed ? ' collapsed' : ''}`, 'data-group': g.id, 'aria-label': g.name }, head, items));
    });

    nav.append(el('button', { type: 'button', class: 'ei-nav-add', onclick: () => createGroup() }, icon('fa-plus'), el('span', { text: 'New category' })));
    // Re-mark what is open: the tool's own button if it has one now, otherwise its section
    if (typeof eiMarkNav === 'function') eiMarkNav();
  }

  // ------------------------------------------------------------ name dialog
  let nameResolve = null;
  let nameFocus = null;
  function askName({ title, value = '', okText }) {
    if (nameResolve) closeName(null);
    $('eiNameTitle').textContent = title;
    $('eiNameOk').textContent = okText;
    const input = $('eiNameInput');
    input.value = value;
    const chips = $('eiNameChips');
    chips.textContent = '';
    const used = new Set(groups.map(g => g.name.toLowerCase()));
    const free = TEMPLATES.filter(t => !used.has(t.toLowerCase()));
    free.forEach(t => chips.append(el('button', { type: 'button', class: 'ei-chip', text: t, onclick: () => closeName(t) })));
    $('eiNameChipsLabel').hidden = chips.hidden = !free.length;
    nameFocus = document.activeElement;
    $('eiNameVeil').hidden = false;
    setTimeout(() => { input.focus(); input.select(); }, 0);
    return new Promise(resolve => { nameResolve = resolve; });
  }
  function closeName(result) {
    $('eiNameVeil').hidden = true;
    const resolve = nameResolve;
    nameResolve = null;
    try { if (nameFocus && nameFocus.isConnected) nameFocus.focus(); } catch (e) {}
    if (resolve) resolve(result ? String(result).trim().slice(0, MAX_NAME) : null);
  }

  async function createGroup(withTool) {
    const name = await askName({ title: 'New category', okText: 'Create' });
    if (!name) return;
    const g = { id: newId(), name, collapsed: false, items: [] };
    groups.push(g);
    if (withTool) moveTool(withTool, g.id); else commit();
    const node = document.querySelector(`.ei-group[data-group="${g.id}"]`);
    if (node) node.scrollIntoView({ block: 'nearest' });
    if (!withTool) eiToast(`"${name}" added. Drag any tool into it.`);
  }

  async function renameGroup(gid) {
    const g = byId(gid);
    if (!g) return;
    const name = await askName({ title: 'Rename category', value: g.name, okText: 'Rename' });
    if (!name) return;
    g.name = name;
    commit();
  }

  async function deleteGroup(gid) {
    const at = groups.findIndex(g => g.id === gid);
    if (at < 0 || groups.length < 2) return;
    const g = groups[at];
    const heir = groups[at > 0 ? at - 1 : 1];
    if (g.items.length) {
      const n = g.items.length;
      const ok = await eiConfirm(`Delete "${g.name}"? Its ${n === 1 ? 'tool moves' : `${n} tools move`} to "${heir.name}".`, 'Delete');
      if (!ok) return;
    }
    heir.items.push(...g.items);
    groups.splice(at, 1);
    commit();
  }

  async function resetAsk() {
    const ok = await eiConfirm('Put the sidebar back the way EveryInk came? Your own categories are removed. No tool is deleted.', 'Reset');
    if (!ok) return;
    groups = defaults();
    render();
    clearTimeout(saveTimer);
    fetch('/api/rail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: true }) }).catch(() => {});
    eiToast('Sidebar reset');
  }

  // ------------------------------------------------------------------- menu
  function openMenu(x, y, entries) {
    const menu = $('eiRailMenu');
    menu.textContent = '';
    entries.forEach(it => {
      if (it.sep) { menu.append(el('div', { class: 'ei-menu-sep', role: 'separator' })); return; }
      if (it.heading) { menu.append(el('p', { class: 'ei-menu-heading', text: it.heading })); return; }
      menu.append(el('button', {
        type: 'button', role: 'menuitem', class: 'ei-menu-item', disabled: !!it.disabled,
        onclick: () => { closeMenu(); it.run(); },
      }, icon(it.icon || 'fa-blank'), el('span', { text: it.label })));
    });
    menu.hidden = false;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;
    const first = menu.querySelector('.ei-menu-item:not(:disabled)');
    if (first) first.focus();
  }
  function closeMenu() { const m = $('eiRailMenu'); if (m) m.hidden = true; }
  const menuOpen = () => { const m = $('eiRailMenu'); return !!(m && !m.hidden); };

  function groupMenu(gid, x, y) {
    const at = groups.findIndex(g => g.id === gid);
    if (at < 0) return;
    openMenu(x, y, [
      { label: 'Rename', icon: 'fa-pen', run: () => renameGroup(gid) },
      { label: 'Move up', icon: 'fa-arrow-up', disabled: at === 0, run: () => moveGroup(gid, at - 1) },
      { label: 'Move down', icon: 'fa-arrow-down', disabled: at === groups.length - 1, run: () => moveGroup(gid, at + 2) },
      { sep: true },
      { label: 'New category', icon: 'fa-plus', run: () => createGroup() },
      { label: 'Delete category', icon: 'fa-trash', disabled: groups.length < 2, run: () => deleteGroup(gid) },
    ]);
  }

  function toolMenu(toolId, x, y) {
    if (!valid(toolId)) return;
    const here = groupOf(toolId);
    const added = g => { if (!here) eiToast(`"${label(toolId)}" added to "${g.name}"`); };
    openMenu(x, y, [
      { heading: `${here ? 'Move' : 'Add'} "${label(toolId)}" to` },
      ...groups.map(g => ({ label: g.name, icon: g === here ? 'fa-check' : '', disabled: g === here, run: () => { moveTool(toolId, g.id); added(g); } })),
      { sep: true },
      { label: 'New category', icon: 'fa-plus', run: () => createGroup(toolId) },
      ...(here && isTool(toolId) ? [{ label: 'Remove from sidebar', icon: 'fa-xmark', run: () => removeTool(toolId) }] : []),
    ]);
  }

  // ------------------------------------------------------------------- drag
  // Pointer-based (not HTML5 drag and drop), so it behaves the same in the app window and a browser.
  let drag = null;

  function onPointerDown(e) {
    if (e.button !== 0 || drag) return;
    // A tool card in a tool list: dragging it into the rail adds that tool to a category
    const card = e.target.closest('#kitRoot .kit-card[data-tool]');
    const tool = !card && e.target.closest('.ei-group .ei-nav-item[data-tool]');
    const head = !card && !tool && e.target.closest('.ei-group-toggle');
    if (!card && !tool && !head) return;
    const source = card || tool || head.closest('.ei-group');
    drag = {
      kind: head ? 'group' : 'tool',
      id: card ? `t:${card.dataset.tool}` : tool ? tool.dataset.tool : source.dataset.group,
      fromCard: !!card,
      source, grip: card || tool || head,
      x: e.clientX, y: e.clientY, active: false, ghost: null, line: null, target: null,
    };
    if (card && !valid(drag.id)) { drag = null; return; }
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', cancelDrag);
  }

  function startDrag() {
    drag.active = true;
    closeMenu();
    const r = drag.grip.getBoundingClientRect();
    // A card travels as the rail button it is about to become
    const ghost = drag.fromCard ? toolButton(drag.id) : drag.grip.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.classList.remove('active');
    ghost.classList.add('ei-drag-ghost');
    if (drag.fromCard) {
      ghost.style.width = `${Math.max(180, $('eiNav').getBoundingClientRect().width)}px`;
      drag.dx = 24;
      drag.dy = 18;
    } else {
      ghost.style.width = `${r.width}px`;
      drag.dx = drag.x - r.left;
      drag.dy = drag.y - r.top;
    }
    document.body.append(ghost);
    drag.ghost = ghost;
    drag.line = el('div', { class: 'ei-drop-line' });
    drag.source.classList.add('ei-drag-source');
    document.documentElement.classList.add('ei-dragging');
  }

  function onPointerMove(e) {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      startDrag();
    }
    e.preventDefault();
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px)`;

    // Keep the list moving when the pointer is near its top or bottom edge
    const rail = document.querySelector('.ei-rail');
    const rr = rail.getBoundingClientRect();
    if (e.clientY < rr.top + 48) rail.scrollTop -= 14;
    else if (e.clientY > rr.bottom - 48) rail.scrollTop += 14;

    placeLine(e.clientX, e.clientY);
  }

  function placeLine(x, y) {
    const sections = Array.from(document.querySelectorAll('#eiNav .ei-group'));
    document.querySelectorAll('.ei-drop-into').forEach(n => n.classList.remove('ei-drop-into'));
    drag.line.remove();
    drag.target = null;

    if (drag.kind === 'tool') {
      // A card only lands when it is let go over the sidebar
      const rr = document.querySelector('.ei-rail').getBoundingClientRect();
      if (drag.fromCard && (x < rr.left || x > rr.right)) return;
      // Letting go on "New category" makes one for this tool
      const add = $('eiNav').querySelector('.ei-nav-add');
      const ar = add.getBoundingClientRect();
      if (y >= ar.top - 4 && y <= ar.bottom + 4 && x >= ar.left && x <= ar.right) {
        add.classList.add('ei-drop-into');
        drag.target = { create: true };
        return;
      }
    }

    if (drag.kind === 'group') {
      const others = sections.filter(s => s !== drag.source);
      const before = others.find(s => { const r = s.getBoundingClientRect(); return y < r.top + r.height / 2; });
      const index = before ? groups.findIndex(g => g.id === before.dataset.group) : groups.length;
      drag.target = { index };
      if (before) before.before(drag.line); else $('eiNav').querySelector('.ei-nav-add').before(drag.line);
      return;
    }

    if (!sections.length) return;
    // The category under the pointer, or the nearest one above / below the list
    let section = sections.find(s => { const r = s.getBoundingClientRect(); return y >= r.top && y <= r.bottom; });
    if (!section) {
      section = sections.reduce((best, s) => {
        const r = s.getBoundingClientRect();
        const d = Math.min(Math.abs(y - r.top), Math.abs(y - r.bottom));
        return !best || d < best.d ? { s, d } : best;
      }, null).s;
    }
    const g = byId(section.dataset.group);
    const list = section.querySelector('.ei-group-items');
    const buttons = Array.from(list.querySelectorAll('.ei-nav-item'));
    if (g.collapsed || !buttons.length) {
      section.classList.add('ei-drop-into');
      drag.target = { gid: g.id, index: g.items.length };
      return;
    }
    const before = buttons.find(b => { const r = b.getBoundingClientRect(); return y < r.top + r.height / 2; });
    drag.target = { gid: g.id, index: before ? g.items.indexOf(before.dataset.tool) : g.items.length };
    if (before) before.before(drag.line); else list.append(drag.line);
  }

  function endDrag() {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', cancelDrag);
    if (drag && drag.active) {
      drag.ghost.remove();
      drag.line.remove();
      drag.source.classList.remove('ei-drag-source');
      document.querySelectorAll('.ei-drop-into').forEach(n => n.classList.remove('ei-drop-into'));
      document.documentElement.classList.remove('ei-dragging');
    }
    drag = null;
  }

  function onPointerUp() {
    if (!drag) return;
    const { active, kind, id, target, fromCard } = drag;
    endDrag();
    if (!active) return;
    // The click that follows this release must not open the tool or fold the category
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (!target) return;
    if (kind === 'group') { moveGroup(id, target.index); return; }
    if (target.create) { createGroup(id); return; }
    const isNew = fromCard && !groupOf(id);
    moveTool(id, target.gid, target.index);
    if (isNew) eiToast(`"${label(id)}" added to "${byId(target.gid).name}"`);
  }

  function cancelDrag() {
    if (!drag) return;
    const was = drag.active;
    endDrag();
    if (was) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); }
  }

  // ------------------------------------------------------------------- init
  function init() {
    groups = normalise(window.EI_RAIL_SAVED);
    render();
    const nav = $('eiNav');
    nav.addEventListener('pointerdown', onPointerDown);
    nav.addEventListener('contextmenu', e => {
      const tool = e.target.closest('.ei-group .ei-nav-item[data-tool]');
      const section = e.target.closest('.ei-group');
      if (!section) return;
      e.preventDefault();
      if (tool) toolMenu(tool.dataset.tool, e.clientX, e.clientY);
      else groupMenu(section.dataset.group, e.clientX, e.clientY);
    });

    // Tool cards in the tool lists: drag one into the rail, or right-click it to pick a category
    const kit = $('kitRoot');
    if (kit) {
      kit.addEventListener('pointerdown', onPointerDown);
      kit.addEventListener('contextmenu', e => {
        const card = e.target.closest('.kit-card[data-tool]');
        if (!card) return;
        e.preventDefault();
        toolMenu(`t:${card.dataset.tool}`, e.clientX, e.clientY);
      });
    }
    // After a drag, the click that the release produces must not open the card that was dragged
    document.addEventListener('click', e => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } }, true);

    document.addEventListener('pointerdown', e => { if (menuOpen() && !e.target.closest('#eiRailMenu')) closeMenu(); }, true);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
    document.querySelector('.ei-rail').addEventListener('scroll', closeMenu);

    // Capture phase: Escape closes only the top-most thing
    window.addEventListener('keydown', e => {
      if (drag && drag.active && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelDrag(); return; }
      if (menuOpen()) {
        const items = Array.from($('eiRailMenu').querySelectorAll('.ei-menu-item:not(:disabled)'));
        const at = items.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); (items[at + 1] || items[0]).focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (items[at - 1] || items[items.length - 1]).focus(); }
        else if (e.key === 'Tab') { e.preventDefault(); }
        return;
      }
      if (nameResolve && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeName(null); }
    }, true);

    $('eiNameForm').addEventListener('submit', e => {
      e.preventDefault();
      const v = $('eiNameInput').value.trim();
      if (!v) { $('eiNameInput').focus(); return; }
      closeName(v);
    });
    $('eiNameCancel').addEventListener('click', () => closeName(null));
    $('eiNameVeil').addEventListener('pointerdown', e => { if (e.target.id === 'eiNameVeil') closeName(null); });
  }

  return { init, render, resetAsk, get groups() { return groups; } };
})();
window.eiRail = eiRail;
