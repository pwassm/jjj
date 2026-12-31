
// ══════════════════════════════════════════════════════════════════════════════
// CTRL+ALT+G = SAVE GRID CONFIGURATION
// ══════════════════════════════════════════════════════════════════════════════
document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.altKey && (e.key === 'g' || e.key === 'G')) {
    e.preventDefault();
    e.stopPropagation();
    // (dev0401) Saving a grid config is a dev-only action. In user mode the menu
    // is "home" and grids are view-only — viewers must not be able to save (e.g.
    // accidentally persisting a Search-built grid to c.json). Dev mode keeps it.
    if (typeof _isUserMode === 'function' && _isUserMode()) return;
    gridSavePrompt();
  }
}, true);

function gridSavePrompt() {
  // Create modal for grid name input
  const modal = document.createElement('div');
  modal.id = 'gridSaveModal';
  modal.style.cssText = `
    position:fixed; inset:0; z-index:35000;
    background:rgba(0,0,0,0.7); display:flex;
    align-items:center; justify-content:center;
  `;
  
  const box = document.createElement('div');
  box.style.cssText = `
    background:#1a1a2e; border:1px solid #444; border-radius:10px;
    padding:24px; min-width:320px; box-shadow:0 8px 24px rgba(0,0,0,0.5);
  `;
  
  box.innerHTML = `
    <h3 style="margin:0 0 16px; color:#8ef; font-size:16px;">Save Grid Configuration</h3>
    <label style="color:#aaa; font-size:12px;">Grid Name:</label>
    <input type="text" id="gridSaveName" value="${_gridName || ''}" style="
      width:100%; margin:8px 0 16px; padding:10px;
      background:#0a0a1a; border:1px solid #333; border-radius:6px;
      color:#fff; font-size:14px;
    " placeholder="Enter grid name..." autofocus>
    <div style="display:flex; gap:12px; justify-content:flex-end;">
      <button id="gridSaveCancel" class="tbtn" style="padding:8px 16px;">Cancel</button>
      <button id="gridSaveConfirm" class="tbtn" style="padding:8px 16px; border-color:#0f0; color:#0f0;">Save</button>
    </div>
  `;
  
  modal.appendChild(box);
  document.body.appendChild(modal);
  
  const input = document.getElementById('gridSaveName');
  input.focus();
  input.select();
  
  const close = () => modal.remove();
  
  const doSave = () => {
    const name = input.value.trim();
    if (!name) {
      toast('Please enter a grid name', 1500);
      return;
    }
    _gridName = name; // Store globally
    gridSaveToFile(name);
    // Update grid info display
    // (zip0153) Show total = _gridGsize²
    const gsize = _gridGsize;
    // (dev0371/0502) Mirror gridShow's layout-aware label/count for 17/19/portrait.
    const layout = (typeof _gridCurrentLayout === 'function') ? _gridCurrentLayout() : 'square';
    const total = (typeof _gridLayoutCount === 'function') ? _gridLayoutCount(layout, gsize)
      : (layout === '17' ? 17 : layout === '19' ? 19 : gsize * gsize);
    const sizeLabel = (typeof _gridLayoutLabel === 'function') ? _gridLayoutLabel(layout, gsize)
      : (layout === 'square' ? (gsize + '×' + gsize) : ('layout ' + layout));
    const occupied = (typeof _gridCellList === 'function')
      ? _gridCellList(gsize, layout).filter(s => {
          const row = (typeof getRowByCellForGrid === 'function') ? getRowByCellForGrid(s.cs) : getRowByCell(s.cs);
          return row && (row.show === undefined || row.show === '1');
        }).length
      : data.filter(r => r.cell && parseGridCell(r.cell) && (r.show === undefined || r.show === '1')).length;
    document.getElementById('gridInfo').textContent =
      'gname: ' + name + ' · ' + sizeLabel
      + ' · ' + occupied + '/' + total + ' cells';   // (dev0974) no hotkey crib
    close();
  };
  
  document.getElementById('gridSaveCancel').onclick = close;
  document.getElementById('gridSaveConfirm').onclick = doSave;
  
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); doSave(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  
  modal.addEventListener('click', e => {
    if (e.target === modal) close();
  });
}

async function gridSaveToFile(gname) {
  // Build grid configuration object
  const now = isoNow();
  // (zip0153) cells now reflects the live grid size: 25/16/9/4 for
  // 5×5/4×4/3×3/2×2. C reload reads this back to restore Gsize.
  const gsize = _gridGsize;
  // (dev0371) Honour the active layout: 17/19 save with their real cell count
  // and their merged 1L / 1P-3P cells, not as a 25-key square. Read each cell via
  // getRowByCellForGrid so the live (possibly rearranged) arrangement and the
  // special cells are both captured — getRowByCell only saw row.cell.
  // (dev0502) Portrait grids (P3/P12/P27) save with their real cell count (3/12/27)
  // so C reload restores the rectangle, not a square footprint.
  const layout = (typeof _gridCurrentLayout === 'function') ? _gridCurrentLayout() : 'square';
  // (dev0846) Always a plain count. (dev0820) 16F used to save the STRING '16F'
  // here rather than a number, because a bare 16 is already "square 4×4" on the
  // way back in — retired with the layout itself, since the fold is a mode now
  // and a save during one saves the grid it is wearing. _gridLayoutCellsVal is
  // still the one place that decides; everything reads a plain number.
  const cellsVal = (typeof _gridLayoutCellsVal === 'function') ? _gridLayoutCellsVal(layout, gsize)
    : (typeof _gridLayoutCount === 'function') ? _gridLayoutCount(layout, gsize)
    : (layout === '17' ? 17 : layout === '19' ? 19 : gsize * gsize);
  const gridData = {
    gname: gname,
    cells: cellsVal,
    // (dev0346) Persist the whole-grid zoom so reload restores it.
    Zoom: (typeof _gridFillZoom === 'function') ? _gridFillZoom() : 1,
    DateModified: now
  };

  // Add each cell from the layout's cell list. Square layouts write the 1a..NN
  // subset (a 3×3 save → 9 keys); 17/19 write the 16-cell ring + merged center.
  const resolve = (typeof getRowByCellForGrid === 'function') ? getRowByCellForGrid : getRowByCell;
  const list = (typeof _gridCellList === 'function')
    ? _gridCellList(gsize, layout)
    : (() => { const a = []; for (let r = 1; r <= gsize; r++) for (let c = 1; c <= gsize; c++) a.push({ cs: mkGridCell(r, c) }); return a; })();
  for (const spec of list) {
    const cellStr = spec.cs;
    const row = resolve(cellStr);
    // (dev0609) A link cell writes its LINK back, not a UID. _gridCellKey picks
    // the right one — link-ness wins even when the cell adopted a real ml.json
    // row (whose UID it inherits), so re-saving can't quietly convert the cell
    // from a link to a UID. (dev0346) Any per-cell zoom rides along as a suffix.
    const key = (typeof _gridCellKey === 'function')
      ? _gridCellKey(row)
      : (row && row.UID ? String(row.UID) : '');
    if (key) {
      const z = (typeof _gridCellZoom !== 'undefined') ? _gridCellZoom[key] : 0;
      // (dev1050) …and any "/sN" playback speed, so a re-save keeps it.
      const sp = (typeof _gridCellSpeed !== 'undefined') ? _gridCellSpeed[key] : 0;
      gridData[cellStr] = (typeof _gridMakeCellVal === 'function')
        ? _gridMakeCellVal(key, z, sp)
        : ((z && Math.abs(z - 1) > 1e-9) ? (key + '/' + z) : key);
    } else {
      gridData[cellStr] = '';
    }
  }
  // (dev1189) A slide grid keeps its "N*" marker, starting UID and script (1b).
  if (typeof _gridSlideSaveCells === 'function') _gridSlideSaveCells(gridData, layout);

  const dir = await _getDir();

  if (dir) {
    // (zip0251) Operate on the in-memory _cData rather than re-reading c.json
    // from disk. The old fresh-disk-read path resurrected rows that had been
    // deleted from the C-screen in-session — those deletes only made it to
    // localStorage when writeFileToDisk silently failed (no FSA grant). Now
    // we route through _cData + cSaveToFile so C-screen and grid-save share
    // a single source of truth.
    await _cEnsureLoaded();
    const existingIdx = _cData.findIndex(c => c.gname === gname);
    if (existingIdx >= 0) {
      gridData.DateAdded = _cData[existingIdx].DateAdded || now;
      _cData[existingIdx] = gridData;
    } else {
      gridData.DateAdded = now;
      _cData.push(gridData);
    }
    _gridConfigs = _cData;

    const ok = await cSaveToFile();
    if (ok) {
      toast('✓ Saved "' + gname + '" to c.json (' + _cData.length + ' grids)', 2000);
    } else {
      // Disk write failed but LS was updated by cSaveToFile.
      toast('⚠ "' + gname + '" saved to localStorage only — re-grant project folder', 3000);
    }

    _gridName = gname;
    const label = document.getElementById('gridNameLabel');
    if (label) {
      label.textContent = gname;
      label.style.color = '#ff8';
    }
  } else {
    const finalData = [
      { _salMeta: true, _salColWidths: {}, _salColOrder: ['gname', 'cells', 'Zoom', 'DateAdded', 'DateModified'], _salHidden: [] },
      Object.assign({DateAdded: now}, gridData)
    ];
    const jsonStr = JSON.stringify(finalData, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'c.json';
    a.click();
    URL.revokeObjectURL(url);
    toast('✓ Downloaded "' + gname + '" as c.json (set folder for auto-save)', 2500);
  }
}

// (dev0387) Grid "moving cells" ORCHESTRATOR — shared by this file's grid key
// handler (the r master toggle) and core.js's digit handler (variant selection).
// It must live at top level + on window because core.js's keydown listener runs
// in WINDOW-CAPTURE (before this file's document-capture), so core owns the number
// keys; it delegates the variant choice back here.
//
// (dev0837 → dev0844) THE KEY MODEL, after three passes of it drifting:
//   m          the MENU key — raises the MODES card, hides it again. Nothing
//              more: it starts nothing and stops nothing.
//   r          REGULAR, the first row on the card — stops every engine, unfolds
//              a fold, drops the card. The one mode letter that works cold, since
//              "put this grid back to normal" must not need a menu first.
//   t f w d    the other modes, one letter each — Turn, Fall, Wander, Fold.
//              Pressed again, each stops its own mode. Claimed in core.js ONLY
//              while the menu has the keyboard, so outside it t still means
//              "back to the Table" and d still opens the Dictionary.
//              (dev0937) q IS NOT ONE OF THEM ANY MORE. It was a named stub on
//              the card while the real quiz — the flash-card one, dev0901 — was
//              already answering bare q on any grid holding cards; the stub sat
//              in front of it whenever the menu had the keyboard. The row is gone
//              and the letter is back with quizcells.js.
//   1  2       WANDER variants: FlyCells cascade-fill · FlyCells2 smooth swap
//              (3-9 reserved). The active variant's own number returns to plain
//              wander.
//   ✕          the mouse/touch equivalent of r — see _gmExitBtnShow.
function _gmAnyMoving() {
  return (window.MovingCells && window.MovingCells.running) ||
         (window.FlyCells  && window.FlyCells.active) ||
         (window.FlyCells2 && window.FlyCells2.active) ||
         (window.FallCells && window.FallCells.active);
}
function _gmStopAll() {
  window.MovingCells && window.MovingCells.stop && window.MovingCells.stop(true);
  window.FlyCells    && window.FlyCells.stop    && window.FlyCells.stop();
  window.FlyCells2   && window.FlyCells2.stop   && window.FlyCells2.stop();
  window.FallCells   && window.FallCells.stop   && window.FallCells.stop(true);
  // (dev0836) TurnCells is not a MOVING mode (it never re-slots a cell, so it is
  // deliberately absent from _gmAnyMoving — the digits keep resizing the grid
  // while it runs), but it does own the cell's inline transform and the click.
  // It therefore belongs in the shared teardown: starting any other fun mode, and
  // every exit path out of the grid, must turn the cards face-up again.
  window.TurnCells   && window.TurnCells.stop   && window.TurnCells.stop();
  // (dev0844) Fold mode belongs to the same teardown, for the same reason: it owns
  // every cell's inline transform and it rearranges the grid. CLEARED, not stopped
  // — no repaint from here. This runs on the way OUT of the grid too (gridClose,
  // _returnToMenuFromGrid), where a rebuild would be a rebuild of something about
  // to be hidden. Callers that are STAYING (_gmRegular, _gmChoiceKey) repaint.
  if (typeof _fold16ModeClear === 'function') _fold16ModeClear();
  // (dev0837) The floating exit button follows the modes, and this is the one place
  // every teardown passes through — gridClose() and _returnToMenuFromGrid included.
  if (typeof _gmModesSync === 'function') _gmModesSync();
}
function _gmMasterToggle() {
  if (_gmAnyMoving()) {
    _gmStopAll();
    if (typeof toast === 'function') toast('■ Wander off', 1300);
  } else if (window.MovingCells) {
    // (dev0836) Turnaround does not count as "moving", so _gmAnyMoving() above is
    // false while it runs — clear it here or R would start the belt underneath a
    // grid of face-down cards, both fighting over the same inline transform.
    _gmStopAll();
    window.MovingCells.start();
  }
}
function _gmSelectDigit(k) {
  if (k === '1' || k === '2') {
    var want = (k === '1') ? 'fly1' : 'fly2';
    var cur  = (window.FlyCells  && window.FlyCells.active)  ? 'fly1'
             : (window.FlyCells2 && window.FlyCells2.active) ? 'fly2' : 'conveyor';
    _gmStopAll();
    if (cur === want)         { if (window.MovingCells) window.MovingCells.start(); }  // toggle → conveyor
    else if (want === 'fly1') { if (window.FlyCells)    window.FlyCells.start(); }
    else                      { if (window.FlyCells2)   window.FlyCells2.start(); }
  } else if (typeof toast === 'function') {
    toast('Variant ' + k + ' not built yet — 1 = cascade · 2 = swap · r = regular grid', 2200);
  }
  // (dev0736/0937) A chosen variant IS a chosen mode, so the card leaves rather
  // than narrating — the same rule _gmChoiceKey follows, and now with no exception
  // for a choice that failed to start anything.
  _gmModesClose();
}
// (dev0460 → dev0844) FALL — the FallCells "perimeter" variant, on F. Unlike 1 / 2
// (which only pick a variant WHILE a mode is already running) Fall has its own
// letter: starting it stops any other mode first, and pressing F again (or R)
// turns it off. Routed from core.js's window-capture handler, which claims bare f
// over the grid only while the Modes menu has the keyboard.
function _gmToggleFall() {
  if (window.FallCells && window.FallCells.active) {
    _gmStopAll();
    if (typeof toast === 'function') toast('■ Fall off', 1300);
  } else {
    _gmStopAll();                                   // leave any other moving mode
    if (window.FallCells) window.FallCells.start();
  }
}
window._gmAnyMoving = _gmAnyMoving;
window._gmSelectDigit = _gmSelectDigit;
window._gmToggleFall = _gmToggleFall;
// (dev0706) Exported so the grid's EXIT paths share one stop instead of each
// re-listing the four engines. gridClose() (xe.js) had its own copy of the list;
// _returnToMenuFromGrid (boot.js) — the user-mode way out, via Esc or the swipe
// across a cell border — had none, so leaving a fun mode running there kept it
// animating a hidden grid until the page reloaded.
window._gmStopAll = _gmStopAll;

// ─────────────────────────────────────────────────────────────────────────────
// (dev0800) THE "HEAVY MODE" GATE — desktop detection, and the viewer's override.
//
// All four engines used to refuse to start unless
//     matchMedia('(hover: hover) and (pointer: fine)')
// matched — a flag each file computed ONCE, at parse time. Two things are wrong
// with that, and a viewer on a real desktop with a real GPU hit both:
//
//   1. `pointer` / `hover` describe the PRIMARY pointer only. On a Windows
//      touchscreen desktop, an all-in-one, a 2-in-1, or any machine with a touch
//      monitor, the browser can call TOUCH primary — so `pointer: fine` is false
//      and a workstation reports itself as a phone. The right questions are
//      `any-pointer: fine` / `any-hover: hover` ("is a mouse present AT ALL"),
//      which stay true whenever a mouse or trackpad exists next to the touchscreen.
//   2. Computed once at load, so nothing could ever change it: plug a mouse in,
//      dock a tablet, leave DevTools device-emulation — still "phone" until reload.
//
// So detection is now a live function, asks the `any-*` questions, and keeps a
// window-size fallback. And because no heuristic gets every machine right, a
// refusal is no longer final: it raises a card offering "Run it anyway", which
// can be remembered for this browser. The gate is a floor, not a verdict.
// ─────────────────────────────────────────────────────────────────────────────
var _GM_ANYWAY_KEY = 'funHeavyAnyway';

function _gmPointerInfo() {
  var mq = function (q) {
    try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (_) { return false; }
  };
  var ua = navigator.userAgent || '';
  var w = window.innerWidth || 0, h = window.innerHeight || 0;
  return {
    // Phones only. iPad / "Tablet" are deliberately NOT here: a modern tablet in
    // landscape runs this fine, and the size + pointer tests below judge it.
    uaPhone:      /Android.*Mobile|iPhone|iPod|Windows Phone/i.test(ua),
    anyFine:      mq('(any-pointer: fine)'),     // a mouse / trackpad / stylus EXISTS
    anyHover:     mq('(any-hover: hover)'),      // something can hover
    anyCoarse:    mq('(any-pointer: coarse)'),   // a touchscreen exists (may be alongside a mouse)
    primaryFine:  mq('(pointer: fine)'),         // kept for the readout — this is what used to decide
    primaryHover: mq('(hover: hover)'),
    w: w, h: h,
    big: Math.max(w, h) >= 1100 && Math.min(w, h) >= 600,
    cores: navigator.hardwareConcurrency || 0
  };
}

// Live "can this machine be expected to carry 16 moving live videos" test.
function _gmDesktopish() {
  var p = _gmPointerInfo();
  if (p.uaPhone) return false;              // a phone is a phone, whatever it claims
  if (p.anyFine || p.anyHover) return true; // a mouse/trackpad/pen is attached → desktop
  return p.big && !p.anyCoarse;             // touch-free and a big window → desktop that hides its pointer
}

// Session-only "yes" (the ▶ Run it anyway button). Not persisted — reloading the
// page asks again, which is what you want for a one-off "let me see it".
var _gmHeavySession = false;

function _gmHeavyAnyway() {
  return (typeof window.getSetting === 'function') && window.getSetting(_GM_ANYWAY_KEY) === true;
}
function _gmHeavyAllowed() { return _gmDesktopish() || _gmHeavySession || _gmHeavyAnyway(); }

// The gate every engine calls. Returns true → start. Returns false → the card is
// up and `run` (the engine's own start) will be called again if the viewer says yes.
function _gmHeavyGate(label, run) {
  if (_gmHeavyAllowed()) return true;
  _gmHeavyCardShow(label, run);
  return false;
}

function _gmHeavyCardClose() {
  var el = document.getElementById('gmHeavyGate');
  if (el) el.remove();
  return !!el;
}

function _gmHeavyCardShow(label, run) {
  _gmHeavyCardClose();
  _gmModesClose();                        // the card answers the panel's question — one at a time
  var p = _gmPointerInfo();
  var btn = 'font:inherit;padding:7px 14px;border-radius:7px;cursor:pointer;';
  var el = document.createElement('div');
  el.id = 'gmHeavyGate';
  el.style.cssText = 'position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);'
    + 'z-index:100002;background:rgba(16,16,18,0.97);color:#eee;'
    + 'border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:15px 18px;'
    + 'min-width:400px;max-width:min(92vw,540px);'
    + 'font:13px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;'
    + 'box-shadow:0 8px 34px rgba(0,0,0,0.65);pointer-events:auto;';
  el.innerHTML =
      '<div style="font-weight:600;letter-spacing:.3px;margin-bottom:7px;">⚠ ' + label + ' is tuned for a desktop</div>'
    + '<div style="opacity:.8;margin-bottom:11px;">It keeps up to 16 videos playing while they move, '
    + 'which is more than a phone can carry. This browser doesn’t report a mouse, so it looks like one — '
    + 'but that test is wrong often enough (touchscreen desktops especially) that it’s your call.</div>'
    + '<div style="display:flex;gap:9px;flex-wrap:wrap;">'
    + '<button id="gmHeavyGo" style="' + btn + 'background:#10402a;border:1px solid #7ddba0;color:#bff0d0;">▶ Run it anyway</button>'
    + '<button id="gmHeavyAlways" style="' + btn + 'background:#12283f;border:1px solid #5aa9e6;color:#bfe2ff;">▶ Always on this device</button>'
    + '<button id="gmHeavyNo" style="' + btn + 'background:transparent;border:1px solid #555;color:#bbb;">Not now</button>'
    + '</div>'
    + '<div style="opacity:.42;font-size:11px;margin-top:10px;">Detected — '
    + 'mouse present: ' + (p.anyFine ? 'yes' : 'no')
    + ' · can hover: ' + (p.anyHover ? 'yes' : 'no')
    + ' · touchscreen: ' + (p.anyCoarse ? 'yes' : 'no')
    + ' · primary pointer: ' + (p.primaryFine ? 'fine' : 'coarse')
    + ' · window ' + p.w + '×' + p.h
    + (p.cores ? ' · ' + p.cores + ' cores' : '') + '</div>';
  document.body.appendChild(el);

  function go(remember) {
    if (remember && typeof window.setSetting === 'function') window.setSetting(_GM_ANYWAY_KEY, true);
    _gmHeavyCardClose();
    _gmHeavySession = true;                  // this visit, even without the setting
    if (typeof run === 'function') run();
    if (!_gmAnyMoving()) _gmModesShow();  // it still refused for some other reason — put the menu back
  }
  el.querySelector('#gmHeavyGo').onclick     = function () { go(false); };
  el.querySelector('#gmHeavyAlways').onclick = function () { go(true); };
  el.querySelector('#gmHeavyNo').onclick     = function () { _gmHeavyCardClose(); _gmModesShow(); };
}

// Undo the override (the MODES card's "forced on" note links here).
function _gmHeavyForget() {
  if (typeof window.setSetting === 'function') window.setSetting(_GM_ANYWAY_KEY, false);
  _gmHeavySession = false;
  _gmModesRefresh();
  if (typeof toast === 'function') toast('Heavy-mode override cleared — the desktop check is back on', 1800);
}

window._gmDesktopish   = _gmDesktopish;
window._gmHeavyAllowed = _gmHeavyAllowed;
window._gmHeavyGate    = _gmHeavyGate;
window._gmHeavyCardClose = _gmHeavyCardClose;
window._gmPointerInfo  = _gmPointerInfo;
window._gmHeavyForget  = _gmHeavyForget;

// ─────────────────────────────────────────────────────────────────────────────
// (dev0705 → dev0844) THE MODES WINDOW — M raises it, and the grid has ONE list
// of things it can be doing.
//
// dev0705 built this because the modes were reachable only by knowing that F
// meant one of them and R another, with the variant numbers and the click
// behaviour living nowhere but a 4-second toast. dev0844 finishes the job:
//
//   • it is called MODES, not "fun modes". Turn teaches and Fold is a way of
//     reading a grid — "fun" undersold half of them.
//   • M is the key, and M is a MENU key: it raises the list and hides it again.
//     It is not the off switch, because the off switch is now a mode of its own.
//   • REGULAR IS ON THE LIST. The plain grid is the first row, on R, rather than
//     an exit hidden behind the same letter that got you in. Every letter on the
//     card switches TO something, including back to normal.
//
// The list, top to bottom — this order is the whole point, so read it as one:
//
//     R  Regular   the grid as it always was
//     T  Turn      click a cell and it turns over: tags + text on the back
//     F  Fall      cells come off the cliff, bounce and re-enter
//     W  Wander    the cells travel round the grid; 1 / 2 vary how they move
//     D  Fold      the grid folds and unfolds itself like paper (fol-D — F was
//                  already taken)
//
// It is a live control panel, not a modal: while it is up it keeps saying what
// each key will do NEXT, and what a CLICK on a cell means in whatever is running
// — the part that differs most between them. Every key still reaches its normal
// handler underneath; the card only reads state and refreshes. Esc hides it and
// leaves what is running alone; R is the one that stops things.
//
// (dev0937) AND IT LEAVES THE MOMENT A CHOICE IS MADE — any choice, not just one
// that started something. See the note in _gmChoiceKey.
// ─────────────────────────────────────────────────────────────────────────────
function _gmModesOpen() { return !!document.getElementById('gridModesPanel'); }

function _gmLiveMode() {
  if (window.FallCells && window.FallCells.active) return 'fall';
  if (window.FlyCells  && window.FlyCells.active)  return 'fly1';
  if (window.FlyCells2 && window.FlyCells2.active) return 'fly2';
  if (window.MovingCells && window.MovingCells.running) return 'conveyor';
  return '';
}

function _gmTurnOn() { return !!(window.TurnCells && window.TurnCells.active); }

// (dev0844) Fold mode — fold16.js owns the flag; this is the local reader so the
// card and the gate below don't each have to remember the window hop.
function _gmFoldOn() { return !!(window._fold16ModeOn && window._fold16ModeOn()); }

// (dev0837 → dev0844) "THE MODES MENU HAS THE KEYBOARD" — the card is up, or one
// of the engines is running. This is what gates the choice letters in core.js:
// outside it t / q / d keep the meanings they have everywhere else (back to the
// Table, new embed, the Dictionary screen), inside it they are the choices the
// card is offering. f and w are inert on the grid either way.
function _gmModesOn() { return _gmAnyMoving() || _gmTurnOn() || _gmFoldOn() || _gmModesOpen(); }

// (dev0844) R = REGULAR, the first row of the card: stop every engine, leave fold
// mode, drop the card. Silent by design — you asked for the plain grid, not for a
// paragraph about it. The floating ✕ is the same thing for anyone without a
// keyboard. Cold R (nothing running) is a no-op, which is the honest answer to
// "make this normal" when it already is.
function _gmRegular() {
  const wasFold = (typeof _fold16ModeClear === 'function') && _fold16ModeClear();
  _gmStopAll();
  _gmModesClose();
  // The fold rearranged the DOM, so leaving it needs a repaint — but only if the
  // grid is still on screen (_gmStopAll also runs on the way OUT of the grid).
  if (wasFold && document.getElementById('gridOverlay')?.style.display === 'flex'
      && typeof gridShow === 'function') gridShow();
}

// ─────────────────────────────────────────────────────────────────────────────
// (dev0837) THE FLOATING ✕ — the way out that is not a keyboard key.
//
// (dev0844) r is the exit, but a mode can be running on a touchscreen with no
// keyboard at all, and the MODES card is deliberately click-through (pointer-
// events: none) so it cannot carry a button. So the ✕ is its own small floating
// control, anchored to the bottom of cell 5c. The Turn spin box lives in the same
// spot, so it sits one row HIGHER (turncells.js offsets by BOX_LIFT): stacking
// them keeps both centred and clear of each other at every grid size, which
// side-by-side did not — on a narrow window a 5x5 cell is barely wider than the
// spin box itself.
//
// Shown by _gmModesSync() whenever a mode is on, which every mode entry point
// calls — including _gmStopAll, so every exit from the grid takes it with it.
// ─────────────────────────────────────────────────────────────────────────────
function _gmExitBtnPosition(btn) {
  var cont = document.getElementById('gridContainer');
  if (!cont || !btn) return;
  // (dev0845) 5c does not exist on every grid — the fold's footprint is a 4×4, so
  // the anchor fell all the way back to #gridContainer, which is inset:0 and
  // therefore the WHOLE overlay: the ✕ jumped to the bottom of the screen. Walk
  // down through the bottom-middle cell of each footprint instead.
  var anchor = cont.querySelector('.grid-cell[data-cell="5c"]')
            || cont.querySelector('.grid-cell[data-cell="4c"]')
            || cont.querySelector('.grid-cell[data-cell="3b"]')
            || cont;
  var r = anchor.getBoundingClientRect();
  btn.style.left = Math.round(r.left + r.width / 2) + 'px';
  btn.style.top  = Math.round(r.bottom - 8) + 'px';
}

function _gmExitBtnShow() {
  var btn = document.getElementById('gridModesExit');
  if (!btn) {
    btn = document.createElement('div');
    btn.id = 'gridModesExit';
    btn.title = 'Back to the regular grid (or press R)';
    btn.textContent = '✕';
    btn.style.cssText = 'position:fixed;z-index:100002;transform:translate(-50%,-100%);'
      + 'width:30px;height:30px;display:flex;align-items:center;justify-content:center;'
      + 'background:rgba(16,16,18,0.94);color:#eee;border:1px solid rgba(255,255,255,0.22);'
      + 'border-radius:50%;cursor:pointer;pointer-events:auto;user-select:none;'
      + 'font:15px/1 system-ui,-apple-system,Segoe UI,sans-serif;'
      + 'box-shadow:0 6px 22px rgba(0,0,0,0.6);';
    // Capture, and swallow the gesture: the fun engines listen for pointerdown in
    // capture on the container, and FallCells / FlyCells would read a press here as
    // a click on whatever cell is underneath.
    btn.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      _gmRegular();
    }, true);
    document.body.appendChild(btn);
    window.addEventListener('resize', function () {
      _gmExitBtnPosition(document.getElementById('gridModesExit'));
    });
  }
  _gmExitBtnPosition(btn);
  return btn;
}

function _gmExitBtnClose() {
  var btn = document.getElementById('gridModesExit');
  if (btn) btn.remove();
  return !!btn;
}

// One call after any state change: the ✕ is up exactly while a mode is.
function _gmModesSync() {
  if (_gmModesOn()) _gmExitBtnShow(); else _gmExitBtnClose();
}

// ─────────────────────────────────────────────────────────────────────────────
// (dev0836 → dev0937) ONE ROUTE FOR EVERY CHOICE LETTER — r / t / f / w / d.
//
// Each toggles its own mode, and then the card gets out of the way — a choice is
// a choice, and a chooser that answers one by staying up has to be dismissed
// twice. (dev0937; until then it came back whenever nothing was left running,
// which kept the choice letters claimed for a second press. The cost was the
// menu reappearing under your hand every time you turned something off, and the
// keys it kept claimed are ones the grid wants back — t → Table above all. M
// re-opens the card, which is what M is for.)
//
// dev0844 renamed the modes and moved the letters with them, which is worth
// spelling out because every one of them changed hands:
//
//   was            now
//   f  door        M  door (menu up / menu down) — and f is inert on the grid
//   w  waterfall   F  Fall
//   r  ring        W  Wander
//   t  turn        T  Turn      (unmoved)
//   —              D  Fold      (fol-D; F belongs to Fall)
//   f  exit        R  Regular
//
// (dev0937) Q was here too, as a stub — it is gone, and bare q on the grid is
// once again the flash-card quiz all the way through.
//
// Turn and Fold are deliberately outside _gmAnyMoving: neither re-slots a cell,
// so the digits keep their normal jobs while they run. Both still belong to the
// shared teardown in _gmStopAll, because both own a cell's inline transform.
// ─────────────────────────────────────────────────────────────────────────────
function _gmChoiceKey(k) {
  // Any choice other than Fold leaves fold mode first, and has to REPAINT before
  // it starts: the fold rearranged the grid into a staircase, and an engine
  // started on top of that would travel a shape the grid no longer has.
  if (k !== 'd' && typeof _fold16ModeClear === 'function' && _fold16ModeClear()
      && typeof gridShow === 'function') gridShow();

  if (k === 'r')      { _gmRegular(); return; }             // Regular — the plain grid
  else if (k === 'f') _gmToggleFall();                      // Fall
  else if (k === 'w') _gmMasterToggle();                    // Wander
  else if (k === 't') { if (window.TurnCells) window.TurnCells.toggle(); }
  else if (k === 'd') { if (window._fold16ModeToggle) window._fold16ModeToggle(); }
  // (dev0937) THE CARD LEAVES ON ANY CHOICE, not only on one that started
  // something. It used to come back whenever nothing was running, to keep the
  // choice letters claimed (core.js only gives them to the menu while it has the
  // keyboard) — but that made the menu something you had to dismiss twice, and a
  // chooser that answers a choice by reappearing reads as a key that did nothing.
  // The loop closes on M instead: it is the door in, and it always was.
  _gmModesClose();
}
window._gmTurnOn    = _gmTurnOn;
window._gmChoiceKey = _gmChoiceKey;
window._gmModesOn   = _gmModesOn;
window._gmFoldOn    = _gmFoldOn;
window._gmRegular   = _gmRegular;

function _gmModesHtml() {
  const live = _gmLiveMode();
  const on = (yes) => yes ? 'color:#7ddba0;' : 'opacity:.85;';
  const row = (key, name, desc, active) =>
    '<div style="display:flex;gap:12px;align-items:baseline;margin:5px 0;' + on(active) + '">'
    + '<span style="flex:none;width:52px;font-weight:700;letter-spacing:.5px;">' + key + '</span>'
    + '<span style="flex:none;width:104px;">' + name + '</span>'
    + '<span style="flex:1;opacity:.72;font-size:12px;">' + desc + '</span></div>';
  // What a click does depends on the mode, which is exactly why it needs saying.
  const clickTxt = live === 'fall'
      ? 'features that cell BIG for 10s, then it fades back into the flow'
    : live === 'fly1'
      ? 'flies that cell to a random free slot — the others close the gap'
    : live === 'fly2'
      ? 'glides that cell into another’s place — they swap in one smooth path'
    : live === 'conveyor'
      ? 'plays / pauses that cell — the belt keeps moving'
    : _gmTurnOn()
      ? 'turns that cell over — tags on top, the first 5 lines of its text below; click again to turn back'
    : _gmFoldOn()
      ? 'plays a cell as usual — the folding needs no help, it runs on its own'
      : 'each mode gives the click its own trick — turn one on to see';
  const wander = !!live && live !== 'fall';
  const fold   = _gmFoldOn();
  const regular = !live && !_gmTurnOn() && !fold;
  // (dev0844) The Wander sub-rows: indented, dimmer, and only ever under W —
  // they are what a CLICK does in each of its three ways of travelling, which is
  // the one thing the variant numbers never said out loud.
  const sub = (key, desc, active) =>
    '<div style="display:flex;gap:12px;align-items:baseline;margin:2px 0;'
    + (active ? 'color:#7ddba0;' : 'opacity:.55;') + '">'
    + '<span style="flex:none;width:52px;text-align:right;font-size:11px;">' + key + '</span>'
    + '<span style="flex:none;width:104px;font-size:11px;">' + (active ? '▸ running' : '') + '</span>'
    + '<span style="flex:1;font-size:11px;">' + desc + '</span></div>';
  return '<div style="font-weight:600;letter-spacing:.5px;margin-bottom:8px;'
      + 'display:flex;justify-content:space-between;gap:20px;">'
      + '<span>✨ MODES</span><span style="opacity:.5;font-weight:400;">M toggles · Esc hides</span></div>'
    // (dev0844) One letter per mode, and REGULAR IS ONE OF THEM — first, because
    // it is the one you always want to be able to find. M is only the menu key.
    + row('R', '▦ Regular', regular
        ? '<b>this is it</b> — the plain grid'
        : 'back to the plain grid — stops whatever is running', regular)
    // The instructive one. Listed with the toys because it is reached the same
    // way, but a click here TEACHES rather than rearranges.
    + row('T', '🔄 Turn', _gmTurnOn()
        ? '<b>running</b> — click a cell to turn it over'
        : 'click a cell to turn it over: its tags and text on the back', _gmTurnOn())
    + row('F', '🌊 Fall', live === 'fall'
        ? '<b>running</b> — press F again to stop'
        : 'the cells come off the cliff, bounce and re-enter', live === 'fall')
    + row('W', '↻ Wander', wander
        ? '<b>running</b> — press W again to stop'
        : 'the cells travel round the grid', wander)
    // (dev0844) Wander's options live UNDER Wander, because that is the only
    // place they mean anything — each is a different answer to "what happens
    // when I click a cell while they are travelling?".
    + sub('click', 'plays / pauses that cell — the belt keeps moving',
          live === 'conveyor')
    + sub('1', 'cascade — a click flies that cell to a free slot, the others close the gap',
          live === 'fly1')
    + sub('2', 'swap — a click glides that cell into another’s place, both in one path',
          live === 'fly2')
    + sub('1 / 2', 'the number of the one that is running puts it back to plain wander', false)
    + row('D', '⧉ Fold', fold
        ? '<b>running</b> — it folds and unfolds itself; D again stops it'
        : 'the grid folds like paper, and keeps folding and unfolding on its own',
        fold)
    + '<div style="height:1px;background:rgba(255,255,255,.12);margin:8px 0 7px;"></div>'
    + row('Click', 'a cell', clickTxt, !!live || _gmTurnOn() || fold)
    + row('{ / }', 'speed', 'slower / faster', false)
    + row('M', 'this menu', 'toggles this menu — R is the off switch, not M', false)
    // (dev0800) Only shown once the desktop check has been overridden — it is the
    // one place the viewer can put it back. pointer-events is re-enabled just on
    // the link (the card itself is click-through by design).
    + (_gmHeavyAllowed() && !_gmDesktopish()
        ? '<div style="margin-top:9px;font-size:11px;opacity:.55;">This device didn’t pass the desktop check — '
          + 'heavy modes forced on. <span id="gmAnywayReset" style="pointer-events:auto;cursor:pointer;'
          + 'text-decoration:underline;">undo</span></div>'
        : '');
}

function _gmModesRefresh() {
  const el = document.getElementById('gridModesPanel');
  if (el) el.innerHTML = _gmModesHtml();
}

function _gmModesShow() {
  let el = document.getElementById('gridModesPanel');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gridModesPanel';
    // Centred, biased up: it is a chooser you read once and dismiss, and the
    // bottom-left corner already belongs to the CLEAN PLAYBACK card.
    // (dev0844) 46%, not the old 38%: six modes plus Wander's sub-rows made the
    // card half again as tall, and biased that far up it ran off the top of a
    // short window. Still above centre, still clear of the ✕ under cell 5c.
    el.style.cssText = 'position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);'
      + 'z-index:100001;background:rgba(16,16,18,0.95);color:#eee;'
      + 'border:1px solid rgba(255,255,255,0.16);border-radius:12px;padding:13px 17px;'
      + 'min-width:430px;max-width:min(92vw,560px);'
      + 'font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;'
      + 'box-shadow:0 8px 34px rgba(0,0,0,0.6);pointer-events:none;';
    // (dev0800) Delegated so it survives every innerHTML refresh. The card stays
    // click-through; only the undo link opts back into pointer events.
    el.addEventListener('click', function (ev) {
      if (ev.target && ev.target.id === 'gmAnywayReset') { ev.stopPropagation(); _gmHeavyForget(); }
    });
    document.body.appendChild(el);
  }
  _gmModesRefresh();
  _gmModesSync();          // raising the card hands it the keyboard
  return el;
}

function _gmModesClose() {
  const el = document.getElementById('gridModesPanel');
  if (el) el.remove();
  _gmModesSync();          // card gone + nothing running = the plain grid again
  return !!el;
}

// (dev0844) Bare M over the grid — A MENU KEY, and only that: it raises the list
// and it puts it away again. It never stops anything.
//
// This is the dev0837 model turned the right way up. Back then f was the door in
// AND the way out, so "close this window" and "stop what I started" were the same
// keystroke and you could not do one without the other. Now M shows and hides the
// list, and R (Regular) — the first row on it — is the off switch. Hiding the
// menu mid-waterfall no longer stops the waterfall, and stopping the waterfall no
// longer means losing the menu.
//
// The card still gets out of the way on its own the moment a mode STARTS (see
// _gmChoiceKey) — you asked for the waterfall, you want to watch the waterfall,
// not read about it. M brings it back whenever you want to switch.
function _gmModesKey() {
  // (dev0800) While the "run it anyway?" card is up it owns the key: pressing it
  // again is the answer "yes, this once", so a device the desktop check turned
  // away can still be talked into it from the keyboard. Esc is still "not now".
  var gate = document.getElementById('gmHeavyGate');
  if (gate) { gate.querySelector('#gmHeavyGo')?.click(); return; }
  if (_gmModesOpen()) { _gmModesClose(); return; }
  _gmModesShow();
}

window._gmModesOpen    = _gmModesOpen;
window._gmModesShow    = _gmModesShow;
window._gmModesClose   = _gmModesClose;
window._gmModesRefresh = _gmModesRefresh;
window._gmModesKey          = _gmModesKey;

// Grid keyboard handler - only Escape (Alt keys handled globally)
document.addEventListener('keydown', e => {
  if (document.getElementById('gridOverlay').style.display !== 'flex') return;
  if (document.getElementById('gridFullscreen').style.display === 'flex') return;
  // (dev0360) While the slideshow is up it owns the keyboard — don't let grid
  // keys fire underneath it. Critically, Esc must NOT close the grid here: the
  // slideshow's own handler closes the show, which reveals G again (so Esc now
  // matches the Close button, which returned to G). Also stops Space / [ ] from
  // leaking to the grid behind the show.
  if (document.getElementById('slideshowOverlay')) return;

  // (dev0573) Xe (text editor) can sit ON TOP of the grid (double-click a cell).
  // While it's open, Xe owns the keyboard — without this bail, typing r / { / } /
  // z / [ / ] into the contenteditable fell through to THIS handler and toggled
  // moving-cells / zoom under the overlay ("the r key is not recognized" bug:
  // preventDefault here cancels the character insertion in the editor).
  if (document.getElementById('textEditorOverlay')) return;

  // (dev0373) While the Ctrl+Alt+G "Save Grid Configuration" name dialog is open it
  // owns the keyboard: Enter → Save, Escape → Cancel (dismiss). This handler fires in
  // capture before the dialog's own input listener, and previously its Escape branch
  // (below) closed the GRID instead of the dialog. Route to the dialog buttons and
  // swallow every other grid key so nothing leaks to the grid underneath.
  if (document.getElementById('gridSaveModal')) {
    if (e.key === 'Enter')  { e.preventDefault(); e.stopPropagation(); document.getElementById('gridSaveConfirm')?.click(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); document.getElementById('gridSaveCancel')?.click(); }
    return;
  }

  // (dev0836) A FIELD ON THE GRID OWNS ITS OWN KEYS. core.js's window-capture
  // dispatcher has always bailed on an editable target, but this handler never
  // did — it only had the Xe bail above, because until now the grid carried no
  // plain <input>. The turnaround spin box is one: without this, Escape in it
  // closed the whole grid and r / z / [ / ] typed into it drove the moving modes
  // instead of reaching the field. Mirrors the core.js test — and sits BELOW the
  // gridSaveModal branch on purpose, since that dialog's Enter / Escape are
  // pressed with its own name field focused and must still be routed.
  const _kTag = e.target && e.target.tagName;
  if (_kTag === 'INPUT' || _kTag === 'TEXTAREA' || _kTag === 'SELECT'
      || (e.target && e.target.isContentEditable)) return;

  // (dev0598) "Fun keys" allowlist. When the guFunKeys switch is ON (default), the
  // user-mode gate below lets a harmless extra set of grid keys through to their
  // normal handlers on the public site (Gu): [ ] whole-grid zoom, Ctrl+[ ] per-cell
  // zoom (hovered cell), and r / z / Shift+Z. (dev0844) r is REGULAR now rather
  // than the ring, which is if anything a better key to leave a viewer: it is the
  // way back to a plain grid. The MODES menu itself (m) and its other letters ride
  // the matching core.js gate. None of these write c.json — they only tweak this
  // browser's live view. Shift+[ / ] ({ } speed) and the data-editing keys
  // (Ctrl+V, Ctrl+B, -/+) stay dev-only.
  const _guFun = (typeof window._guFunKeysOn === 'function') && window._guFunKeysOn()
    && !e.altKey && !e.metaKey
    && ( (e.key === '[' || e.key === ']')                                    // bare or Ctrl [ ] zoom
         || (!e.ctrlKey && (e.key === 'r' || e.key === 'R'                   // Regular (dev0844)
                            || e.key === 'z' || e.key === 'Z')) );           // zoom reset / restore

  // (dev0571) USER-MODE GATE: Gu is a curated VIEWING surface — a strict subset of
  // Gd's keys. Everything below this point is DEV grid editing/tuning that must NOT
  // fire on the public site: buffer cycle (Ctrl+B), source-paste (Ctrl+V), buffer
  // pre-roll (- / +), and grid framing. Viewer-safe keys pass through: Space
  // (pause/unpause all), Escape (leave grid / back to menu), and — while the
  // guFunKeys switch is on (see _guFun above) — the fun keys. Slideshow (S) and
  // captions (Shift+C) live in core.js's window-capture and stay available.
  // NB returns WITHOUT preventDefault/stopPropagation so the Gu long-press menu's
  // own V/S/G/P key handler (a separate listener) is unaffected. (dev0738: the
  // A alias went with "Play steps All"; G was added for "Go author site".)
  // (dev0978) Ctrl+C = toggle ctext (the "+" collection captions). A viewing
  // key, so above the user-mode gate. Left alone while text is selected, so a
  // real copy still copies.
  if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && (e.key === 'c' || e.key === 'C')
      && !String(window.getSelection ? window.getSelection() : '')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof window._salToggleCtext === 'function') window._salToggleCtext();
    return;
  }

  if ((typeof _isUserMode === 'function') && _isUserMode() && !_guFun
      && e.key !== 'Escape' && !(e.key === ' ' || e.code === 'Space')) {
    return;
  }

  // (dev0374/0386/0387) Grid "moving cells" family — see the _gm* orchestrator
  // above. r = master toggle (off → ring conveyor). The VARIANT number keys
  // (1 = cascade, 2 = swap) are owned by core.js's window-capture digit handler
  // (it runs before this one and owns 2-5 for grid sizing), which delegates to
  // window._gmSelectDigit when a mode is active — so they're not handled here.
  //   {  /  }  → conveyor slower / faster (Shift+[ / Shift+]); pause fixed at 2s.
  // Checked before the [ ] zoom keys so the Shift variants don't fall through.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'r' || e.key === 'R')) {
    e.preventDefault(); e.stopPropagation();
    // (dev0844) r IS NO LONGER THE RING — it is REGULAR, the first row of the Modes
    // card: stop whatever is running, unfold if folded, put the plain grid back.
    // The ring (now WANDER) moved to w, which core.js claims only while the menu
    // has the keyboard.
    //
    // This is the one mode letter that keeps its own unconditional key, and it is
    // the right one to keep: "make this normal again" has to work from a grid that
    // is misbehaving, without first finding the menu. Cold, with nothing running,
    // it is simply a no-op — see _gmRegular.
    _gmChoiceKey('r');
    return;
  }
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '{' || (e.shiftKey && e.code === 'BracketLeft'))) {
    e.preventDefault(); e.stopPropagation();
    // (dev0463) Route to whichever speed-adjustable mode is active (FallCells has
    // its own moveDur knob); fall back to the conveyor.
    if (window.FallCells && window.FallCells.active) window.FallCells.slower();
    else if (window.MovingCells) window.MovingCells.slower();
    return;
  }
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '}' || (e.shiftKey && e.code === 'BracketRight'))) {
    e.preventDefault(); e.stopPropagation();
    if (window.FallCells && window.FallCells.active) window.FallCells.faster();
    else if (window.MovingCells) window.MovingCells.faster();
    return;
  }

  // (dev0336) Ctrl+B → cycle clean-playback buffering for YouTube cells:
  // off → cut (instant double-buffer) → fade (crossfade). Left-hand chord so it
  // doesn't collide with the bare-letter grid navigation; Ctrl+I is left alone
  // as the T-screen row preview.
  if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'b' || e.key === 'B')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridCycleBufferMode === 'function') gridCycleBufferMode();
    return;
  }

  // (dev0548) Ctrl+V over the hovered cell → paste the clipboard URL into that
  // row's linkpage (the source page found via `g`'s reverse-image search),
  // clearing the "noLinkpageYet" backlog marker. core.js's window-capture
  // dispatcher bails on any modifier, so Ctrl+V reaches this handler cleanly.
  if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'v' || e.code === 'KeyV')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof window._gridPasteSource === 'function') window._gridPasteSource();
    return;
  }

  // (dev0336) −/+ tune the buffer pre-roll (hidden warm-up seconds). Bare keys —
  // easy to tap while dialling in how much of YT's startup chrome to hide.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '-' || e.key === '_')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustPreroll === 'function') gridAdjustPreroll(-0.5);
    return;
  }
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '=' || e.key === '+')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustPreroll === 'function') gridAdjustPreroll(0.5);
    return;
  }

  // (dev0347) Ctrl+[ / Ctrl+] zoom just the cell under the mouse pointer (the
  // last one hovered — see _gridHoverCell). Checked before the bare [ ] below.
  if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '[' || e.code === 'BracketLeft')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustCellZoom === 'function') gridAdjustCellZoom(_gridHoverCell, -0.1);
    return;
  }
  if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === ']' || e.code === 'BracketRight')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustCellZoom === 'function') gridAdjustCellZoom(_gridHoverCell, 0.1);
    return;
  }

  // (dev0674) While the clean-playback panel is up (b / ⇧B), [ and ] retarget
  // from grid zoom to the buffer pre-roll — the one number worth dialling in by
  // feel, and the panel is right there showing the result. Esc closes the panel
  // and hands [ ] back to zoom. Ctrl+[ / Ctrl+] (per-cell zoom) are matched
  // above this and keep working throughout.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '[' || e.key === ']')
      && typeof window._gridBufPanelOpen === 'function' && window._gridBufPanelOpen()) {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustPreroll === 'function') gridAdjustPreroll(e.key === '[' ? -0.5 : 0.5);
    return;
  }

  // (dev0346) [ / ] tune the whole-grid zoom by ±0.1 (keyboard). Bare keys; floor
  // 0.2, no upper limit. Applies whether or not buffering is on. 1× = plain
  // cover/contain; <1 shrinks, >1 crops in. (dev0598) Reaches here in user mode too
  // when the guFunKeys switch is on (see the _guFun allowlist above the gate).
  if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === '[') {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustFillZoom === 'function') gridAdjustFillZoom(-0.1);
    return;
  }
  if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === ']') {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridAdjustFillZoom === 'function') gridAdjustFillZoom(0.1);
    return;
  }

  // (dev0368) Shift+Z restores every cell's relative zoom to the values saved in
  // the active c.json config — reverting unsaved per-cell tweaks, window zoom kept.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Z') {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridRestoreCellZoomFromConfig === 'function') gridRestoreCellZoomFromConfig();
    return;
  }
  // (dev0350) Bare z resets zoom. First press: whole-grid (window) zoom → 1.0
  // while each cell keeps its relative per-cell zoom. A SECOND consecutive z
  // (no [ ] / Ctrl+[ ] nudge between) also clears every per-cell zoom. See gridResetZoom.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'z') {
    e.preventDefault(); e.stopPropagation();
    if (typeof gridResetZoom === 'function') gridResetZoom();
    return;
  }

  // (dev0335) Space → pause/unpause ALL grid videos. No in-frame interaction is
  // needed in G, so Space is free as a global play/pause toggle.
  if (e.key === ' ' || e.code === 'Space') {
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
    e.preventDefault(); e.stopPropagation();
    if (typeof gridToggleAllPause === 'function') gridToggleAllPause();
    return;
  }

  // Escape → clear cut, else leave the grid.
  // (dev0384) When the grid was opened from the shareable menu (a valid
  // _smReturnPage is parked), OR we're in user mode (where the menu is home and
  // T doesn't exist), Esc returns to the MENU on the page it came from — instead
  // of gridClose()→buildTable(), which dropped the viewer onto a blank screen.
  // Dev-mode grids with no menu origin keep the old Esc→Table behaviour.
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    // (dev0674) The clean-playback panel is sticky by design, so Esc dismisses it
    // FIRST and leaves the grid alone — same step-back convention as the cut
    // marker below it.
    // (dev0800) The heavy-mode "run it anyway?" card is a question, so it answers
    // Esc first (= Not now) and puts the MODES card back, leaving the grid alone.
    if (_gmHeavyCardClose()) { _gmModesShow(); return; }
    if (typeof window._gridBufPanelClose === 'function' && window._gridBufPanelClose()) return;
    // (dev0705/0844) …and the MODES card the same way. Dropping the card does not
    // stop a running mode: it is a readout, and R is the off switch.
    if (_gmModesClose()) return;
    if (_gridCutCell) {
      gridClearCut();
      toast('Cut cancelled', 800);
      return;
    }
    const fromMenu = (window._smReturnPage >= 2 && window._smReturnPage <= 6);
    const userMode = (typeof _isUserMode === 'function') && _isUserMode();
    if ((fromMenu || userMode) && typeof window._returnToMenuFromGrid === 'function') {
      window._returnToMenuFromGrid();
    } else {
      gridClose();
    }
    return;
  }
}, true);

// Wire up Grid buttons
document.getElementById('gridBtn')?.addEventListener('click', gridShow);
// Collection screen is opened via C key (hotkey) or C-toolbar
document.getElementById('gridBackBtn').addEventListener('click', gridClose);
document.getElementById('gridNameBtn').addEventListener('click', () => gridSavePrompt());

// T source button — switch to Table mode and redraw
document.getElementById('gridSrcT').addEventListener('click', () => {
  _gridSource = 'T';
  gridShow();
});

// C source button — open the Collection picker. The button's title is
// "Show grid from Collection (C — choose from c.json)", so a click should
// always take the user to C regardless of whether a config is already
// active.
//
// (zip0232) Previously: if _gridActiveConfig was set, the click just stayed
// in G; if it was null, openCScreen() ran but the grid overlay stayed on
// top of the C screen (the hotkey path in vp.js _executeHotkey('c') closes
// the grid overlay first — the button skipped that step). Both branches
// felt broken. Now we always close the grid overlay, switch source, and
// open the picker. Mirrors the C hotkey path.
document.getElementById('gridSrcC').addEventListener('click', () => {
  _gridSource = 'C';
  gridUpdateSourceBtns();
  if (document.getElementById('gridOverlay')?.style.display === 'flex') {
    if (typeof gridCleanupPlayers === 'function')  gridCleanupPlayers();
    if (typeof gridClearCut === 'function')        gridClearCut();
    if (typeof gridHideContextMenu === 'function') gridHideContextMenu();
    document.getElementById('gridOverlay').style.display = 'none';
  }
  showGridList();
  if (!_gridActiveConfig) toast('Choose a collection to display in Grid', 2000);
});

// ══════════════════════════════════════════════════════════════════════════════
// C SCREEN — Collection (c.json) using shared table engine
// ══════════════════════════════════════════════════════════════════════════════
var _gridConfigs = []; // stays in sync with _cData

var _cMode      = false;
var _tSave      = null;
var _cData      = [];
var _cCols      = [];
var _cHidden    = new Set();
var _cColWidths = {};
var _cLoaded    = false; // true after first successful disk read
// (dev0966) C-screen sort is sticky ACROSS RELOADS — it lives in localStorage,
// not in c.json (the app FSA-clobbers c.json, and a view preference has no
// business travelling with the data). _cPersistSort() is called from buildSort()
// and from "Clear sort"; the restore happens right here at load time.
var _C_SORT_LS = 'slam-c-sort';
var _cSortCol   = null;
var _cSortDir   = 'asc';
try {
  var _cs = JSON.parse(localStorage.getItem(_C_SORT_LS) || 'null');
  if (_cs && typeof _cs === 'object') {
    _cSortCol = _cs.col || null;
    _cSortDir = _cs.dir === 'desc' ? 'desc' : 'asc';
  }
} catch (_) {}

function _cPersistSort() {
  if (!_cMode) return;
  try {
    localStorage.setItem(_C_SORT_LS, JSON.stringify({ col: sortCol || null, dir: sortDir }));
  } catch (_) {}
}
var _cSortedIdx = null;
var _cRowFilter = null;
var _cFocus     = null;
var _cPending   = null;
var _cChecked   = new Set();
var _cGnameFilter = '';  // live substring filter on gname column in C-screen
// (dev0931) ctype filter. `g` is the GRIDS bucket and deliberately includes the
// blank ctype — blank is the default and most rows carry it.
// (dev1167) Now the C toolbar's dropdown: '' = All, g/u/f/t = that list's ACTIVE
// rows (a positive `active`, the same test the menu uses), q/o = every row of
// that ctype (they have no list to be active in), off = every row not active.
var _cCtypeFilter = '';
function _cCtypeMatches(r) {
  const f = _cCtypeFilter;
  if (!f) return true;
  const v = String((r && r.ctype) || '').trim().toLowerCase();
  const on = parseFloat(String((r && r.active) == null ? '' : r.active).trim()) > 0;
  if (f === 'off') return !on;
  if (f === 'q' || f === 'o') return v === f;
  return on && (f === 'g' ? (v === '' || v === 'g') : v === f);
}
var _cMeta      = { _salMeta:true, _salColWidths:{}, _salColOrder:null, _salHidden:[],
                    _salViews:{}, _salActiveView:null };

function getTgAllCols() {
  const base = ['gname','cells','Zoom','DateAdded','DateModified'];
  for (let r=1;r<=5;r++) for (let ci=0;ci<5;ci++) base.push(r+String.fromCharCode(97+ci));
  return base;
}

function cBuildCols() {
  const seen = new Set();
  _cData.forEach(r => Object.keys(r).forEach(k => seen.add(k)));
  const preferred = getTgAllCols();
  const kept = (_cMeta._salColOrder||[]).filter(c => seen.has(c));
  if (kept.length) {
    _cCols = [...kept, ...[...seen].filter(c => !kept.includes(c))];
  } else {
    _cCols = [...preferred.filter(c=>seen.has(c)), ...[...seen].filter(c=>!preferred.includes(c))];
  }
}

// (zip0236) localStorage backup key for c.json. Written on every save so
// changes (especially deletions) survive a page reload even when the user
// has no project folder set (writeFileToDisk silently fails in that case).
// openCScreen reads this first; disk is a fallback for first-ever load.
const _C_LS_KEY = 'sal-c-json';

// A config is "empty" when it has no populated grid cell (1a..5e). A name and a
// cells-count alone don't make a displayable grid — a cell-less config (e.g. a
// leftover "...Dup") is junk. These linger in the localStorage backup and
// reappear in C after every delete because the LS copy outlives the disk write.
// Prune on every read and before every write so they can't survive a reload no
// matter which store they came from. A nameless config with real cells is kept
// (it's a usable, just-unnamed grid).
// (dev0905) …and a row carrying PROSE is never junk, whether or not it has grid
// cells. c.json holds text-only pages as well as grids — Introduction, Greeting,
// Other, Sources — and those only survived this prune by accident, because each
// happened to have leftover cell assignments too. A page authored purely as ctxt
// (no cells at all) was silently deleted on the next read, so it could never be
// added by hand to the file: it vanished the first time C was opened.
function _cIsEmptyConfig(r) {
  if (!r || r._salMeta) return false;
  if (String(r.ctxt || '').trim()) return false;
  // (dev0931) A CLASSIFIED row is never junk. `ctype` says what a row is for —
  // t (menu tab), f (flashcard deck), q (quiz), o (the author's own material) —
  // and a locked tab row legitimately has NO ctxt and NO cells: its body is
  // code (the Grids list, the Search box) and the row exists only to carry the
  // tab's order and label. Without this guard every such row was deleted on the
  // next read of C, exactly as dev0905's prose pages were.
  if (String(r.ctype || '').trim()) return false;
  for (const k in r) {
    // (dev0370) A filled special-layout cell (1L / 1P-3P) counts as real content
    // too, so a 17/19 grid built only on its big/portrait cells isn't pruned.
    const isCellKey = (typeof _isGridConfigCellKey === 'function')
      ? _isGridConfigCellKey(k)
      : (/^[1-9][a-e]$/.test(k) || k === '1L' || /^[123]P$/.test(k));
    if (isCellKey && r[k] && String(r[k]).trim()) return false;
  }
  return true;
}
function _cPruneEmpty(arr) {
  return Array.isArray(arr) ? arr.filter(r => !_cIsEmptyConfig(r)) : arr;
}

// (dev0942) THE LOCK'S SECOND GUARD — the one on the way OUT.
//
// `Lock` (any non-empty value) means a row's `ctxt` is not to be edited. The
// first guard is at the Xe entry point (hotkeys.js, the E hotkey), and it was
// always only half the answer: E is not the only route in. `startEdit` in core.js
// opens ANY cell of the C table in a plain text input, `ctxt` included, and knows
// nothing about Lock — so typing into that cell walked straight past the lock and
// into the file. Every write to c.json goes through cSaveToFile, so this is the
// choke point that catches the routes nobody has thought of yet, this one and any
// future one.
//
// It compares against what was last WRITTEN, not against a constant, which is what
// makes the lock a lock rather than a freeze: clear the Lock cell, edit the ctxt,
// save — the row is unlocked at that moment, so the edit goes through and becomes
// the new baseline. Lock it again afterwards and the new text is what is held.
// That is the intended way to write prose around a locked tab's injected body.
//
// Keyed on the ROW OBJECT (a WeakMap), never on gname: gname is free text now and
// renaming a tab must not silently unlock it. A row created in-session has no
// baseline and is not guarded until its first save gives it one.
const _cLockedCtxt = new WeakMap();
function _cLockOf(row)   { return row && !row._salMeta ? String(row.Lock || '').trim() : ''; }
function _cSnapLocks(rows) {
  (rows || []).forEach(r => { if (_cLockOf(r)) _cLockedCtxt.set(r, String(r.ctxt || '')); });
}
// Put back any locked ctxt that changed, and say so. Returns the gnames it
// reverted, so the caller can tell the user rather than silently undoing typing
// they watched land in the cell.
function _cEnforceLocks(rows) {
  const reverted = [];
  (rows || []).forEach(r => {
    if (!_cLockOf(r) || !_cLockedCtxt.has(r)) return;
    const was = _cLockedCtxt.get(r);
    if (String(r.ctxt || '') === was) return;
    r.ctxt = was;
    reverted.push(String(r.gname || '').trim() || '(unnamed)');
  });
  return reverted;
}

async function cSaveToFile() {
  // (zip0251) Only update _salColOrder if _cCols actually has columns. When
  // cSaveToFile is called from outside C-mode (gridSaveToFile / reassign
  // UIDs), _cCols may be empty; we don't want to wipe the column order in
  // _salMeta in that case.
  if (_cCols && _cCols.length) _cMeta._salColOrder = _cCols.slice();
  _cMeta._salHidden    = [..._cHidden];
  _cMeta._salColWidths = Object.assign({}, _cColWidths);
  _cData = _cPruneEmpty(_cData);
  // (dev0942) Before anything is serialised — see the note above.
  const _locked = _cEnforceLocks(_cData);
  if (_locked.length) {
    try {
      toast('🔒 ctxt not saved for ' + _locked.join(', ')
          + ' — clear the Lock column to edit it', 3600);
    } catch (_) {}
    // The table is still showing what was typed, so redraw it against what is
    // actually being written. A revert nobody can see is worse than no revert.
    try { if (_cMode && typeof render === 'function') render(); } catch (_) {}
  }
  _gridConfigs = _cData;
  const payload = [_cMeta].concat(_cData);
  // (dev0942) What is going out is the new baseline the lock holds a row to —
  // including a row unlocked, edited and saved on purpose.
  _cSnapLocks(_cData);
  // Always mirror to localStorage so an FSA failure doesn't lose the edit.
  try { localStorage.setItem(_C_LS_KEY, JSON.stringify(payload)); } catch(_) {}
  const ok = await writeFileToDisk('c.json', payload);
  if (ok) setFsaStatus('📂 ' + (_fsaDir?_fsaDir.name:'') + ' — c.json saved ' + new Date().toTimeString().slice(0,8));
  if (ok) _cRefreshPublicSoon();   // (dev1486) which rows publish their text has just changed
  return ok;
}

// (dev1486) THE PUBLIC ROW FILE FOLLOWS c.json TOO. Which rows publish their
// text is decided by c.json (core.js _mlFtextRoute: a text row or a flash card
// publishes when it sits on a grid), but ml.public.json was rewritten only after
// a write of ml.json. So a card put on a new grid stayed without its text on the
// site until some unrelated row was changed on T, and nothing said so.
// Now a saved c.json rewrites the public file a moment later, once for a run of
// saves.
// The rows are read from ml.json ON DISK, never from this tab: on the C screen
// the global `data` holds c.json's rows, and a tab that is out of date must not
// publish its old copy. writePublicMl keeps every one of its own refusals (too
// few rows, a session that loaded the public file, an unreadable c.json), and
// on the live site there is no folder to write to, so nothing runs there.
let _cPubTmr = 0;
function _cRefreshPublicSoon() {
  if (typeof window.writePublicMl !== 'function' || typeof _getDir !== 'function') return;
  clearTimeout(_cPubTmr);
  _cPubTmr = setTimeout(async () => {
    try {
      const dir = await _getDir();
      if (!dir) return;
      const fh = await dir.getFileHandle('ml.json', { create: false });
      const rows = JSON.parse(await (await fh.getFile()).text());
      if (!Array.isArray(rows) || !rows[0] || !rows[0]._salMeta) return;
      await window.writePublicMl(rows);
    } catch (e) {
      console.warn('ml.public.json not refreshed after the c.json save: ' + (e && e.message ? e.message : e));
    }
  }, 1500);
}

// (zip0251) Load c.json into _cData/_cMeta from the same source openCScreen
// uses. Idempotent — subsequent calls are no-ops once _cLoaded is true.
// Extracted so gridSaveToFile and reassign-UIDs can operate on the same
// in-memory state as the C-screen, instead of doing their own fresh disk
// read (which resurrected rows that had been deleted in-session but whose
// disk write silently failed).
async function _cEnsureLoaded() {
  if (_cLoaded) return;
  let parsed = null;
  try {
    const raw = localStorage.getItem(_C_LS_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch (e) {}
  if (!parsed) {
    const dir = await _getDir();
    if (dir) {
      try {
        const fh = await dir.getFileHandle('c.json');
        parsed = JSON.parse(await (await fh.getFile()).text());
      } catch (e) {}
    }
  }
  if (!parsed) {
    try {
      const r = await fetch('c.json?t=' + Date.now());
      if (r.ok) parsed = await r.json();
    } catch (e) {}
  }
  if (!parsed) parsed = [];
  try {
    if (Array.isArray(parsed) && parsed[0]?._salMeta) {
      _cMeta = parsed[0]; _cData = parsed.slice(1);
    } else if (Array.isArray(parsed)) {
      _cData = parsed;
    } else { _cData = [parsed]; }
    _cData = _cPruneEmpty(_cData);
    _gridConfigs = _cData;
  } catch (e) { _cData = []; _gridConfigs = []; }
  cBuildCols();
  // (dev0942) The ctxt every locked row arrived holding — the baseline the save
  // guard measures against. Taken at LOAD, not at first save, so a lock is in
  // force from the moment the file is read, whichever of the three sources above
  // it came from. Both load paths do it; there is no third.
  _cSnapLocks(_cData);
  if (_cMeta._salHidden) _cHidden = new Set(_cMeta._salHidden);
  if (_cMeta._salColWidths) _cColWidths = Object.assign({}, _cMeta._salColWidths);
  _cLoaded = true;
}

async function openCScreen() {
  if (_cMode) return;

  // (zip0233) Only read from disk on the very first open. Subsequent opens
  // reuse the in-memory _cData so that in-session edits (deletes, saves)
  // are never clobbered by a fresh disk read that races with the async
  // cSaveToFile() or that reflects a stale file when FSA isn't available.
  // cSaveToFile() remains the authoritative write path — if it fails the
  // existing toast warns the user.
  if (!_cLoaded) {
    // (zip0236) Read order: localStorage backup first, then FSA folder, then
    // HTTP fetch. The localStorage backup is written on every cSaveToFile so
    // it holds the most recent in-app state — including deletions that
    // didn't make it to disk because no project folder was set. If LS is
    // absent (first-ever load on this device), fall back to disk.
    let parsed = null;
    try {
      const raw = localStorage.getItem(_C_LS_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (e) { /* corrupt LS — fall through */ }
    if (!parsed) {
      // (zip0139) Try the project folder (FSA) first; fall back to HTTP fetch.
      const dir = await _getDir();
      if (dir) {
        try {
          const fh = await dir.getFileHandle('c.json');
          parsed = JSON.parse(await (await fh.getFile()).text());
        } catch (e) { /* fall through to HTTP */ }
      }
    }
    if (!parsed) {
      try {
        const r = await fetch('c.json?t=' + Date.now());
        if (r.ok) parsed = await r.json();
      } catch (e) { /* fall through to empty */ }
    }
    if (!parsed) {
      toast('No c.json available\n(set project folder, or place c.json next to index.html)', 2500);
      parsed = [];
    }
    try {
      if (Array.isArray(parsed) && parsed[0]?._salMeta) {
        _cMeta = parsed[0]; _cData = parsed.slice(1);
      } else if (Array.isArray(parsed)) {
        _cData = parsed;
      } else { _cData = [parsed]; }
      _cData = _cPruneEmpty(_cData);
      _gridConfigs = _cData;
    } catch (e) { _cData = []; _gridConfigs = []; }
    _cSnapLocks(_cData);          // (dev0942) see the note in _cEnsureLoaded
    _cLoaded = true;
  }

  _cMode = true;
  _tSave = { data, cols, hidden, colWidths, sortCol, sortDir, sortedIdx,
             rowFilter, focus, pending, checkedRows, metaRow };

  data       = _cData;
  cols       = _cCols;
  hidden     = _cHidden;
  colWidths  = _cColWidths;
  sortCol    = _cSortCol;
  sortDir    = _cSortDir;
  sortedIdx  = _cSortedIdx;
  rowFilter  = _cRowFilter;
  focus      = _cFocus;
  pending    = _cPending;
  checkedRows= _cChecked;
  metaRow    = _cMeta;

  cBuildCols(); cols = _cCols;
  if (_cMeta._salHidden)    hidden    = new Set(_cMeta._salHidden);
  if (_cMeta._salColWidths) colWidths = Object.assign({}, _cMeta._salColWidths);

  buildSort();
  document.getElementById('toolbar').style.display  = 'none';
  document.getElementById('ctoolbar').style.display = 'flex';
  render();
  cUpdateStatus();
}

function closeCScreen() {
  if (!_cMode) return;
  // Capture C state
  _cData      = data; _cCols = cols.slice(); _cHidden = new Set(hidden);
  _cColWidths = Object.assign({}, colWidths); _cSortCol = sortCol; _cSortDir = sortDir;
  _cSortedIdx = sortedIdx; _cRowFilter = rowFilter; _cFocus = focus;
  _cPending   = pending; _cChecked = new Set(checkedRows);
  _cMeta._salColOrder  = _cCols;
  _cMeta._salHidden    = [..._cHidden];
  _cMeta._salColWidths = Object.assign({}, _cColWidths);
  _gridConfigs = _cData;
  _cMode = false;
  _cGnameFilter = '';  // clear gname filter on exit
  _cCtypeFilter = '';  // (dev0931) …and the ctype filter with it
  { const s = document.getElementById('cTypeSel'); if (s) s.value = ''; }
  if (_tSave) {
    data=_tSave.data; cols=_tSave.cols; hidden=_tSave.hidden; colWidths=_tSave.colWidths;
    sortCol=_tSave.sortCol; sortDir=_tSave.sortDir; sortedIdx=_tSave.sortedIdx;
    rowFilter=_tSave.rowFilter; focus=_tSave.focus; pending=_tSave.pending;
    checkedRows=_tSave.checkedRows; metaRow=_tSave.metaRow; _tSave=null;
  }
  document.getElementById('ctoolbar').style.display = 'none';
  document.getElementById('toolbar').style.display  = 'flex';
  render();
}

function cUpdateStatus() {
  const el = document.getElementById('cstatus'); if (!el) return;
  const total = _cData.length;
  const vis   = rowFilter ? _cData.filter(r=>rowMatchesFilter(r)).length : total;
  el.textContent = total+' collections · '+visCols().length+' cols'
    +(hidden.size?' ('+hidden.size+' hidden)':'')
    +(rowFilter?' 🔍 '+vis+'/'+total:'')
    +(_cGnameFilter?' 🔍 gname:"'+_cGnameFilter+'"':'')
    +(_cCtypeFilter?' 🔍 '+(document.getElementById('cTypeSel')?.selectedOptions[0]?.text||_cCtypeFilter):'')
    +(checkedRows.size?' · '+checkedRows.size+' ✓':'');
}

// (dev1167) The ctype dropdown replaces dev0931's g f q t o buttons. It blurs
// after a pick because C's hotkeys (M, Enter, T, G…) stand down while a SELECT
// has focus.
(function wireCCtypeFilter() {
  const sel = document.getElementById('cTypeSel');
  if (!sel) return;
  sel.addEventListener('change', () => {
    _cCtypeFilter = sel.value;
    sel.blur();
    buildSort(); render(); cUpdateStatus();
  });
})();

// Filter Gname — live substring filter on gname column
(function wireCFilterGname() {
  const btn   = document.getElementById('cFilterGnameBtn');
  const input = document.getElementById('cFilterGnameInput');
  if (!btn || !input) return;

  function applyGnameFilter(val) {
    _cGnameFilter = val.trim().toLowerCase();
    buildSort(); render(); cUpdateStatus();
  }

  function setFilterActive(active) {
    if (active) {
      btn.textContent = '✕ Gname Filter';
      btn.style.borderColor = '#f44'; btn.style.color = '#f88';
      input.style.display = 'inline-block';
      input.focus();
    } else {
      btn.textContent = '🔍 Filter Gname';
      btn.style.borderColor = '#adf'; btn.style.color = '#adf';
      input.style.display = 'none';
      input.value = '';
      _cGnameFilter = '';
      buildSort(); render(); cUpdateStatus();
    }
  }

  btn.addEventListener('click', () => {
    if (input.style.display !== 'none' || _cGnameFilter) setFilterActive(false);
    else setFilterActive(true);
  });

  input.addEventListener('input', () => applyGnameFilter(input.value));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { setFilterActive(false); e.stopPropagation(); }
    if (e.key === 'Enter')  { input.blur(); }
  });
})();

// (dev0905) RELOAD FROM DISK. openCScreen reads the localStorage backup FIRST
// (see _C_LS_KEY) so in-app deletions survive a reload with no project folder
// set. The cost is that c.json edited on disk — by hand, by a script, or by a
// git pull — is invisible: the browser keeps serving its own older copy for as
// long as that key exists, with nothing on screen to say so. This drops the
// backup and re-reads through the normal path (project folder, then HTTP).
//
// It DISCARDS whatever is only in localStorage, so it confirms first.
async function cReloadFromDisk() {
  if (!_cMode) return;
  if (!confirm('Reload c.json from disk?\n\n'
             + 'Any C-screen change that never made it to the file '
             + '(no project folder set) will be lost.')) return;
  try { localStorage.removeItem(_C_LS_KEY); } catch (_) {}
  _cLoaded = false;
  closeCScreen();
  await openCScreen();
  toast('↻ Reloaded c.json from disk — ' + _cData.length + ' configs', 2200);
}

document.getElementById('cReloadBtn').addEventListener('click', cReloadFromDisk);

// DateFill — fill blank DateAdded and DateModified in C-screen
document.getElementById('cDateFillBtn').addEventListener('click', () => {
  if (!_cMode) return;
  const now = isoNow();
  let filled = 0;
  _cData.forEach(r => {
    let changed = false;
    if (!r.DateAdded)    { r.DateAdded    = now; changed = true; }
    if (!r.DateModified) { r.DateModified = now; changed = true; }
    if (changed) filled++;
  });
  if (filled) {
    cSaveToFile(); render();
    toast('✓ DateFill: ' + filled + ' record' + (filled>1?'s':'') + ' updated', 2000);
  } else {
    toast('All records already have dates', 1500);
  }
});

function cMakeActive() {
  const sel = [...checkedRows]; let idx = null;
  if (sel.length===1) idx=sel[0];
  else if (focus!==null) idx=vr(focus.r);
  if (idx===null) { toast('Select a row first (click or check)',1500); return; }
  const stored = _cData[idx]; if (!stored) return;
  // (dev0373) Activate a CLONE so live cut/swap (and per-cell zoom) edits a working
  // copy — NOT the stored config. Before this, _gridActiveConfig === _cData[idx], so
  // rearranging cells mutated the saved config in place; a later "save as <new name>"
  // (Ctrl+Alt+G) then wrote BOTH the now-corrupted original and the new copy, so the
  // two rows came out identical (the "19 does it hold → 19 swaps is identical" bug —
  // the swaps WERE captured, they just also overwrote the source). The stored config
  // now stays pristine until an explicit SAME-name save overwrites it.
  const cfg = JSON.parse(JSON.stringify(stored));
  _gridActiveConfig = cfg; _gridSource = 'C'; _gridName = cfg.gname||'';
  if (typeof _gridApplyConfigZoom === 'function') _gridApplyConfigZoom(cfg); // (dev0346) global + per-cell zoom
  // (zip0153/0502) Derive layout + footprint from cfg.cells (25/16/9/4 → square
  // 5/4/3/2; 17/19 → ring; 3/12/27 → portrait). _gridApplyConfigToRows mirrors the
  // cell→UID map onto row.cell for whichever layout it is. Persist via _setGridGsize.
  const tdata = _tSave ? _tSave.data : data;
  const info = _gridApplyConfigToRows(cfg, tdata);
  const gsize = info.gsize;
  _setGridGsize(gsize, { skipSave: true }); // skipSave: about to save() below
  metaRow = metaRow || { _salMeta: true };
  metaRow._salGsize = gsize;
  // (dev0629) Persist the layout token too — after a page reload _gridSource
  // resets to 'T' and _gridActiveConfig to null, so _gridCurrentLayout() fell
  // back to 'square': a 17/19 config rendered as a plain 5×5 and the 1L/1P-3P
  // row (whose cell matches no square cell) silently vanished, leaving an empty
  // 3×3 center. With the token in meta, the T-source fallback renders it right.
  // Must be stamped AFTER _setGridGsize, which clears any non-square _salLayout.
  metaRow._salLayout = info.layout;
  closeCScreen(); save();
  toast('✓ Active: '+(cfg.gname||'(unnamed)')+' ('+(typeof _gridLayoutLabel==='function'?_gridLayoutLabel(info.layout,gsize):gsize+'×'+gsize)+')',1500);
  gridShow();
}

function cDeleteSelected() {
  // (dev0372) Delete ALL checked rows, not just one. The old code only handled a
  // single selection: when 2+ rows were checked, `sel.length===1` was false so it
  // skipped the checked set entirely and fell back to the focused row (or bailed
  // with "Select a row first"). Marking several unwanted configs and pressing
  // Delete therefore appeared to do nothing. checkedRows holds DATA indices into
  // _cData (see core.js checkbox handler + cMakeActive).
  let idxs = [...checkedRows];
  if (!idxs.length && focus !== null) idxs = [vr(focus.r)];     // fall back to focus when nothing checked
  idxs = idxs.filter(i => i != null && _cData[i]);
  if (!idxs.length) { toast('Select a row first (check a box or click a row)', 1500); return; }
  const names = idxs.map(i => _cData[i].gname || 'unnamed');
  const msg = idxs.length === 1
    ? 'Delete collection "' + names[0] + '"?'
    : 'Delete ' + idxs.length + ' collections?\n\n' + names.slice(0, 12).join(', ') + (names.length > 12 ? ', …' : '');
  if (!confirm(msg)) return;
  // Splice high→low so each removal doesn't shift the indices still to delete.
  idxs.sort((a, b) => b - a).forEach(i => _cData.splice(i, 1));
  data = _cData;
  checkedRows.clear(); focus = null;
  buildSort(); render(); cUpdateStatus();
  cSaveToFile();
}

// (dev0715) Duplicate the selected collection. The copy is a deep clone inserted
// directly below the source, named "<gname>_d" — or "_d2", "_d3", … when that
// name is already taken (comparison is case-insensitive, matching how the user
// reads the list). Dates are re-stamped so the copy looks new, not inherited.
// (dev0733) Duplicating a COPY continues the same series instead of stacking a
// second suffix: "Greeting_d3" → "Greeting_d4", never "Greeting_d3_d". Any
// trailing _d / _d<N> is stripped off first, so the whole family always numbers
// off the one original stem. Other suffixes ("Greeting_o") are left alone —
// only the duplicate marker this function itself writes is treated as one.
function _cNextDupName(base) {
  base = String(base || '').replace(/_d\d*$/i, '');
  const taken = new Set(_cData.map(r => String(r && r.gname || '').trim().toLowerCase()));
  let cand = base + '_d';
  if (!taken.has(cand.toLowerCase())) return cand;
  for (let n = 2; ; n++) {
    cand = base + '_d' + n;
    if (!taken.has(cand.toLowerCase())) return cand;
  }
}

function cDuplicateSelected() {
  if (!_cMode) return;
  const sel = [...checkedRows];
  let idx = null;
  if (sel.length === 1) idx = sel[0];
  else if (sel.length > 1) { toast('Duplicate works on one row — check just one', 1800); return; }
  else if (focus !== null) idx = vr(focus.r);
  if (idx === null || !_cData[idx]) { toast('Select a row first (click or check)', 1500); return; }

  const src  = _cData[idx];
  const copy = JSON.parse(JSON.stringify(src));
  copy.gname = _cNextDupName(String(src.gname || '').trim());
  const now = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
  copy.DateAdded = now; copy.DateModified = now;

  _cData.splice(idx + 1, 0, copy);
  data = _cData; _gridConfigs = _cData;
  checkedRows.clear();
  buildSort(); render(); cUpdateStatus();
  cSaveToFile();
  toast('✓ Duplicated as "' + copy.gname + '"', 2000);
}

// (dev0733) Alt+↑ / Alt+↓ — move the focused collection UP or DOWN one place in
// c.json (plain ↑/↓ still navigate, as everywhere else in the table). The order
// in c.json is the order the menu and the config pickers list grids in, so this
// is how a grid gets promoted or filed away without hand-editing the file.
//
// The move is by VISIBLE neighbour, not by raw array index: with a gname filter
// (or the F row filter) on, Alt+↓ swaps past the row you can actually see below,
// hopping over the hidden ones in between. A column SORT is different — the view
// order isn't the file order at all there, so the move is refused rather than
// silently rearranging rows somewhere off-screen.
function cMoveFocusedRow(dir) {
  if (!_cMode) return;
  if (sortCol) {
    toast('Sorted view — click the ' + sortCol + ' header until the sort clears, then Alt+↑/↓ moves rows', 2600);
    return;
  }
  if (focus === null || focus.r == null) { toast('Click a row first', 1500); return; }
  const vis = [], nView = sortedIdx ? sortedIdx.length : data.length;
  for (let vi = 0; vi < nView; vi++) { if (rowMatchesFilter(data[vr(vi)])) vis.push(vi); }
  const pos = vis.indexOf(focus.r);
  if (pos < 0) return;
  const targetVi = vis[pos + dir];
  if (targetVi === undefined) { toast(dir < 0 ? 'Already first' : 'Already last', 1200); return; }

  const di = vr(focus.r), tdi = vr(targetVi);
  const row = data[di];
  if (!row) return;
  // splice-out then splice-in at the target index: when tdi > di everything above
  // di has already shifted down one, so tdi is exactly "just past the target".
  data.splice(di, 1);
  data.splice(tdi, 0, row);
  _cData = data; _gridConfigs = _cData;

  buildSort();
  const newDi = data.indexOf(row);
  focus = { r: sortedIdx ? sortedIdx.indexOf(newDi) : newDi, c: focus.c || 0 };
  render(); cUpdateStatus();
  cSaveToFile();
  toast('↕ "' + (row.gname || '(unnamed)') + '" moved ' + (dir < 0 ? 'up' : 'down')
    + ' — now #' + (newDi + 1) + ' of ' + data.length, 1400);
}

document.addEventListener('keydown', e => {
  if (!_cMode) return;
  if (!e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const t = e.target, tag = t && t.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
  e.preventDefault(); e.stopPropagation();
  cMoveFocusedRow(e.key === 'ArrowUp' ? -1 : 1);
}, true);

// (dev0375) G in grid: open the cell-under-the-mouse's source page in a new tab.
// (dev0533) Prefer `linkpage` (the source webpage — set for videos and for
// imagefinder3 image rows); fall back to `link` (the media URL itself) when a
// row has no separate source page.
// (dev0547) Rewrite so `g` never just downloads a raw media file:
//   1. A real recorded linkpage wins. The "noLinkpageYet" sentinel is a TODO
//      marker (row still needs a source page) — treated as absent.
//   2. If the link is itself a webpage (YouTube / Vimeo / IG / article), that
//      page IS the source → open it.
//   3. Raw media (image / direct video) with no recorded source page:
//        · image → open a Google reverse-image search for it (find the source)
//        · video → toast (a raw MP4 can't be reverse-searched)
//      …in BOTH modes (dev0708; was dev-only + Google Lens).
//
// (dev0708) STEP 3 NOW ANSWERS IN BOTH MODES, and with a different Google. The
// user-mode branch was a dead end: g is documented in Gu as "go to cell's page",
// and on an image with no recorded linkpage it did nothing but apologise. A
// reverse-image search is the honest answer to "where is this from" when nobody
// has recorded one yet — often it is the ONLY answer.
//
// (dev0709) BACK TO LENS. dev0708 sent this to www.google.com/searchbyimage
// because the classic Google Images entry lands on the LIST of pages carrying
// the exact image, which is a better answer to "where is this from" than Lens's
// visual matches. It no longer exists: Google now serves a plain 404 ("The
// requested URL /searchbyimage was not found on this server") for that path,
// with no redirect into the Lens surface the note assumed. A 404 is a worse
// answer than an imperfect one, so lens.google.com/uploadbyurl is the URL again
// — it opens on visual matches, and its own "Exact matches" tab is one click
// from the source list dev0708 was reaching for.
//
// The image URL is handed to Google, so this only ever runs on rows whose media
// is already public — which is every row that can appear in a grid.
var _RAW_IMG_RE = /\.(jpg|jpeg|png|gif|webp|avif|bmp|svg)$/i;
var _RAW_VID_RE = /\.(mp4|mov|webm|ogg|avi|mkv|m4v)$/i;
//
// (dev0738) Split in two. The resolution below is now _gridOpenRowSource(row),
// taking the row explicitly, because the Gu long-press menu's "Go author site"
// has a row but no hovered cell — a finger leaves no hover. `g` on desktop is
// unchanged: it still reads _gridHoverCell and hands the row straight down.
window._gridOpenLink = function() {
  var cell = (typeof _gridHoverCell !== 'undefined') ? _gridHoverCell : null;
  var row = cell && cell._rowData;
  if (!row) {
    if (typeof _gridToast === 'function') _gridToast('Hover over a cell first', 1400);
    return;
  }
  window._gridOpenRowSource(row);
};

window._gridOpenRowSource = function(row) {
  if (!row) {
    if (typeof _gridToast === 'function') _gridToast('No row on this cell', 1400);
    return;
  }
  var lp = row.linkpage;
  if (lp && lp !== 'noLinkpageYet') { window.open(lp, '_blank', 'noopener'); return; }

  var link = row.link || '';
  if (!link) {
    if (typeof _gridToast === 'function') _gridToast('No link on this cell', 1400);
    return;
  }

  var path = link.split(/[?#]/)[0];
  var isImg = _RAW_IMG_RE.test(path);
  var isVid = _RAW_VID_RE.test(path);
  // Not a raw media file → the link is a real page (video watch page, article,
  // IG post, …). Opening it goes to the source, so just open it.
  if (!isImg && !isVid) { window.open(link, '_blank', 'noopener'); return; }

  if (isImg) {
    window.open('https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(link),
                '_blank', 'noopener');
    if (typeof _gridToast === 'function') {
      _gridToast('No source page recorded — searching Google for this image', 2000);
    }
    return;
  }
  // Direct video, either mode: nothing useful to reverse-search — a raw MP4 has
  // no image for Google to match on.
  if (typeof _gridToast === 'function') _gridToast('No source page recorded (direct video)', 1600);
};

// (dev1505) Where the picture or video of a row comes from: Alt+G on T
// (core.js _tGoSource). url = the page to open; without one, the rest says why:
//   media  'picture' | 'video' | '' (the row has neither)
//   lens   the Google Lens search for a picture
//   said   what the row does say, when linkpage holds a name and not an address
//   links  pages linked in the row's text. They may be about the animal and not the
//          source, so they are offered, never opened by themselves.
window._salSourceOf = function(row) {
  var out = { url: '', media: '', lens: '', said: '', links: [] };
  if (!row) return out;
  var web = /^https?:\/\//i;
  var link = String(row.link || '').trim();
  var lp = String(row.linkpage || '').trim();
  if (web.test(lp)) { out.url = lp; return out; }
  if (lp && lp !== 'noLinkpageYet') out.said = lp;

  // A 3D model, our own copy of one, or a still picture of one: its Sketchfab page
  if (typeof window.is3dLink === 'function' && window.is3dLink(link)) { out.url = window.sketchfabPageUrl(link); return out; }
  var still = (typeof window.get3dThumbId === 'function') && window.get3dThumbId(link);
  if (still) { out.url = 'https://sketchfab.com/models/' + still; return out; }

  var path = link.split(/[?#]/)[0];
  var isVid = _RAW_VID_RE.test(path);
  // A picture address can carry its ending after the ? or # (washingtonpost, eurekalert);
  // a wiki File: page ends in .jpg and is a page all the same.
  var isImg = !/\/wiki\/(File|Image):/i.test(path) && (_RAW_IMG_RE.test(path)
    || (row.ltype === 'i' && /\.(jpe?g|png|gif|webp|avif|bmp|svg)(?![a-z0-9])/i.test(link.slice(path.length))));
  if (web.test(link) && !isImg && !isVid) { out.url = link; return out; }

  // Three picture sites whose file address holds the number or name of its page
  var m = link.match(/staticflickr\.com\/(?:\d+\/)+(\d+)_/i);
  if (m) { out.url = 'https://www.flickr.com/photo.gne?id=' + m[1]; return out; }
  m = link.match(/upload\.wikimedia\.org\/wikipedia\/([a-z-]+)\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^\/?#]+)/i);
  if (m) {
    out.url = 'https://' + (m[1] === 'commons' ? 'commons.wikimedia' : m[1] + '.wikipedia') + '.org/wiki/File:' + m[2];
    return out;
  }
  m = link.match(/inaturalist[^\/]*\/photos\/(\d+)\//i);
  if (m) { out.url = 'https://www.inaturalist.org/photos/' + m[1]; return out; }

  out.media = isImg ? 'picture' : (isVid ? 'video' : '');
  if (isImg) out.lens = 'https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(link);
  if (/^[\w-]+(\.[\w-]+)+$/.test(out.said)) out.links.push('https://' + out.said);
  (String(row.ftext || '').match(/https?:\/\/[^\s"'<>)]+/gi) || []).forEach(function(u) {
    u = u.replace(/&amp;/gi, '&').replace(/[.,;:]+$/, '');
    var p = u.split(/[?#]/)[0];
    if (u === link || _RAW_IMG_RE.test(p) || _RAW_VID_RE.test(p)) return;
    if (out.links.length < 4 && out.links.indexOf(u) < 0) out.links.push(u);
  });
  return out;
};

// (dev0548) Companion to `g` (the reverse-image search): once you've found the
// source page in the Lens tab and COPIED its URL, press Ctrl+V over the SAME
// cell to record it as that row's linkpage — replacing the "noLinkpageYet"
// backlog marker. Persists via save(); dev-only (needs FSA write + a secure
// context for the clipboard read, which localhost provides).
window._gridPasteSource = async function() {
  var userMode = (typeof _isUserMode === 'function') && _isUserMode();
  if (userMode) return;   // review workflow is dev-only
  var cell = (typeof _gridHoverCell !== 'undefined') ? _gridHoverCell : null;
  var row = cell && cell._rowData;
  if (!row) { if (typeof _gridToast === 'function') _gridToast('Hover the cell first', 1400); return; }
  var txt = '';
  try { txt = (await navigator.clipboard.readText()) || ''; }
  catch (err) {
    if (typeof _gridToast === 'function') _gridToast('Clipboard blocked — copy the source URL first', 2200);
    return;
  }
  txt = txt.trim();
  if (!/^https?:\/\/\S+$/i.test(txt)) {
    if (typeof _gridToast === 'function') _gridToast('Clipboard is not a URL', 1800);
    return;
  }
  if (txt === (row.link || '')) {
    if (typeof _gridToast === 'function') _gridToast('That is the image URL, not its source page', 2200);
    return;
  }
  row.linkpage = txt;
  if (typeof save === 'function') save();
  var n = _countNoLinkpageYet();
  if (typeof _gridToast === 'function') _gridToast('✓ Source saved · ' + n + ' left', 1800);
};

// (dev0548) How many rows still carry the linkpage="noLinkpageYet" TODO marker.
function _countNoLinkpageYet() {
  if (typeof data === 'undefined' || !Array.isArray(data)) return 0;
  var n = 0;
  for (var i = 0; i < data.length; i++) { if (data[i] && data[i].linkpage === 'noLinkpageYet') n++; }
  return n;
}
window._countNoLinkpageYet = _countNoLinkpageYet;

// (dev0548) The backlog count used to be a pill in the grid's bottom-left
// corner. (dev0721) That pill is gone: it reported on the whole table, not on
// the pictures it was drawn over, so it was chrome in the way of the content.
// The count now lives in T's Housekeeping menu (🔗 Need Source), which both
// shows it and filters the table down to the rows in question.

// (dev0375) C in grid: toggle closed captions on all YT/Vimeo iframes.
// postMessage works for both buffered and unbuffered YT players.
var _gridCaptionsOn = false;
window._gridToggleCaptions = function() {
  _gridCaptionsOn = !_gridCaptionsOn;
  var gridEl = document.getElementById('gridContainer');
  if (gridEl) {
    var iframes = gridEl.querySelectorAll('iframe');
    for (var i = 0; i < iframes.length; i++) {
      var iframe = iframes[i];
      var src = iframe.src || '';
      try {
        if (/youtube/.test(src)) {
          var msg = _gridCaptionsOn
            ? JSON.stringify({event:'command', func:'setOption', args:['captions','track',{languageCode:'en'}]})
            : JSON.stringify({event:'command', func:'unloadModule', args:['captions']});
          iframe.contentWindow.postMessage(msg, '*');
        } else if (/vimeo/.test(src)) {
          var vmsg = _gridCaptionsOn
            ? JSON.stringify({method:'enableTextTrack', value:{language:'en', kind:'captions'}})
            : JSON.stringify({method:'disableTextTrack'});
          iframe.contentWindow.postMessage(vmsg, 'https://player.vimeo.com');
        }
      } catch (_) {}
    }
  }
  // (dev0982) No Captions ON / OFF toast — the captions themselves say it.
};
