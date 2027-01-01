'use strict';

// ══════════════════════════════════════════════════════════════════════════════
// ESCAPE = always leave text field  (zip0130)
// ══════════════════════════════════════════════════════════════════════════════
// Press Esc when an input/textarea/contenteditable has focus: blur it.
// That's it. Single-letter hotkeys then work because no input has focus.
//
// (Older zip0121 behavior toggled focus back on a second Esc — removed by
// user request: "Escape always leaves text field." Simpler model, no state
// machine, fewer surprises.)
//
// Capture-phase + stopImmediatePropagation when blurring, so existing
// close-on-Esc handlers (which would otherwise close the current screen)
// don't conflict.

(function() {
  function isInput(el) {
    if (!el) return false;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
    const ae = document.activeElement;
    if (!isInput(ae)) return;  // Not in a field — let other Esc handlers fire normally

    // (zip0161) When the text editor (Xe) is open, let the editor's own Esc
    // handler close it directly (no save). Do NOT blur here.
    if (document.getElementById('textEditorOverlay')) return;

    // In a field: blur it. Block other capture-phase handlers (overlay
    // close-on-Esc) so the screen doesn't close.
    ae.blur();
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
})();

// ══════════════════════════════════════════════════════════════════════════════
// LAST-RECORD MEMORY (zip0122)
// ══════════════════════════════════════════════════════════════════════════════
// Tracks the UID of the most recently viewed/edited/annotated row across all
// screens. Displayed in the badge next to the version. Used to restore focus
// when returning from D (Dictionary) to T or G.
//
// Hooks (each calls setLastUID with the row's UID):
//   - render() in T view (focus changes via arrow keys)
//   - brShow() in Annotate
//   - openVideoEditor wrapper for E
//   - gridOpenFullscreen for V
//   - All _lastGridRow assignments (cell click, grid double-click, etc.)
//
// Restore-from-D: closeDictionary is wrapped to call _restoreFocusToLastUID
// after the dict overlay is gone.

window._lastUID = null;

// (dev1169) MOST-RECENTLY-USED ml.json ROWS, for G's right-click "Add row". Fed
// from setLastUID, which every screen already calls. T calls it on each arrow
// press, so a row only counts once it has held for _SAL_MRU_DWELL_MS: scrolling
// past thirty rows must not push out the ones actually worked on. Per-browser
// (localStorage); UIDs only, so a row deleted later just drops out of the list.
var _SAL_MRU_KEY = 'salMruUids', _SAL_MRU_MAX = 30, _SAL_MRU_DWELL_MS = 1200;
var _salMruTimer = null;
window._salMruGet = function() {
  try {
    var a = JSON.parse(localStorage.getItem(_SAL_MRU_KEY) || '[]');
    return Array.isArray(a) ? a.map(String) : [];
  } catch (_) { return []; }
};
window._salMruNote = function(uid) {
  var s = String(uid == null ? '' : uid);
  if (!/^\d+$/.test(s)) return;   // synthesized rows (pres:…, link cells) aren't ml.json rows
  var a = window._salMruGet().filter(function(u) { return u !== s; });
  a.unshift(s);
  try { localStorage.setItem(_SAL_MRU_KEY, JSON.stringify(a.slice(0, _SAL_MRU_MAX))); } catch (_) {}
};
window._salMruDwell = function(uid) {
  clearTimeout(_salMruTimer);
  _salMruTimer = setTimeout(function() { window._salMruNote(uid); }, _SAL_MRU_DWELL_MS);
};

window.setLastUID = function(uid) {
  if (uid === undefined || uid === null || uid === '') return;
  const s = String(uid);
  if (window._lastUID === s) return;          // no change, skip render
  window._lastUID = s;
  window._salMruDwell(s);   // (dev1169) G right-click → Add row list
  const el = document.getElementById('uid-badge');
  if (!el) return;
  el.style.display = 'block';
  el.textContent = 'UID:' + s;
  el.title = 'Last record: ' + s + ' (focus is restored to this row when leaving D)';
};

// Restore focus in T (or G) to the row with _lastUID, after returning from D.
window._restoreFocusToLastUID = function() {
  if (!window._lastUID) return;
  if (typeof data === 'undefined' || !Array.isArray(data)) return;
  const di = data.findIndex(r => String(r.UID) === window._lastUID);
  if (di < 0) return;

  // If grid is showing, scroll its cell into view (no focus mechanism in G;
  // cell highlight is enough). Otherwise restore T focus.
  const gridOpen = document.getElementById('gridOverlay') &&
                   document.getElementById('gridOverlay').style.display === 'flex';
  if (gridOpen) {
    // Grid doesn't track focus per-cell, but we can scroll the matching cell
    // into view if the row has a `cell` mapping.
    const row = data[di];
    if (row && row.cell) {
      const cellEl = document.querySelector('#gridOverlay [data-cell="' + row.cell + '"]');
      if (cellEl) cellEl.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
    return;
  }

  // T view: set focus, render, scroll into view
  const vi = (typeof sortedIdx !== 'undefined' && sortedIdx)
    ? sortedIdx.indexOf(di) : di;
  if (vi < 0) return;
  focus = { r: vi, c: 0 };
  if (typeof render === 'function') render();
  // (dev0329) Windowed table: the row may not be mounted after render — scroll it
  // into the window (which mounts + focuses it) instead of querying td.focus.
  if (typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(vi);
};

// ══════════════════════════════════════════════════════════════════════════════
// SINGLE-LETTER HOTKEY CAPTURE (G/T/E)
// ══════════════════════════════════════════════════════════════════════════════
// Since table cells are NOT editable by typing, single letters work as hotkeys
// G = Grid, T = Table, E = VideoEditor, A = Annotate, M = Menu, C = Collection, V = View fullscreen
window._pendingHotkey = null;

// (dev0352) True only when the bare Table screen owns the keyboard — no overlay
// (G/V/E/Xe/Dictionary/slideshow/collection) is on top and we're in dev mode.
// Gates the Ctrl+D / Alt+R Table actions so they never fire over another screen.
function _tScreenActive() {
  if (typeof _isUserMode === 'function' && _isUserMode()) return false;
  if (typeof _cMode !== 'undefined' && _cMode) return false;
  if (document.getElementById('video-editor-overlay')) return false;
  if (document.getElementById('textEditorOverlay'))    return false;
  if (document.getElementById('dictOverlay'))          return false;
  if (document.getElementById('slideshowOverlay'))     return false;
  if (document.getElementById('mergeModal'))           return false;
  if (document.getElementById('mcCardOverlay'))        return false;   // (dev0851) MakeCard
  const flexOpen = id => { const el = document.getElementById(id); return !!el && el.style.display === 'flex'; };
  if (flexOpen('gridOverlay'))    return false;
  if (flexOpen('gridFullscreen')) return false;
  return true;
}

// (dev0352) Alt+R — re-sort T so the most-recently-modified rows come first,
// pull the list to the top, and focus the new top row. If the row that was
// focused before the re-sort is still visible in the viewport afterwards, keep
// focus on it instead of yanking focus to the top.
function _resortByModified() {
  // Remember the DATA row that was focused (survives the re-sort) + its column.
  const prevDi = (focus && focus.r != null) ? vr(focus.r) : -1;
  const prevC  = (focus && focus.c != null) ? focus.c : 0;

  sortCol = 'DateModified';
  sortDir = 'desc';
  buildSort();

  // Pull to the top first so the window/visibility math reflects the final scroll.
  const wrap = document.getElementById('wrap');
  if (wrap) wrap.scrollTop = 0;
  render();                         // rebuilds _tVisList in the new order, at top

  // Default: focus the new top row.
  let targetVi = _tVisList.length ? _tVisList[0].vi : 0;

  // Exception: previously-focused row still on screen after scroll-to-top → keep it.
  if (prevDi >= 0) {
    const prevPos = _tVisList.findIndex(o => o.di === prevDi);
    if (prevPos >= 0) {
      const rowH = (typeof _tRowHeight === 'function') ? _tRowHeight() : 25;
      const clientH = wrap ? (wrap.clientHeight || 0) : 0;
      const visibleRows = rowH > 0 ? Math.floor(clientH / rowH) : 0;
      if (prevPos < visibleRows) targetVi = _tVisList[prevPos].vi;
    }
  }

  focus = { r: targetVi, c: prevC };
  render();                         // repaint with the focus highlight (still at top)
  toast('↻ Re-sorted by DateModified — newest at top', 1500);
}

window.addEventListener('keydown', function(e) {
  // (dev1394) T's row menu is open: its letters pick an entry, nothing else hears them.
  if (_ctxMenuKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (_srcBoxKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }   // (dev1505)
  // Skip if in an input field or contenteditable
  const tag = document.activeElement?.tagName;
  // If focus is inside an iframe, activeElement is the iframe itself (tag=IFRAME)
  // — do not block hotkeys in that case (iframe has its own key handling)
  const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
                     document.activeElement?.contentEditable === 'true';
  // (zip0160) Esc in a text field = blur (defocus). This lets the user
  // press Esc once to leave the field, then bare-letter hotkeys work
  // immediately. Without this, the user had to click outside the field.
  if (isEditable && e.key === 'Escape') {
    // (dev0350) Xe (text editor) owns a two-stage Esc (first unfocus, then leave)
    // in its own capture listener — don't pre-blur here or stage one is lost.
    if (document.getElementById('textEditorOverlay')) return;
    e.preventDefault();
    document.activeElement.blur();
    return;
  }
  if (isEditable) return;

  // (dev0570) Bare 0 = toggle browser fullscreen (the F11 equivalent), from ANY
  // screen. Placed BEFORE the modifier/overlay bails below so it fires everywhere
  // (T, Grid, V, Xe, slideshow, menu…), but AFTER the isEditable return above so
  // typing 0 in a field is unaffected. Guarded to BARE 0 so Ctrl+0 (browser zoom
  // reset) and Alt/Shift combos still pass through. Replaces the removed
  // auto-fullscreen-on-first-tap (boot.js _toggleFullscreen).
  if (e.key === '0' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    if (window._toggleFullscreen) window._toggleFullscreen();
    return false;
  }

  // (dev0996) Alt+A = flip between the I (Instagram) screen and T, from anywhere.
  // I open → close it (back to T); otherwise open I the same way bare i does.
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
      && (e.key === 'a' || e.key === 'A' || e.code === 'KeyA')) {
    e.preventDefault(); e.stopPropagation();
    if (typeof window._hkStagingToggle === 'function') window._hkStagingToggle('i');
    return false;
  }

  // (dev0352) Modified-key Table actions that must beat the browser defaults,
  // checked BEFORE the bare-modifier bail-out below. Only when the Table screen
  // owns the keyboard — elsewhere the browser default is left intact.
  //   Ctrl/⌘+D = duplicate the focused row (overrides Chrome "bookmark page")
  //   Alt+R    = re-sort T by DateModified (newest first) + refresh focus/scroll
  // (dev1299) Not while the I screen is open: there Ctrl+D is d_ig.js's Download press,
  // and this listener runs first, so it also duplicated the focused T row behind I.
  if (_tScreenActive() && !(typeof window.isIgScreenOpen === 'function' && window.isIgScreenOpen())) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
        && (e.key === 'd' || e.key === 'D' || e.code === 'KeyD')) {
      e.preventDefault(); e.stopPropagation();
      document.getElementById('dupRowBtn')?.click();
      return false;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey
        && (e.key === 'r' || e.key === 'R' || e.code === 'KeyR')) {
      e.preventDefault(); e.stopPropagation();
      _resortByModified();
      return false;
    }
    // (dev1307) Alt+N = New row: an empty row, opened in Xe to write its ftext
    // (the same thing as the top choice of the MakeCard window).
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
        && (e.key === 'n' || e.key === 'N' || e.code === 'KeyN')) {
      e.preventDefault(); e.stopPropagation();
      tNewRowXe();
      return false;
    }
    // (dev1505) Alt+G = the source page of the focused row's picture or video; none
    // known: a box that offers Google Lens (_tGoSource)
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyG'
        && !['isStScreenOpen', 'isOScreenOpen', 'isXScreenOpen'].some(n => typeof window[n] === 'function' && window[n]())) {
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat) _tGoSource();
      return false;
    }
    // (dev1323) Alt+V = the focused row in V with the ControlOverlay panel
    // beside it, on its first overlay (vp.js _vpOpenCoFromT)
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV') {
      e.preventDefault(); e.stopPropagation();
      if (typeof window._vpOpenCoFromT === 'function') window._vpOpenCoFromT();
      return false;
    }
    // (dev1357) Ctrl+V on a question row (ltype q) plays its questions (vp.js
    // _vpPlayQqFromT). Any other row: nothing here, and on a highlighted ftext
    // cell the key pastes (the paste listener below).
    if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV' && !e.repeat && !_editing
        && !document.getElementById('overlay')?.classList.contains('open')
        && !['isStScreenOpen', 'isOScreenOpen', 'isXScreenOpen'].some(n => typeof window[n] === 'function' && window[n]())
        && typeof window._vpPlayQqFromT === 'function' && window._vpPlayQqFromT()) {
      e.preventDefault(); e.stopPropagation();
      return false;
    }
    // (dev0357→0358) Alt+F was tried as "unfilter" but the browser still opened
    // its native Alt+F menu on some setups — removed per user. Shift+F (handled
    // below in the bare-key dispatcher) remains the clear-all-filters hotkey.
  }

  // Skip if modifiers (let Alt+N, Ctrl+Alt+G etc through)
  // (dev1438) Ctrl+E on T = the transcript of the focused row (hotkeys.js, the e entry).
  // preventDefault keeps Chrome from jumping to its address bar.
  if ((e.key === 'e' || e.key === 'E') && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey
      && typeof _tScreenActive === 'function' && _tScreenActive()
      && !((typeof window.isOScreenOpen  === 'function' && window.isOScreenOpen())
        || (typeof window.isXScreenOpen  === 'function' && window.isXScreenOpen())
        || (typeof window.isStScreenOpen === 'function' && window.isStScreenOpen())
        || (typeof window.isIgScreenOpen === 'function' && window.isIgScreenOpen()))) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) setTimeout(function() {
      if (window._executeHotkey) window._executeHotkey('e', true);
    }, 0);
    return false;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // Skip when overlays that own their own letter shortcuts are open. Each
  // overlay's internal handler decides what to do with letter keys (e.g.
  // Dictionary uses C/A/S/D for cut/paste/delete on the focused tree row;
  // T/G are handled internally to "close + go there"). If we forward keys
  // to the global dispatcher here too, they fire twice — once correctly
  // (in-overlay) and once destructively (opening the wrong screen).
  if (document.getElementById('dictOverlay'))   return;
  if (document.getElementById('mergeModal'))    return;
  if (document.getElementById('treeCtxMenu'))   return;
  if (document.getElementById('chipCtxMenu'))   return;
  // (dev0281) The slideshow is a full-window overlay that owns the keyboard
  // (it has its own Esc/arrows handler and the bare-S guard). Forwarding global
  // letter hotkeys here would open T/G/E/D/etc behind or over the slideshow —
  // e.g. D popping the Dictionary mid-show. Bail entirely while it's open.
  if (document.getElementById('slideshowOverlay')) return;
  // E (Video Editor) handles its own letter keys (T/G/A/N/J/S/M/C/Esc).
  // If we forward keys to the global dispatcher here, they fire on top of
  // E's handler and the wrong screen opens.
  if (document.getElementById('video-editor-overlay')) return;
  // (dev0384) The shareable menu is a full-window overlay that owns the keyboard
  // (its own Tab tab-cycle + `f`→filter handler). Bail so this capture-phase
  // dispatcher doesn't swallow `f` (and the other letter hotkeys) before the
  // menu sees them.
  if (document.getElementById('shareableMenu')) return;
  // (dev0747) An OPEN crop overlay owns the keyboard the same way, and for the
  // same reason: nearly every letter it uses is also a screen here. `c` closes
  // crop / opens Config, `t` swaps the aspect / opens the Table, `g` renders /
  // opens the Grid, `a s d f` walk the playhead / open Annotate, Staging,
  // Dictionary, Filter. Bail whole rather than list them.
  //
  // This USED to be covered by accident: the only way to reach a crop was
  // through the slideshow, and the bail above drops the handler while a show is
  // up. dev0746 opens V straight from a file manager with no show underneath,
  // where pressing C to start cropping opened the Config screen instead.
  if (typeof _vpCropHolding === 'function' && _vpCropHolding()) return;
  // (dev0926) LLC, the lossless cutter, owns the keyboard for exactly the same
  // reason: a and f mark the cut, s and d walk the playhead, and every one of
  // those is a screen here. It has its own capture-phase handler on DOCUMENT;
  // this one is on WINDOW and fires first, so without this bail the Annotate
  // screen opens behind a cutter that is still on top of it.
  if (typeof _llcHolding === 'function' && _llcHolding()) return;

  const k = e.key.toLowerCase();

  // (dev0667) V owns `l` — save the current A→B as a user loop (vpKeyHandler).
  // This handler is on WINDOW and V's is on DOCUMENT, so the stopPropagation in
  // the dispatcher below would consume the key before V ever saw it. Bail
  // WITHOUT preventDefault, the same way the staging screens do, so vp.js's
  // capture handler receives it. Nothing is lost: the global `l` (clipboard
  // import) already no-ops while V is open, and in user mode it's blocked.
  if (k === 'l' && document.getElementById('gridFullscreen')?.style.display === 'flex') return;
  // (dev1225) and bare `m` while V plays a video: m = mute there (vp.js).
  // The dispatcher below took it for the menu, so m never muted.
  if (k === 'm' && !e.ctrlKey && !e.altKey && !e.metaKey
      && document.getElementById('gridFullscreen')?.style.display === 'flex'
      && typeof _vpState !== 'undefined' && _vpState && _vpState.player) return;
  // (dev0970) …and `v` on a video, where it flips the slim strip and the full
  // toolbar. Same shape as `l`: without this bail the registry's V toggle would
  // close the player before vpKeyHandler ever saw the key. vp.js decides.
  if (k === 'v' && typeof window._vpSlimToggleable === 'function' && window._vpSlimToggleable()) return;
  // (dev0982) …and ⇧C on a YouTube / Vimeo video in V / Vss = captions (vp.js).
  // Without this bail the registry's C would close the player and open C.
  if (k === 'c' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey
      && document.getElementById('gridFullscreen')?.style.display === 'flex'
      && typeof _vpState !== 'undefined' && _vpState && _vpState.player
      && !_vpState.crop && !_vpState.player.isDirectVideo) return;

  // (dev0724 / dev0747) The crop overlay's own letters — `e`, `w` and the rest
  // — are handled by the whole-handler bail above now that it covers every open
  // crop, not just the ones the slideshow bail happened to cover.
  //
  // (dev0727) `e` again, with the overlay CLOSED but a disk video up, where
  // it loads a saved .edit instead of opening the row editor. `_vpState` is a
  // top-level `let` in vp.js — a global LEXICAL binding, reachable by name from
  // here but never as a window property, so it can't be tested with `window.`.
  if (k === 'e' && document.getElementById('gridFullscreen')?.style.display === 'flex'
      && typeof _vpState !== 'undefined' && _vpState && _vpState.crop) return;

  // (dev0790) ⇧A — mark the whole video as the clip (vp.js). Same shape as the
  // `e` bail above, and needed for the same reason: with the crop overlay CLOSED
  // the whole-handler bail at the top doesn't apply, and this dispatcher would
  // lowercase ⇧A and open the Annotate screen over the player.
  if (k === 'a' && e.shiftKey
      && document.getElementById('gridFullscreen')?.style.display === 'flex'
      && typeof _vpState !== 'undefined' && _vpState && _vpState.crop) return;

  // (dev0438) The Ig staging screen owns f / Shift+F (filter focus / clear) and
  // c (clear sel). (dev0497) It also owns d (download sel), e (enrich sel),
  // m (clear+select top 18) and — via Shift — N/D/E/A (status filter, which
  // lowercase to n/d/e/a here). (dev0635) It also owns w (clipboard IG URL → new
  // Unharvested single). Bail WITHOUT preventDefault so ig.js's own capture handler
  // — registered after this one — receives them. Without this bail, e would open
  // Edit, m the hamburger menu, w the shareable menu, etc. Other nav keys
  // (t/g/i/…) still fall through so they close Ig and switch screens as before.
  if (typeof window.isIgScreenOpen === 'function' && window.isIgScreenOpen()
      && (k === 'f' || k === 'c' || k === 'd' || k === 'e' || k === 'm'
          || k === 'n' || k === 'a' || k === 'w'
          // (dev1372) ...and any other key the I screen says is its own right now. Its
          // x / v / z marks also ran here, so x opened the X screen over it.
          || (typeof window.igOwnsKey === 'function' && window.igOwnsKey(k, e)))) {
    return;
  }

  // (dev0447) The St bulk-staging screen owns w (import from clipboard) and f
  // (focus search). (dev0448) It also owns a (add focused row → ml.json) and d
  // (delete focused row). (dev0449) It also owns e (fill Res/Size/Len meta).
  // (dev0451) It also owns c (open the L1/L2 bulk dialog) — without this bail those
  // bare keys would open the Annotate / Dictionary / Edit / Config screens instead.
  // Bail WITHOUT preventDefault so s.js's own capture handler — registered after this
  // one — receives them. Other nav keys (t/g/s/…) still fall through so they close
  // St / switch screens as before.
  if (typeof window.isStScreenOpen === 'function' && window.isStScreenOpen()
      && (k === 'w' || k === 'f' || k === 'a' || k === 'd' || k === 'e' || k === 'c')) {
    return;
  }

  // (dev0466) The O org-review screen owns f (focus search) and r (toggle reading
  // pane). Bail WITHOUT preventDefault so o.js's own capture handler — registered
  // after this one — receives them. Other nav keys (t/g/o/…) still fall through so
  // they close O / switch screens as before.
  if (typeof window.isOScreenOpen === 'function' && window.isOScreenOpen()
      && (k === 'f' || k === 'r')) {
    return;
  }

  // (dev0521) The X search-results screen (x.js) owns w (import), f (focus search),
  // a (add focused row → ml.json), d (delete focused row), e (fill meta) and c (open
  // the Source/Query bulk dialog). Bail WITHOUT preventDefault so x.js's own capture
  // handler — registered after this one — receives them. Other nav keys (t/g/x/…)
  // still fall through so they close X / switch screens as before.
  // (dev1285) X also owns x (delete the focused row: leave X with Esc or t) and r
  // (show the newest search only, highest resolution first).
  if (typeof window.isXScreenOpen === 'function' && window.isXScreenOpen()
      && (k === 'w' || k === 'f' || k === 'a' || k === 'd' || k === 'e' || k === 'c'
          || k === 'x' || k === 'r')) {
    return;
  }

  // (dev0572/0574) Table screen: m = open the Mark4Grid chooser; Shift+M = run the
  // fill from the FOCUSED row, landscape or portrait (same as the chooser's
  // "FROM FOCUSED ROW → Landscape or Portrait" item, using the current size/media
  // chips). Gated on _tScreenActive() so C / Grid / Xe / staging screens keep their
  // own m. Runs before the generic dispatcher below, so 'm' never reaches HM here.
  if (k === 'm' && typeof _tScreenActive === 'function' && _tScreenActive()) {
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) {
      if (typeof runMarkGrid === 'function') runMarkGrid('focused', 'any');
    } else {
      if (typeof window._markGridMenuToggle === 'function') window._markGridMenuToggle();
    }
    return false;
  }

  // (dev0580) Table screen: Shift+T = insert a new empty TEXT row at grid cell
  // 1a (tInsertTextRowAboveCellA — bumps every assigned 5×5 cell one slot and
  // switches to the 25-cell grid). Gated on _tScreenActive() so other screens
  // keep their own T; bare 't' still falls through to the dispatcher below.
  if (k === 't' && e.shiftKey && typeof _tScreenActive === 'function' && _tScreenActive()) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof tInsertTextRowAboveCellA === 'function') tInsertTextRowAboveCellA();
    return false;
  }

  // (dev0574) While the Mark4Grid chooser is open, digits pick the grid size by
  // leading digit: 3/4/9 select 3P/4L/9L directly; 1 cycles 12P→16L→17→19; 2
  // cycles 25L→27P. ALL digits are swallowed while the chooser is open (so a
  // stray 0 doesn't toggle fullscreen mid-choose); only 1/2/3/4/9 act.
  if (k >= '0' && k <= '9' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const mgMenu = document.getElementById('markGridMenu');
    if (mgMenu && mgMenu.style.display !== 'none') {
      e.preventDefault();
      e.stopPropagation();
      if (typeof window._markGridDigit === 'function') window._markGridDigit(k);
      return false;
    }
  }

  // (dev0710) l = cLean: on the grid, hide/show the chrome the app paints over
  // the pictures (cell labels 1a…, the top info line, the floating back arrow).
  // Claimed HERE, before the dispatcher, because bare `l` is the global
  // clipboard-import hotkey — which has no business on a grid — and is blocked
  // outright in user mode (HK_USER_BLOCKED). Grid overlay only, and not while a
  // cell is full-screen (V owns `l` there — see the bail above).
  if (k === 'l' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    const gOpenL = document.getElementById('gridOverlay')?.style.display === 'flex';
    const gFsL   = document.getElementById('gridFullscreen')?.style.display === 'flex';
    if (gOpenL && !gFsL) {
      e.preventDefault(); e.stopPropagation();
      if (window._gridToggleClean) window._gridToggleClean();
      return false;
    }
  }

  // (dev0376) Shift+C = toggle closed captions on all YT/Vimeo grid cells.
  // Only when the grid overlay is open; otherwise falls through so bare 'c'
  // (and Shift+C elsewhere) reaches the C-screen dispatcher normally. Handled
  // here because the dispatcher below lowercases the key, losing the Shift.
  //
  // (dev0704) ON THE GRID IN USER MODE THE PAIR IS SWAPPED: bare c = captions,
  // ⇧C = the grid picker. Captions are the thing a VIEWER reaches for (the
  // unshifted key), while changing grid is the rarer, deliberate one. Dev keeps
  // c = C screen / ⇧C = captions, where the C table is a working screen.
  // Whichever case is NOT captions here simply falls through to the dispatcher
  // below, which lowercases and routes 'c' to its normal handler.
  if (k === 'c' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const gOpen = document.getElementById('gridOverlay')?.style.display === 'flex';
    const gFs   = document.getElementById('gridFullscreen')?.style.display === 'flex';
    const uModeC = (typeof _isUserMode === 'function') && _isUserMode();
    if (gOpen && !gFs && (uModeC ? !e.shiftKey : e.shiftKey)) {
      e.preventDefault(); e.stopPropagation();
      if (window._gridToggleCaptions) window._gridToggleCaptions();
      return false;
    }
  }

  // Shift-F = clear all filters instantly (T-view only, not inside text input)
  // (dev0725) …except over an open crop overlay, where ⇧F is "the whole frame,
  // no crop" (vp.js). Same bail-without-preventDefault as `e` / `w` above.
  if (k === 'f' && e.shiftKey && typeof _vpCropHolding === 'function' && _vpCropHolding()) return;
  if (k === 'f' && e.shiftKey) {
    e.preventDefault(); e.stopPropagation();
    _tClearFilters();   // (dev1464) one action with Esc on a filtered T
    return false;
  }

  // (zip0153) Number keys 2/3/4/5 resize the grid when G overlay is open.
  // Bare key only — modifiers fall through to other handlers. Suppressed
  // when other overlays own the keys (already filtered above).
  // (dev0387) This window-capture handler runs BEFORE collection.js's grid
  // handler, so it also owns the digits for the "moving cells" variants: while
  // any moving mode is active, 1-9 pick a variant (window._gmSelectDigit) and
  // never resize. Otherwise 2-5 resize as before (1 is unused for sizing).
  if (k >= '1' && k <= '9') {
    const gOpen = document.getElementById('gridOverlay')?.style.display === 'flex';
    // Don't fire if a fullscreen view (V) is on top of the grid — V owns
    // its own keys (Space, A/B, M, ←/→).
    const vpOpen = document.getElementById('gridFullscreen')?.style.display === 'flex';
    if (gOpen && !vpOpen) {
      if (typeof window._gmAnyMoving === 'function' && window._gmAnyMoving()) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof window._gmSelectDigit === 'function') window._gmSelectDigit(k);
        return false;
      }
      // (dev0571 → dev0983) 2-5 resize in user mode too (slam.com matches localhost).
      // A viewer's resize is view-only: skipSave, so it never writes meta anywhere.
      if (k >= '2' && k <= '5') {
        e.preventDefault();
        e.stopPropagation();
        // (dev1189) A slide grid (1a = "5*"/"4*"/"3*") resizes its 1a live on 5/4/3.
        if (typeof window._gridSlideSizeKey === 'function' && window._gridSlideSizeKey(k)) return false;
        // (dev0370) C-source layouts (17/19 + portrait 3/12/27) are config-only —
        // the size keys must not switch into or out of them. Swallow the key while
        // one is active. (dev0502) A T-source portrait grid is NOT locked: 2-5 drop
        // it back to a square grid (handled by _setGridGsize clearing _salLayout).
        if (typeof _gridCurrentLayout === 'function' && _gridCurrentLayout() !== 'square'
            && _gridSource === 'C') {
          if (typeof _gridToast === 'function') _gridToast('Layout locked — change it from the C screen', 1400);
          return false;
        }
        const _um = (typeof _isUserMode === 'function') && _isUserMode();
        if (typeof _setGridGsize === 'function') _setGridGsize(parseInt(k, 10), _um ? { skipSave: true } : undefined);
        return false;
      }
    }
  }
  // (dev0353) When the grid right-click context menu is open it owns its own
  // letter shortcuts (T/Q/D/V/W). Don't let the global dispatcher swallow them
  // (e.g. 'w' = clipboard import) — bail so the menu's capture handler runs.
  if (document.getElementById('gridContextMenu')) return;
  // ───────────────────────────────────────────────────────────────────────────
  // (dev0460 → dev0844) THE GRID'S MODES: M raises the menu, one letter each.
  //
  // The history in one line, because every letter here has moved at least once:
  // dev0460 gave the waterfall bare F; dev0705 made F raise a CARD of choices
  // instead of silently starting one; dev0837 made F purely the door and gave the
  // modes w / r / t; dev0844 renames the whole thing MODES, moves the door to M,
  // and puts REGULAR on the list as a mode of its own.
  //
  //   m   the MENU key — raises the list, hides it again. It stops nothing.
  //   r   Regular · t Turn · f Fall · w Wander · d Fold
  //
  // (dev0937) q IS NOT ON THAT LIST ANY MORE. It was a named stub on the card,
  // and while the menu had the keyboard it stood in front of the REAL quiz — the
  // flash-card one below, which has answered bare q on any grid holding cards
  // since dev0901. Dropping it here is the whole of the fix: q now reaches that
  // handler in every state of the grid.
  //
  // THE CHOICE LETTERS ARE CLAIMED ONLY WHILE THE MENU HAS THE KEYBOARD — the
  // card is up, or a mode is running (collection.js _gmModesOn). That is the whole
  // reason this can be done with plain letters: outside it, t still means "back to
  // the Table", used constantly here, and d still opens the Dictionary. Inside it
  // they are the choices on the card.
  //
  // r is the exception and is handled in collection.js, not here: it works cold,
  // because "put this grid back to normal" must not require finding a menu first.
  //
  // (dev0838/0844) BARE f AND w ON THE GRID ARE OTHERWISE INERT — swallowed, not
  // forwarded. Their global meanings (the filter modal, the clipboard import)
  // belong to the Table and the staging screens, where there is a row to act on;
  // on a grid they only ever fired by accident while reaching for a mode.
  //
  // User-mode gate: dev always, viewers only while the guFunKeys switch is on
  // (default ON; window.guFunKeys(false) restores lockdown).
  // ───────────────────────────────────────────────────────────────────────────
  if (k === 'm' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    const gOpenM  = document.getElementById('gridOverlay')?.style.display === 'flex';
    const vpOpenM = document.getElementById('gridFullscreen')?.style.display === 'flex';
    const _uModeM = (typeof _isUserMode === 'function') && _isUserMode();
    const _guFunM = (typeof window._guFunKeysOn === 'function') && window._guFunKeysOn();
    if (gOpenM && !vpOpenM && (!_uModeM || _guFunM)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof window._gmModesKey === 'function') window._gmModesKey();
      return false;
    }
  }
  if ((k === 'w' || k === 't' || k === 'f' || k === 'd')
      && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    const gOpenW  = document.getElementById('gridOverlay')?.style.display === 'flex';
    const vpOpenW = document.getElementById('gridFullscreen')?.style.display === 'flex';
    const _uModeW = (typeof _isUserMode === 'function') && _isUserMode();
    const _guFunW = (typeof window._guFunKeysOn === 'function') && window._guFunKeysOn();
    if (gOpenW && !vpOpenW) {
      const modesOnW = (!_uModeW || _guFunW)
        && typeof window._gmModesOn === 'function' && window._gmModesOn();
      if (modesOnW) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof window._gmChoiceKey === 'function') window._gmChoiceKey(k);
        return false;
      }
      if (k === 'w' || k === 'f') {          // (dev0838/0844) dead keys on the grid
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    }
  }
  // (dev0638) b while G is open (no V on top) cycles the buffered-playback SCOPE
  // — how far clean playback reaches (dev0673: normal → wide → all → none; was a
  // plain "buffer everywhere" on/off). ⇧B toggles adaptive per-segment pre-roll,
  // which is what makes short segments (6-10s table-tennis rallies) hideable at
  // all. Both toast + re-render live cells themselves.
  //
  // Both are view-only (never write c.json/ml.json), so they ride the guFunKeys
  // gate in user mode like the other harmless toys. Ctrl+B (buffer MODE cycle,
  // collection.js) is untouched — modifiers other than Shift fall through here.
  // ⇧B is free: `b` is not in the letter-dispatch list below, so nothing else
  // claims either case of it.
  if (k === 'b' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    // (dev0867) …unless a still is being cropped. The image crop tool runs OVER
    // the slideshow with the grid still open, so it matches gOpenB && !vpOpenB
    // exactly — and b is its colour panel. Its own handler is on document, which
    // this window-capture one beats, so the standing down has to happen here.
    if (typeof window._vpImageCropActive === 'function' && window._vpImageCropActive()) return;
    const gOpenB  = document.getElementById('gridOverlay')?.style.display === 'flex';
    const vpOpenB = document.getElementById('gridFullscreen')?.style.display === 'flex';
    const _uModeB = (typeof _isUserMode === 'function') && _isUserMode();
    const _guFunB = (typeof window._guFunKeysOn === 'function') && window._guFunKeysOn();
    if (gOpenB && !vpOpenB && (!_uModeB || _guFunB)) {
      e.preventDefault();
      e.stopPropagation();
      // (dev0674) The first press raises the sticky clean-playback panel and
      // changes NOTHING — it is a card that stays up (and hands [ ] to the
      // pre-roll) instead of a toast that fades, so you can read the current
      // state before touching it. Once it is up, b/⇧B cycle as before and the
      // card updates live. Esc closes it and gives [ ] back to zoom.
      const _panelWasUp = (typeof window._gridBufPanelOpen === 'function')
        && window._gridBufPanelOpen();
      if (typeof window._gridBufPanelShow === 'function') window._gridBufPanelShow();
      if (!_panelWasUp) return false;
      if (e.shiftKey) {
        if (typeof window.gridBufferAdapt === 'function') window.gridBufferAdapt();
      } else if (typeof window.gridBufferScopeCycle === 'function') {
        window.gridBufferScopeCycle();
      } else if (typeof window.gridBufferAll === 'function') {
        window.gridBufferAll();
      }
      return false;
    }
  }
  // (dev0669) q while G is open = "new embed": swap the hovered IG/TikTok cell's
  // iframe for a freshly loaded one so the post can play IN THE CELL again (the
  // providers allow exactly one inline play per embed instance — that is why the
  // same post plays once in G and again in V). ⇧Q does the whole grid at once.
  // View-only — no ml.json/c.json write — so user mode (Gu) gets it too; a
  // viewer who has already watched a cell is exactly who needs it.
  //
  // (dev0671) Was z/⇧Z for one version, which was wrong: collection.js has owned
  // both since dev0350/0368 (zoom reset / restore cell zooms from config) and
  // this window-capture handler runs first, so it silently ate them. q is free
  // in G — core.js's q (open q.html) is gated on the grid being CLOSED.
  if (k === 'q' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const gOpenQ  = document.getElementById('gridOverlay')?.style.display === 'flex';
    const vpOpenQ = document.getElementById('gridFullscreen')?.style.display === 'flex';
    if (gOpenQ && !vpOpenQ) {
      e.preventDefault();
      e.stopPropagation();
      // (dev0901) A grid holding flash cards answers bare q with the QUIZ, and
      // q again leaves it. Asked of quizcells.js rather than decided here, so
      // "is this grid quizzable" has one owner; it is false on every grid
      // without cards, which is where the embed reset below carries on as
      // before. Shift+Q is left alone: resetting every embed at once still
      // needs a key, and a flash grid can hold embeds too.
      if (!e.shiftKey && window.QuizCells
          && typeof window.QuizCells.available === 'function'
          && window.QuizCells.available()) {
        window.QuizCells.toggle();
        return false;
      }
      if (typeof window.gridNewEmbed === 'function') window.gridNewEmbed(e.shiftKey);
      return false;
    }
  }
  // (dev0516) s from the GRID plays the slideshow (slideshowOpenGrid), same as
  // slideshow.js's own bare-S handler would. We must own it here in window-
  // capture because the dispatcher below forwards 's' to _executeHotkey, which
  // opens St staging — so without this the grid never sees 's' as slideshow. St
  // staging now opens with 's' only from the Table screen (grid not visible),
  // handled by the normal dispatch below. V-over-grid keeps the old behaviour.
  if (k === 's' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    const gOpenS  = document.getElementById('gridOverlay')?.style.display === 'flex';
    const vpOpenS = document.getElementById('gridFullscreen')?.style.display === 'flex';
    if (gOpenS && !vpOpenS) {
      e.preventDefault();
      e.stopPropagation();
      // (dev0968) Desktop: open the show on the cell the mouse is over.
      // _gridHoverCell is the same "which cell is under the pointer" the zoom
      // keys and Ctrl+V paste already read, and it is null on touch (no hover)
      // and after the pointer leaves the grid -- both of which start at 1a.
      const _ssCell = (typeof _gridHoverCell !== 'undefined' && _gridHoverCell)
        ? (_gridHoverCell.dataset ? _gridHoverCell.dataset.cell : '') : '';
      if (typeof window.slideshowOpenGrid === 'function') window.slideshowOpenGrid(_ssCell);
      return false;
    }
  }
  // (dev0837) ⇧S — the St bulk-staging screen (the s.json link catalogue). It used
  // to open on bare s from the Table; that letter is now free, and St is the screen
  // least often reached, so it moved up a modifier rather than keeping a bare
  // letter. Claimed here in window-capture because the dispatcher below lowercases
  // the key and loses the Shift — the same reason ⇧C and ⇧F are owned here.
  // Works from every screen, the grid included, where bare s stays the slideshow.
  if (k === 's' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    e.stopPropagation();
    if (typeof window._hkStagingToggle === 'function') window._hkStagingToggle('s');
    return false;
  }
  // (dev0588) Arrow keys while G is open (and no V-fullscreen, Xe, or Xs on
  // top — the slideshow/dictionary/video-editor overlays already bailed above)
  // drive the t cell: ←/→ = previous/next section of the sectioned 1a slide,
  // ↑ = expand a t cell to the full-window reader (dev0644; ↓ inside the
  // reader returns to G). _gridSectionKey returns false when there's nothing
  // to act on, so the arrows stay inert there as before.
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
      && !e.shiftKey) {
    const gOpenAr  = document.getElementById('gridOverlay')?.style.display === 'flex';
    const vpOpenAr = document.getElementById('gridFullscreen')?.style.display === 'flex';
    if (gOpenAr && !vpOpenAr
        && !document.getElementById('textEditorOverlay')
        && !document.getElementById('teSlideOverlay')) {
      if (typeof window._gridSectionKey === 'function' && window._gridSectionKey(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    }
  }
  // (dev0447) S opens the St staging screen — but Xe (text editor) uses bare 's'
  // for save, so don't forward 's' to the dispatcher while Xe is open; let it
  // reach xe.js. (Slideshow / Dictionary / Video-editor already bail entirely
  // above, so they keep their own 's' too.)
  if (k === 's' && document.getElementById('textEditorOverlay')) return;
  // (dev0538) In the Table screen (not editing a cell — the isEditable bail above
  // already guards that), bare 'a' toggles the focused-row preview pane, exactly
  // like Ctrl+I. The A (annotate/browse) screen is being retired; its code stays
  // but 'a' no longer opens it from T. From any other screen (Grid, etc.) 'a'
  // still falls through to _executeHotkey → the annotate/browse screen.
  if (k === 'a' && _tScreenActive()
      && !((typeof window.isOScreenOpen  === 'function' && window.isOScreenOpen())
        || (typeof window.isXScreenOpen  === 'function' && window.isXScreenOpen())
        || (typeof window.isStScreenOpen === 'function' && window.isStScreenOpen())
        || (typeof window.isIgScreenOpen === 'function' && window.isIgScreenOpen()))) {
    e.preventDefault();
    e.stopPropagation();
    const di = focus !== null ? vr(focus.r) : -1;
    if (_rpvOpen && di === _rpvDi) rowPreviewClose();
    else rowPreviewOpen();
    return false;
  }
  // (dev0711) 'l' is NOT in this list any more. It used to forward to the
  // registry's clipboard-import alias (identical to 'w'); that entry is gone, so
  // forwarding it would only make `l` close whichever staging screen is open on
  // its way to nothing. The grid's cLean toggle is claimed earlier in this same
  // handler, and V keeps `l` in a full-screen cell.
  if (k === 'g' || k === 't' || k === 'e' || k === 'm' || k === 'c' || k === 'a' || k === 'd' || k === 'f' || k === 'w' || k === 'h' || k === 'v' || k === 'i' || k === 's' || k === 'o' || k === 'x' || k === 'z') {
    // (dev0350) On the C (collection/config) screen, 'm' = MakeActive→G and is
    // owned by the C-screen handler (boot.js). Don't also fire the global
    // hamburger-menu dispatcher here, or it pops HM right after. Let the event
    // fall through to that capture-phase handler instead.
    if (k === 'm' && window._cMode) return;
    e.preventDefault();
    e.stopPropagation();
    window._pendingHotkey = k;
    setTimeout(function() {
      if (window._executeHotkey) window._executeHotkey(k);
    }, 0);
    return false;
  }
}, true);

// Canvas for text measurement
const _mc = document.createElement('canvas').getContext('2d');
_mc.font  = '12px monospace';
const CHAR_W   = _mc.measureText('M').width;   // widest monospace char
const PAD_PX   = 16;
const MIN_W    = 20;
const MAX_AUTO = Math.ceil(CHAR_W * 25 + PAD_PX); // 25-char cap for auto-size

function autoColW(col, capChars) {
  let max = _mc.measureText(col).width;
  data.forEach(r => { const w = _mc.measureText(String(r[col] || '')).width; if (w > max) max = w; });
  // capChars overrides the default 25-char cap (MAX_AUTO) — used by the
  // size30max / size60max Views presets. Result is the lesser of the cap and the
  // longest content (never below MIN_W), so short columns stay tight.
  const capPx = (typeof capChars === 'number' && capChars > 0)
    ? Math.ceil(CHAR_W * capChars + PAD_PX) : MAX_AUTO;
  return Math.min(capPx, Math.max(MIN_W, Math.ceil(max) + PAD_PX));
}

// State
var data        = [];
var cols        = [];   // ordered column list (all, including hidden)
var hidden      = new Set();
var metaRow     = null;
var colWidths   = {};   // col → px (saved widths only; absent means use autoColW)
var focus       = null;
var pending     = null;
var checkedRows = new Set();
var _tCheckboxAnchor = null;  // (dev0582/0583) last plain checkbox click as a VIEW index (vi), for shift-click range-check
var sortCol = null, sortDir = 'asc', sortedIdx = null;
var rowFilter = null;  // null = off | {col, val} = show only rows where data[di][col]===val
var _lastRowFilter = null;  // remembered filter for F-toggle restore
// (dev0538) Independent top-of-T "kind" dropdown filter, AND'd with rowFilter
// (f/F) inside rowMatchesFilter. null/'' = All | 'image'|'video'|'webortext'|'quiz'.
var _kindFilter = '';

// (zip0162) Moved from grid.js so it's available across all modules.
// Check if row is a video.
function isVideoRow(row) {
  if (!row) return false;
  // (dev0285) Slideshow disk-video rows carry a blob: link (no extension) and
  // flag themselves so they're recognised as direct videos.
  if (row._directVideoFile) return true;
  const vrn  = String(row.VidRange || '').trim();
  const link = String(row.link || '').trim();
  const isYT = link && (window.isYouTubeLink ? window.isYouTubeLink(link) : /youtu\.be|youtube\.com/i.test(link));
  const isVimeo = link && (window.isVimeoLink ? window.isVimeoLink(link) : /vimeo\.com/i.test(link));
  const isIG = link && window.isInstagramLink && window.isInstagramLink(link);
  const isTT = link && window.isTikTokLink && window.isTikTokLink(link);
  // (dev0693) A row still holding a pinterest.com/pin/ link is one the resolver
  // couldn't reduce to a direct file — an HLS-only video pin, or a row imported
  // with the proxy down. Either way the Pinterest iframe is what mounts, so it
  // has to count as video here or it renders nowhere. A RESOLVED pin no longer
  // matches this at all: its link is an i./v1.pinimg.com file and it qualifies
  // via isDirectVideoLink (video) or falls through to the image path (photo).
  const isPin = link && window.isPinterestLink && window.isPinterestLink(link);
  // (dev1192) A TIB AV-Portal media page plays in the portal's own player iframe
  // (video.js mountTibEmbed); its HLS stream is signed and expires, so no file link.
  const isTib = link && window.isTibLink && window.isTibLink(link);
  const is3d = link && window.is3dLink && window.is3dLink(link);   // (dev1504) a 3D model in its player frame
  if (isYT || isVimeo || isIG || isTT || isPin || isTib || is3d) return true;
  // Direct video file (extension) OR extensionless provider stream (Macaulay
  // Library /mp4/ asset) — window.isDirectVideoLink owns both; keep the inline
  // extension test as a fallback in case video.js hasn't defined it yet.
  if (link && ((window.isDirectVideoLink && window.isDirectVideoLink(link))
      || /\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v)(\?|#|$)/i.test(link))) return true;
  if (vrn && vrn !== 'i' && window.parseVideoAsset && window.parseVideoAsset(vrn) !== null) {
    if (/\.(jpg|jpeg|png|gif|webp|svg|bmp|avif)(\?|#|$)/i.test(link)) return false;
    return true;
  }
  return false;
}

// (dev0343) Coarse media classification used by the filter bar's "Only" media
// toggles. Computed live from the link/row — no stored column needed (cheap,
// never goes stale). Three buckets:
//   'video' — isVideoRow (YT/Vimeo/IG/direct-file/numeric asset)
//   'image' — an image-extension link (not a video)
//   'other' — text/html slides, quizzes, empty rows, non-media links
function isImageLink(url) {
  return /\.(jpe?g|png|gif|webp|svg|bmp|tiff?|avif)(\?|#|$)/i.test(String(url || ''));
}
function rowMediaKind(row) {
  if (!row) return 'other';
  if (isVideoRow(row)) return 'video';
  if (isImageLink(row.link)) return 'image';
  return 'other';
}
window.isImageLink  = isImageLink;
window.rowMediaKind = rowMediaKind;

// (dev0538) Finer four-way classification for the top-of-T "kind" dropdown
// (All / Image / Video / WebOrText / Quiz). Splits rowMediaKind's 'other' bucket
// into 'quiz' (qfile, or a question row, ltype q) and 'webortext'
// (html slides + non-media web links + everything else). Mirrors the branch
// order in _rpvFillHost so a row previews as the same kind it filters into.
function rowKindFilter(row) {
  if (!row) return 'webortext';
  if (isVideoRow(row)) return 'video';
  if (isImageLink(row.link)) return 'image';
  const ft = String(row.ftext || '').trim();
  if (row.qfile || String(row.ltype || '').trim().toLowerCase() === 'q') return 'quiz';   // (dev1462) a question row; the old JSON quiz text is no longer read
  return 'webortext';
}
window.rowKindFilter = rowKindFilter;

// (dev0514) Read a row's stored orientation as a canonical Mode letter, tolerating
// the new 'Mode' column, the legacy 'P/S' column, and the older 'Portrait' column.
// Returns 'L' (landscape) | 'P' (portrait) | 'S' (square) | 'X' (n/a) | '' (unknown).
// Maps obsolete numeric values '0'→'L', '1'→'P'. Read-only — never creates a column.
function rowMode(row) {
  if (!row) return '';
  let v = row['Mode'];
  if (v == null || v === '') v = row['P/S'];
  if (v == null || v === '') v = row['Portrait'];
  v = String(v == null ? '' : v).trim();
  if (v === '0') return 'L';
  if (v === '1') return 'P';
  const u = v.toUpperCase();
  if (u === 'L' || u === 'P' || u === 'S' || u === 'X') return u;
  return '';   // any other obsolete numeric (e.g. 50) reads as unknown → re-classify
}
window.rowMode = rowMode;
// Back-compat alias: callers that predate the rename. Same canonical letter result.
function rowPSValue(row) { return rowMode(row); }
window.rowPSValue = rowPSValue;

// (dev0514) Classify pixel dimensions into a Mode letter. Square if width and
// height are within ~5% of each other; else portrait when taller, landscape when wider.
function orientFromDims(w, h) {
  w = +w || 0; h = +h || 0;
  if (w <= 0 || h <= 0) return '';
  if (Math.abs(w - h) / Math.max(w, h) <= 0.05) return 'S';
  return h > w ? 'P' : 'L';
}
window.orientFromDims = orientFromDims;

// (dev1170) Instagram rows get their Mode from the post's real dimensions, once
// per load, so every route that adds an IG row is covered. Done in the app, not
// by a script: a script's ml.json edit is wiped by the next save from an open
// page. Only blank Modes are filled, so a hand-set letter stands. A reel with no
// dimensions on file is P, the same rule as Fill Mode. Dev box only: ml.json can
// only be saved from there.
window._igFillModes = function() {
  if (!window._salIsLocalHost || !window._salIsLocalHost()) return;
  if (typeof _isUserMode === 'function' && _isUserMode()) return;
  if (!window.igMetaFetch || !window.isInstagramLink || !window.getInstagramKind) return;
  if (typeof _cMode !== 'undefined' && _cMode) return;
  const rows = data.filter(r => r && r.link && window.isInstagramLink(r.link) && !rowMode(r));
  if (!rows.length) return;
  window.igMetaFetch(rows.map(r => r.link)).then(cache => {
    if (typeof _cMode !== 'undefined' && _cMode) return;   // data is c.json's now
    const col = getModeCol();
    let n = 0;
    rows.forEach(r => {
      const k = window.getInstagramKind(r.link);
      const m = (k && k.id && cache) ? cache[k.id] : null;
      const letter = (m && m.w > 0 && m.h > 0) ? orientFromDims(m.w, m.h)
        : /\/reel\//i.test(r.link) ? 'P' : '';
      if (letter && !rowMode(r)) { r[col] = letter; n++; }
    });
    if (n) {
      save();
      if (typeof render === 'function') render();
      toast('📐 Mode filled on ' + n + ' Instagram row' + (n === 1 ? '' : 's'), 2200);
    }
  }).catch(() => {});
};

// Mojibake fix
function fixMojibake(s) {
  if (typeof s !== 'string') return s;
  for (let i = 0; i < 4; i++) {
    try {
      const b = new Uint8Array(s.length); let ok = true;
      for (let j = 0; j < s.length; j++) { const c = s.charCodeAt(j); if (c > 255) { ok = false; break; } b[j] = c; }
      if (!ok) break;
      const d = new TextDecoder('utf-8', { fatal: true }).decode(b);
      if (d === s) break; s = d;
    } catch(e) { break; }
  }
  return s;
}
function fixAll(o) {
  if (Array.isArray(o))       return o.map(fixAll);
  if (o && typeof o === 'object') { const r = {}; for (const k in o) r[k] = fixAll(o[k]); return r; }
  if (typeof o === 'string')  return fixMojibake(o);
  return o;
}

// Date helpers
function isoNow() { return new Date().toISOString().slice(0,19).replace('T',' '); }
// (dev1247) Plain text -> ftext: one <p> per non-blank line, HTML-escaped. The
// comment field is retired, so an importer that only has plain text puts it here.
function textToFtext(s) {
  return String(s == null ? '' : s).split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    .map(l => '<p>' + l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>').join('');
}
// (dev1252) A Flickr row's ftext: the photo's description, then - under the divider -
// the facts the proxy sends that have no field of their own (tags, album, place,
// licence), one line each. No facts = the description alone, as before dev1252.
function _flickrFtext(j) {
  const cap = textToFtext((j && j.comment) || '');
  const facts = (j && Array.isArray(j.facts) && j.facts.length) ? textToFtext(j.facts.join('\n')) : '';
  return facts ? cap + '<hr>' + facts : cap;
}
// It is written only over an EMPTY ftext, or over one that is still exactly what an
// import wrote: the plain description, alone or (dev1253) followed by the divider and
// nothing but fact lines. So a row from an album list (squeezed tags, no place) can be
// filled again from the photo itself, while text edited since then is never replaced.
const _FLICKR_FACTS_RE = /^(<p>(Taxon|Tags|Albums?|Place|Licence): [^<]*<\/p>)*$/;
function _flickrSetFtext(row, j) {
  const ft = _flickrFtext(j), cur = String(row.ftext || '').trim();
  if (!ft || cur === ft) return false;
  if (cur) {
    const at = cur.indexOf('<hr>');
    const head = at < 0 ? cur : cur.slice(0, at);
    const tail = at < 0 ? '' : cur.slice(at + 4);
    if (head !== textToFtext((j && j.comment) || '') || !_FLICKR_FACTS_RE.test(tail)) return false;
    // An answer with no facts (a proxy from before dev1252) never takes facts away.
    if (at >= 0 && !(j && Array.isArray(j.facts) && j.facts.length)) return false;
  }
  row.ftext = ft;
  return true;
}

// (zip0125) Sequential UID minting.
// Returns the smallest positive integer (as a string) not already used as a
// UID in `data`. UIDs may be numeric strings ("1", "2", "27") or legacy
// alphanumerics ("T1775622304605"); only numeric UIDs participate in the
// "max + 1" computation. Legacy UIDs are preserved but ignored when picking
// the next number.
//
// Single source of truth for new-row UIDs. Reassign UIDs (button in T) is
// what brings everything to a clean 1..N sequence; this function just makes
// sure new rows added between reassignments don't introduce gaps or collisions.
function nextUID() {
  let max = 0;
  if (typeof data !== 'undefined' && Array.isArray(data)) {
    for (const r of data) {
      if (r && r._salIg) continue;
      const v = r && r.UID;
      if (v === undefined || v === null) continue;
      const n = parseInt(String(v), 10);
      // Reject NaN and reject "L1234..." (parseInt on "L1" gives NaN, good;
      // on "1L" it would give 1, which we accept — that's fine, no collision)
      if (!isNaN(n) && n > max) max = n;
    }
  }
  return String(max + 1);
}
// Convert old yy.mm.dd.hh.mm.ss → YYYY-MM-DD HH:MM:SS
function toISO(v) {
  if (!v || typeof v !== 'string') return v;
  const m = v.match(/^(\d{2})\.(\d{2})\.(\d{2})\.(\d{2})\.(\d{2})\.(\d{2})$/);
  if (m) return '20'+m[1]+'-'+m[2]+'-'+m[3]+' '+m[4]+':'+m[5]+':'+m[6];
  return v;
}
function migrateDates(rows) {
  rows.forEach(r => {
    if (r.DateAdded)    r.DateAdded    = toISO(r.DateAdded);
    if (r.DateModified) r.DateModified = toISO(r.DateModified);
  });
}
var _fsaDir = null;
function _fsaDB() { return new Promise((res,rej)=>{ const q=indexedDB.open('sal-fsa',1); q.onupgradeneeded=e=>e.target.result.createObjectStore('handles'); q.onsuccess=e=>res(e.target.result); q.onerror=e=>rej(e.target.error); }); }
async function _fsaSave(h) { try { const db=await _fsaDB(); db.transaction('handles','readwrite').objectStore('handles').put(h,'dir'); } catch(e) {} }
async function _fsaLoad() { try { const db=await _fsaDB(); return await new Promise(res=>{ const q=db.transaction('handles','readonly').objectStore('handles').get('dir'); q.onsuccess=e=>res(e.target.result||null); q.onerror=()=>res(null); }); } catch(e) { return null; } }
async function _getDir() {
  if (_fsaDir) { try { if ((await _fsaDir.queryPermission({mode:'readwrite'})) === 'granted') return _fsaDir; } catch(e) {} _fsaDir = null; }
  const s = await _fsaLoad();
  if (s) { try { if ((await s.queryPermission({mode:'readwrite'})) === 'granted') { _fsaDir = s; return _fsaDir; } } catch(e) {} }
  return null;
}
async function pickFolder() {
  if (!window.showDirectoryPicker) { toast('File System Access API not available.\nUse Edge or Chrome 86+.'); return; }
  try { const h = await window.showDirectoryPicker({mode:'readwrite',id:'jj-project'}); _fsaDir = h; await _fsaSave(h); setFsaStatus('📂 '+h.name); toast('✓ Folder set: '+h.name); }
  catch(e) { if (e.name !== 'AbortError') toast('Folder pick failed:\n'+e.message); }
}
// (dev0345) ftext-loss guard — pure + testable. Backfills ftext into `rows`
// from `prevRows` (the existing on-disk ml.json) for any row whose ftext key is
// ABSENT (undefined). A row with ftext === '' is a deliberate user-clear and is
// left untouched. Returns the number of rows refilled. See writeFileToDisk for
// the why: the localStorage mirror is ftext-stripped, and if `data` was ever
// loaded from it without per-UID rehydration (load()'s fetch-failed fallback),
// in-memory rows carry no ftext — a plain write would blank them on disk. This
// wiped ~198 w-rows on 2026-05-30 (commit "sss").
function _rehydrateFtextFromPrev(rows, prevRows) {
  if (!Array.isArray(rows) || !Array.isArray(prevRows)) return 0;
  const disk = new Map();
  for (const r of prevRows) {
    if (r && !r._salMeta && r.UID != null && typeof r.ftext === 'string' && r.ftext.length > 0) {
      disk.set(String(r.UID), r.ftext);
    }
  }
  if (!disk.size) return 0;
  let n = 0;
  for (const r of rows) {
    if (r && !r._salMeta && r.UID != null && r.ftext === undefined && disk.has(String(r.UID))) {
      r.ftext = disk.get(String(r.UID));
      n++;
    }
  }
  return n;
}
if (typeof module !== 'undefined' && module.exports) module.exports._rehydrateFtextFromPrev = _rehydrateFtextFromPrev;

// (dev1148) The same guard for tags.json's prose fields (facts1-3, NameOrigin,
// NameSay = tagsLib.TEXT_FIELDS). saveTags() writes the whole array from
// memory, so a tab that loaded tags.json BEFORE another tab wrote a fact would
// erase it with its next tag edit. A field ABSENT in memory is refilled from
// the on-disk copy, matched by id; '' is a deliberate clear and is kept.
function _rehydrateTagTextFromPrev(tags, prevTags, fields) {
  if (!Array.isArray(tags) || !Array.isArray(prevTags) || !Array.isArray(fields) || !fields.length) return 0;
  const disk = new Map();
  for (const t of prevTags) if (t && !t._salMeta && t.id) disk.set(t.id, t);
  if (!disk.size) return 0;
  let n = 0;
  for (const t of tags) {
    if (!t || t._salMeta || !t.id) continue;
    const d = disk.get(t.id);
    if (!d) continue;
    for (const f of fields) {
      if (t[f] === undefined && typeof d[f] === 'string' && d[f].length > 0) { t[f] = d[f]; n++; }
    }
  }
  return n;
}
if (typeof module !== 'undefined' && module.exports) module.exports._rehydrateTagTextFromPrev = _rehydrateTagTextFromPrev;

// (dev0853) ── ml.public.json: the copy the world gets ─────────────────────
// The repo is public and GitHub Pages serves whatever is committed, so every
// byte of ml.json was readable at https://sealifeandmore.com/ml.json — 6.2 MB
// including 4.8 MB of ftext, among it packaged copies of other people's web
// pages (stripped of their formatting, links and ads) and a personal travel
// itinerary. No client-side filter can help: `show`, user-mode and the search
// exclusion all run AFTER the browser has downloaded the whole file.
//
// So save() now writes TWO files:
//   ml.json         full, on disk, GITIGNORED  → localhost serves it to the dev
//   ml.public.json  filtered, COMMITTED        → Pages serves it to everyone
// load() fetches ml.json first and falls back to ml.public.json, which needs no
// environment sniffing: locally ml.json exists, on Pages it does not.
//
// A row's ftext is published ONLY if a viewer can actually reach it. Every
// other row keeps its metadata and loses its ftext (rows are never dropped, so
// no grid cell or Direct link can break). Takes 6.2 MB to ~1.2 MB.
const ML_PUBLIC = 'ml.public.json';
let _mlLoadedFile = 'ml.json';

// c.json cell values address a row by UID, sometimes with a suffix:
// "19@0.685,0.335" (framing), "1029/0.9" (zoom) or (dev1050) "2255/s3" (speed).
// (dev0971) plusOnly: just the collections whose Label is a bare "+" — the
// annotated ones (grid.js _salAnnotOn), where a picture's ftext IS its caption.
// (dev1050) …or a bare "1", which means the same (grid.js _salLabelCaptions).
function _mlGridUids(cfgRows, plusOnly, rows) {
  const CELL = /^\d+[a-zA-Z]$|^\d+[LP]$/;
  const out = new Set();
  if (!Array.isArray(cfgRows)) return out;
  for (const g of cfgRows) {
    if (!g || g._salMeta) continue;
    if (plusOnly) {
      const lab = (g.Label != null && String(g.Label).trim() !== '') ? g.Label : g.label;
      const l = String(lab == null ? '' : lab).trim();
      if (l !== '+' && l !== '1') continue;
    }
    for (const k of Object.keys(g)) {
      if (!CELL.test(k)) continue;
      const v = String(g[k] || '').trim();
      // (dev1189) "5*2276" in a slide grid's 1a names UID 2276.
      const u = v.replace(/^[345]\s*\*\s*/, '').split('@')[0].split('/')[0].trim();
      if (u) out.add(u);
    }
    // (dev1189) A slide grid also shows every UID its script (1b) names in a
    // *UID/ marker, so those rows are grid-placed too.
    if (rows && /^\s*[345]\s*\*/.test(String(g['1a'] || ''))) {
      const sid = String(g['1b'] || '').split('/')[0].trim();
      const sr = sid ? rows.find(r => r && String(r.UID) === sid) : null;
      const ft = (sr && typeof sr.ftext === 'string') ? sr.ftext : '';
      const re = /\*(\d[\w-]*)\//g;
      let m;
      while ((m = re.exec(ft))) out.add(m[1]);
    }
  }
  return out;
}

// Returns the ROUTE by which a viewer reaches this row's ftext, or '' if none.
// Keep this list in step with boot.js: every one of these is a real render path.
function _mlFtextRoute(row, gridUids, plusUids) {
  if (!row || row._salMeta) return '';
  const ft = typeof row.ftext === 'string' ? row.ftext : '';
  if (!ft) return '';
  if (/(^|>)\s*DRAFT\b/.test(ft)) return '';                        // (dev1282) a line that starts with DRAFT: not published until it is deleted
  // (dev1350) a question row (grid.js, "QUESTIONS KEPT IN A ROW OF THEIR OWN"):
  // the videos on the site that name its questions, "f258 quiz 3307.4", read them
  // there. Menus and searches leave it out (no link, so it is not playable).
  if (String(row.ltype || '').trim().toLowerCase() === 'q') return 'qq';   // (dev1462) the type's letter is q now; the route keeps its name
  const nz = v => !!(v && String(v).trim());
  const t = ft.trim();
  if (String(row.Direct || '') === 'Greeting') return 'greeting';  // boot.js greeting block
  if (nz(row.ttxt)) return 'single';                               // menu Singles
  if (nz(row.UOD))  return 'uod';                                  // image of the day caption
  if (String(row.UID) === '0') return 'about';                     // (dev1280) UID 0 = the About text
  if ([].concat(row.tags || []).join(',').split(',').some(x => x.trim() === 'slamexe')) return 'app';   // (dev1282) tag slamexe = in sealifeandmore.exe, which shows the text as notes
  if (nz(row.Direct)) return 'direct';                             // menu opens V on this UID
  // A grid cell renders ftext only when the row is TEXT — a video/image cell
  // uses `link`, and its ftext is just a harvested description.
  const rendersAsText = String(row.VidRange || '') === 'text' || !nz(row.link);
  if (rendersAsText && gridUids.has(String(row.UID))) return 'grid';
  // (dev0971) …except in a "+" collection, where a still or a video FILE wears
  // its ftext as a caption (dev0967 shipped that render path without this
  // route, so its captions never reached the live site). Same exclusions as
  // grid.js _salAnnotHtml: a picture montage is not a caption.
  if (plusUids && plusUids.has(String(row.UID))
      && _ML_ANNOT_DIRECT_RE.test(String(row.link || '')) && !/<img[ >]/i.test(ft)) return 'annot';
  return '';
}
const _ML_ANNOT_DIRECT_RE = /[.](jpe?g|png|gif|webp|bmp|tiff?|mp4|m4v|mov|webm|ogv|mkv)([?][^#]*)?$/i;

// (dev0971) A grid-placed row with no route still publishes its LEAD
// directives (grid.js _salFtextLead) — "8", ".2 /lj" — because the slideshow
// and the cell's playback rate read them on the live site too. Only the
// directives: the rest of that ftext is a harvested description.
function _mlLeadOnly(row, gridUids) {
  if (!gridUids.has(String(row.UID)) || typeof window._salFtextLead !== 'function') return '';
  const lead = window._salFtextLead(row.ftext);
  const parts = [];
  if (lead.num !== null) parts.push(String(lead.num));
  if (lead.align) parts.push(lead.align === 'left' ? '/lj' : '/rj');
  return parts.join(' ');
}

// (dev1218) A video FILE row with no route still publishes its OVERLAY LINES,
// "f978-1106 overlay 3272 x0 y0 muted" and "f258 quiz 3307.4" (dev1350; the
// older "(2842 1d 32.5-36.6 muted noloop)" too; grid.js salOvMount): the regular
// viewer lays those rows over the video during those seconds, on the live site
// too. It is how the baked video of a presentation gets its insets. Only those
// lines, one <p> each: the rest of that ftext is a harvested description.
// Same file types as the viewer's own test (vp.js, before vpMountDirectVideo).
const _ML_OVERLAY_VIDEO_RE = /[.](mp4|mov|webm|ogv|ogg|avi|mkv|m4v)([?#]|$)/i;
function _mlOverlayOnly(row) {
  if (typeof window._salOvLines !== 'function') return '';
  // (dev1354) …and a PICTURE its "f0000 …" lines: overlays and questions over it
  const video = _ML_OVERLAY_VIDEO_RE.test(String(row.link || '').trim());
  if (!video && !(/f0000/.test(row.ftext) && rowMediaKind(row) === 'image')) return '';
  return window._salOvLines(row.ftext, !video)
    .map(l => '<p>' + l.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</p>').join('');
}
// (dev1277) Same for CREDIT lines, "credit: title | author | site" (grid.js
// salCreditMount): the viewer shows them on the live site too. They go first,
// so a plain "credit:" is still the first line there.
function _mlCreditOnly(row) {
  if (typeof window._salCreditLines !== 'function') return '';
  if (!_ML_OVERLAY_VIDEO_RE.test(String(row.link || '').trim())) return '';
  return window._salCreditLines(row.ftext)
    .map(l => '<p>' + l.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</p>').join('');
}

// (dev1404) Tag Vimeoprivate: the row stays home. The public copy gets an empty,
// hidden row with its UID only (no link, title, text or tags), so no row is dropped.
function _mlIsPrivate(row) {
  return [].concat(row.tags || []).join(',').split(',').some(x => x.trim().toLowerCase() === 'vimeoprivate');
}
// (dev1457) The DL column is not named in the public copy's table settings either.
function _mlPublicMeta(m) {
  const c = Object.assign({}, m);
  const HOME = ['DL', 'lic', 'autoq'];   // (dev1493) lic stays home too; (dev1494) autoq too
  if (Array.isArray(c._salColOrder)) c._salColOrder = c._salColOrder.filter(k => !HOME.includes(k));
  for (const k of ['_salColWidths', '_salHidden']) {
    if (Array.isArray(c[k])) c[k] = c[k].filter(x => !HOME.includes(x));
    else if (c[k] && typeof c[k] === 'object' && HOME.some(h => h in c[k])) { c[k] = Object.assign({}, c[k]); HOME.forEach(h => { delete c[k][h]; }); }
  }
  return c;
}
function _mlPublicRows(rows, gridUids, plusUids) {
  return rows.map(r => {
    if (r && r._salMeta) return _mlPublicMeta(r);
    if (!r) return r;
    if (_mlIsPrivate(r)) return { UID: r.UID, link: '', show: '0', tags: [], ftext: '' };
    // (dev1245) Ig (a photographer's Instagram name) is local-only: never published.
    // (dev1457) DL: a local-only column too.
    // (dev1493) lic: a local-only column too.
    // (dev1494) autoq (why a row carries the tag auto_q): a local-only column too.
    if (r.Ig !== undefined || r.DL !== undefined || r.lic !== undefined || r.autoq !== undefined) { r = Object.assign({}, r); delete r.Ig; delete r.DL; delete r.lic; delete r.autoq; }
    if (typeof r.ftext !== 'string' || !r.ftext) return r;
    if (_mlFtextRoute(r, gridUids, plusUids)) return r;
    const c = Object.assign({}, r);
    // (dev1218) lead directives first: _salFtextLead reads them from the start
    const lead = _mlLeadOnly(r, gridUids), cmds = _mlCreditOnly(r) + _mlOverlayOnly(r) + _mlVcOnly(r);
    c.ftext = lead && cmds ? '<p>' + lead + '</p>' + cmds : lead + cmds;   // (dev1350) a line of its own: a command starts its line
    return c;
  });
}
// (dev1307) Same again for the VIDEO COMMANDS (grid.js salVcMount): the
// opening popup, "[popup center ( ... )]", and "(OptionsAtEnd: ...)", as written.
function _mlVcOnly(row) {
  if (typeof window._salVcLines !== 'function') return '';
  if (!_ML_OVERLAY_VIDEO_RE.test(String(row.link || '').trim())) return '';
  return window._salVcLines(row.ftext)
    .map(l => '<p>' + l.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</p>').join('');
}
// (dev1307) The rows those commands' buttons open ("... [3258]", "Explain 3183").
// A TEXT row among them is reached through that button, so it publishes its
// ftext the way a grid-placed text row does (writePublicMl adds these to the
// grid set). A line starting DRAFT still holds a row back (_mlFtextRoute).
function _mlVcTargets(rows) {
  const out = [];
  if (typeof window._salVcTargets !== 'function' || !Array.isArray(rows)) return out;
  for (const r of rows) {
    if (!r || r._salMeta || typeof r.ftext !== 'string' || !r.ftext) continue;
    if (!_ML_OVERLAY_VIDEO_RE.test(String(r.link || '').trim())) continue;
    window._salVcTargets(r.ftext).forEach(u => out.push(String(u)));
  }
  return out;
}

// Fire-and-forget alongside the ml.json write. Every failure path REFUSES to
// write rather than publishing something wrong — a stale ml.public.json is
// harmless, an over-stripped or empty one silently breaks the site.
async function writePublicMl(allRows) {
  try {
    if (!Array.isArray(allRows)) return false;
    const real = allRows.filter(r => r && !r._salMeta);
    // Loaded-guard: never let an empty/half-initialised `data` publish itself.
    if (real.length < 20) {
      console.warn('writePublicMl: only ' + real.length + ' rows in memory — refusing to publish.');
      return false;
    }
    // Never republish from a copy that was itself the stripped file.
    if (_mlLoadedFile === ML_PUBLIC) {
      console.warn('writePublicMl: this session loaded ' + ML_PUBLIC + ' — refusing to publish.');
      return false;
    }
    const dir = await _getDir();
    if (!dir) return false;
    // c.json is the only source for "which rows are placed in a grid". Read it
    // from disk each time so a config saved seconds ago is already reflected.
    let cfg = null;
    try {
      const fh = await dir.getFileHandle('c.json');
      cfg = JSON.parse(await (await fh.getFile()).text());
    } catch (e) { cfg = null; }
    if (!Array.isArray(cfg) || !cfg.length) {
      console.warn('writePublicMl: could not read c.json — refusing to publish (grid-placed slides would be stripped).');
      return false;
    }
    const _gridSet = _mlGridUids(cfg, false, allRows);
    _mlVcTargets(allRows).forEach(u => _gridSet.add(u));   // (dev1307) rows a video command's button opens
    return await writeFileToDisk(ML_PUBLIC, _mlPublicRows(allRows, _gridSet, _mlGridUids(cfg, true)));
  } catch (e) {
    console.warn('writePublicMl failed: ' + (e && e.message ? e.message : e));
    return false;
  }
}
window.writePublicMl = writePublicMl;

// (dev1185) STALE-TAB GUARD. Every save writes the tab's WHOLE copy of ml.json,
// so a tab opened hours ago (an old VECT tab, a second SLAM tab) wiped every row
// added or edited elsewhere since it loaded - 14 rows on 2026-11-05, recovered only
// from Chrome's cache. Each save stamps the meta row with _salSavedAt (dev0499).
// A tab remembers the stamp of the ml.json it loaded and of each one it wrote;
// when the file on disk carries a LATER stamp, another tab saved after this one
// loaded, so this tab refuses to write ml.json (and ml.public.json) until reload.
let _mlDiskStamp = 0;            // newest _salSavedAt this tab has seen or written
let _mlStale = false;            // true once disk was found newer: no more ml.json writes
function _mlStampOf(rows) {
  const m = Array.isArray(rows) && rows[0] && rows[0]._salMeta ? rows[0] : null;
  return (m && typeof m._salSavedAt === 'number') ? m._salSavedAt : 0;
}
function _mlStaleWarn() {
  const now = Date.now();
  if (now - (_mlStaleWarn._t || 0) < 8000) return;
  _mlStaleWarn._t = now;
  try { toast('⚠ NOT SAVED: another SLAM tab saved ml.json after this tab loaded it.\n'
    + 'Saving here would wipe that work. Reload this tab (Ctrl+R) - edits made here since are lost.', 9000); } catch (_) {}
  try { setFsaStatus('⚠ ml.json is newer on disk - reload this tab (Ctrl+R)', true); } catch (_) {}
}
// Is ml.json on disk newer than this tab's copy? Reads only the head of the file
// (the meta row is first). Used before a Firefox add (d_yt.js) is claimed.
async function _mlDiskIsNewer() {
  if (_mlStale) return true;
  try {
    const dir = await _getDir();
    if (!dir) return false;
    const f = await (await dir.getFileHandle('ml.json', { create: false })).getFile();
    const m = /"_salSavedAt"\s*:\s*(\d+)/.exec(await f.slice(0, 400000).text());
    if (m && +m[1] > _mlDiskStamp) { _mlStale = true; return true; }
  } catch (_) {}
  return false;
}
window._mlDiskIsNewer = _mlDiskIsNewer;

async function writeFileToDisk(name, jsonData) {
  // (dev0853) Guard against the worst case: a session that loaded the STRIPPED
  // public file must never write it back over the full ml.json. Same class of
  // accident as the "sss" ftext wipe the guard below exists for.
  if (name === 'ml.json' && _mlLoadedFile === ML_PUBLIC) {
    console.warn('writeFileToDisk: refusing to overwrite ml.json — this session loaded ' + ML_PUBLIC + '.');
    return false;
  }
  const dir = await _getDir();
  if (!dir) {
    // (zip0165) Was silently returning false. That's how text-slide edits
    // got lost: localStorage saved them, but ml.json on disk stayed stale,
    // and on Ctrl+R load() preferred the fetched stale ml.json over the
    // fresh localStorage. Now we warn loudly so the user knows their save
    // didn't reach disk and can re-grant FSA permission.
    //
    // (zip0174) But ONLY in dev mode. Users (Gu/Cu) never pick a folder
    // — they're viewing pre-built grids on github.io / phone. The toast
    // was firing when they picked a config from Cu (which mutates
    // data[] cell assignments and calls save()). In user mode the
    // localStorage write is the intended behavior; no toast needed.
    const inUserMode = (typeof _isUserMode === 'function') ? _isUserMode() : false;
    if (!inUserMode && !writeFileToDisk._warnedNoDir) {
      writeFileToDisk._warnedNoDir = true;
      try { toast('⚠ ' + name + ' NOT saved to disk — re-pick project folder (📂 button)', 4500); } catch(e) {}
      console.warn('writeFileToDisk: no FSA dir / permission lost. ' + name + ' saved to localStorage only.');
      // Re-arm the warning after 30s so the user gets reminded if they keep editing
      setTimeout(() => { writeFileToDisk._warnedNoDir = false; }, 30000);
    }
    return false;
  }
  // (dev0345) ftext-loss guard: before overwriting ml.json, read the existing
  // on-disk copy and backfill any row whose ftext key is absent (in-memory copy
  // was loaded from the ftext-stripped localStorage mirror). Self-heals the
  // in-memory rows too (same object refs as data[]), so the UI recovers and
  // subsequent saves are clean. Only runs for ml.json; '' (cleared) is kept.
  if (name === 'ml.json' && Array.isArray(jsonData)) {
    try {
      const cur = await dir.getFileHandle(name, {create:false});
      const prev = JSON.parse(await (await cur.getFile()).text());
      // (dev1185) Another tab saved after this one loaded: refuse (see _mlDiskStamp).
      if (_mlStampOf(prev) > _mlDiskStamp) _mlStale = true;
      if (_mlStale) {
        console.warn('writeFileToDisk: ml.json on disk (stamp ' + _mlStampOf(prev) + ') is newer than this tab ('
          + _mlDiskStamp + ') - refusing to overwrite it. Reload this tab.');
        _mlStaleWarn();
        return false;
      }
      const refilled = _rehydrateFtextFromPrev(jsonData, prev);
      if (refilled) console.warn('writeFileToDisk: ftext-loss guard refilled '
        + refilled + ' row(s) from disk before save (in-memory copy was ftext-stripped).');
    } catch(e) { /* no existing file / parse fail — nothing to protect this write */ }
  }
  // (dev1148) tags.json: refill facts/name fields a stale in-memory copy lacks.
  if (name === 'tags.json' && Array.isArray(jsonData)
      && window.tagsLib && Array.isArray(window.tagsLib.TEXT_FIELDS)) {
    try {
      const cur = await dir.getFileHandle(name, {create:false});
      const prev = JSON.parse(await (await cur.getFile()).text());
      const refilled = _rehydrateTagTextFromPrev(jsonData, prev, window.tagsLib.TEXT_FIELDS);
      if (refilled) console.warn('writeFileToDisk: tags.json guard refilled '
        + refilled + ' facts/name field(s) from disk (this tab loaded tags.json before they were written).');
    } catch(e) { /* no existing file / parse fail — nothing to protect this write */ }
  }
  if (name === 'ml.json') {
    if (_mlStale) { _mlStaleWarn(); return false; }
    const st = _mlStampOf(jsonData);
    if (st > _mlDiskStamp) _mlDiskStamp = st;      // (dev1185) our own write is not "another tab"
  }
  try {
    const fh = await dir.getFileHandle(name, {create:true});
    const w  = await fh.createWritable();
    await w.write(JSON.stringify(jsonData, null, 2));
    await w.close();
    writeFileToDisk._warnedNoDir = false; // reset on success
    return true;
  } catch(e) { toast('Write failed:\n'+e.message); _fsaDir = null; return false; }
}
// Append plain text to a file in the project folder (reads existing, appends, writes back).
async function _appendTextFileToDisk(name, text) {
  const dir = await _getDir();
  if (!dir) return false;
  try {
    let existing = '';
    try { const fh = await dir.getFileHandle(name); existing = await (await fh.getFile()).text(); } catch(_) {}
    const fh = await dir.getFileHandle(name, { create: true });
    const w  = await fh.createWritable();
    await w.write(existing + text);
    await w.close();
    return true;
  } catch(e) { return false; }
}

// Append a deleted row to deleted.json in the project folder.
async function _saveToDeletedJson(row, stamp) {
  const dir = await _getDir();
  if (!dir) return false;
  try {
    let arr = [];
    try { const fh = await dir.getFileHandle('deleted.json'); arr = JSON.parse(await (await fh.getFile()).text()); if (!Array.isArray(arr)) arr = []; } catch(_) {}
    // (dev0351) Accept a single row OR an array (batch delete) so one read/write
    // covers a multi-row delete — concurrent per-row appends would race the file.
    // (dev1291) `stamp` lets Ctrl+Z find exactly these entries again.
    const _delNow = stamp || new Date().toISOString();
    (Array.isArray(row) ? row : [row]).forEach(r => arr.push(Object.assign({}, r, { _deletedAt: _delNow })));
    const fh = await dir.getFileHandle('deleted.json', { create: true });
    const w  = await fh.createWritable();
    await w.write(JSON.stringify(arr, null, 2));
    await w.close();
    return true;
  } catch(e) { return false; }
}

// (dev1291) Ctrl+Z took a delete back: drop its entries from deleted.json, so
// the archive only holds rows that are really gone. Matches the stamp AND UID.
async function _removeFromDeletedJson(stamp, uids) {
  const dir = await _getDir();
  if (!dir || !stamp) return false;
  try {
    const fh = await dir.getFileHandle('deleted.json');
    const arr = JSON.parse(await (await fh.getFile()).text());
    if (!Array.isArray(arr)) return false;
    const keep = arr.filter(r => !(r && r._deletedAt === stamp && uids.has(String(r.UID))));
    if (keep.length === arr.length) return true;
    const w = await fh.createWritable();
    await w.write(JSON.stringify(keep, null, 2));
    await w.close();
    return true;
  } catch(e) { return false; }
}

// (dev1291) EVERY T row delete goes through here (Delete key, the row menu's
// "Delete this row", delete checked rows): no confirm, the row(s) archived to
// deleted.json, a toast naming what went, and Ctrl+Z on T puts them back.
const _delUndo = [];
function _delFirstLine(ft) {
  const s = String(ft || '')
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|summary|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const line = s.split('\n').map(x => x.trim()).find(Boolean) || '';
  return line.length > 80 ? line.slice(0, 79) + '…' : line;
}
function _delRowLines(r) {
  const tags = Array.isArray(r.tags) ? r.tags.join(', ') : String(r.tags || '');
  const link = String(r.link || '');
  const ft = _delFirstLine(r.ftext);
  return ['UID ' + r.UID + (ft ? ' · ' + ft : ''),
          'tags: ' + (tags || '(none)'),
          link.length > 90 ? link.slice(0, 89) + '…' : (link || '(no link)')];
}
// (dev1442) quiet = no toast (Phil): the chip, the Delete key and Ctrl+Alt+WheelDown.
// Only the row menu's delete still names what went.
function _salDeleteRows(dis, quiet) {
  dis = [...new Set(dis)].filter(di => di >= 0 && di < data.length && data[di]).sort((a, b) => b - a);
  if (!dis.length) return;
  const stamp = new Date().toISOString();
  const items = dis.map(di => ({ di: di, row: data[di] })).reverse();   // ascending, for undo
  _saveToDeletedJson(items.map(x => x.row), stamp);                     // async, fire-and-forget
  dis.forEach(di => data.splice(di, 1));
  const gone = new Set(dis), nc = new Set();
  checkedRows.forEach(i => { if (gone.has(i)) return; let s = 0; for (const d of dis) if (d < i) s++; nc.add(i - s); });
  checkedRows = nc;
  _delUndo.push({ items: items, stamp: stamp });
  if (_delUndo.length > 50) _delUndo.shift();
  save(); buildSort(); render();
  if (quiet) return;
  const head = items.length === 1 ? '🗑 Deleted' : '🗑 Deleted ' + items.length + ' rows';
  const body = items.length === 1 ? _delRowLines(items[0].row)
    : ['UIDs ' + items.slice(0, 12).map(x => x.row.UID).join(', ') + (items.length > 12 ? ' …' : ''),
       'first: ' + _delRowLines(items[0].row).join('\n')];
  toast(head + '\n' + body.join('\n') + '\nCtrl+Z to undelete', 5000);
}
// (dev1436) ONE delete for T, whichever way it is asked for: the toolbar's Delete
// chip, the Delete key and Ctrl+Alt+WheelDown. Checked rows go when there are any,
// else the focused row. The focus then sits on the next row of T's list (its filter
// and order), never on a row the filter hides, so a second press is safe.
// Returns nothing; the archive and Ctrl+Z are _salDeleteRows', no toast (dev1442).
function _tDeleteAction() {
  const checked = [...checkedRows].filter(di => data[di]);
  // C lists its own rows on this table and has its own delete for the focused one
  if (!checked.length && typeof _cMode !== 'undefined' && _cMode) { toast('No rows checked', 1800); return; }
  const fdi = focus !== null ? vr(focus.r) : -1;
  let dis = checked;
  if (!dis.length) {
    if (!data[fdi]) { toast('No row to delete: click a row first, or check some', 1800); return; }
    if (!rowMatchesFilter(data[fdi])) { toast('The focused row is hidden by the filter: click a row first', 2200); return; }
    dis = [fdi];
  }
  const keep = _tRowAfterDelete(dis, fdi);
  _salDeleteRows(dis, true);
  _tFocusKept(keep);
}
// The row that takes the focus once `dis` are gone: the focused row itself if it
// stays, else the next one in T's list, else the one before. null = none left.
function _tRowAfterDelete(dis, fdi) {
  const gone = new Set(dis), rows = brGetVisibleRows(), at = rows.indexOf(fdi);
  if (at < 0) return null;
  for (let i = at; i < rows.length; i++) if (!gone.has(rows[i])) return data[rows[i]];
  for (let i = at - 1; i >= 0; i--) if (!gone.has(rows[i])) return data[rows[i]];
  return null;
}
function _tFocusKept(row) {
  if (row) window._setFocusToRow(row); else focus = null;
  render();
  if (focus !== null) _tScrollRowIntoView(focus.r);
}
// (dev1436) The same delete while a row opened from T is up in V: that row goes and
// V shows the next one of T's list. Checked rows are left alone here (they cannot
// be seen). false = V is not over T, or something else is up: nothing done.
function _tDeleteShown() {
  if (typeof _isUserMode === 'function' && _isUserMode()) return false;
  if (!window._vpForcedGridFromT || window._lockedUid || window._fromShareableMenu || window._vpReturnTo) return false;
  if (typeof _slideshowState !== 'undefined' && _slideshowState) return false;
  if (document.getElementById('teSlideOverlay') || document.getElementById('textEditorOverlay')) return false;
  if ((window.salCb && window.salCb.isOpen()) || (window._vpStill && window._vpStill.play)) return false;
  const row = window._vpCurrentRow, di = row ? data.indexOf(row) : -1;
  if (di < 0) return false;
  const keep = _tRowAfterDelete([di], di);
  _salDeleteRows([di], true);
  _tFocusKept(keep);
  if (keep) _vpSwapRow(keep); else vpClose();
  return true;
}
window._tDeleteShown = _tDeleteShown;
// (dev1436) Ctrl+Alt+WheelDown on T, or in V opened from T. One turn of the wheel
// (until it rests for 1/4 s) = one delete, however many notches it makes. The page
// zoom of Ctrl+wheel is stopped both ways. A video FILE in V keeps its frame steps
// (vp.js _vpAltWheel). V's text page hands its wheel on from inside its frame.
let _tDwAcc = 0, _tDwLast = -1e9, _tDwDone = false;
function _tDeleteWheel(e) {
  if (!e.ctrlKey || !e.altKey || e.shiftKey || e.metaKey) return;
  const fs = document.getElementById('gridFullscreen');
  const inV = !!fs && fs.style.display === 'flex';
  if (inV) {
    if (!window._vpForcedGridFromT) return;
    const st = _vpState, el = st && st.player && st.player.el;
    if (!window._vpStill && st && !st.isYT && el && el.tagName === 'VIDEO') return;
  } else if (!_tScreenActive() || _tArrowsBlocked()) return;
  e.preventDefault(); e.stopPropagation();
  const now = performance.now();
  if (now - _tDwLast > 250) { _tDwAcc = 0; _tDwDone = false; }
  _tDwLast = now;
  _tDwAcc += e.deltaMode === 1 ? e.deltaY * 33 : (e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY);
  if (_tDwDone || _tDwAcc < 30) return;
  _tDwDone = true;
  if (inV) { _tDeleteShown(); return; }
  if (_editing) return;
  const t = e.target;   // over the table or its toolbar, not over a window on top of them
  if (!t || !t.closest || !t.closest('#wrap,#toolbar')) return;
  _tDeleteAction();
}
window._tDeleteWheel = _tDeleteWheel;
window.addEventListener('wheel', _tDeleteWheel, { capture: true, passive: false });
function _salUndoDelete() {
  const u = _delUndo.pop();
  if (!u) return false;
  u.items.forEach(x => data.splice(Math.min(x.di, data.length), 0, x.row));
  save(); buildSort();
  window._setFocusToRow(u.items[0].row);   // (dev1436) the focus goes back with it
  render();
  _removeFromDeletedJson(u.stamp, new Set(u.items.map(x => String(x.row.UID))));
  toast('↩ Undeleted ' + (u.items.length === 1 ? _delRowLines(u.items[0].row)[0]
                                               : u.items.length + ' rows'), 2500);
  return true;
}

// (zip0251) `warn` flag adds the red-pulse class — used when FSA permission
// has silently lapsed so the user can't miss it. Without this signal,
// writes were silently going to localStorage only and edits looked saved.
function setFsaStatus(m, warn) {
  const el = document.getElementById('fsa-status');
  if (!el) return;
  el.textContent = m || 'No project folder set';
  if (warn) el.classList.add('warn'); else el.classList.remove('warn');
}
// Auto-restore FSA on page load
(async()=>{
  try {
    const s = await _fsaLoad();
    if (!s) return;
    const p = await s.queryPermission({mode:'readwrite'});
    if (p === 'granted') {
      _fsaDir = s;
      setFsaStatus('📂 ' + s.name + ' (ready)');
    } else {
      // (zip0251) Loud warning — red status bar + toast. Silent fallback
      // to localStorage was the silent-fail mode that masked the c.json
      // delete-resurrects bug. Toast fires even when the status bar is
      // hidden (e.g. user lands on G/Xs/C overlays after reload).
      setFsaStatus('📂 ' + s.name + ' — RE-GRANT NEEDED (click 📂 / hamburger)', true);
      try { toast('⚠ Project folder permission lapsed\nClick the 📂 / hamburger to re-grant — edits will only reach localStorage until then', 4000); } catch(e) {}
    }
  } catch(e) {}
})();

// Build the _salMeta object (always complete)
function buildMeta() {
  const m = {
    _salMeta:     true,
    _salPushTime: Date.now(),
    _salColWidths: Object.assign({}, colWidths),
    _salColOrder:  cols.slice(),
    _salHidden:    [...hidden]
  };
  // Persist current sort so reload preserves the order user was working in
  if (sortCol) {
    m._salSort = { col: sortCol, dir: sortDir };
  }
  // (zip0153) Persist live grid size (2-5) so the next load opens at the
  // size the user was last working in.
  if (typeof _gridGsize === 'number' && _gridGsize >= 2 && _gridGsize <= 5) {
    m._salGsize = _gridGsize;
  }
  // (dev0502) Persist a T-source portrait layout token (P3/P12/P27) so a shorts
  // grid reopens as portrait on reload. Square grids omit it (default 'square').
  if (metaRow && metaRow._salLayout && metaRow._salLayout !== 'square') {
    m._salLayout = metaRow._salLayout;
  }
  // Preserve Views data if it exists
  if (metaRow && metaRow._salViews) m._salViews = metaRow._salViews;
  if (metaRow && metaRow._salActiveView) m._salActiveView = metaRow._salActiveView;
  return m;
}

// ══════════════════════════════════════════════════════════════════════════════
// VIEWS SYSTEM
// ══════════════════════════════════════════════════════════════════════════════
// Views are stored inside _salMeta in ml.json:
//   _salViews: { "key": { name, label, colOrder, hidden, colWidths } }
//   _salActiveView: "key"   ← last applied view name

function _getViews() {
  // Returns the _salViews object from current metaRow, or empty object
  if (metaRow && metaRow._salViews && typeof metaRow._salViews === 'object') {
    return metaRow._salViews;
  }
  return {};
}

function _setViews(v) {
  if (!metaRow) metaRow = {};
  metaRow._salViews = v;
}

function viewsSave(name) {
  name = (name || '').trim();
  if (!name) { toast('Enter a view name first', 1500); return; }
  const views = _getViews();
  // Use name as key (slugified for safety, original stored as label)
  const key = name.toLowerCase().replace(/[^a-z0-9_\-]/g, '_');
  views[key] = {
    name: key,
    label: name,
    colOrder: cols.slice(),
    hidden: [...hidden],
    colWidths: Object.assign({}, colWidths)
  };
  _setViews(views);
  if (metaRow) metaRow._salActiveView = key;
  save();
  toast('✓ View "' + name + '" saved', 1500);
  renderViewsPanel();
}

function viewsLoad(key) {
  const views = _getViews();
  const v = views[key];
  if (!v) return;
  cols       = (v.colOrder || []).slice();
  hidden     = new Set(v.hidden || []);
  colWidths  = Object.assign({}, v.colWidths || {});
  if (metaRow) metaRow._salActiveView = key;
  // Rebuild cols to ensure any new data columns are appended
  buildCols();
  buildSort();
  render();
  save();
  toast('✓ View "' + (v.label || key) + '" applied', 1500);
  renderViewsPanel();
  // (dev0355) Close the Views picker once a view is chosen.
  const _vp = document.getElementById('viewsPanel');
  if (_vp) _vp.classList.remove('open');
}

// (dev0324) Built-in size presets used by the Views panel ("size30max",
// "size60max"). Sets EVERY column's width to the lesser of N chars and its
// longest content. Computed live (not a stored view), so it works regardless of
// whether _salViews ever persisted to disk — this is also a quick rescue when a
// long ftext column has blown the table out.
function applySizePreset(capChars) {
  cols.forEach(col => { colWidths[col] = autoColW(col, capChars); });
  if (metaRow) metaRow._salActiveView = null;
  save();
  render();
  toast('✓ Columns sized to ≤ ' + capChars + ' chars (or content)', 1700);
  // (dev0355) Close the Views picker once a preset is chosen.
  const _vp = document.getElementById('viewsPanel');
  if (_vp) _vp.classList.remove('open');
}

function viewsDelete(key) {
  const views = _getViews();
  const lbl = views[key] ? (views[key].label || key) : key;
  if (!confirm('Delete view "' + lbl + '"?')) return;
  delete views[key];
  _setViews(views);
  if (metaRow && metaRow._salActiveView === key) metaRow._salActiveView = null;
  save();
  toast('✓ View "' + lbl + '" deleted', 1500);
  renderViewsPanel();
}

function viewsRename(key) {
  const views = _getViews();
  const v = views[key];
  if (!v) return;
  const newLabel = prompt('Rename view "' + (v.label || key) + '" to:', v.label || key);
  if (!newLabel || !newLabel.trim() || newLabel.trim() === v.label) return;
  v.label = newLabel.trim();
  // Re-key if name changed
  const newKey = v.label.toLowerCase().replace(/[^a-z0-9_\-]/g, '_');
  if (newKey !== key) {
    views[newKey] = Object.assign({}, v, { name: newKey });
    delete views[key];
    if (metaRow && metaRow._salActiveView === key) metaRow._salActiveView = newKey;
  }
  _setViews(views);
  save();
  toast('✓ Renamed to "' + v.label + '"', 1500);
  renderViewsPanel();
}

function renderViewsPanel() {
  const list = document.getElementById('viewsList');
  if (!list) return;
  list.innerHTML = '';

  // (dev0324) Built-in size presets — always shown, independent of saved views
  // (so they work even when _salViews failed to persist to disk). Each sets all
  // column widths to ≤ N chars (or content width if shorter) via applySizePreset.
  const presets = document.createElement('div');
  presets.className = 'vp-presets';
  const plbl = document.createElement('span');
  plbl.className = 'vp-presets-lbl';
  plbl.textContent = 'Quick column size:';
  presets.appendChild(plbl);
  [['size30max', 30], ['size60max', 60]].forEach(arr => {
    const b = document.createElement('button');
    b.className = 'vp-act load';
    b.textContent = arr[0];
    b.title = 'Set every column to ≤ ' + arr[1] + ' chars wide (or its content width, if shorter)';
    b.addEventListener('click', () => applySizePreset(arr[1]));
    presets.appendChild(b);
  });
  list.appendChild(presets);

  const views = _getViews();
  const active = metaRow ? metaRow._salActiveView : null;
  const keys = Object.keys(views);
  if (keys.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'vp-empty';
    empty.innerHTML = 'No saved views yet.<br>Arrange columns, then save a view below.';
    list.appendChild(empty);
    return;
  }
  keys.forEach(key => {
    const v = views[key];
    const isActive = key === active;
    const row = document.createElement('div');
    row.className = 'vp-row' + (isActive ? ' active-view' : '');
    // Name / label
    const nm = document.createElement('div');
    nm.className = 'vp-name';
    nm.title = 'Click to apply this view';
    nm.textContent = (isActive ? '▶ ' : '') + (v.label || key);
    nm.addEventListener('click', () => viewsLoad(key));
    row.appendChild(nm);
    // Col count hint
    const lbl = document.createElement('div');
    lbl.className = 'vp-lbl';
    const visCount = (v.colOrder || []).filter(c => !(v.hidden || []).includes(c)).length;
    lbl.textContent = visCount + ' cols';
    lbl.title = (v.colOrder || []).filter(c => !(v.hidden || []).includes(c)).join(', ');
    row.appendChild(lbl);
    // Load btn
    const loadBtn = document.createElement('button');
    loadBtn.className = 'vp-act load';
    loadBtn.textContent = 'Apply';
    loadBtn.addEventListener('click', () => viewsLoad(key));
    row.appendChild(loadBtn);
    // Rename btn
    const renBtn = document.createElement('button');
    renBtn.className = 'vp-act ren';
    renBtn.textContent = 'Rename';
    renBtn.addEventListener('click', () => viewsRename(key));
    row.appendChild(renBtn);
    // Delete btn
    const delBtn = document.createElement('button');
    delBtn.className = 'vp-act del';
    delBtn.textContent = 'Del';
    delBtn.addEventListener('click', () => viewsDelete(key));
    row.appendChild(delBtn);
    list.appendChild(row);
  });
}

function openViewsPanel() {
  const btn  = document.getElementById('viewsBtn');
  const panel = document.getElementById('viewsPanel');
  if (!panel) return;
  if (panel.classList.contains('open')) { panel.classList.remove('open'); return; }
  renderViewsPanel();
  // Position below the button
  const br = btn.getBoundingClientRect();
  panel.style.top  = (br.bottom + 6) + 'px';
  panel.style.left = Math.max(4, Math.min(br.left, window.innerWidth - 430)) + 'px';
  panel.classList.add('open');
  setTimeout(() => { document.getElementById('viewsNameInp').focus(); }, 60);
}

// Wire up Views panel
document.addEventListener('DOMContentLoaded', () => {}, false);
(function wireViews() {
  document.getElementById('viewsBtn').addEventListener('click', openViewsPanel);
  document.getElementById('viewsCloseBtn').addEventListener('click', () => {
    document.getElementById('viewsPanel').classList.remove('open');
  });
  document.getElementById('viewsSaveBtn').addEventListener('click', () => {
    const inp = document.getElementById('viewsNameInp');
    viewsSave(inp.value);
    inp.value = '';
  });
  document.getElementById('viewsNameInp').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const inp = document.getElementById('viewsNameInp');
      viewsSave(inp.value);
      inp.value = '';
    }
    if (e.key === 'Escape') {
      document.getElementById('viewsPanel').classList.remove('open');
    }
  });
  // Close panel on outside click
  document.addEventListener('pointerdown', e => {
    const panel = document.getElementById('viewsPanel');
    const btn   = document.getElementById('viewsBtn');
    if (panel && panel.classList.contains('open') && !panel.contains(e.target) && e.target !== btn) {
      panel.classList.remove('open');
    }
  }, true);
})();

// (FtextSize) Maintain a numeric per-row character count of ftext so the T
// column is sortable (largest/garbage ftext surfaces with a descending sort).
// Stored as a number → buildSort()'s numeric branch orders it correctly.
// Refreshed on every load and before every save so it never drifts.
function updateFtextSizes() {
  if (!Array.isArray(data)) return;
  // Find (or default) the sortable column key for a metric. Prefers the column
  // the user already created (case-insensitive); else any case-variant on a
  // row; else the given default. Returns the resolved key.
  const resolveKey = (rx, dflt) => {
    let key = (Array.isArray(cols) ? cols.find(c => rx.test(c)) : null) || null;
    if (!key) {
      for (const r of data) {
        if (r && !r._salMeta) { const k = Object.keys(r).find(k => rx.test(k)); if (k) { key = k; break; } }
      }
    }
    return key || dflt;
  };
  const sizeRx = /^ftextsize$/i;
  const junkRx = /^ftextjunk$/i;
  const sizeKey = resolveKey(sizeRx, 'FtextSize');
  // (dev0278) Junk % per row — surfaces markup-heavy entries (bad pastes) so
  // they can be re-cleaned. See ftextStats(): image/link URLs aren't junk.
  const junkKey = resolveKey(junkRx, 'FtextJunk');
  for (const r of data) {
    if (!r || r._salMeta) continue;
    // Drop any other-cased variants so we don't leave empty duplicate columns.
    for (const k of Object.keys(r)) {
      if (k !== sizeKey && sizeRx.test(k)) delete r[k];
      if (k !== junkKey && junkRx.test(k)) delete r[k];
    }
    // String values (like other ml.json fields); buildSort parseFloat-sorts numerically.
    const s = ftextStats(typeof r.ftext === 'string' ? r.ftext : '');
    r[sizeKey] = String(s.bytes);
    r[junkKey] = String(s.junkPct);
  }
}

// (dev0849) DictSize — characters in the dictionary note this row's card back
// would show, so it sorts alongside FtextSize in T.
//
// MAINTAINED HERE, not by a backfill script, because a disk-only backfill does not
// survive. dev0848 wrote 686 values straight into ml.json; the app was open with a
// copy loaded BEFORE that write, and its next save put all 2116 rows back with the
// column empty. Anything the app does not compute itself gets overwritten by the
// app sooner or later, so the app has to compute it.
//
// THE GUARD IS THE IMPORTANT PART. taxoninfo.json loads lazily, so a save can land
// before it arrives. Recomputing against an empty dictionary would write '0' across
// every row — the same column-wipe in a different disguise — so when the store is
// not in yet the existing values are LEFT ALONE rather than recalculated.
function updateDictSizes() {
  if (!Array.isArray(data)) return;
  if (!window.taxonInfo || typeof window.taxonInfo.loaded !== 'function') return;
  if (!window.taxonInfo.loaded()) return;          // never zero a column we cannot compute

  const rx = /^dictsize$/i;
  let key = (Array.isArray(cols) ? cols.find(c => rx.test(c)) : null) || null;
  if (!key) {
    for (const r of data) {
      if (r && !r._salMeta) { const k = Object.keys(r).find(k => rx.test(k)); if (k) { key = k; break; } }
    }
  }
  key = key || 'DictSize';

  for (const r of data) {
    if (!r || r._salMeta) continue;
    // Drop other-cased variants so we don't leave empty duplicate columns.
    for (const k of Object.keys(r)) if (k !== key && rx.test(k)) delete r[k];
    // String, like every other ml.json field; buildSort parseFloat-sorts it.
    try { r[key] = window.taxonInfo.charsForRow(r); } catch (_) {}
  }
}

// Master save: localStorage + disk (non-blocking)
// (dev1461) A YouTube or Vimeo row with a blank ltype gets 'yt' / 'vimeo', so T's
// ltype chips find them all. Done here, at every save, so each way a row comes in
// is covered. An ltype that is set (j = single frame, v, ...) is never changed.
// (dev1478) Every other blank one is named from the row itself as well:
//   i  a picture (a picture file, or any Instagram address, as dev1375 has it)
//   v  a video file          a  a sound file
//   t  text with no link
// A link with no file ending is read from MPix (V = video, A = sound, a number =
// the megapixels of a picture) or from VidRange 'i'. A row that fits none of
// these stays blank, so the chip "none" means "not known". Rows without a UID
// (c.json's rows while the C screen is up) and the I screen's Instagram rows
// (_salIg) are left alone: they are not ml.json rows.
function ltypeForBlankRow(r) {
  const l = String(r.link || '').trim();
  if (!l) return String(r.ftext || '').trim() ? 't' : '';
  if (/^https?:\/\/([\w-]+\.)?(youtube(-nocookie)?\.com|youtu\.be)\//i.test(l)) return 'yt';
  if (/^https?:\/\/([\w-]+\.)?vimeo\.com\//i.test(l)) return 'vimeo';
  if (/^https?:\/\/([\w-]+\.)?instagram\.com\//i.test(l)) return 'i';
  if (/\.(mp3|m4a|opus|wav)(\?|#|$)/i.test(l)) return 'a';
  if (/\.(jpe?g|png|gif|webp|svg|bmp|tiff?|avif)(\?|#|$)/i.test(l)) return 'i';
  if (/\.(mp4|m4v|mov|webm|ogv|mkv|avi)(\?|#|$)/i.test(l)) return 'v';
  const mp = String(r.MPix == null ? '' : r.MPix).trim();
  if (mp === 'V') return 'v';
  if (mp === 'A') return 'a';
  if (String(r.VidRange == null ? '' : r.VidRange).trim() === 'i' || parseFloat(mp) > 0) return 'i';
  return '';
}
window.ltypeForBlankRow = ltypeForBlankRow;
function fillBlankLtypes(rows) {
  let n = 0;
  (rows || []).forEach(r => {
    if (!r || r._salMeta || r._salIg || r.UID == null) return;
    if (r.ltype != null && String(r.ltype).trim() !== '') return;
    const v = ltypeForBlankRow(r);
    if (v) { r.ltype = v; n++; }
  });
  return n;
}
function save() {
  updateFtextSizes();
  updateDictSizes();
  fillBlankLtypes(data);
  // _salIg rows live in instagram.json and are merged in at load(); strip
  // them out of every ml.json write path so the sandbox stays excisable.
  const mlRows = data.filter(r => !(r && r._salIg));
  // (dev0325) Build the meta row ONCE and write it to BOTH targets. The meta row
  // carries named Views (_salViews), the active view, sort, grid size and column
  // layout. Previously it went to disk ONLY, so any View created after the
  // File-System-Access permission lapsed lived solely in a failing disk write
  // and was lost on reload. Mirroring it into localStorage = "ml.json saved
  // everywhere": load() restores Views/layout from whichever copy is newer.
  const meta = buildMeta();
  // (dev0499) Stamp the meta row with the SAME save timestamp we store in the
  // localStorage `sal-edited` key (below). load() compares the two: a successful
  // disk write lands this stamp in ml.json, so disk == LS → "fresh". The old
  // check compared `sal-edited` against the newest row DateModified, but saves
  // that don't touch a row (config / grid / Views / IG ops) bumped sal-edited
  // without advancing any DateModified — so the gap grew unbounded and the
  // "disk was stale — re-pick folder" toast fired on nearly every load even
  // though the disk write was fine. This stamp makes the comparison exact.
  const savedAt = Date.now();
  meta._salSavedAt = savedAt;
  // 1. localStorage (instant) — LIGHT mirror: meta row + data rows, but ftext
  // (HTML, ~90% of the file) is dropped so this synchronous setItem stays small
  // and never trips the browser's ~5 MB quota (which was silently failing and
  // blocking the UI on every edit). ftext lives only on disk (ml.json);
  // load() rehydrates it by UID when it falls back to this LS copy. An empty
  // string is KEPT (distinguishes a user-cleared ftext from a stripped one).
  // The meta row has no ftext, so the stripper leaves it fully intact.
  const ftextStripper = (k, v) =>
    (k === 'ftext' && typeof v === 'string' && v.length > 0) ? undefined : v;
  // (dev1196) A STALE tab (another tab saved ml.json after this one loaded it,
  // dev1185) must not write the browser copy either. It used to: the disk write
  // was refused but this mirror landed with a newer sal-edited, so the next
  // Ctrl+R in ANY tab of this browser loaded that out-of-date copy ("Loaded from
  // localStorage (disk was stale)") — and its next save would have written the
  // old rows back over ml.json, undoing the other tab's work (2026-11-11, after
  // the chiton rows were removed on disk). `sal-base` records which disk save
  // this copy was built on; load() only takes a copy built on the CURRENT file.
  try {
    if (_mlStale) throw 0;
    localStorage.setItem('seeandlearn-links', JSON.stringify([meta].concat(mlRows), ftextStripper));
    localStorage.setItem('sal-base',          String(_mlDiskStamp || 0));
    localStorage.setItem('sal-edited',        savedAt.toString());
    localStorage.setItem('ml-col-widths',     JSON.stringify(colWidths));
    localStorage.setItem('ml-col-order',      JSON.stringify(cols));
    localStorage.setItem('ml-col-hidden',     JSON.stringify([...hidden]));
  } catch(e) {}
  // 2. Disk (async, fire-and-forget — updates m:\jj\ml.json on every change)
  // (dev0853) ...and the filtered copy the public site serves. Deliberately a
  // SEPARATE file: writeFileToDisk's ftext-loss guard only protects ml.json, so
  // a stripped row here can never be mistaken for a row that lost its ftext.
  // (dev1185) ml.public.json follows a SUCCESSFUL ml.json write, so a stale tab
  // (refused above) can't republish its old rows either.
  writeFileToDisk('ml.json', [meta].concat(mlRows)).then(ok => {
    if (ok) writePublicMl([meta].concat(mlRows));
    if (ok) setFsaStatus('📂 ' + (_fsaDir ? _fsaDir.name : '') + ' — saved ' + new Date().toTimeString().slice(0,8));
  });
}

// Load
async function load() {
  let raw = null;
  let rawSource = null; // 'fetch' or 'localStorage' — for diagnostic toast
  // Try ml.json from server first
  // (dev0853) ml.json first, then the published copy. No environment sniffing:
  // locally ml.json is on disk and served by localhost; on GitHub Pages it is
  // not committed, so the fetch 404s and ml.public.json answers instead.
  // (dev1076) index.html may have it on the way already (window._salMlEarly,
  // a bare slam.com — Welcome's first clip needs it before the scripts are
  // in). Taken once; any later load() fetches as before.
  const _early = window._salMlEarly;
  if (_early && !_early.usedByLoad) {
    _early.usedByLoad = true;
    try { const e = await _early; if (e) { raw = JSON.parse(e.text); rawSource = 'fetch'; _mlLoadedFile = e.file; } } catch(e) {}
  }
  if (!raw) for (const _mlF of ['ml.json', ML_PUBLIC]) {
    try {
      const r = await fetch(_mlF + '?t=' + Date.now());
      if (r.ok) { raw = await r.json(); rawSource = 'fetch'; _mlLoadedFile = _mlF; break; }
    } catch(e) {}
  }
  // (dev1185) The stamp of the ml.json this tab loaded (see _mlDiskStamp).
  if (_mlLoadedFile === 'ml.json') { _mlDiskStamp = Math.max(_mlDiskStamp, _mlStampOf(raw)); _mlStale = false; }

  // (zip0165) Prefer localStorage if it's NEWER than the fetched ml.json.
  // This rescues edits when the disk write silently failed (FSA permission
  // dropped, etc.). We compare localStorage's `sal-edited` timestamp
  // (Date.now() millis at last save) against the max DateModified across
  // the fetched data rows. If localStorage is newer by > 2 seconds, use it.
  // The 2s slop avoids ping-ponging when the two are nominally equal.
  try {
    const lsRaw = localStorage.getItem('seeandlearn-links');
    const lsEdited = parseInt(localStorage.getItem('sal-edited') || '0', 10);
    if (lsRaw && lsEdited) {
      // Find max DateModified in fetched data (skip the meta row)
      let diskMax = 0;
      if (Array.isArray(raw)) {
        for (let i = 0; i < raw.length; i++) {
          const r = raw[i];
          if (!r || r._salMeta) continue;
          const dm = r.DateModified;
          if (typeof dm === 'string' && dm) {
            // ISO format "YYYY-MM-DD HH:MM:SS" or full ISO — Date.parse handles both
            const t = Date.parse(dm.replace(' ', 'T'));
            if (!isNaN(t) && t > diskMax) diskMax = t;
          }
        }
      }
      // (dev0367) The LS-rescue is a DEV-only safety net for failed disk
      // writes. In user mode there's no FSA folder to rescue from, so a stale
      // `sal-edited` (left by a past /unlock edit on this domain) must NEVER
      // be allowed to discard the freshly-fetched ml.json — that's the "site
      // shows old data after I push" bug. Public viewers always trust the fetch.
      // (dev0499) Prefer the exact save-stamp written into the disk meta row over
      // the fragile "newest row DateModified" heuristic. When the last disk write
      // succeeded, raw[0]._salSavedAt equals the lsEdited we set in that same
      // save() → disk reads as fresh. diskMax is only a fallback for pre-dev0499
      // ml.json files that predate the stamp (first load after upgrade).
      let diskStamp = 0;
      if (Array.isArray(raw) && raw.length && raw[0] && raw[0]._salMeta
          && typeof raw[0]._salSavedAt === 'number') {
        diskStamp = raw[0]._salSavedAt;
      }
      const diskFreshness = diskStamp || diskMax;
      const _inUserEarly = (typeof _isUserMode === 'function') ? _isUserMode() : false;
      // (dev1196) The rescue is for a save that never reached disk (folder
      // permission lapsed), so the browser copy was built ON the file that is on
      // disk now: its sal-base equals that file's stamp. A copy built on an OLDER
      // file came from a tab another tab had overtaken — loading it would bring
      // back rows deleted since and drop rows added since. Ignore it, drop it.
      const lsBase = parseInt(localStorage.getItem('sal-base') || '0', 10);
      if (!_inUserEarly && lsEdited > diskFreshness + 2000 && diskStamp && lsBase < diskStamp) {
        console.warn('load(): ignoring an out-of-date browser copy (built on ml.json stamp ' + lsBase
          + ', disk is ' + diskStamp + ') - loaded ml.json from disk.');
        try { localStorage.removeItem('sal-edited'); } catch (_) {}
        try { setTimeout(() => toast('ℹ Ignored an out-of-date browser copy of ml.json (from a tab that was\n'
          + 'behind) — loaded ml.json from disk, which is the current one.', 6000), 1500); } catch (_) {}
      } else
      if (!_inUserEarly && lsEdited > diskFreshness + 2000) {
        try {
          const lsParsed = JSON.parse(lsRaw);
          if (Array.isArray(lsParsed) && lsParsed.length) {
            // The LS mirror is ftext-stripped (see save()). Rehydrate ftext
            // from the disk-fetched rows by UID so the recovery copy keeps its
            // HTML content. Only fill rows whose ftext is absent — a row with
            // ftext === '' was deliberately cleared and must stay cleared.
            const diskFtext = new Map();
            if (Array.isArray(raw)) {
              for (const r of raw) {
                if (r && !r._salMeta && r.UID != null && typeof r.ftext === 'string') {
                  diskFtext.set(String(r.UID), r.ftext);
                }
              }
            }
            const lsData = lsParsed.filter(r => !r._salMeta);
            for (const r of lsData) {
              if (r && r.ftext === undefined && r.UID != null && diskFtext.has(String(r.UID))) {
                r.ftext = diskFtext.get(String(r.UID));
              }
            }
            // (dev0325) The LS mirror now carries its OWN meta row (Views, layout,
            // sort, grid size). Since LS is the newer copy here, prefer ITS meta
            // so Views created after a lapsed disk permission survive. Fall back
            // to the disk meta (pre-dev0325 LS copies had none), then to no meta.
            const lsMeta = lsParsed.find(r => r && r._salMeta);
            if (lsMeta) {
              raw = [lsMeta].concat(lsData);
            } else if (Array.isArray(raw) && raw.length && raw[0]._salMeta) {
              raw = [raw[0]].concat(lsData);
            } else {
              raw = lsData;
            }
            rawSource = 'localStorage';
            console.warn('load(): localStorage is newer than ml.json — using localStorage. '
              + 'Disk write probably failed; check FSA folder permission.');
            // (zip0174) Toast only shown to devs; users have no folder to re-pick.
            const _inUser = (typeof _isUserMode === 'function') ? _isUserMode() : false;
            if (!_inUser) {
              try { toast('⚠ Loaded from localStorage (disk was stale) — re-pick project folder', 4000); } catch(e) {}
            }
          }
        } catch(e) { console.warn('localStorage parse failed:', e); }
      }
    }
  } catch(e) {}

  // Fallback to localStorage if fetch failed entirely
  if (!raw) { try { const ls = localStorage.getItem('seeandlearn-links'); if (ls) { raw = JSON.parse(ls); rawSource = 'localStorage'; } } catch(e) {} }

  raw = fixAll(raw);

  // Extract meta and data
  if (Array.isArray(raw) && raw.length && raw[0]._salMeta) {
    metaRow = raw[0];
    data    = raw.slice(1);
    // Restore layout from _salMeta
    if (metaRow._salColWidths && typeof metaRow._salColWidths === 'object') colWidths = Object.assign({}, metaRow._salColWidths);
    if (Array.isArray(metaRow._salColOrder) && metaRow._salColOrder.length)  cols    = metaRow._salColOrder.slice();
    if (Array.isArray(metaRow._salHidden))                                    hidden  = new Set(metaRow._salHidden);
    // (zip0153) Restore last-used grid size (2-5). Defaults to 5 on
    // missing/invalid value.
    if (typeof metaRow._salGsize === 'number'
        && metaRow._salGsize >= 2 && metaRow._salGsize <= 5) {
      _gridGsize = metaRow._salGsize;
    }
    // _salViews and _salActiveView are preserved in metaRow as-is; buildMeta() re-emits them
  } else if (Array.isArray(raw)) {
    data = raw;
  }

  // Instagram sandbox merge. instagram.json holds experimental rows (reels,
  // posts) that play via iframe embeds — see video.js mountInstagramEmbed.
  // Merged in with _salIg=true so save() filters them out of ml.json writes.
  // Missing file is fine; the experiment can be excised by deleting it.
  //
  // PAUSED: the IG experiment is on hold, and its sandbox UID (900001) sorts to
  // the top under UID-desc, cluttering the working table. Flip IG_SANDBOX back
  // to true to resume merging instagram.json. The file is left untouched.
  const IG_SANDBOX = false;
  if (IG_SANDBOX) try {
    const igR = await fetch('instagram.json?t=' + Date.now());
    if (igR.ok) {
      const igRaw = await igR.json();
      if (Array.isArray(igRaw)) {
        const igFixed = fixAll(igRaw);
        for (let i = 0; i < igFixed.length; i++) {
          const r = igFixed[i];
          if (r && !r._salMeta) { r._salIg = true; data.push(r); }
        }
      }
    }
  } catch (e) { /* file optional */ }

  // localStorage overrides meta (local edits win over what was on disk)
  try { const cw=localStorage.getItem('ml-col-widths'); if(cw) Object.assign(colWidths, JSON.parse(cw)); } catch(e) {}
  try { const co=localStorage.getItem('ml-col-order');  if(co) { const a=JSON.parse(co); if(Array.isArray(a)&&a.length) cols=a; } } catch(e) {}
  try { const ch=localStorage.getItem('ml-col-hidden'); if(ch) { const a=JSON.parse(ch); if(Array.isArray(a)) hidden=new Set(a); } } catch(e) {}

  updateFtextSizes();   // populate FtextSize before buildCols so the col shows
  buildCols();
  migrateDates(data);   // convert old yy.mm.dd format to ISO on every load
  // (dev0534) Always open the table UID-desc (highest first) so rows appended
  // while the app was running — e.g. by imagefinder3/videofinder3 — show up at
  // the TOP on a reload, instead of being buried under a restored column sort.
  // (_salSort is still saved on header-click for the live session; it's just no
  // longer restored across reloads.)
  sortCol = 'UID';
  sortDir = 'desc';
  // Load the tag dictionary (tags.json). Safe even if file doesn't exist —
  // tagsLib seeds a starter dictionary in that case.
  if (window.tagsLib) {
    try { await window.tagsLib.load(); } catch(e) { console.warn('tags load failed:', e); }
  }
  _migrateModeColumn();
  buildSort();
  _tEnsureOpenFocus();   // (dev0538) focus the first row on initial load (no _lastUID yet)
  render();
  window._mlLoadDone = true;   // (dev1052) d_yt.js waits on this before its FTLsaved backfill
  setTimeout(window._igFillModes, 1500);   // (dev1170) after video.js has loaded
}

// (dev0515) One-time in-memory migration of the orientation column to 'Mode' with
// LETTER values. CONVERTS the old numeric system outright: '0'→'L', '1'→'P' (existing
// L/P/S/X pass through). So YouTube rows already measured as 0/1 become L/P with no
// re-query, and no dual number/letter system lingers. Sources a value from an existing
// 'Mode', else legacy 'P/S', else older 'Portrait', then drops the old keys. Any other
// stray/obsolete numeric reads as '' (unknown) for Fill Mode to reclassify. Persists to
// disk on the next save(). Idempotent.
function _migrateModeColumn() {
  const toLetter = (v) => {
    v = String(v == null ? '' : v).trim();
    if (v === '0') return 'L';
    if (v === '1') return 'P';
    const u = v.toUpperCase();
    if (u === 'L' || u === 'P' || u === 'S' || u === 'X') return u;
    return '';
  };
  const legacy = cols.includes('P/S') ? 'P/S' : (cols.includes('Portrait') ? 'Portrait' : null);
  let touched = false;
  for (const r of data) {
    if (!r || r._salMeta) continue;
    const hadKey = ('Mode' in r) || ('P/S' in r) || ('Portrait' in r);
    const src = (r['Mode'] !== undefined && r['Mode'] !== '') ? r['Mode']
              : (r['P/S'] !== undefined && r['P/S'] !== '') ? r['P/S']
              : (r['Portrait'] !== undefined && r['Portrait'] !== '') ? r['Portrait']
              : '';
    const letter = toLetter(src);
    // Set the letter whenever the row participated in the orientation column at all
    // (so numeric Mode values written by the dev0514 pass also get converted).
    if (hadKey && r['Mode'] !== letter) { r['Mode'] = letter; touched = true; }
    if ('P/S' in r)      { delete r['P/S']; touched = true; }
    if ('Portrait' in r) { delete r['Portrait']; touched = true; }
  }
  // Swap the column-order entry so the header reads "Mode" in place.
  if (legacy) {
    const i = cols.indexOf(legacy);
    if (i >= 0) {
      if (cols.includes('Mode')) cols.splice(i, 1);   // 'Mode' already present elsewhere
      else cols[i] = 'Mode';
      touched = true;
    }
  }
  // Drop any stray duplicate legacy names left in the column list.
  cols = cols.filter((c, i) => !((c === 'P/S' || c === 'Portrait')) && cols.indexOf(c) === i);
  if (touched && !cols.includes('Mode')) cols.push('Mode');
}

function buildCols() {
  // Collect all keys that exist in the data
  const seen = new Set();
  data.forEach(r => Object.keys(r).forEach(k => seen.add(k)));
  // Keep existing order for known cols; append any new ones
  const kept  = cols.filter(c => seen.has(c));
  const fresh = [...seen].filter(c => !kept.includes(c));
  cols = kept.length ? [...kept, ...fresh] : [...seen];
}

// Sort
// (dev1292) A row just duplicated sits at the TOP of T, whatever the sort, until
// the filter changes (the same window _dupShown lets it past the filter). Not in C.
function buildSort() {
  _buildSortBase();
  try {
    if (_cMode || !_dupShown.size || rowFilter !== _dupShownFor) return;
    const pin = [];
    data.forEach((r, i) => { if (r && _dupShown.has(String(r.UID))) pin.push(i); });
    if (!pin.length) return;
    const pinSet = new Set(pin);
    const rest = (sortedIdx || data.map((_, i) => i)).filter(i => !pinSet.has(i));
    sortedIdx = pin.concat(rest);
  } catch (_) {}   // _dupShown not defined yet during the first load
}
function _buildSortBase() {
  const idxs = data.map((_,i) => i);
  // Apply gname substring filter when in C-mode
  // (dev0931) …and the ctype letter filter (g/f/q/t/o), which stacks with it.
  let filtered = (_cMode && _cGnameFilter)
    ? idxs.filter(i => String(data[i].gname||'').toLowerCase().includes(_cGnameFilter))
    : idxs;
  if (_cMode && typeof _cCtypeFilter !== 'undefined' && _cCtypeFilter) {
    filtered = filtered.filter(i => _cCtypeMatches(data[i]));
  }
  if (typeof _cPersistSort === 'function') _cPersistSort();   // (dev0966) sticky C sort
  if (!sortCol) { sortedIdx = filtered.length < data.length ? filtered : null; return; }
  const dir  = sortDir === 'desc' ? -1 : 1;
  const isDate = sortCol === 'DateAdded' || sortCol === 'DateModified';
  // (dev1052) `cell` sorts in grid reading order — 1a 1b … 1e 2a … 5e, 1L/1P in
  // with their row number — with BLANKS LAST in both directions, so the rows a grid
  // uses always sit together at the top. The generic compare below got both
  // wrong: parseFloat("1a") === parseFloat("1c"), so a grid row came out in any
  // order, and ascending put the thousands of blank rows first.
  if (sortCol === 'cell') {
    const key = v => {
      const s = (v === null || v === undefined) ? '' : String(v).trim();
      const m = /^(\d+)(.*)$/.exec(s);
      return m ? { n: parseInt(m[1], 10), t: m[2] } : { n: Infinity, t: s };
    };
    filtered.sort((a, b) => {
      const ka = key(data[a].cell), kb = key(data[b].cell);
      const ba = ka.t === '' && ka.n === Infinity, bb = kb.t === '' && kb.n === Infinity;
      if (ba !== bb) return ba ? 1 : -1;
      if (ba) return 0;
      if (ka.n !== kb.n) return (ka.n < kb.n ? -1 : 1) * dir;
      return (ka.t < kb.t ? -1 : ka.t > kb.t ? 1 : 0) * dir;
    });
    sortedIdx = filtered;
    return;
  }
  filtered.sort((a,b) => {
    // (dev0857) `||''` turned a numeric 0 into a blank, so `ltype: 0` rows sorted
    // in among the empty ones instead of grouping. Only null/undefined is blank.
    const sv = v => (v === null || v === undefined) ? '' : String(v);
    const va = sv(data[a][sortCol]), vb = sv(data[b][sortCol]);
    if (!isDate) {
      const na = parseFloat(va), nb = parseFloat(vb);
      if (!isNaN(na) && !isNaN(nb)) return (na-nb)*dir;
    }
    return va < vb ? -dir : va > vb ? dir : 0;
  });
  sortedIdx = filtered;
}
function vr(vi) { return sortedIdx ? sortedIdx[vi] : vi; }
function visCols() { return cols.filter(c => !hidden.has(c)); }

// (dev0462) Last-seen pointer position + "which T column is under the mouse".
// yt imports (`w`) now auto-fill ftext (caption), which used to force E into the
// ftext editor (Xe) for video rows. _colUnderMouse lets the E hotkey gate ftext
// editing on the pointer's COLUMN (x-span only — it need not be over a row, per
// the spec), so a video row only opens Xe when the mouse sits in the ftext
// column; anywhere else it opens the video editor. Reads the sticky <thead>
// header cells' x-spans against the last pointer x. Returns the column name
// (e.g. 'ftext') or null when the pointer is outside the table's columns.
let _lastPointerX = -1, _lastPointerY = -1;
document.addEventListener('mousemove', e => { _lastPointerX = e.clientX; _lastPointerY = e.clientY; }, { passive: true });
function _colUnderMouse(x) {
  // (dev0886) An explicit x when the caller has one — a contextmenu event
  // carries its own clientX, and resolving off the last mousemove instead is
  // one frame of drift away from naming the wrong column. Callers that pass
  // nothing keep the old behaviour exactly.
  const px = (typeof x === 'number') ? x : _lastPointerX;
  if (px < 0) return null;
  const ths = document.querySelectorAll('#thead th[data-col]');
  for (const th of ths) {
    const r = th.getBoundingClientRect();
    if (r.width > 0 && px >= r.left && px < r.right) return th.getAttribute('data-col');
  }
  return null;
}
window._colUnderMouse = _colUnderMouse;

// colW returns the width for a column — saved width OR auto-measured
function colW(col) {
  const saved = colWidths[col];
  return (saved !== undefined && saved !== null) ? saved : autoColW(col);
}

// Apply width to a single th+all its tds (without full render)
function applyColW(col, w) {
  colWidths[col] = w;
  const th = document.querySelector('#thead th[data-col="'+CSS.escape(col)+'"]');
  if (th) setThW(th, w);
  // (dev0322) Under table-layout:fixed the <colgroup> is authoritative — moving
  // the matching <col> resizes the entire column in O(1), with no per-row work
  // (the old per-<td> loop made every resize-drag frame O(rows)).
  const colEl = document.querySelector('#colgroup col[data-col="'+CSS.escape(col)+'"]');
  if (colEl) colEl.style.width = w + 'px';
  // (dev0325) Keep the explicit table width in sync — under fixed layout the
  // table width is authoritative, so without this a wider column would steal
  // space from the others instead of widening the table (and scrolling).
  setTableWidth();
}

function setThW(th, w) {
  th.style.width    = w + 'px';
  th.style.minWidth = w + 'px';
  th.style.maxWidth = w + 'px';
}
function setTdW(td, w) {
  td.style.width    = w + 'px';
  td.style.minWidth = w + 'px';
  td.style.maxWidth = w + 'px';
}

// (dev0325) table-layout:fixed only honours the per-column <colgroup> widths
// when the table itself has a DEFINITE width. With width:max-content (or auto)
// Chromium sizes the table to its unwrapped white-space:nowrap content, so a
// long ftext cell blows the column out to ~700k px and the colgroup cap is
// silently ignored — this was the "size30max / size60max not working" bug.
// Setting an explicit px width = sum of every <col> makes fixed layout clamp
// each column to its <col> width (content clipped by overflow:hidden/ellipsis).
// min-width:100% (CSS) still lets the table fill the viewport when columns are
// narrow. O(cols), never O(rows) — safe to call on every resize-drag frame.
function setTableWidth() {
  const cg  = document.getElementById('colgroup');
  const tbl = document.getElementById('tbl');
  if (!cg || !tbl) return;   // stale-HTML fallback path has no colgroup
  let sum = 0;
  for (const c of cg.children) sum += parseFloat(c.style.width) || 0;
  if (sum > 0) tbl.style.width = sum + 'px';
}

// Render
function render() {
  renderHead(); renderBody(); renderStatus(); updateShowAllBtn();
  // (zip0122) Update last-record memory from current T-view focus, so simply
  // navigating with arrows updates the UID badge and gives D something to
  // restore focus to on return.
  if (focus !== null && typeof vr === 'function') {
    try {
      const di = vr(focus.r);
      if (di >= 0 && di < data.length && data[di] && data[di].UID) {
        if (typeof window.setLastUID === 'function') window.setLastUID(data[di].UID);
      }
    } catch (_) {}
  }
  // (dev0332) If the focused-row preview is open, follow the new focus row;
  // if it's remembered-but-hidden and T is the visible screen again, re-show it.
  if (typeof rowPreviewSyncToFocus === 'function') rowPreviewSyncToFocus();
  if (typeof _rpvMaybeReshow === 'function') _rpvMaybeReshow();
}

// (dev0538) When the Table opens, land on a focused row. Keep the current focus
// if it's still valid and visible; otherwise restore the last-focused row (via
// _lastUID) if it survives the active filters; otherwise focus the first visible
// row. Returns true when focus was (re)assigned so the caller can scroll to it.
function _tEnsureOpenFocus() {
  // Keep a still-valid, still-visible focus untouched.
  if (focus !== null) {
    const di = vr(focus.r);
    if (di >= 0 && di < data.length && rowMatchesFilter(data[di])) return false;
  }
  // Prefer the last-focused row (by UID) when it's present and passes filters.
  if (window._lastUID) {
    const di = data.findIndex(r => String(r.UID) === String(window._lastUID));
    if (di >= 0 && rowMatchesFilter(data[di])) {
      const vi = sortedIdx ? sortedIdx.indexOf(di) : di;
      if (vi >= 0) { focus = { r: vi, c: (focus && focus.c) || 0 }; return true; }
    }
  }
  // Fallback: first row that survives the active filters.
  for (let vi = 0; vi < data.length; vi++) {
    if (rowMatchesFilter(data[vr(vi)])) { focus = { r: vi, c: (focus && focus.c) || 0 }; return true; }
  }
  return false;
}

function buildTable() {
  // Close annotate panel if it somehow persists when not in E mode
  if (!document.getElementById('video-editor-overlay')) {
    const br = document.getElementById('browseOverlay');
    if (br && br.style.display === 'flex') {
      br.style.display = 'none';
      const w = document.getElementById('wrap'); if (w) w.style.marginRight = '';
    }
  }
  const _focusMoved = _tEnsureOpenFocus();   // (dev0538) last-focused row, else first
  render();
  if (_focusMoved && focus !== null && typeof _tScrollRowIntoView === 'function') {
    _tScrollRowIntoView(focus.r);
  }
}

function renderHead() {
  const thead = document.getElementById('thead');
  thead.innerHTML = '';
  const vc = visCols();

  // (dev0322) Rebuild the <colgroup> so table-layout:fixed has authoritative
  // per-column widths. Order mirrors the cells below: 0=row-num, 1=checkbox,
  // then one <col> per visible column. data-col lets live resize (applyColW)
  // update the matching <col> without a full render. Because of the global
  // box-sizing:border-box, a <col width:N> equals the cell border-box width,
  // so columns render at the same size they did under auto layout.
  const cg = document.getElementById('colgroup');
  if (cg) {
    cg.innerHTML = '';
    const addCol = (w, col) => {
      const c = document.createElement('col');
      c.style.width = w + 'px';
      if (col) c.setAttribute('data-col', col);
      cg.appendChild(c);
    };
    addCol(34);   // row-number column (matches th0/td0)
    addCol(26);   // checkbox column   (matches thcb/tdcb)
    vc.forEach(col => addCol(colW(col), col));
  }

  const tr = document.createElement('tr');

  // Row-number th
  const th0 = document.createElement('th'); th0.className = 'rn'; th0.textContent = '#';
  setThW(th0, 34); addCtxT(th0, {type:'rownum'}); tr.appendChild(th0);

  // Checkbox th
  const thcb = document.createElement('th'); thcb.className = 'cbh';
  setThW(thcb, 26);
  const allCb = document.createElement('input'); allCb.type = 'checkbox';
  allCb.checked       = data.length > 0 && checkedRows.size === data.length;
  allCb.indeterminate = checkedRows.size > 0 && checkedRows.size < data.length;
  allCb.addEventListener('change', () => {
    if (allCb.checked) data.forEach((_,i) => checkedRows.add(i)); else checkedRows.clear();
    renderBody(); renderStatus();
  });
  thcb.appendChild(allCb); tr.appendChild(thcb);

  vc.forEach(col => {
    const w  = colW(col);
    const th = document.createElement('th');
    th.className = 'sortable';
    th.style.position = 'relative';   // needed for absolute .rh child
    setThW(th, w);
    th.setAttribute('data-col', col);
    const arrow = sortCol === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    th.textContent = col + arrow;
    th.title = col + ' — click:sort · drag:reorder · right-click:options';
    // (dev0353) Match the 'cell' column tint applied to body cells.
    if (col === 'cell') { th.style.background = 'rgba(95,250,170,0.16)'; th.style.color = '#8fe'; }

    // Resize handle
    const rh = document.createElement('div'); rh.className = 'rh';
    rh.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); startResize(col, th, e.clientX); });
    th.appendChild(rh);

    // Drag-to-reorder (hold and move)
    th.addEventListener('mousedown', e => { if (e.button !== 0 || e.target === rh) return; startColDrag(e, col, th); });
    // Sort on click (only if no drag or resize happened)
    th.addEventListener('click', e => {
      if (e.target === rh || _colDragHappened || _resizeHappened) return;
      if (sortCol === col) sortDir = sortDir === 'asc' ? 'desc' : 'asc'; else { sortCol = col; sortDir = 'asc'; }
      focus = null; pending = null; buildSort(); render();
    });

    addCtxT(th, {type:'col', col});
    tr.appendChild(th);
  });
  thead.appendChild(tr);
  setTableWidth();   // (dev0325) clamp table to sum of <col> widths — see helper
}

// Vimeo thumbnail cache — shared by the Annotate-panel preview (brBuildThumb).
const _vimeoThumbCache = {}; // url → {state:'pending'|'ok'|'fail', src?}

// Async: fetch Vimeo thumbnail via oEmbed, cache result, call onReady(src) when done
function fetchVimeoThumb(url, onReady) {
  if (!url || !/vimeo\.com/i.test(url)) return;
  if (_vimeoThumbCache[url]) {
    if (_vimeoThumbCache[url].state === 'ok') onReady(_vimeoThumbCache[url].src);
    return; // pending or failed — caller will retry on next render
  }
  _vimeoThumbCache[url] = { state: 'pending' };
  fetch('https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(url) + '&width=320')
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(j => {
      const src = j.thumbnail_url || '';
      _vimeoThumbCache[url] = { state: src ? 'ok' : 'fail', src };
      if (src) onReady(src);
    })
    .catch(() => { _vimeoThumbCache[url] = { state: 'fail' }; });
}

// (dev0330) Focused-row preview pane — Ctrl+I. A small floating ~450×300 (3:2)
// render of the focused T row's media (video / image / html-slide / quiz),
// reusing the SAME branch order + mount helpers as the grid cell renderer
// (grid.js): isVideoRow, renderFtext, _buildFtextImgCell, fitGridHtmlThumb,
// fitGridIgFrame, and window.mount{YouTube,Vimeo,DirectVideo,Instagram}…. It is a
// transient fixed overlay OUTSIDE the virtualized <tbody> so it never interferes
// with row recycling. Controls are deliberately minimal: Space = play/pause the
// video (the only control), Esc / Ctrl+I = close.
const RPV_HOST_ID = 'rpv-host';   // video mounts register under this id in seeLearnVideoPlayers
let _rpvOpen = false;
let _rpvDi   = -1;                // data-row index currently previewed (drives the toggle)
let _rpvLink = '';                // (dev1249) that row's link when the pane was drawn: a resolver that swaps it (Flickr page -> direct image) forces a redraw
let _rpvWantOpen = false;         // (dev0332) sticky intent: re-show on return to T until an explicit Ctrl+I/Esc close
let _rpvMuted = null;             // (dev0355) null = default (dev1052: muted); true/false = explicit override set by clicking the pane. Persists across row changes until the pane is dismissed.
let _rpvPos = null;               // (dev0538) {left,top} once the user drags the pane; re-applied on every re-mount (row change / screen return) so it stays put.

// Segment palette — MUST match video.js COLOURS / vp.js VP_COLOURS so a row's
// segment colors are consistent across the V timeline bands, this caption, and
// (planned) the G bottom bar.
const SEG_CAPTION_COLOURS = ['#2a6ef5','#e5732a','#2aa87a','#c03ec0','#c0c03e','#e53a3a'];

// (dev0331) Reusable multicolored segment caption line for a row that has
// VidRange segments + VidComment labels. Returns a single-line <div> with one
// colored span per segment (comment text, or "Seg N" when blank), or null when
// the row has no segments. Pass onSegClick(i, seg) to make each span clickable —
// reserved for the planned G single-segment play actions (see memory). KEEP this
// generic: it is the shared "segments line" the T preview and G both render.
function buildSegmentCaptionLine(row, onSegClick) {
  const segs = (window.parseVideoAsset ? window.parseVideoAsset(row.VidRange) : null) || [];
  if (!segs.length) return null;
  const comments = (row.VidComment || '').split(',').map(s => s.trim());
  const line = document.createElement('div');
  line.className = 'segcap-line';
  line.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  segs.forEach((s, i) => {
    const sp = document.createElement('span');
    sp.style.cssText = 'color:' + SEG_CAPTION_COLOURS[i % SEG_CAPTION_COLOURS.length] + ';'
      + 'font-weight:bold;margin-right:8px;' + (onSegClick ? 'cursor:pointer;' : '');
    sp.textContent = comments[i] || ('Seg ' + (i + 1));
    if (onSegClick) sp.addEventListener('click', e => { e.stopPropagation(); onSegClick(i, s); });
    line.appendChild(sp);
  });
  return line;
}
window.buildSegmentCaptionLine = buildSegmentCaptionLine;

// (dev0331) Full preview-pane caption: up to 4 stacked lines, highest precedence
// first so CSS overflow trims the LOWEST-priority line (title) when space runs
// out. Precedence: 1) segments/VidComment (multicolored, only if vidcomments
// exist) · 2) tags (may wrap to a 2nd line) · 3) VidAuthor + count of rows by
// that author · 4) UID + title.
function buildRowPreviewCaption(row) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:1px;font:11px/1.35 monospace;overflow:hidden;';

  // 1. Segments — only when the row actually has VidComment text.
  if ((row.VidComment || '').trim()) {
    const seg = buildSegmentCaptionLine(row);
    if (seg) wrap.appendChild(seg);
  }
  // 2. Tags (allowed to wrap to a row below).
  const tagIds = Array.isArray(row.tags) ? row.tags : [];
  if (tagIds.length) {
    const t = document.createElement('div');
    t.style.cssText = 'color:#8fe0c0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;';
    t.textContent = '🏷 ' + tagIds.map(id => (window.tagsLib ? (window.tagsLib.labelFor(id) || id) : id)).join(' · ');
    wrap.appendChild(t);
  }
  // 3. VidAuthor + how many rows share that author.
  const author = (row.VidAuthor || '').trim();
  if (author) {
    let n = 0; for (let i = 0; i < data.length; i++) if ((data[i].VidAuthor || '').trim() === author) n++;
    const a = document.createElement('div');
    a.style.cssText = 'color:#d8c69a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    a.textContent = '👤 ' + author + '  (' + n + ')';
    wrap.appendChild(a);
  }
  // 4. UID + title (lowest precedence — trimmed first if the caption overflows).
  const title = (row.VidTitle || row.t1 || row.n1 || '').trim();
  const idLine = document.createElement('div');
  idLine.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  const uidSpan = document.createElement('span');
  uidSpan.style.cssText = 'color:#6aa6e0;font-weight:bold;';
  uidSpan.textContent = '#' + (row.UID != null && row.UID !== '' ? row.UID : '?');
  idLine.appendChild(uidSpan);
  if (title) {
    const ts = document.createElement('span');
    ts.style.cssText = 'color:#bcd;margin-left:6px;';
    ts.textContent = title;
    idLine.appendChild(ts);
  }
  wrap.appendChild(idLine);
  return wrap;
}

// Internal teardown (idempotent): destroy the mounted video + remove the
// overlay. Leaves the sticky _rpvWantOpen intent untouched — callers decide.
function _rpvTeardown() {
  if (window.stopCellVideoLoop) { try { window.stopCellVideoLoop(RPV_HOST_ID); } catch (_) {} }
  const ov = document.getElementById('rowPreview');
  if (ov) ov.remove();
  _rpvOpen = false;
  _rpvDi = -1;
  _rpvLink = '';
}

// (dev0538) Drag the preview pane by its header. Records the final position in
// _rpvPos (persists across re-mounts) and clamps to the viewport while moving.
function _rpvBeginDrag(e) {
  if (e.button !== 0) return;
  const ov = document.getElementById('rowPreview');
  if (!ov) return;
  e.preventDefault();
  const rect = ov.getBoundingClientRect();
  const w = rect.width, h = rect.height;
  const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
  // Switch to absolute top/left positioning for the drag (drop the bottom anchor).
  ov.style.bottom = 'auto';
  ov.style.left = rect.left + 'px';
  ov.style.top  = rect.top  + 'px';
  const move = ev => {
    const nl = Math.max(0, Math.min(ev.clientX - offX, window.innerWidth  - w));
    const nt = Math.max(0, Math.min(ev.clientY - offY, window.innerHeight - h));
    ov.style.left = nl + 'px';
    ov.style.top  = nt + 'px';
    _rpvPos = { left: nl, top: nt };
  };
  const up = () => {
    document.removeEventListener('mousemove', move, true);
    document.removeEventListener('mouseup', up, true);
  };
  document.addEventListener('mousemove', move, true);
  document.addEventListener('mouseup', up, true);
}

// (dev0332) Hide the pane but REMEMBER it was open, so returning to T re-shows
// it (video restarts from the beginning). Used when leaving T for another
// screen — tears down the video so a backgrounded pane never burns
// YouTube/Vimeo bandwidth.
function rowPreviewHide() { _rpvTeardown(); }
window.rowPreviewHide = rowPreviewHide;

// Explicit close (Ctrl+I toggle / Esc): tear down AND forget the intent, so the
// pane does NOT auto-reappear when you next land on T.
function rowPreviewClose() { _rpvTeardown(); _rpvWantOpen = false; _rpvMuted = null; /* (dev0355) forget mute override on dismiss */ }
window.rowPreviewClose = rowPreviewClose;

// Open (or refresh) the preview for the currently focused row.
function rowPreviewOpen() {
  if (focus === null) { toast('👁 Click a row to focus it, then Ctrl+I', 1600); return; }
  const di = vr(focus.r);
  const row = (di >= 0 && di < data.length) ? data[di] : null;
  if (!row) { toast('👁 No row to preview', 1400); return; }
  _rpvTeardown();   // start clean (tears down any prior video)

  const ov = document.createElement('div');
  ov.id = 'rowPreview';
  ov.style.cssText = 'position:fixed;left:14px;bottom:46px;width:450px;height:300px;'
    + 'z-index:4000;background:#000;border:1px solid #4df;border-radius:6px;'
    + 'box-shadow:0 8px 30px rgba(0,0,0,0.75);overflow:hidden;display:flex;flex-direction:column;';
  // (dev0538) Re-apply a dragged position (clamped to the viewport) so the pane
  // stays where the user put it across row changes and screen returns.
  if (_rpvPos) {
    const L = Math.max(0, Math.min(_rpvPos.left, window.innerWidth  - 460));
    const T = Math.max(0, Math.min(_rpvPos.top,  window.innerHeight - 40));
    ov.style.left = L + 'px'; ov.style.top = T + 'px'; ov.style.bottom = 'auto';
  }

  // (dev0538) Drag header — the pane is movable by this strip (the media area
  // keeps its click-to-mute / Space behaviour). Grip label + a ✕ close button.
  const hdr = document.createElement('div');
  hdr.id = 'rpvHeader';
  hdr.style.cssText = 'flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;'
    + 'height:16px;padding:0 6px;background:#0a1426;border-bottom:1px solid #1a2a4a;'
    + 'cursor:move;user-select:none;font:10px/16px monospace;color:#6aa6e0;';
  const grip = document.createElement('span');
  grip.textContent = '⠿ preview — drag to move';
  grip.style.cssText = 'pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  const xBtn = document.createElement('span');
  xBtn.textContent = '✕';
  xBtn.title = 'Close (a / Ctrl+I / Esc)';
  xBtn.style.cssText = 'cursor:pointer;color:#9ab;padding:0 2px;font-size:12px;';
  xBtn.addEventListener('click', e => { e.stopPropagation(); rowPreviewClose(); });
  hdr.appendChild(grip); hdr.appendChild(xBtn);
  hdr.addEventListener('mousedown', _rpvBeginDrag);
  ov.appendChild(hdr);

  // Media host: a fixed-size, position:relative box the grid helpers fill via inset:0.
  // Its id === RPV_HOST_ID so a mounted video registers under that key.
  const host = document.createElement('div');
  host.id = RPV_HOST_ID;
  host.style.cssText = 'position:relative;flex:1 1 auto;background:#000;overflow:hidden;';
  ov.appendChild(host);

  // (dev0355) Video rows get a click-to-mute shield + state badge over the media.
  // The transparent shield sits above the (cross-origin) iframe/video so the
  // click always lands. State lives in _rpvMuted, persisting until dismissed.
  if (window.isVideoRow && window.isVideoRow(row)) {
    const muteShield = document.createElement('div');
    muteShield.id = 'rpvMuteShield';
    muteShield.title = 'Click: toggle audio mute';
    muteShield.style.cssText = 'position:absolute;inset:0;z-index:6;cursor:pointer;background:transparent;';
    muteShield.addEventListener('click', e => { e.stopPropagation(); _rpvToggleMute(); });
    host.appendChild(muteShield);
    const muteBadge = document.createElement('div');
    muteBadge.id = 'rpvMuteBadge';
    muteBadge.style.cssText = 'position:absolute;top:4px;right:6px;z-index:7;font-size:15px;'
      + 'background:rgba(0,0,0,0.55);border-radius:4px;padding:1px 5px;pointer-events:none;user-select:none;';
    muteBadge.textContent = _rpvCurrentMuted() ? '🔇' : '🔊';
    host.appendChild(muteBadge);
  }

  // Caption: up to 4 multicolored precedence lines (segments · tags · author+count · UID/title).
  const cap = document.createElement('div');
  cap.style.cssText = 'flex:0 0 auto;max-height:68px;overflow:hidden;padding:4px 8px;'
    + 'background:#0a1426;border-top:1px solid #1a2a4a;';
  cap.appendChild(buildRowPreviewCaption(row));
  ov.appendChild(cap);

  document.body.appendChild(ov);
  _rpvOpen = true;
  _rpvWantOpen = true;   // (dev0332) remember it across screen switches until an explicit close
  _rpvDi = di;
  _rpvLink = String(row.link || '');
  _rpvFillHost(host, row);
}

// (dev0332) Keep an OPEN preview pinned to the currently focused row. Any focus
// change (arrow nav, click, edit-move, dev scrolling, sort) calls this; it
// rebuilds the pane for the new row only when focus actually moved to a
// DIFFERENT data row, so it's a cheap no-op otherwise. Closed pane → no-op.
function rowPreviewSyncToFocus() {
  if (!_rpvOpen || focus === null) return;
  const di = vr(focus.r);
  if (di < 0 || di >= data.length) return;
  // (dev1249) same row: redraw only if its link changed under the pane (an import
  // draws the pasted page link, then the resolver swaps in the direct image)
  if (di === _rpvDi && String((data[di] && data[di].link) || '') === _rpvLink) return;
  rowPreviewOpen();   // tears down the old row's video + rebuilds for the new one
}
window.rowPreviewSyncToFocus = rowPreviewSyncToFocus;

// (dev0332) Re-show a remembered-but-hidden pane once its home screen (T) is
// visible again — the video restarts from the beginning (a fresh mount). Called
// from render(), which is the common landing point for every return-to-T path
// (buildTable, closeCScreen). Deferred to a macrotask so a path that renders the
// table then covers it (Grid does buildTable() then gridShow()) settles first;
// if anything is covering T by then, we stay hidden. No-op unless we're in the
// want-but-hidden state, so the normal render path costs nothing.
function _rpvMaybeReshow() {
  if (!_rpvWantOpen || _rpvOpen) return;
  setTimeout(() => {
    if (!_rpvWantOpen || _rpvOpen || focus === null) return;
    const covered = document.getElementById('gridOverlay')?.style.display === 'flex'
      || document.getElementById('gridFullscreen')?.style.display === 'flex'
      || !!document.getElementById('video-editor-overlay')
      || !!document.getElementById('textEditorOverlay')
      || document.getElementById('browseOverlay')?.style.display === 'flex';
    if (covered) return;   // T isn't the visible (uncovered) screen — stay hidden
    rowPreviewOpen();
  }, 0);
}

// Fill the media host from a row — branch order mirrors grid.js (IG / quiz /
// html-slide / video / ftext-image / plain image / empty).
function _rpvFillHost(host, row) {
  const isVid     = window.isVideoRow ? window.isVideoRow(row) : false;
  const isText    = row.VidRange === 'text' || (row.ftext && !row.link);
  const isQuiz    = !!(row.qfile || String(row.ltype || '').trim().toLowerCase() === 'q');   // (dev1462) a question row
  const isImgLink = /\.(jpe?g|png|gif|webp|svg|bmp|tiff?)(\?.*)?$/i.test(row.link || '');
  const hasFtextImgs = !!(row.ftext && row.ftext.includes('<img'));   // (dev0540) gate the ftext-montage branch (mirrors grid.js)
  const isIG      = !!(row.link && window.isInstagramLink && window.isInstagramLink(row.link));

  if (isIG) {
    const igWrap = document.createElement('div');
    igWrap.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#000;z-index:1;';
    const igFrame = document.createElement('iframe');
    igFrame.src = window.instagramEmbedUrl(row.link);
    igFrame.setAttribute('frameborder', '0');
    igFrame.setAttribute('scrolling', 'no');
    igFrame.setAttribute('allowtransparency', 'true');
    igFrame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; web-share');
    igFrame.style.cssText = 'position:absolute;left:0;top:0;width:326px;height:620px;border:0;background:#000;transform-origin:top left;';
    igWrap.appendChild(igFrame);
    host.appendChild(igWrap);
    if (typeof fitGridIgFrame === 'function') fitGridIgFrame(host, igFrame);
  } else if (isQuiz) {
    host.style.background = '#0a1a0a';
    const badge = document.createElement('div');
    badge.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:1;';
    const ic = document.createElement('div'); ic.style.cssText = 'font-size:40px;margin-bottom:6px;'; ic.textContent = '📋';
    const lb = document.createElement('div');
    lb.style.cssText = 'font-size:12px;color:#8f8;font-family:monospace;text-align:center;padding:0 10px;';
    lb.textContent = row.qfile || row.n1 || 'Quiz';
    badge.appendChild(ic); badge.appendChild(lb); host.appendChild(badge);
  } else if (isText && row.ftext) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#fff;z-index:1;';
    const inner = document.createElement('div');
    inner.className = 'grid-html-thumb';
    inner.style.cssText = 'position:absolute;top:0;left:0;width:600px;transform-origin:top left;'
      + 'font-family:Arial,sans-serif;color:#222;padding:16px;box-sizing:border-box;';
    inner.innerHTML = (typeof renderFtext === 'function' ? renderFtext(row.ftext) : row.ftext);
    if (typeof _ensureGridThumbTableCss === 'function') _ensureGridThumbTableCss();
    if (typeof _gridThumbApplySlideColors === 'function') _gridThumbApplySlideColors(wrap, inner);
    wrap.appendChild(inner); host.appendChild(wrap);
    host.style.background = '#fff';
    if (typeof fitGridHtmlThumb === 'function') fitGridHtmlThumb(host, wrap, inner);
  } else if (isVid && row.link) {
    const segs  = (window.parseVideoAsset ? window.parseVideoAsset(row.VidRange) : null) || [{ start: 0, dur: 99999 }];
    // (dev0355) Honor a click-set mute override (_rpvMuted) for the life of the
    // pane. (dev1052) Otherwise MUTED, whatever the row's Mute column says: the
    // pane follows focus, so an audio default sounded off on every arrow key.
    const muted = _rpvMuted !== null ? _rpvMuted : true;
    // Mount after a paint so the host has real dimensions (matches grid timing).
    setTimeout(() => {
      if (!_rpvOpen || !document.getElementById('rowPreview')) return;  // closed before mount
      if (window.isYouTubeLink && window.isYouTubeLink(row.link) && window.mountYouTubeClip) {
        window.mountYouTubeClip(host, row.link, segs[0].start, segs[0].dur, muted, undefined, segs);
      } else if (window.isVimeoLink && window.isVimeoLink(row.link) && window.mountVimeoClip) {
        window.mountVimeoClip(host, row.link, segs[0].start, segs[0].dur, muted, undefined, segs);
      } else if (window.isDirectVideoLink && window.isDirectVideoLink(row.link) && window.mountDirectVideoClip) {
        window.mountDirectVideoClip(host, row.link, segs[0].start, segs[0].dur, muted, undefined, segs);
      } else if (window.isInstagramLink && window.isInstagramLink(row.link) && window.mountInstagramEmbed) {
        window.mountInstagramEmbed(host, row.link);
      } else if (window.isTikTokLink && window.isTikTokLink(row.link) && window.mountTikTokEmbed) {
        window.mountTikTokEmbed(host, row.link);
      } else if (window.isPinterestLink && window.isPinterestLink(row.link) && window.mountPinterestEmbed) {
        window.mountPinterestEmbed(host, row.link);   // (dev0693) HLS-only / unresolved pin
      } else if (window.isTibLink && window.isTibLink(row.link) && window.mountTibEmbed) {
        window.mountTibEmbed(host, row.link);         // (dev1192) TIB AV-Portal player
      } else if (window.is3dLink && window.is3dLink(row.link) && window.mount3dEmbed) {
        window.mount3dEmbed(host, row.link);          // (dev1504) 3D model
      }
    }, 60);
  } else if (row.link && !isImgLink && hasFtextImgs) {
    if (typeof _buildFtextImgCell === 'function') _buildFtextImgCell(host, row);
  } else if (row.link) {
    // (dev0540) Direct image — including EXTENSIONLESS links (e.g. i.insider.com
    // /<id>, squarespace-cdn …) that isImgLink can't detect. Load as an <img> and
    // only fall back to the ftext montage if it genuinely fails. Mirrors grid.js
    // — the preview previously routed these straight to _buildFtextImgCell (empty
    // for rows with no ftext), so UIDs like 1425/1485 showed blank in the pane.
    const img = document.createElement('img');
    img.src = row.link;
    img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:1;';
    img.onerror = () => { img.remove(); if (!isImgLink && typeof _buildFtextImgCell === 'function') _buildFtextImgCell(host, row); };
    host.appendChild(img);
  } else {
    const e0 = document.createElement('div');
    e0.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#456;font:12px monospace;';
    e0.textContent = '(no media)';
    host.appendChild(e0);
  }
}

// Space toggles play/pause of the preview's video (no-op for image/html/quiz).
// Mirrors gridTogglePauseCell, keyed on RPV_HOST_ID.
function _rpvTogglePlay() {
  const player = window.seeLearnVideoPlayers && window.seeLearnVideoPlayers[RPV_HOST_ID];
  if (!player) return;
  let isPaused = false;
  if (player._gridPaused !== undefined)                 isPaused = player._gridPaused;
  else if (typeof player.getPlayerState === 'function') { try { isPaused = player.getPlayerState() !== 1; } catch (_) {} }
  else if (player._salPaused !== undefined)             isPaused = player._salPaused;
  if (isPaused) {
    player._gridPaused = false;
    try { if (typeof player.playVideo === 'function') player.playVideo(); else if (typeof player.play === 'function') player.play(); } catch (_) {}
  } else {
    player._gridPaused = true;
    if (window.seeLearnVideoTimers && window.seeLearnVideoTimers[RPV_HOST_ID]) {
      clearInterval(window.seeLearnVideoTimers[RPV_HOST_ID]);
      delete window.seeLearnVideoTimers[RPV_HOST_ID];
    }
    try { if (typeof player.pauseVideo === 'function') player.pauseVideo(); else if (typeof player.pause === 'function') player.pause(); } catch (_) {}
  }
}

// (dev0355) Mute control for the preview pane. Clicking the media toggles audio;
// the choice lives in _rpvMuted and persists across row changes (rowPreviewOpen
// reads it on every mount) until the pane is dismissed (rowPreviewClose clears
// it). Player API mirrors video.js applyMuteToLivePlayer.
function _rpvApplyMuteToPlayer(muted) {
  const p = window.seeLearnVideoPlayers && window.seeLearnVideoPlayers[RPV_HOST_ID];
  if (!p) return;
  try {
    if (muted) {
      if (typeof p.mute === 'function') p.mute();
      else if (typeof p.setMuted === 'function') p.setMuted(true);
      else if (typeof p.setVolume === 'function') p.setVolume(0);
    } else {
      if (typeof p.unMute === 'function') p.unMute();
      else if (typeof p.setMuted === 'function') p.setMuted(false);
      else if (typeof p.setVolume === 'function') p.setVolume(1);
    }
  } catch (_) {}
}
function _rpvCurrentMuted() {
  if (_rpvMuted !== null) return _rpvMuted;
  return true;   // (dev1052) the pane's default — see _rpvFillHost
}
function _rpvUpdateMuteBadge() {
  const b = document.getElementById('rpvMuteBadge');
  if (b) b.textContent = _rpvCurrentMuted() ? '🔇' : '🔊';
}
function _rpvToggleMute() {
  _rpvMuted = !_rpvCurrentMuted();
  _rpvApplyMuteToPlayer(_rpvMuted);
  _rpvUpdateMuteBadge();
}

// Ctrl+I toggles the preview for the focused row (re-pressing on the SAME row
// closes it; on a newly-focused row it refreshes to that row). While open:
// Space = play/pause, Esc = close — both handled here (capture phase +
// stopImmediatePropagation) so Esc doesn't also deselect the row and Space
// doesn't scroll the page.
document.addEventListener('keydown', e => {
  const ae = document.activeElement;
  const inEditable = !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);

  if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'i') {
    if (inEditable) return;   // allow Ctrl+I (italic) inside text editors
    e.preventDefault();
    const di = focus !== null ? vr(focus.r) : -1;
    if (_rpvOpen && di === _rpvDi) rowPreviewClose();
    else rowPreviewOpen();
    return;
  }

  if (!_rpvOpen || inEditable) return;
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault(); e.stopImmediatePropagation();
    _rpvTogglePlay();
  } else if (e.key === 'Escape') {
    e.preventDefault(); e.stopImmediatePropagation();
    rowPreviewClose();
  }
}, true);

// ── T-table virtualization / windowing (dev0327) ─────────────────────────
// renderBody renders ONLY the rows visible in #wrap (+ overscan), with top and
// bottom spacer <tr>s holding the scrollbar at full height. Row height is
// roughly uniform (CSS td height:24px; tag-chip rows a few px taller) and column
// widths come from the <colgroup> under table-layout:fixed, so a windowed subset
// never shifts layout and no per-row measuring is needed. The expensive
// colW()/measureText work runs ONCE per full render (renderBody) and is cached in
// _tCtx; the scroll path (_tRenderWindow) reuses it so scrolling never re-measures
// (that would resurrect the old O(rows²) lag).
let _tVisList = [];                   // [{vi,di}] rows passing the filter, in display order
let _tCtx = null;                     // cached cols/widths/thumb flags for the current full render
let _tRowH = 25;                      // measured AVG row height (px), LOCKED once (see _tMeasureRowH)
let _tRowHLocked = false;             // (dev0332) once true, _tRowH never changes — kills per-keystroke remap jump
let _tWinFirst = -1, _tWinLast = -1;  // last-rendered window range (skip rebuild if unchanged)
let _tScrollWired = false;
const T_OVERSCAN = 8;                 // extra rows rendered above/below the viewport
// (dev0532) Permanent scrollable gap kept BELOW the last row so it can lift clear
// of the fixed lower-right badges (#ver-badge / #uid-badge ≈ 28px) and a bottom
// horizontal scrollbar (≈ 17px). Without it the final row jams against the wrap's
// bottom edge — half-hidden and mis-clicking to the row above (the C-screen's last
// collection). Wide enough to clear both overlays with a little breathing room.
const _T_BOTTOM_CLEARANCE = 48;

function _tRowHeight() {
  return _tRowH;
}

function _tWireScroll() {
  if (_tScrollWired) return;
  const wrap = document.getElementById('wrap');
  if (!wrap) return;
  let raf = 0;
  const schedule = (force) => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; _tRenderWindow(force === true); });
  };
  wrap.addEventListener('scroll', () => schedule(false), { passive: true });
  wrap.addEventListener('wheel', _tRowWheel, { passive: false });   // (dev1331) the wheel = the arrows
  window.addEventListener('resize', () => schedule(true));
  _tScrollWired = true;
}

function _tSpacerRow(h) {
  const tr = document.createElement('tr');
  tr.className = 'vspacer';
  const td = document.createElement('td');
  td.setAttribute('colspan', '999');
  td.style.cssText = 'padding:0;border:0;height:' + h + 'px;';
  tr.appendChild(td);
  return tr;
}

// Render the slice of _tVisList in (or near) the #wrap viewport. force=true
// rebuilds even when the range is unchanged (after renderBody/filter/sort/mode);
// on plain scroll force=false skips the rebuild when the same rows are mounted.
function _tRenderWindow(force) {
  const tbody = document.getElementById('tbody');
  if (!tbody || !_tCtx) return;
  const wrap = document.getElementById('wrap');
  const total = _tVisList.length;
  const rowH = _tRowHeight();
  const clientH = (wrap && wrap.clientHeight) ? wrap.clientHeight : (window.innerHeight || 800);
  let scrollTop = wrap ? wrap.scrollTop : 0;
  // Clamp if the list shrank (filter/sort) below the current scroll offset.
  // (dev0532) Include the permanent bottom clearance in the max so scrolling INTO
  // that gap (to reveal the last row) isn't yanked back.
  const maxScroll = Math.max(0, total * rowH + _T_BOTTOM_CLEARANCE - clientH);
  if (wrap && scrollTop > maxScroll) { scrollTop = maxScroll; wrap.scrollTop = scrollTop; }

  let first = Math.max(0, Math.floor(scrollTop / rowH) - T_OVERSCAN);
  let last  = Math.min(total, Math.ceil((scrollTop + clientH) / rowH) + T_OVERSCAN);
  if (!force && first === _tWinFirst && last === _tWinLast) return;
  _tWinFirst = first; _tWinLast = last;

  tbody.innerHTML = '';
  if (first > 0) tbody.appendChild(_tSpacerRow(first * rowH));
  for (let i = first; i < last; i++) {
    const ent = _tVisList[i];
    tbody.appendChild(_tBuildRow(ent.vi, ent.di));
  }
  // (dev0532) Always leave _T_BOTTOM_CLEARANCE below the last row (plus the height
  // of any not-yet-mounted rows) so the final row can scroll clear of the bottom
  // overlays; _tScrollRowIntoView's margin then lifts it into the comfortable band.
  tbody.appendChild(_tSpacerRow((last < total ? (total - last) * rowH : 0) + _T_BOTTOM_CLEARANCE));
}

// Scroll #wrap so display row vi sits in the viewport (below the sticky thead),
// re-render the window to include it, and return its <tr>.
function _tScrollRowIntoView(vi) {
  const wrap = document.getElementById('wrap');
  if (!wrap) return null;
  const rowH = _tRowHeight();
  const clientH = wrap.clientHeight || (window.innerHeight || 800);
  const headH = (document.getElementById('thead') || {}).offsetHeight || 0;
  // ~2 rows of context above/below before we scroll, so the window FOLLOWS focus
  // toward the edges without pinning the row flush against the header/footer.
  const margin = rowH * 2;

  // (dev0332) FAST/COMMON path — the row is already mounted (true for one-step
  // arrow nav and most clicks). Decide purely from REAL DOM geometry, immune to
  // the avg-row-height drift that previously made every keystroke scroll. Scroll
  // only the minimal delta needed to pull it back inside the comfortable band;
  // if it's already comfortably visible, do nothing (no scroll, no rebuild).
  const tr = document.querySelector('#tbody tr[data-vrow="'+vi+'"]');
  if (tr) {
    const wrapRect = wrap.getBoundingClientRect();
    const top = tr.getBoundingClientRect().top - wrapRect.top;   // px below wrap's top edge
    const bot = top + tr.offsetHeight;
    let delta = 0;
    if (top < headH + margin)          delta = top - (headH + margin);     // too high → scroll up
    else if (bot > clientH - margin)   delta = bot - (clientH - margin);   // too low → scroll down
    if (delta !== 0) {
      wrap.scrollTop = Math.max(0, wrap.scrollTop + delta);
      _tRenderWindow(false);   // pull in any rows the scroll newly exposed
    }
    return tr;
  }

  // FALLBACK — row not mounted (a far jump: programmatic focus, click far away).
  // Estimate its position from the virtual list and land it with the same margin.
  const idx = _tVisList.findIndex(o => o.vi === vi);
  if (idx < 0) { _tRenderWindow(true); return document.querySelector('#tbody tr[data-vrow="'+vi+'"]'); }
  const rowTop = idx * rowH, rowBot = rowTop + rowH;
  const before = wrap.scrollTop;
  let st = before;
  if (rowTop - margin < st + headH)        st = rowTop - margin - headH;
  else if (rowBot + margin > st + clientH) st = rowBot + margin - clientH;
  st = Math.max(0, st);
  if (st !== before) wrap.scrollTop = st;
  _tRenderWindow(st !== before);
  return document.querySelector('#tbody tr[data-vrow="'+vi+'"]');
}

// (dev1312) After a filter is cleared, put the focused row in the MIDDLE of
// the T window instead of leaving the view at the top UID. Runs a frame later
// so render() has rebuilt the virtual row list first.
function _tCenterFocusedRow() {
  if (!focus || focus.r == null) return;
  const vi = focus.r;
  const go = () => {
    const wrap = document.getElementById('wrap');
    if (!wrap || typeof _tVisList === 'undefined') return;
    const idx = _tVisList.findIndex(o => o.vi === vi);
    if (idx < 0) return;
    const rowH = _tRowHeight();
    const clientH = wrap.clientHeight || (window.innerHeight || 800);
    const headH = (document.getElementById('thead') || {}).offsetHeight || 0;
    wrap.scrollTop = Math.max(0, idx * rowH - (clientH - headH) / 2 + rowH / 2);
    _tRenderWindow(true);
    // Rows differ in height: correct from the real position once mounted.
    const tr = document.querySelector('#tbody tr[data-vrow="' + vi + '"]');
    if (tr) {
      const wr = wrap.getBoundingClientRect(), r = tr.getBoundingClientRect();
      const want = wr.top + headH + (clientH - headH) / 2 - r.height / 2;
      const d = r.top - want;
      if (Math.abs(d) > 2) { wrap.scrollTop = Math.max(0, wrap.scrollTop + d); _tRenderWindow(false); }
    }
  };
  requestAnimationFrame(go);
}

function renderBody() {
  const vc = visCols();
  // (dev0324) Per-column widths computed ONCE (not per cell): colW() runs
  // autoColW(), which measureText()s every row, so per-cell calls were O(rows²)
  // — the real cause of the old multi-hundred-ms render() lag.
  const cw = {}; vc.forEach(c => { cw[c] = colW(c); });
  // Widths normally come from the <colgroup> under table-layout:fixed (built in
  // renderHead). If a stale/cached index.html lacks the colgroup or fixed-layout
  // CSS, auto layout would size columns to content and a long ftext cell would
  // blow the table out — so detect that and fall back to per-cell widths (using
  // the hoisted map, so still O(cells), never O(rows²)).
  const _tbl = document.getElementById('tbl');
  const needCellW = !document.getElementById('colgroup')
    || !(_tbl && getComputedStyle(_tbl).tableLayout === 'fixed');
  _tCtx = { vc, cw, needCellW };

  // Build the filtered, ordered row list (no DOM — cheap O(rows)).
  _tVisList = [];
  for (let vi = 0; vi < data.length; vi++) {
    const di = vr(vi);
    if (!rowMatchesFilter(data[di])) continue;
    _tVisList.push({ vi, di });
  }
  _tWireScroll();
  _tRenderWindow(true);
  _tMeasureRowH();   // (dev0328) lock an accurate avg row height; corrects once if off
}

// Measure the mounted rows' avg real height ONCE, then LOCK it for the session.
// (dev0332) Row heights vary (tag-chip rows ~29px vs plain ~25px), so averaging
// only the *currently mounted* subset gave a DIFFERENT _tRowH at different scroll
// positions. Because the spacer heights and the window math both derive from
// _tRowH, re-measuring on every full render (and every arrow key does a full
// render) remapped the whole window and made the focused row jump on each
// keystroke. Locking after the first representative sample keeps the
// scrollTop↔row mapping stable; _tScrollRowIntoView then uses REAL DOM geometry
// (not idx*_tRowH) to decide scrolling, so a slightly-approximate avg is fine.
function _tMeasureRowH() {
  if (_tRowHLocked) return;
  const tbody = document.getElementById('tbody');
  if (!tbody) return;
  const rows = tbody.querySelectorAll('tr[data-vrow]');
  if (rows.length < 4) return;   // wait for a representative sample before locking
  let sum = 0, n = 0;
  rows.forEach(tr => { const h = tr.offsetHeight; if (h > 0) { sum += h; n++; } });
  if (!n) return;
  const avg = sum / n;
  _tRowHLocked = true;
  if (Math.abs(avg - _tRowH) >= 0.5) {
    _tRowH = avg;
    _tWinFirst = _tWinLast = -1;   // invalidate so the corrective render rebuilds
    _tRenderWindow(true);
  }
}

// (dev0381) Rich-HTML columns shown in the table. Their stored value is markup;
// in the cell we render the first meaningful line of text instead of the raw
// tags (the full markup stays in the tooltip, and inline/Xe editing still reads
// the raw row value — see startEdit). This is a per-visible-cell string op on a
// windowed table (~a screenful of rows), so it adds no measurable render cost.
const _RICH_PREVIEW_COLS = new Set(['ftext', 'ttxt', 'ctxt', 'ss', 'pres']);
function _richCellPreview(html) {
  let s = String(html || '');
  if (!s) return '';
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  // Block boundaries → newlines so "first line" means the first block of text.
  s = s.replace(/<\s*(?:\/p|\/div|\/h[1-6]|\/li|\/tr|\/summary|br|hr)\b[^>]*>/gi, '\n');
  // (dev1182) Numbered citation marks are not prose - drop them from the preview.
  s = s.replace(/<a\b[^>]*class="te-cite"[^>]*>[\s\S]*?<\/a>/gi, '');
  // (dev1182) INLINE tags join their text with no gap: <strong>He</strong>rmit was
  // shown as "He rmit" (UID 2742). Every other tag still separates words.
  s = s.replace(/<\/?(?:a|b|strong|em|i|u|s|span|small|sub|sup|code|mark|font)\b[^>]*>/gi, '');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
       .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const line = s.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).find(Boolean);
  return line || '';
}

// (dev0540) Inline tag editor — a small floating popup anchored to the T tags
// cell, replacing the old "double-click tags → open the A/annotate window". It
// reuses the SAME tag chip-input component the A panel uses (window.mountTagChipInput),
// so add/remove/create + autocomplete behave identically. Edits persist straight to
// the row (save + render) and an "↑ implies" ancestor hint updates live.
let _tTagEditorEl = null;
function _tCloseTagEditor() {
  if (_tTagEditorEl) { _tTagEditorEl.remove(); _tTagEditorEl = null; }
  document.removeEventListener('mousedown', _tTagEditorOutside, true);
  document.removeEventListener('keydown', _tTagEditorEsc, true);
}
function _tTagEditorOutside(e) {
  if (!_tTagEditorEl) return;
  if (_tTagEditorEl.contains(e.target)) return;
  // The autocomplete dropdown + chip context menu live OUTSIDE the popup (on body)
  // and fire on mousedown — don't treat a click on them as "outside".
  if (e.target.closest && e.target.closest('.tag-dd, #chipCtxMenu, #treeCtxMenu, #dictOverlay')) return;
  _tCloseTagEditor();
}
function _tTagEditorEsc(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); _tCloseTagEditor(); }
}
function _tOpenTagEditor(row, anchorEl) {
  if (!window.mountTagChipInput || !window.tagsLib) {
    // tagsLib not ready yet — fall back to the old behaviour so tags stay editable.
    if (window.openBrowseForRow) window.openBrowseForRow(row);
    return;
  }
  _tCloseTagEditor();
  if (!Array.isArray(row.tags)) row.tags = [];

  const box = document.createElement('div');
  box.id = 'tTagEditor';
  box.style.cssText = 'position:fixed;z-index:5000;width:380px;max-width:92vw;'
    + 'background:#0d1424;border:1px solid #6af;border-radius:7px;'
    + 'box-shadow:0 8px 30px rgba(0,0,0,0.78);padding:8px 10px;font-family:monospace;';

  const hd = document.createElement('div');
  hd.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;color:#8cf;font-size:11px;';
  const ttl = document.createElement('span');
  ttl.textContent = '🏷 Tags — #' + (row.UID != null && row.UID !== '' ? row.UID : '?');
  const cx = document.createElement('span');
  cx.textContent = '✕'; cx.title = 'Close (Esc)';
  cx.style.cssText = 'cursor:pointer;color:#9ab;padding:0 3px;font-size:13px;';
  cx.addEventListener('click', _tCloseTagEditor);
  hd.appendChild(ttl); hd.appendChild(cx);
  box.appendChild(hd);

  const host = document.createElement('div');
  box.appendChild(host);

  const anc = document.createElement('div');
  anc.style.cssText = 'margin-top:5px;font-size:10px;line-height:1.4;min-height:12px;color:#7a8;';
  box.appendChild(anc);

  document.body.appendChild(box);
  _tTagEditorEl = box;

  // Anchor below the cell, clamped to the viewport (flip above if no room).
  const r = anchorEl.getBoundingClientRect();
  const bw = box.offsetWidth || 380, bh = box.offsetHeight || 120;
  let left = Math.min(r.left, window.innerWidth - bw - 6);
  left = Math.max(6, left);
  let top = r.bottom + 4;
  if (top + bh > window.innerHeight - 6) top = Math.max(6, r.top - bh - 4);
  box.style.left = left + 'px';
  box.style.top  = top + 'px';

  const updateAncestors = () => {
    const ids = Array.isArray(row.tags) ? row.tags : [];
    if (!ids.length) { anc.innerHTML = ''; return; }
    const eff = window.tagsLib.expand(ids);
    ids.forEach(id => eff.delete(id));
    const labels = [...eff].map(id => window.tagsLib.labelFor(id)).filter(Boolean);
    anc.innerHTML = labels.length ? '↑ implies: ' + labels.join(' · ') : '';
  };

  window.mountTagChipInput({
    container: host,
    getIds: () => row.tags,
    setIds: (next) => {
      row.tags = next;
      row.DateModified = isoNow();
      save();
      render();
      updateAncestors();
    },
    placeholder: 'add tag… (species, common name, topic, technique)',
    autoCheckTaxonomy: true   // (dev1115) new two-word tag → D + 🔎 Check taxonomy
  });
  updateAncestors();

  setTimeout(() => { const i = host.querySelector('input'); if (i) i.focus(); }, 0);
  document.addEventListener('mousedown', _tTagEditorOutside, true);
  document.addEventListener('keydown', _tTagEditorEsc, true);
}
window._tOpenTagEditor  = _tOpenTagEditor;
window._tCloseTagEditor = _tCloseTagEditor;

// (dev0327) Build one <tr> for display row vi / data row di. Reads the cached
// _tCtx so the scroll path never recomputes colW. Returns the tr (caller appends).
function _tBuildRow(vi, di) {
  const row = data[di];
  const { vc, cw, needCellW } = _tCtx;

  const tr = document.createElement('tr');
  tr.setAttribute('data-vrow', vi);
  if (checkedRows.has(di)) tr.classList.add('row-sel');
  if (focus && focus.r === vi) tr.classList.add('row-focus');   // (dev0330) slight focused-row wash

    const td0 = document.createElement('td'); td0.className = 'rn'; td0.textContent = di+1; setTdW(td0,34); addCtxT(td0,{type:'row',di}); tr.appendChild(td0);

    const tdcb = document.createElement('td'); tdcb.className = 'cbc'; setTdW(tdcb,26);
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = checkedRows.has(di);
    // (dev0582/0584) shift-click a checkbox = check every row VISUALLY between the
    // last plain click and this one (like the T cell-range popup, but for
    // delete-via-checkbox). The range must walk POSITIONS in _tVisList — the
    // filtered, display-ordered row list — NOT raw vi/di: the filter is applied at
    // render time (renderBody skips non-matching rows), so vi keeps its gaps and
    // walking vi→vr(vi) (dev0583) or di (dev0582) swept up every filtered-out row
    // in between (the "392 selected for a 15-row span" bug).
    cb.addEventListener('click', e => {
      e.stopPropagation();
      if (e.shiftKey && _tCheckboxAnchor !== null) {
        e.preventDefault();  // skip the native toggle — we set checked state ourselves below
        const a = _tVisList.findIndex(o => o.vi === _tCheckboxAnchor);
        const b = _tVisList.findIndex(o => o.vi === vi);
        if (a !== -1 && b !== -1) {
          const lo = Math.min(a, b), hi = Math.max(a, b);
          for (let i = lo; i <= hi; i++) checkedRows.add(_tVisList[i].di);
          renderBody(); renderStatus();
        } else {
          _tCheckboxAnchor = vi;  // stale anchor (filter/sort changed) — restart from here
        }
      } else {
        _tCheckboxAnchor = vi;
      }
    });
    cb.addEventListener('change', e => { e.stopPropagation(); if (cb.checked) checkedRows.add(di); else checkedRows.delete(di); renderBody(); renderStatus(); });
    tdcb.appendChild(cb); tr.appendChild(tdcb);

    vc.forEach((col, ci) => {
      // (dev0323/0324) Width normally comes from the <colgroup> under
      // table-layout:fixed, so we don't touch width per cell — colW() runs
      // autoColW() (measureText over every row) and calling it per cell was
      // O(rows²) (the old ~1.6s render() lag: slow Escape-from-A, tag-paste,
      // sort, filter…). needCellW is the stale-HTML fallback; cw is precomputed.
      const td = document.createElement('td');
      if (needCellW) setTdW(td, cw[col]);
      td.setAttribute('data-vi', vi);
      td.setAttribute('data-ci', ci);
      const val = row[col] !== undefined ? String(row[col]) : '';

      // tags column — render chips (or raw comma list if lib not loaded yet)
      if (col === 'tags') {
        td.style.cssText += 'padding:2px 4px;vertical-align:middle;line-height:1.6;';
        const ids = Array.isArray(row.tags) ? row.tags : [];
        if (!window.tagsLib) {
          td.textContent = ids.join(', ');
        } else if (ids.length) {
          td.innerHTML = window.tagsLib.renderChipsForRecord(row);
          // Click a chip → filter the table to that tag (hierarchical).
          // (dev0575) Right-click a chip → COPY that tag (for R-click paste onto
          // another row's tags cell). (dev0578) Ctrl+right-click → DELETE that tag
          // from this row. No menu — those were the only two actions worth keeping.
          [...td.querySelectorAll('.tag-chip')].forEach(chip => {
            // (dev0847) LONG-PRESS THE LEFT BUTTON ON A CHIP -> make it the row's
            // PRIMARY tag, i.e. move that id to row.tags[0]. Chips are rendered
            // straight from the array (tagsLib.renderChipsForRecord just maps it),
            // so one promote here also reorders the Turn/Fold card backs in G and
            // the A screen -- same array, one source of truth, nothing to sync.
            //
            // The hold only ARMS the promote; the commit happens ON RELEASE, which
            // is what was asked for ("after press ends"). Arming lights the chip, so
            // a press that has gone long enough is visible before you let go, and
            // dragging off the chip cancels it without writing anything.
            //
            // A fired long-press must swallow the click that follows, or the row
            // would ALSO get filtered to that tag on the way out -- the promote
            // would vanish behind a filtered table.
            let lpTimer = null, lpArmed = false;
            const lpCancel = () => {
              if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
              chip.classList.remove('tag-chip-armed');
              lpArmed = false;
            };
            chip.addEventListener('pointerdown', e => {
              if (e.button !== 0) return;
              lpCancel();
              lpTimer = setTimeout(() => {
                lpTimer = null; lpArmed = true;
                chip.classList.add('tag-chip-armed');
              }, 400);
            });
            chip.addEventListener('pointerleave',  lpCancel);
            chip.addEventListener('pointercancel', lpCancel);
            chip.addEventListener('pointerup', e => {
              if (e.button !== 0) return;
              if (!lpArmed) { lpCancel(); return; }
              lpCancel();
              chip._lpFired = true;                 // swallow the click that follows
              const tid = chip.getAttribute('data-tag-id');
              if (!tid || !Array.isArray(row.tags)) return;
              const i = row.tags.indexOf(tid);
              if (i < 0) return;
              const lbl = (window.tagsLib && window.tagsLib.labelFor) ? window.tagsLib.labelFor(tid) : tid;
              if (i === 0) { toast('"' + lbl + '" is already primary', 1200); return; }
              const ids = row.tags.slice();
              ids.splice(i, 1); ids.unshift(tid);
              row.tags = ids;
              row.DateModified = isoNow();
              save();
              toast('"' + lbl + '" is now the primary tag', 1400);
              setTimeout(() => render(), 0);
            });
            chip.addEventListener('click', e => {
              e.stopPropagation();
              if (chip._lpFired) { chip._lpFired = false; return; }   // long-press already acted
              const tid = chip.getAttribute('data-tag-id');
              if (!tid) return;
              window.setRowFilter({ col: 'tags', val: tid, hierarchical: true });
            });
            // (dev0576) Do the right-click work on mousedown, where the modifier
            // is reliably reported. Several browsers drop the modifier flag (or
            // suppress the contextmenu event entirely) when a modifier is held
            // during a right-click, so keying off contextmenu made the delete a
            // silent no-op (it fell through to the copy branch instead).
            // (dev0577) Briefly moved the delete modifier to Shift because Ctrl
            // wasn't arriving — root cause turned out to be the user's AHK script
            // (*RButton::return swallowed ALL modified right-clicks system-wide,
            // fixed 2026-07-10 to Send {Blind}{RButton}). (dev0578) Ctrl restored
            // now that it reaches the browser intact; Shift is free again.
            chip.addEventListener('mousedown', e => {
              if (e.button !== 2) return;            // right button only
              e.preventDefault();
              e.stopPropagation();
              const tid = chip.getAttribute('data-tag-id');
              if (!tid) return;
              if (e.ctrlKey) {
                // Ctrl+R-click → remove this tag from this row. Defer render() so
                // the follow-up contextmenu still lands on this (now-stale) chip —
                // which just swallows it — rather than on the tags cell, where it
                // could trigger a stray paste of the copied tag.
                if (!Array.isArray(row.tags) || !row.tags.includes(tid)) return;
                const lbl = (window.tagsLib && window.tagsLib.labelFor) ? window.tagsLib.labelFor(tid) : tid;
                row.tags = row.tags.filter(x => x !== tid);
                row.DateModified = isoNow();
                save();
                toast('Removed "' + lbl + '" from row', 1400);
                setTimeout(() => render(), 0);
              } else {
                // R-click → copy this tag for a subsequent R-click paste.
                window._copiedTagId = tid;
                chip.classList.add('tag-chip-copied');
                setTimeout(() => chip.classList.remove('tag-chip-copied'), 260);
              }
            });
            // Swallow the follow-up contextmenu so no native menu appears and it
            // doesn't bubble to the row/column context-menu handlers.
            chip.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); });
            chip.style.cursor = 'pointer';
          });
        } else {
          td.textContent = '';
        }
        td.title = window.tagsLib ? ids.map(id => window.tagsLib.labelFor(id)).join(', ') : ids.join(', ');
        // Don't attach the standard dblclick→inline-edit for this column
        // (it's a structured field — edit via Annotate A hotkey)
        // (zip0186) R-click on the td (not a chip) pastes clipboard tag if one
        // is copied; otherwise shows no menu (chips handle their own menus).
        td.addEventListener('contextmenu', e => {
          if (!e.target.classList.contains('tag-chip') && window._copiedTagId) {
            e.preventDefault(); e.stopPropagation();
            // Close any chip context menu before pasting
            if (window.tagsLib && window.tagsLib.closeMenu) window.tagsLib.closeMenu();
            const m0 = document.getElementById('chipCtxMenu'); if (m0) m0.remove();
            const cid = window._copiedTagId;
            if (!Array.isArray(row.tags)) row.tags = [];
            if (!row.tags.includes(cid)) {
              row.tags = [...row.tags, cid];
              row.DateModified = isoNow();
              save(); render();
              // Defensive: ensure no menu remains after re-render
              setTimeout(() => {
                if (window.tagsLib && window.tagsLib.closeMenu) window.tagsLib.closeMenu();
                const m1 = document.getElementById('chipCtxMenu'); if (m1) m1.remove();
              }, 0);
              // (dev0330) Success toast removed per user — pasting a tag is silent now.
            } else {
              toast('Tag already on this row', 1200);
            }
          }
        });
        td.addEventListener('click',   e => onCell(e, vi, ci));
        td.addEventListener('dblclick', e => {
          e.stopPropagation();
          // (dev0540) Double-click tags → inline tag options popup (no longer opens A).
          _tOpenTagEditor(row, td);
        });
        if (focus && focus.r === vi && focus.c === ci) td.className = 'focus';
        else if (pending && pending.c === ci && vi >= pending.r1 && vi <= pending.r2) td.className = 'sel';
        tr.appendChild(td);
        return; // skip default rendering below
      }

      // (dev1245) Ig holds a photographer's Instagram name: a local-only column,
      // left out of the published copy (_mlPublicRows). A local helper, when one
      // is loaded, draws the cell and owns its click; otherwise the plain value.
      let _igDrawn = false;
      if (col === 'Ig' && val && typeof window._salIgCell === 'function') {
        try { _igDrawn = window._salIgCell(td, row, val) === true; } catch (_) { _igDrawn = false; }
      }
      if (_igDrawn) {
        // drawn by the helper: text, tooltip and click
      // (dev0381) Rich-HTML columns show a readable first-line preview; the raw
      // markup stays in the tooltip (and is what editing operates on).
      } else if (_RICH_PREVIEW_COLS.has(col) && val) {
        td.textContent = _richCellPreview(val) || val;
        if (col !== 'ftext') td.title = val;   // (dev1439) nothing pops up over ftext
      } else {
        td.textContent = val; td.title = val;
      }

      if (focus   && focus.r   === vi && focus.c   === ci) td.className = 'focus';
      else if (pending && pending.c === ci && vi >= pending.r1 && vi <= pending.r2) td.className = 'sel';
      // (dev0353) Tint the 'cell' column so its grid-slot values stand out.
      // Only when not focused/selected so those highlights stay visible.
      else if (col === 'cell') td.style.background = 'rgba(95,250,170,0.10)';
      // (dev1250) linkpage: a single click (no modifier) opens the page in a new tab,
      // 300 ms later so a double-click still edits - the same timing as the Ig column.
      if (col === 'linkpage' && /^https?:\/\//i.test(String(val || '').trim())) {
        const lpUrl = String(val).trim();
        let lpTimer = null;
        td.style.cursor = 'pointer';
        td.title = lpUrl + '\nClick: open this page (in Firefox on this PC)\nDouble-click: edit';
        td.addEventListener('click', ev => {
          if (ev.ctrlKey || ev.shiftKey || ev.altKey || ev.metaKey) return;
          if (_editing) return;               // this click only ends another cell's edit
          clearTimeout(lpTimer);
          if (ev.detail > 1) return;          // the 2nd click of a double-click: editing
          lpTimer = setTimeout(() => _tOpenLinkpage(lpUrl), 300);   // (dev1251) Firefox on this PC
        });
        td.addEventListener('dblclick', () => clearTimeout(lpTimer));
      }
      td.addEventListener('click',   e => onCell(e, vi, ci));
      td.addEventListener('dblclick', e => { e.stopPropagation(); startEdit(vi, ci, undefined, true); });
      tr.appendChild(td);
    });
  return tr;
}

function renderStatus() {
  const el = document.getElementById('status'), ck = checkedRows.size, vc = visCols();
  // (dev0538) _kindFilter is an independent gate — count/report it alongside rowFilter.
  const visCount = (rowFilter === null && !_kindFilter) ? data.length
    : data.filter(r => rowMatchesFilter(r)).length;
  let filterNote = '';
  if (_kindFilter) filterNote += ' ▾ '+visCount+'/'+data.length+' rows ('+_kindFilter+')';
  if (rowFilter) {
    if (rowFilter.composite) {
      const parts = [];
      const tags = rowFilter.tags || [];
      if (tags.length && window.tagsLib) {
        parts.push('tags: ' + tags.map(id => window.tagsLib.labelFor(id) || id).join(' ∧ '));
      }
      const text = rowFilter.text || {};
      for (const k in text) {
        const q = (text[k] || '').trim();
        if (q) parts.push(k + '~"' + q + '"');
      }
      filterNote = ' 🔍 '+visCount+'/'+data.length+' rows ('+(parts.join(' · ') || 'empty')+')';
    } else if (rowFilter.col === 'tags' && rowFilter.hierarchical) {
      filterNote = ' 🔍 '+visCount+'/'+data.length+' rows (tag ↧ '+(window.tagsLib?window.tagsLib.labelFor(rowFilter.val):rowFilter.val)+')';
    } else {
      filterNote = ' 🔍 '+visCount+'/'+data.length+' rows ('+rowFilter.col+'="'+rowFilter.val+'" )';
    }
  }
  if (pending) {
    const n = pending.r2-pending.r1+1;
    el.textContent = data.length+' rows · '+n+' selected in "'+vc[pending.c]+'"'+(ck?' · '+ck+' ✓':'')+filterNote;
  } else if (focus) {
    // (dev1196) The total leads every form of the line, not only the unfocused one.
    el.textContent = data.length+' rows · focus row '+(focus.r+1)+', col "'+vc[focus.c]+'" — shift-click same col to bulk set'+(ck?' · '+ck+' ✓':'')+filterNote;
  } else {
    el.textContent = data.length+' rows · '+vc.length+' cols'+(hidden.size?' ('+hidden.size+' hidden)':'')+(ck?' · '+ck+' ✓':'')+filterNote;
  }
}

function updateShowAllBtn() {
  const n = hidden.size, btn = document.getElementById('showAllBtn');
  btn.textContent       = n > 0 ? 'Show All Cols ('+n+')' : 'Show All Cols';
  btn.style.borderColor = n > 0 ? '#ff8' : '';
  btn.style.color       = n > 0 ? '#ff8' : '';
  // Clear-filter button visibility (filterBtn was removed; F hotkey opens modal)
  const cb2 = document.getElementById('clearFilterBtn');
  if (!cb2) return;
  cb2.style.display = rowFilter ? 'inline-block' : 'none';
}

// Cell click
// (dev1251) Open a T linkpage. On this PC the proxy hands it to Firefox (the default
// browser) and brings Firefox to the front; anywhere else, or with the proxy down or
// not restarted, it opens in a new tab here.
function _tOpenLinkpage(url) {
  const here = () => window.open(url, '_blank', 'noopener');
  if (!(window._salIsLocalHost && window._salIsLocalHost())) { here(); return; }
  fetch(_YTDLP_PROXY + '/open/url', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }) })
    .then(r => r.json().catch(() => ({})).then(j => { if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status)); }))
    .catch(() => { here(); toast('Firefox not reachable (restart the proxy?) - opened here', 2200); });
}

// (dev1505) Alt+G on T: the source page of the focused row's picture or video
// (collection.js _salSourceOf). None known: a small box says so and offers Google Lens
// for a picture, and the pages linked in the row's text. The box holds nothing up: Esc,
// a click elsewhere or any other key closes it, and that key still does its own work.
let _srcBox = null;   // { el, acts: [{ key, url }] }
function _srcBoxClose() {
  if (!_srcBox) return;
  _srcBox.el.remove();
  _srcBox = null;
  document.removeEventListener('pointerdown', _srcBoxAway, true);
}
function _srcBoxAway(e) { if (_srcBox && !_srcBox.el.contains(e.target)) _srcBoxClose(); }
function _srcBoxGo(url) { _srcBoxClose(); _tOpenSource(url); }
function _srcBoxKey(e) {
  if (!_srcBox) return false;
  if (['Alt', 'Shift', 'Control', 'Meta', 'AltGraph'].includes(e.key)) return false;
  const plain = !e.ctrlKey && !e.metaKey && !e.shiftKey;
  if (e.key === 'Escape') { _srcBoxClose(); return true; }
  if (plain && e.repeat && e.code === 'KeyG') return true;   // Alt+G still held down
  const first = _srcBox.acts[0];
  if (plain && first && ((e.key === 'Enter' && !e.altKey) || (e.altKey && e.code === 'KeyG'))) { _srcBoxGo(first.url); return true; }
  const hit = plain && !e.altKey && _srcBox.acts.find(a => a.key === e.key.toUpperCase());
  if (hit) { _srcBoxGo(hit.url); return true; }
  _srcBoxClose();
  return false;
}
function _tOpenSource(url) {
  let u = url;
  try { u = new URL(url).href; } catch (_) {}
  _tOpenLinkpage(u);
}
function _tGoSource() {
  const di = (typeof focus !== 'undefined' && focus !== null) ? vr(focus.r) : -1;
  const row = (di >= 0 && di < data.length) ? data[di] : null;
  if (!row) { toast('Select a row first', 1500); return; }
  const s = window._salSourceOf(row);
  if (s.url) { _tOpenSource(s.url); return; }

  _srcBoxClose();
  const mk = (tag, css, text) => { const n = document.createElement(tag); n.style.cssText = css; if (text) n.textContent = text; return n; };
  const el = mk('div', 'position:fixed;left:50%;top:32%;transform:translateX(-50%);z-index:999999;box-sizing:border-box;'
    + 'width:min(520px,92vw);padding:16px 18px;background:#14142a;border:1px solid #4af;border-radius:8px;'
    + 'box-shadow:0 8px 30px rgba(0,0,0,.6);color:#eee;font:15px/1.45 system-ui,sans-serif;');
  el.id = 'srcBox';
  el.setAttribute('role', 'dialog');
  el.appendChild(mk('div', 'font-size:17px;font-weight:600;color:#ffd37a;',
    s.media ? 'No source page for this ' + s.media : 'No source page: this row has no picture or video'));
  let host = '';
  try { host = new URL(row.link).hostname; } catch (_) {}
  const about = ['UID ' + row.UID, row.VidTitle, host ? 'file on ' + host : '', s.said ? 'the row only says: ' + s.said : ''];
  el.appendChild(mk('div', 'margin:4px 0 12px;color:#aab;font-size:13px;overflow-wrap:anywhere;', about.filter(Boolean).join(' \u00b7 ')));

  const acts = [];
  const button = (key, label, url, strong) => {
    acts.push({ key, url });
    const b = mk('button', 'display:block;width:100%;margin:6px 0 0;padding:8px 10px;text-align:left;cursor:pointer;border-radius:6px;'
      + 'font:inherit;overflow-wrap:anywhere;border:1px solid ' + (strong ? '#4af' : '#445') + ';background:' + (strong ? '#1d3a5f' : '#1d1d36') + ';color:#eee;');
    b.appendChild(mk('b', 'color:#8cf;margin-right:8px;', key));
    b.appendChild(document.createTextNode(label));
    b.title = url;
    b.onclick = () => _srcBoxGo(url);
    el.appendChild(b);
  };
  if (s.lens) button('L', '\ud83d\udd0d Look for this picture with Google Lens', s.lens, true);
  if (s.media === 'video') el.appendChild(mk('div', 'color:#aab;font-size:13px;', 'Google Lens reads pictures only, so it cannot look for this video.'));
  if (s.links.length) {
    el.appendChild(mk('div', 'margin-top:12px;color:#aab;font-size:13px;', 'Links on this row. They may be the source, or only about the animal:'));
    s.links.forEach((u, i) => {
      const short = u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
      button(String(i + 1), short.length > 90 ? short.slice(0, 88) + '\u2026' : short, u, false);
    });
  }
  el.appendChild(mk('div', 'margin-top:12px;color:#889;font-size:12px;',
    (acts.length ? 'Enter or Alt+G again = the first one. ' : '') + 'Esc = close.'));
  document.body.appendChild(el);
  _srcBox = { el, acts };
  document.addEventListener('pointerdown', _srcBoxAway, true);
}

function onCell(e, vi, ci) {
  if (_editing) { commitEdit(); return; }
  if (e.shiftKey && focus !== null && focus.c === ci && focus.r !== vi) {
    pending = {c:ci, r1:Math.min(focus.r,vi), r2:Math.max(focus.r,vi)};
    render(); openPopup();
  } else {
    // Fast path: focus change only — just retag classes instead of rebuilding tbody.
    const prev = focus;
    focus = {r:vi, c:ci};
    const hadPending = pending !== null;
    pending = null;
    document.querySelectorAll('#tbody td.focus, #tbody td.sel').forEach(td => {
      td.classList.remove('focus', 'sel');
    });
    document.querySelectorAll('#tbody tr.row-focus').forEach(tr => tr.classList.remove('row-focus'));
    const td = document.querySelector('#tbody td[data-vi="'+vi+'"][data-ci="'+ci+'"]');
    if (td) { td.classList.add('focus'); const ptr = td.closest('tr'); if (ptr) ptr.classList.add('row-focus'); }
    _tScrollRowIntoView(vi);   // (dev0331) shift the window to follow the newly-focused row (no-op if comfortably in view)
    // Mirror render()'s last-UID update so D-screen restore still works.
    try {
      const di = vr(vi);
      if (di >= 0 && di < data.length && data[di] && data[di].UID && typeof window.setLastUID === 'function') {
        window.setLastUID(data[di].UID);
      }
    } catch (_) {}
    // Status bar shows checked count etc.; nothing changes on focus-only click,
    // so we skip renderStatus too. (If you add focus-dependent status later,
    // call renderStatus() here.)
    // (dev0332) The fast path skips render(), so sync the preview pane here too.
    if (typeof rowPreviewSyncToFocus === 'function') rowPreviewSyncToFocus();
    void prev; void hadPending;
  }
}

// Inline cell editing
let _editing = null; // { vi, ci, di, col, td, inp, oldVal }

// (dev1054) caretEnd: open with the caret after the last character instead of
// the whole value selected — what a double-click wants (modify, not replace).
// Enter/Tab stepping into the next cell still selects all.
function startEdit(vi, ci, replaceWith, caretEnd) {
  if (_editing) commitEdit();
  const vc  = visCols();
  const col = vc[ci];
  if (!col) return;
  const di  = vr(vi);
  const td  = document.querySelector('#tbody td[data-vi="'+vi+'"][data-ci="'+ci+'"]');
  if (!td) return;
  const oldVal = String(data[di][col] ?? '');

  focus = {r:vi, c:ci};

  const inp = document.createElement('input');
  inp.type  = 'text';
  inp.value = replaceWith !== undefined ? replaceWith : oldVal;
  inp.style.cssText = 'width:100%;height:22px;padding:2px 4px;border:none;'+
    'outline:2px solid #4df;background:#051830;color:#fff;font:12px monospace;box-sizing:border-box;';

  td.textContent = '';
  td.classList.add('editing');
  td.appendChild(inp);
  inp.focus();
  if (replaceWith !== undefined || caretEnd) {
    inp.setSelectionRange(inp.value.length, inp.value.length);
    inp.scrollLeft = inp.scrollWidth;   // a long value: show its end, where the caret is
  }
  else inp.select();

  _editing = { vi, ci, di, col, td, inp, oldVal };

  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const moveCI = e.key === 'Tab' ? (e.shiftKey ? ci - 1 : ci + 1) : null;
      const moveVI = e.key === 'Enter' ? vi + 1 : null;
      commitEdit();
      // Move focus to next cell
      const nvc = visCols();
      if (moveCI !== null && moveCI >= 0 && moveCI < nvc.length) {
        focus = {r:vi, c:moveCI}; render();
        setTimeout(() => { _tScrollRowIntoView(vi); startEdit(vi, moveCI); }, 10);
      } else if (moveVI !== null && moveVI < data.length) {
        focus = {r:moveVI, c:ci}; render();
        setTimeout(() => { _tScrollRowIntoView(moveVI); startEdit(moveVI, ci); }, 10);
      }
    } else if (e.key === 'Escape') {
      cancelEdit();
    }
  });
  inp.addEventListener('blur', () => {
    // Small delay: if user clicked another cell, onCell fires first
    setTimeout(() => { if (_editing && _editing.inp === inp) commitEdit(); }, 80);
  });
}

// t2 choices by t1 — phyla for L
const PHYLA_EXTANT = [
  'Annelida','Arthropoda','Brachiopoda','Bryozoa','Chaetognatha','Chordata',
  'Cnidaria','Ctenophora','Cycliophora','Dicyemida','Echinodermata','Entoprocta',
  'Gastrotricha','Gnathostomulida','Hemichordata','Kinorhyncha','Loricifera',
  'Micrognathozoa','Mollusca','Monoblastozoa','Nematoda','Nematomorpha','Nemertea',
  'Onychophora','Orthonectida','Phoronida','Placozoa','Platyhelminthes','Porifera',
  'Priapulida','Rotifera','Tardigrada','Xenacoelomorpha'
];
const PHYLA_EXTINCT = [
  'Agmata','Petalonamae','Proarticulata','Saccorhytida','Trilobozoa','Vetulicolia'
];
const T2_BY_T1 = {
  H: ['Diet & Nutrition','Supplements','Disease & Conditions','Exercise & Body','Mental Health','Sleep','Medicine & Treatment'],
  A: ['Tennis','Swimming','Cycling','Hiking & Outdoors','Fitness & Training','Games & Competition'],
  L: [...PHYLA_EXTANT, ...PHYLA_EXTINCT],
  O: ['Humor','Science','Nature & Animals','Reference','Miscellaneous']
};

// Columns that represent meaningful content — editing these stamps DateModified
// (dev0625) 'ftext' added — it's the primary content column (text slides / HTML
// scripts). Xe already stamps DateModified on its own save, but a direct inline
// edit of the ftext cell in T went unstamped, so "LastModOnTop" missed those.
const CONTENT_COLS = new Set(['ftext','t1','t2','n1','n2','n3','cname','sname','comment','Val',
  'VidRange','VidTitle','VidComment','VidAuthor','attribution','Topic','tags']);

// Test whether a data row passes the current rowFilter.
// Supports:
//   rowFilter = null                            → everything passes
//   rowFilter = {col, val}                      → classic exact-match
//   rowFilter = {col:'tags', val:<tagId>, hierarchical:true} → tag + descendants
// (dev0760) UID filter query — a comma/space separated list of exact UIDs, with
// numeric ranges ("40-45") allowed. A leading "!" on the whole query inverts it
// (show everything EXCEPT those UIDs). Matching is exact, never substring: UIDs
// are short numeric strings, so "1" must not drag in 1, 10, 100, 1234…
function uidQueryMatches(q, uid) {
  q = String(q || '').trim();
  if (!q) return true;
  let negate = false;
  if (q[0] === '!') { negate = true; q = q.slice(1).trim(); if (!q) return true; }
  const u = String(uid == null ? '' : uid).trim();
  const un = /^\d+$/.test(u) ? parseInt(u, 10) : null;
  let hit = false;
  for (const tok of q.split(/[\s,]+/)) {
    if (!tok) continue;
    // (dev1369) "000_" or "33*": every UID that starts that way (000_ = the WordPress rows).
    const pre = tok.match(/^(.+_)\*?$|^(.+)\*$/);
    if (pre) { if (u.toLowerCase().startsWith((pre[1] || pre[2]).toLowerCase())) { hit = true; break; } continue; }
    const rng = tok.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rng && un !== null) {
      const a = parseInt(rng[1], 10), b = parseInt(rng[2], 10);
      if (un >= Math.min(a, b) && un <= Math.max(a, b)) { hit = true; break; }
    } else if (tok.toLowerCase() === u.toLowerCase()) { hit = true; break; }
  }
  return negate ? !hit : hit;
}
window.uidQueryMatches = uidQueryMatches;

// (dev0857) One place that decides which LTYPE bucket a row falls into, used by
// both the filter test and the pill builder so they can never disagree.
// The old inline `String(row.ltype || '')` swallowed the NUMBER 0 (falsy), so
// the 14 legacy `ltype: 0` rows were indistinguishable from rows with no ltype
// at all and there was no pill that could isolate them. Only null/undefined is
// blank now; 0 buckets as "0" and gets its own pill.
function ltypeBucket(row) {
  const v = row ? row.ltype : null;
  if (v === null || v === undefined) return 'none';
  return String(v).trim() || 'none';
}
window.ltypeBucket = ltypeBucket;

// (dev0874) Every rung of the flash-card ladder — 'f' (what MakeCard has always
// written), plus the f0/f1/f2/f3 the batch sweep introduced. One regex so the
// filter pill and grid.js's card gate cannot drift apart.
const FLASH_LTYPE_RE = /^f\d*$/;
window.FLASH_LTYPE_RE = FLASH_LTYPE_RE;

// (dev0891) The rung number for a flash bucket, or null off the ladder. Bare
// 'f' (the legacy MakeCard value) counts as f1 -- it already carries an
// answer, the same rule _tPromoteFlashLtype uses to decide where it joins.
function _flashRung(bucket) {
  if (!FLASH_LTYPE_RE.test(bucket)) return null;
  const digits = bucket.slice(1);
  return digits === '' ? 1 : +digits;
}
window._flashRung = _flashRung;

// (dev1282) A row just duplicated shows although the filter would hide it (the UID box
// is exact: "2008" hides 2008_d), until the filter is changed.
let _dupShown = new Set(), _dupShownFor = null, _dupShownKind = '';
function rowMatchesFilter(row) {
  if (_dupShown.size && rowFilter === _dupShownFor && _kindFilter === _dupShownKind
      && row && _dupShown.has(String(row.UID))) return true;
  // (dev0538) Top-of-T kind dropdown — an independent gate AND'd with f/F below.
  if (_kindFilter && rowKindFilter(row) !== _kindFilter) return false;
  if (!rowFilter) return true;
  // Composite: tags AND'd with each other AND'd with text-field substring matches.
  // Built by the F-hotkey filter modal.
  if (rowFilter.composite) {
    const tags = rowFilter.tags || [];
    if (tags.length && window.tagsLib) {
      for (const tid of tags) {
        if (!window.tagsLib.matchesQuery(row.tags || [], tid)) return false;
      }
    }
    const text = rowFilter.text || {};
    for (const k in text) {
      const q = (text[k] || '').toLowerCase().trim();
      if (!q) continue;
      if (k === 'UID') {
        // (dev0760) Exact UID list / ranges — see uidQueryMatches().
        if (!uidQueryMatches(text[k], row.UID)) return false;
        continue;
      }
      if (k === 'anywhere') {
        // OR across all text fields + tag labels
        // (dev0855) Diacritic-folded on BOTH sides via window.salFold (tags.js),
        // the same fold the shareable-menu Search uses, so Anywhere here and
        // Search there agree on what "senorita" finds. Fold NEVER loses a match
        // that worked before — it only adds the unaccented spelling.
        const fq = window.salFold ? window.salFold(q) : q;
        const textFields = ['VidAuthor', 'VidTitle', 'link', 'linkpage', 'VidComment', 'BA'];   // (dev1369) + BA, so "wpress" finds its rows
        const fold = v => (window.salFold ? window.salFold(v) : String(v == null ? '' : v).toLowerCase());
        let found = textFields.some(f => fold(row[f] || '').includes(fq));
        // (dev0760) …plus an EXACT UID hit, so pasting a bare UID into Anywhere finds its row.
        if (!found && String(row.UID == null ? '' : row.UID).trim().toLowerCase() === q) found = true;
        // (dev1369) ...or the start of a UID, when the query ends in _ or * ("000_").
        if (!found && /[_*]$/.test(q) && q[0] !== '!' && uidQueryMatches(q, row.UID)) found = true;
        if (!found) found = fold(String(row.ftext || '').replace(/<[^>]*>/g, ' ')).includes(fq);
        if (!found && window.tagsLib && row.tags) {
          for (const tid of row.tags) {
            const t = window.tagsLib.get(tid);
            // (dev1085) ...and its aliases, where older binomials live (Pleuroncodes
            // planipes on Grimothea planipes). The tag picker and menu Search already
            // read aliases; Anywhere was the one search that didn't.
            if (t && (fold(t.label||'').includes(fq) || fold(t.common||'').includes(fq)
                      || (t.aliases || []).concat(t.formerly || []).some(a => fold(a).includes(fq)))) {
              found = true; break;
            }
          }
        }
        if (!found) return false;
        continue;
      }
      let val = String(row[k] || '');
      if (k === 'ftext') val = val.replace(/<[^>]*>/g, ' ');
      if (!val.toLowerCase().includes(q)) return false;
    }
    // (dev0343) Media-type toggles — OR within the chosen set (live-computed).
    const media = rowFilter.media || [];
    if (media.length) {
      const kind = window.rowMediaKind ? window.rowMediaKind(row) : 'other';
      if (!media.includes(kind)) return false;
    }
    // (dev0514) Orientation toggles — OR within the chosen set. Reads the Mode
    // column via rowMode(): 'P'=portrait, 'L'=landscape, 'S'/'X'/blank never match.
    const orient = rowFilter.orient || [];
    if (orient.length) {
      const ps = rowMode(row);
      const ok = (orient.includes('portrait')  && ps === 'P')
              || (orient.includes('landscape') && ps === 'L');
      if (!ok) return false;
    }
    // (dev0549) "needs source" toggle — only rows still carrying the review
    // marker (linkpage == "noLinkpageYet").
    const source = rowFilter.source || [];
    if (source.includes('needs') && row.linkpage !== 'noLinkpageYet') return false;
    // (dev1460) DL column: '1', 'A', or '*' = either.
    if (rowFilter.dl) {
      const d = String(row.DL == null ? '' : row.DL).trim();
      if (rowFilter.dl === '*' ? (d !== '1' && d !== 'A') : d !== rowFilter.dl) return false;
    }
    // (dev1492) lic column: the licence name; '-' = rows with none.
    if (rowFilter.lic) {
      const lc = String(row.lic == null ? '' : row.lic).trim();
      if (rowFilter.lic === '-' ? lc !== '' : lc !== rowFilter.lic) return false;
    }
    // (dev1291) The /play (= /simple) list in one click: 'ttxt' = the row has a
    // ttxt name; 'ss' = the row sits in a c.json grid that has an ss name. OR'd.
    if (source.includes('ttxt') || source.includes('ss')) {
      const ok = (source.includes('ttxt') && String(row.ttxt == null ? '' : row.ttxt).trim() !== '')
              || (source.includes('ss') && _ssUidSet().has(String(row.UID)));
      if (!ok) return false;
    }
    // (dev0585) ltype toggles — OR within the chosen set; 'none' matches rows
    // with a blank/absent ltype.
    const lts = rowFilter.ltype || [];
    if (lts.length) {
      const b = ltypeBucket(row);
      // (dev0874) '*flash' is a pattern pill, not an ltype value — it stands for
      // the whole f0/f1/f2/f3 ladder (and legacy 'f'). Still an OR, like the rest.
      // (dev0891) '*flash>=N' is its dropdown successor: this rung or higher.
      // The dropdown only ever holds one selection at a time (see
      // renderLtypePills), so in practice at most one such token is present.
      const rungTok = lts.find(x => /^\*flash>=\d$/.test(x));
      const rungOk = !!rungTok && (function () {
        const r = _flashRung(b);
        return r !== null && r >= +rungTok.slice(7);
      })();
      if (!lts.includes(b) && !(lts.includes('*flash') && FLASH_LTYPE_RE.test(b)) && !rungOk) return false;
    }
    return true;
  }
  if (rowFilter.col === 'tags' && rowFilter.hierarchical && window.tagsLib) {
    return window.tagsLib.matchesQuery(row.tags || [], rowFilter.val);
  }
  return String(row[rowFilter.col] || '') === rowFilter.val;
}
window.rowMatchesFilter = rowMatchesFilter;
// (dev1291) UIDs placed in any c.json grid that has an ss (slideshow) name.
// Rebuilt at most once a second so a filter pass over every row reads it cheaply.
let _ssUidCache = null, _ssUidAt = 0;
function _ssUidSet() {
  const now = Date.now();
  if (_ssUidCache && now - _ssUidAt < 1000) return _ssUidCache;
  const set = new Set();
  const cd = (typeof _cData !== 'undefined' && Array.isArray(_cData)) ? _cData : [];
  cd.forEach(g => {
    if (!g || g._salMeta || g.ss == null || !String(g.ss).trim()) return;
    Object.keys(g).forEach(k => {
      if (!/^\d+[A-Za-z]$/.test(k)) return;
      const u = String(g[k] == null ? '' : g[k]).trim().replace(/^\*/, '').split(/@@|\/|\s/)[0];
      if (u) set.add(u);
    });
  });
  _ssUidCache = set; _ssUidAt = now;
  return set;
}

// Set or clear the row filter from outside scripts (e.g. tags.js Dictionary).
// Pass null to clear. Also calls render() and (when a filter is applied)
// places focus on the first row that survives the filter, so the user can
// immediately press E or A on the result without seeing a "No video" prompt.
window.setRowFilter = function(filter) {
  // Remember any non-null filter so the F hotkey can restore it after a clear.
  // Clearing (filter=null) doesn't overwrite the remembered value — that's
  // the whole point of "toggle".
  if (filter) _lastRowFilter = filter;
  rowFilter = filter;
  pending = null;
  if (filter) {
    let firstVi = -1;
    for (let vi = 0; vi < data.length; vi++) {
      const di = vr(vi);
      if (rowMatchesFilter(data[di])) { firstVi = vi; break; }
    }
    focus = firstVi >= 0 ? { r: firstVi, c: 0 } : null;
  } else {
    focus = null;
  }
  if (typeof render === 'function') render();
};
window.getRowFilter = function() { return rowFilter; };

function commitEdit() {
  if (!_editing) return;
  const { vi, ci, di, col, td, inp, oldVal } = _editing;
  _editing = null;
  const newVal = inp.value;
  td.classList.remove('editing');
  td.textContent = newVal; td.title = col === 'ftext' ? '' : newVal;
  if (newVal !== oldVal) {
    data[di][col] = newVal;
    if (_cMode && col !== 'DateModified') {
      // In C-screen: stamp DateModified on any field change
      data[di].DateModified = isoNow();
    } else if (CONTENT_COLS.has(col) && col !== 'DateModified' && data[di].DateModified !== undefined) {
      data[di].DateModified = isoNow();
    }
    save();
    // Refresh DateModified cell in same row if visible
    const dmCI = visCols().indexOf('DateModified');
    if (dmCI >= 0 && CONTENT_COLS.has(col) && col !== 'DateModified') {
      const dmTd = document.querySelector('#tbody td[data-vi="'+vi+'"][data-ci="'+dmCI+'"]');
      if (dmTd && !dmTd.classList.contains('editing')) {
        dmTd.textContent = data[di].DateModified; dmTd.title = data[di].DateModified;
      }
    }
  }
}

function cancelEdit() {
  if (!_editing) return;
  const { td, col, oldVal } = _editing;
  _editing = null;
  td.classList.remove('editing');
  td.textContent = oldVal; td.title = col === 'ftext' ? '' : oldVal;
}

// (dev1331) One row up (dir -1) or down (+1) in T, as the arrow keys do;
// the annotate panel, when open, goes along. Shared by ↑ / ↓ and the wheel.
function _tStepFocus(dir) {
    const anOpen = document.getElementById('browseOverlay')?.style.display === 'flex';
    // Count visible rows (respecting filter and sort)
    const visIdxs = []; // list of vi values that pass filter
    for (let vi = 0; vi < data.length; vi++) {
      const di = vr(vi);
      if (rowMatchesFilter(data[di]))
        visIdxs.push(vi);
    }
    if (!visIdxs.length) return;

    const curVi = focus !== null ? focus.r : -1;
    // Find position in visIdxs
    let pos = visIdxs.indexOf(curVi);
    if (pos < 0) pos = dir < 0 ? visIdxs.length : -1;
    const newPos = dir < 0 ? Math.max(0, pos - 1) : Math.min(visIdxs.length - 1, pos + 1);
    const newVi = visIdxs[newPos];
    if (newVi === undefined) return;

    focus = { r: newVi, c: focus !== null ? focus.c : 0 };
    render();                    // rebuilds _tVisList + window at current scroll
    _tScrollRowIntoView(newVi);  // (dev0327) bring the new focus row into the window

    // If annotate panel is open, navigate it to the new row too
    if (anOpen) {
      const di = vr(newVi);
      brSave();
      const fi = _brRows.indexOf(di);
      if (fi >= 0) {
        brShow(fi);
      } else {
        // Row not in current set — refresh
        _brRows = brGetVisibleRows();
        const fi2 = _brRows.indexOf(di);
        if (fi2 >= 0) brShow(fi2);
      }
    }
}
// (dev1331) Phil: "in T make wheelup and down change focused row instead of
// scrolling screen". The wheel over T's table = ↑ / ↓, one row a notch (a
// touchpad: one row per 60 px of its small moves). Scrolling further: the
// scrollbar, PageUp / PageDown, Home / End. Left alone: Shift / Ctrl / Alt with
// the wheel (sideways scroll, zoom), a sideways wheel, a cell being typed in,
// and whenever the arrows would not move T's rows either. With no focused row
// the first notch takes the top row on the screen.
let _tWhAcc = 0, _tWhLast = 0;
function _tArrowsBlocked() {
  if (document.getElementById('overlay')?.classList.contains('open')) return true;
  if (document.getElementById('gridOverlay')?.style.display === 'flex') return true;
  if (document.getElementById('video-editor-overlay') || document.getElementById('textEditorOverlay')) return true;
  for (const f of ['isStScreenOpen', 'isOScreenOpen', 'isIgScreenOpen', 'isXScreenOpen'])
    if (typeof window[f] === 'function' && window[f]()) return true;
  return false;
}
function _tRowWheel(e) {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  const px = e.deltaMode === 1 ? e.deltaY * 33 : (e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY);
  if (!px || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;   // sideways: the table's own scroll
  if (_editing) return;
  const t = e.target;
  if (t && t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (_tArrowsBlocked()) return;
  e.preventDefault();
  let dir = 0;
  if (Math.abs(px) >= 30) { dir = px > 0 ? 1 : -1; _tWhAcc = 0; }   // one notch of a wheel
  else {                                                            // a touchpad: many small moves
    if (e.timeStamp - _tWhLast > 400) _tWhAcc = 0;
    _tWhAcc += px;
    if (Math.abs(_tWhAcc) >= 60) { dir = _tWhAcc > 0 ? 1 : -1; _tWhAcc = 0; }
  }
  _tWhLast = e.timeStamp;
  if (!dir) return;
  if (focus === null) {   // no focused row yet: the top row on the screen
    const wrap = document.getElementById('wrap');
    const top = wrap ? wrap.getBoundingClientRect().top + ((document.getElementById('thead') || {}).offsetHeight || 0) : 0;
    const tr = Array.from(document.querySelectorAll('#tbody tr[data-vrow]')).find(r => r.getBoundingClientRect().bottom > top + 2);
    if (tr) { focus = { r: +tr.getAttribute('data-vrow'), c: 0 }; render(); return; }
  }
  _tStepFocus(dir);
}

// (dev1464) Shift+F, and Esc on a filtered T: every filter of the F box off,
// the focused row kept and brought to the middle of the window (dev1312).
function _tClearFilters() {
  rowFilter = null;
  if (typeof window.closeFilterBar === 'function') window.closeFilterBar();
  if (typeof render === 'function') render();
  _tCenterFocusedRow();
}
// (dev1464) Phil: "when T is filtered and nothing open, Escape has same
// function as capF, remove filters, staying at active row. Escape when T
// unfiltered and nothing open: go to newest UID." Nothing open = the bare
// table has the keyboard: no screen, editor, box, menu or panel is over it or
// beside it (their own Esc closes those first, and the next Esc comes here).
// Newest = the highest UID number among the rows T shows. true = used.
function _tBare() {
  if (_editing || !_tScreenActive() || _tArrowsBlocked()) return false;
  const ae = document.activeElement;
  if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return false;
  const shown = id => { const el = document.getElementById(id); return !!el && getComputedStyle(el).display !== 'none'; };
  const has = (id, c) => { const el = document.getElementById(id); return !!el && el.classList.contains(c); };
  if (shown('filterBar') || shown('browseOverlay') || shown('helpModal') || shown('rowPreview')) return false;
  if (has('hmPanel', 'open') || has('ctxmenu', 'open') || has('viewsPanel', 'open')) return false;
  if (document.querySelector('.tag-dd')) return false;
  // anything else that lies over the table (a card, a window, a screen): looked
  // for at two places, since a toast sits in the middle of the window
  const wrap = document.getElementById('wrap');
  if (wrap && document.elementFromPoint) {
    const r = wrap.getBoundingClientRect();
    const free = (fx, fy) => {
      const over = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
      return !over || wrap.contains(over) || !!(over.closest && over.closest('#toast'));
    };
    if (!free(0.5, 0.5) || !free(0.35, 0.3)) return false;
  }
  return true;
}
// Asked when the key press begins (this listener runs before those of the
// windows themselves) and again when it reaches the table: a window that
// closes on this very Esc was open, so the table does nothing more with it.
let _tEscSnap = null;
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  let bare = false;
  try { bare = _tBare(); } catch (_) {}
  _tEscSnap = { ev: e, bare: bare };
}, true);
function _tEscHome(e) {
  if (e.defaultPrevented || e.repeat || e.shiftKey) return false;
  if (!_tEscSnap || _tEscSnap.ev !== e || !_tEscSnap.bare || !_tBare()) return false;
  if (pending) { pending = null; render(); return true; }   // a run of picked cells goes first, as before
  if (rowFilter) { _tClearFilters(); return true; }
  let best = -1, bestVi = -1;
  (typeof _tVisList !== 'undefined' ? _tVisList : []).forEach(o => {
    const row = data[o.di], n = row ? parseInt(row.UID, 10) : NaN;
    if (n > best) { best = n; bestVi = o.vi; }
  });
  if (bestVi < 0) return false;
  focus = { r: bestVi, c: focus !== null ? focus.c : 0 };
  render();
  _tCenterFocusedRow();
  return true;
}

// Global keydown: Escape (dev1464: _tEscHome), the arrows, Delete (editing requires double-click)
// Single letters G/T/E are handled by the hotkey capture above
document.addEventListener('keydown', e => {
  // Don't intercept if typing in an input/textarea
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (document.getElementById('overlay').classList.contains('open')) return;
  // Don't capture arrows if grid or VE is open
  if (document.getElementById('gridOverlay')?.style.display === 'flex') return;
  if (document.getElementById('video-editor-overlay')) return;
  // (dev0358) Xe (text editor) owns its own arrow handling (caret when focused,
  // row-hop when not) — never let the table handler also navigate while it's open.
  if (document.getElementById('textEditorOverlay')) return;
  // (dev0448) The St staging screen owns ↑/↓ (move its focused row) and Delete
  // (remove its focused row). Bail so this T-table handler doesn't ALSO move/delete
  // a hidden T row underneath the overlay.
  if (typeof window.isStScreenOpen === 'function' && window.isStScreenOpen()) return;
  // (dev0466) The O org-review screen owns ↑/↓ (move its focused/read row). Bail so
  // this T-table handler doesn't ALSO move a hidden T row underneath the overlay.
  if (typeof window.isOScreenOpen === 'function' && window.isOScreenOpen()) return;
  // (dev0474) The Ig staging screen owns ↑/↓ (move its focused row). Bail so this
  // T-table handler doesn't ALSO move a hidden T row underneath the overlay.
  if (typeof window.isIgScreenOpen === 'function' && window.isIgScreenOpen()) return;
  // (dev0521) The X search-results screen owns ↑/↓ (move its focused row) and Delete
  // (remove its focused row). Bail so this T-table handler doesn't ALSO act underneath.
  if (typeof window.isXScreenOpen === 'function' && window.isXScreenOpen()) return;

  // Up/Down arrow keys — navigate rows in table (works even when annotate panel open)
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const anOpen = document.getElementById('browseOverlay')?.style.display === 'flex';
    // If annotate is open and a select is focused, let it handle natively
    if (anOpen && tag === 'SELECT') return;
    
    e.preventDefault();
    _tStepFocus(e.key === 'ArrowUp' ? -1 : 1);   // (dev1331) shared with the mouse wheel
    return;
  }

  // (dev0357) PageUp / PageDown → move the focus row up / down by one page of
  // rows; Home / End → jump to the FIRST / LAST row of the filtered view. (Row
  // navigation — ArrowUp/Down above step one row; these step a page or to the
  // ends. Replaces the dev0355 column-jump.)
  if (e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') {
    const anOpen = document.getElementById('browseOverlay')?.style.display === 'flex';
    if (anOpen && tag === 'SELECT') return;
    e.preventDefault();
    const visIdxs = [];
    for (let vi = 0; vi < data.length; vi++) { if (rowMatchesFilter(data[vr(vi)])) visIdxs.push(vi); }
    if (!visIdxs.length) return;
    // Page size = whole rows that fit in the table viewport, minus one for overlap.
    const wrap = document.getElementById('wrap');
    const rowH = (typeof _tRowHeight === 'function') ? _tRowHeight() : 25;
    const pageRows = Math.max(1, Math.floor(((wrap && wrap.clientHeight) || 600) / rowH) - 1);
    const curVi = focus !== null ? focus.r : visIdxs[0];
    let pos = visIdxs.indexOf(curVi);
    if (pos < 0) pos = 0;
    let newPos;
    if      (e.key === 'Home')     newPos = 0;
    else if (e.key === 'End')      newPos = visIdxs.length - 1;
    else if (e.key === 'PageUp')   newPos = Math.max(0, pos - pageRows);
    else                           newPos = Math.min(visIdxs.length - 1, pos + pageRows);
    const newVi = visIdxs[newPos];
    if (newVi === undefined) return;
    focus = { r: newVi, c: focus !== null ? focus.c : 0 };
    pending = null;
    render();
    _tScrollRowIntoView(newVi);
    // Keep the Annotate panel in sync when it's open (mirrors ArrowUp/Down).
    if (anOpen) {
      const di = vr(newVi);
      brSave();
      const fi = _brRows.indexOf(di);
      if (fi >= 0) brShow(fi);
      else { _brRows = brGetVisibleRows(); const fi2 = _brRows.indexOf(di); if (fi2 >= 0) brShow(fi2); }
    }
    return;
  }

  // Delete key: the checked rows, else the focused one, to deleted.json, no
  // confirmation. (dev1436) Shared with the Delete chip and Ctrl+Alt+WheelDown.
  if (e.key === 'Delete' && (focus !== null || checkedRows.size)) {
    e.preventDefault();
    if (!e.repeat) _tDeleteAction();   // a held key deletes once
    return;
  }

  // (dev1464) Esc on the bare table: a filtered T loses its filters (as
  // Shift+F, the focused row kept), an unfiltered T goes to its newest row.
  // It no longer takes the focus off the row.
  if (e.key === 'Escape' && _tEscHome(e)) e.preventDefault();
});

// (dev1291) Ctrl+Z on T undeletes the last deleted row(s). Only while there is a
// delete to take back, never while typing (text fields keep their own undo), and
// not over the screens that own Ctrl+Z themselves.
document.addEventListener('keydown', e => {
  if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || (e.key !== 'z' && e.key !== 'Z')) return;
  if (!_delUndo.length) return;
  const ae = document.activeElement, tag = ae && ae.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (ae && ae.isContentEditable)) return;
  if (document.getElementById('overlay')?.classList.contains('open')) return;
  if (document.getElementById('gridOverlay')?.style.display === 'flex') return;
  if (document.getElementById('video-editor-overlay')) return;
  if (document.getElementById('textEditorOverlay')) return;
  for (const f of ['isStScreenOpen', 'isOScreenOpen', 'isIgScreenOpen', 'isXScreenOpen'])
    if (typeof window[f] === 'function' && window[f]()) return;
  e.preventDefault();
  _salUndoDelete();
});

// (dev1243) Ctrl+V on a highlighted (single-clicked) ftext cell in T pastes the
// clipboard straight into that row's ftext: no double-click, and no editor
// opens. It reads the browser's own paste event, so there is no clipboard
// permission prompt and the copied formatting comes with it. Copied web HTML
// goes through the same cleaner as a paste inside Xe (_sanitizePastedHtml);
// a copy holding <details> keeps its structure, as in Xe. Plain text becomes
// <p> paragraphs, one per line (or per blank-line block), links made live.
// Plain text that is already markup goes in as it is. An empty ftext is
// filled; a filled one gets the paste added at the END, so nothing is lost.
// A focused text field (the inline cell editor, a search box) keeps its own
// paste, and every other screen is left alone.
document.addEventListener('paste', e => {
  if (!_tScreenActive() || _editing || focus === null) return;
  const inField = el => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'
    || el.tagName === 'SELECT' || el.isContentEditable);
  if (inField(document.activeElement) || inField(e.target)) return;
  if (document.getElementById('overlay')?.classList.contains('open')) return;
  if (document.getElementById('browseOverlay')?.style.display === 'flex') return;
  if ((typeof window.isStScreenOpen === 'function' && window.isStScreenOpen())
      || (typeof window.isOScreenOpen === 'function' && window.isOScreenOpen())
      || (typeof window.isIgScreenOpen === 'function' && window.isIgScreenOpen())
      || (typeof window.isXScreenOpen === 'function' && window.isXScreenOpen())) return;
  if (visCols()[focus.c] !== 'ftext') return;
  const di = vr(focus.r);
  const row = data[di];
  if (!row) return;
  const cd = e.clipboardData;
  if (!cd) return;
  e.preventDefault();
  const html = cd.getData('text/html') || '';
  const text = (cd.getData('text/plain') || '').replace(/\r\n?/g, '\n').trim();
  let add = '';
  if (html.trim()) {
    if (/<details[\s>]/i.test(html)) {
      const frag = html.replace(/^[\s\S]*?<body[^>]*>|<\/body>[\s\S]*$/gi, '')
                       .replace(/<!--[\s\S]*?-->/g, '');
      add = _teStripSlots(frag).trim();
    } else {
      add = String(_sanitizePastedHtml(html) || '').trim();
    }
  }
  if (!add && text) {
    if (/^<[a-z!][\s\S]*>$/i.test(text)) add = text;   // already markup
    else add = _textToParagraphs(/\n\s*\n/.test(text) ? text : text.replace(/\n/g, '\n\n'));
  }
  if (!add) { toast('Nothing to paste: the clipboard holds no text', 1800); return; }
  const old = String(row.ftext ?? '');
  row.ftext = old.trim() ? old.replace(/\s+$/, '') + '\n' + add : add;
  if (row.DateModified !== undefined) row.DateModified = isoNow();
  save();
  render();
  toast(old.trim() ? '✓ Pasted at the end of ftext' : '✓ Pasted into ftext', 1500);
});

// Column resize
let _resizeHappened = false;
function startResize(col, th, startX) {
  _resizeHappened = false;
  const startW = th.offsetWidth;
  document.body.style.cursor = 'col-resize';
  const rh = th.querySelector('.rh'); if (rh) rh.classList.add('dragging');
  function onMove(e) {
    _resizeHappened = true;
    const nw = Math.max(MIN_W, startW + e.clientX - startX);
    colWidths[col] = nw;
    applyColW(col, nw);
  }
  function onUp() {
    document.body.style.cursor = '';
    if (rh) rh.classList.remove('dragging');
    if (_resizeHappened) save();
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup',   onUp);
    // Suppress the click event that fires immediately after mouseup
    setTimeout(() => { _resizeHappened = false; }, 50);
  }
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup',   onUp);
}

// Column drag-to-reorder
let _colDrag = null, _colDragHappened = false;
const _ghost    = document.getElementById('col-drag-ghost');
const _dropLine = document.getElementById('col-drop-line');

function startColDrag(e, col, th) {
  _colDragHappened = false;
  _colDrag = {col, th, startX:e.clientX, startY:e.clientY, active:false, dropBefore:null};
  document.addEventListener('mousemove', onColDragMove);
  document.addEventListener('mouseup',   onColDragUp);
}
function onColDragMove(e) {
  if (!_colDrag) return;
  if (!_colDrag.active && (Math.abs(e.clientX-_colDrag.startX)>6 || Math.abs(e.clientY-_colDrag.startY)>4)) {
    _colDrag.active = true;
    _ghost.textContent = '⠿ '+_colDrag.col; _ghost.style.display = 'block';
    _colDrag.th.classList.add('dragging-src');
    const wr = document.getElementById('wrap').getBoundingClientRect();
    _dropLine.style.height = wr.height+'px'; _dropLine.style.top = wr.top+'px'; _dropLine.style.display = 'block';
  }
  if (!_colDrag.active) return;
  _ghost.style.left = e.clientX+'px'; _ghost.style.top = (e.clientY-28)+'px';
  const headers = [...document.querySelectorAll('#thead th[data-col]')];
  headers.forEach(h => h.classList.remove('drag-over'));
  let dropBefore = null, dropX = null;
  for (const hdr of headers) {
    const r = hdr.getBoundingClientRect();
    if (e.clientX < r.left + r.width/2) { dropBefore = hdr.getAttribute('data-col'); dropX = r.left; hdr.classList.add('drag-over'); break; }
  }
  if (dropBefore === null && headers.length) { const r=headers[headers.length-1].getBoundingClientRect(); dropX=r.right; }
  _colDrag.dropBefore = dropBefore;
  if (dropX !== null) _dropLine.style.left = (dropX-2)+'px';
}
function onColDragUp() {
  document.removeEventListener('mousemove', onColDragMove);
  document.removeEventListener('mouseup',   onColDragUp);
  if (!_colDrag) return;
  document.querySelectorAll('#thead th[data-col]').forEach(h => h.classList.remove('drag-over'));
  _ghost.style.display = 'none'; _dropLine.style.display = 'none';
  _colDrag.th.classList.remove('dragging-src');
  if (_colDrag.active) {
    _colDragHappened = true;
    const fromCol = _colDrag.col, toCol = _colDrag.dropBefore;
    if (toCol !== fromCol) {
      const fi = cols.indexOf(fromCol);
      if (fi !== -1) {
        cols.splice(fi, 1);
        if (toCol === null) cols.push(fromCol);
        else { const ti = cols.indexOf(toCol); cols.splice(ti !== -1 ? ti : cols.length, 0, fromCol); }
      }
    }
    save(); render();
  }
  _colDrag = null;
  setTimeout(() => { _colDragHappened = false; }, 50);
}

// Context menu
function addCtxT(el, t) { el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); showCtx(e.clientX, e.clientY, t); }); }
document.getElementById('wrap').addEventListener('contextmenu', e => e.preventDefault());
// (dev0368) Fallback: a right-click landing OUTSIDE #wrap (the empty strip to the
// right of a narrow table / past the last column header — roughly the right 1/8th
// on a wide screen) still raised the browser's native menu, since the guard above
// only covers the table itself. While the T screen is active, swallow those stray
// right-clicks too. Real form fields are spared so paste/spell menus still work.
// Header/cell right-clicks never reach here — addCtxT stops their propagation.
document.addEventListener('contextmenu', e => {
  if (!_tScreenActive()) return;
  const t = e.target;
  if (t && t.closest && t.closest('input, textarea, [contenteditable=""], [contenteditable="true"]')) return;
  e.preventDefault();
  // (dev0785) A right-click on any DATA cell now focuses that row and opens the
  // same row menu the row-number cell has always given — which is where the new
  // "⬇ Download → <folder>" item lives. Previously a cell right-click was swallowed
  // and did nothing, so the row menu was reachable only from the 34px number column.
  // The row-number cell and column headers never reach here (addCtxT stops them).
  const tr = t && t.closest && t.closest('#tbody tr[data-vrow]');
  if (!tr) return;
  const vi = +tr.getAttribute('data-vrow');
  if (!Number.isFinite(vi)) return;
  const di = vr(vi);
  if (di === undefined || di < 0 || di >= data.length) return;
  if (!focus || focus.r !== vi) { focus = { r: vi, c: (focus ? focus.c : 0) }; pending = null; render(); }
  // (dev0886) The ltype column answers a right-click by stepping the ladder
  // instead of opening the menu. Checked AFTER the focus move so the row you
  // just promoted is the one highlighted.
  if (_colUnderMouse(e.clientX) === 'ltype' && _tPromoteFlashLtype(di)) return;
  showCtx(e.clientX, e.clientY, { type: 'row', di });
});

// (dev0886) ── PROMOTE THE FLASH-CARD LADDER FROM T ────────────────────────
// f0 swept in → f1 identified → f2 Phil has reviewed and agrees → f3 an expert
// has. Until now the ladder was only ever a value someone typed into the cell,
// which is why nothing downstream could hang off "has this been reviewed".
//
// A RIGHT-CLICK ON THE LTYPE CELL is the whole gesture: it steps the row one
// rung and opens no menu. Reviewing a batch is then one click per card with the
// picture still on screen, which is the only way a review actually gets done.
// The row menu is a right-click away in every other column, so nothing is lost.
//
// Deliberately ONE ROW, not the selection: promoting is a judgement about a
// particular card, and a gesture that silently blessed twenty of them would be
// the wrong kind of convenient.
//
// Returns TRUE when it took the gesture. The column also holds L/P/S/X, so
// anything that is not an f-ltype falls through to the normal row menu.
// (dev0890) ── THE SPECIES CHIP A PROMOTION EARNS ─────────────────────────────
// Reaching f2 means Phil has looked at the card and agrees with the name on it.
// That is the moment the name is worth committing to the tag dictionary — an f1
// name is a model's guess, and tagging on guesses would fill tags.json with
// things nobody checked. So the chip goes on at f2 and above, never before.
//
// Where the name comes from, in order:
//   cardData.scientificName  — structured; what the API pass will write
//   section 2's first <em>   — the 4-section layout puts the scientific name
//                              there and nowhere else
// A card reading "<em>Sebastes</em> sp." yields Sebastes, and a barnacle card
// reading "Family <em>Balanidae</em>" yields Balanidae. That is correct, not a
// near miss: the tag should be the rank the card actually claims, and three of
// the first dozen cards deliberately stop above species.
function _tCardSpecies(row) {
  const strip = (x) => String(x == null ? '' : x)
    .replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  if (row && row.cardData) {
    try {
      const d = JSON.parse(row.cardData);
      const sci = strip(d.scientificName);
      if (sci) return { sci: sci, common: strip(d.commonName) };
    } catch (_) {}
  }
  const secs = String((row && row.ftext) || '').split(/<hr[^>]*>/i);
  const s2 = secs[1] || '';
  const em = /<em[^>]*>([\s\S]*?)<\/em>/i.exec(s2);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(s2);
  const sci = strip(em && em[1]);
  return sci ? { sci: sci, common: strip(h1 && h1[1]) } : null;
}

// (dev1187) What to search for, for a row: its most specific TAXON tag (species
// beats genus beats anything higher; the label is the scientific name), else the
// title, else the first words of the ftext.
function _tFinderQuery(row) {
  if (!row) return '';
  const L = window.tagsLib;
  const RANK = { species: 0, subspecies: 0, genus: 1, family: 2 };
  let best = null, bestScore = 99;
  if (L && typeof L.get === 'function' && Array.isArray(row.tags)) {
    row.tags.forEach(id => {
      const t = L.get(id);
      if (!t || t.kind !== 'taxon' || !t.label) return;
      const s = (t.rank in RANK) ? RANK[t.rank] : 5;
      if (s < bestScore) { best = t; bestScore = s; }
    });
  }
  if (best) return String(best.label);
  const title = String(row.VidTitle || row.title || '').trim();
  if (title) return title.slice(0, 120);
  if (/^\s*[{\[]/.test(String(row.ftext || ''))) return '';   // a quiz (JSON), not prose
  const txt = String(row.ftext || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return txt.split(' ').slice(0, 8).join(' ');
}

// (dev1187) T's `p` key and row-menu items: ask the proxy to open the desktop
// MEDIAFINDER (linkfinders/mediafinder.py) with a search for this row running.
// kind omitted → videos for a video row, images for anything else. The window
// is a separate program: results, History and "add to ml.json" all live there.
async function tOpenMediaFinder(di, kind) {
  if (typeof _isUserMode === 'function' && _isUserMode()) return;
  const row = (di >= 0 && di < data.length) ? data[di] : null;
  if (!row) { toast('No row focused', 1500); return; }
  if (!kind) kind = (typeof isVideoRow === 'function' && isVideoRow(row)) ? 'video' : 'image';
  const query = _tFinderQuery(row);
  try {
    const res = await fetch('http://127.0.0.1:8081/x/finder', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, query })
    });
    const j = await res.json().catch(() => null);
    if (!j || !j.ok) throw new Error((j && j.error) || ('HTTP ' + res.status));
    toast('🔍 Opening the media finder — ' + kind + 's: ' + (query || '(no search words)'), 2500);
  } catch (e) {
    toast('⚠ Media finder: ' + (e && e.message ? e.message : e)
      + '\n(proxy not running on 8081, or an older proxy.js — restart it)', 4500);
  }
}

// An existing tag always wins — label first, then aliases, then common name, so
// a card naming Semicossyphus finds the tag even after the genus moved.
function _tFindTaxonTag(sci) {
  const L = window.tagsLib;
  if (!L || typeof L.all !== 'function' || !sci) return null;
  const want = String(sci).toLowerCase();
  const all = L.all();
  return all.find(t => String(t.label || '').toLowerCase() === want)
      || all.find(t => (t.aliases || []).concat(t.formerly || []).some(a => String(a).toLowerCase() === want))
      || all.find(t => String(t.common || '').toLowerCase() === want)
      || null;
}

// (dev0891) Attaches the species tag and returns the tag record (or null) —
// no toast text any more. THE CHIP THAT APPEARS IN T'S TAGS COLUMN IS THE
// success indicator; a toast on top of a chip that is already visible said
// the same thing twice.
//
// CREATING the tag is what makes this useful: only four of the first dozen card
// species already had one, so a lookup-only version would do nothing eleven
// times out of twelve. createTag guesses kind and rank from the label shape,
// which is why a genus, a family and a species all land correctly without
// being told apart here. `common` is still never set HERE — that is
// _tEnrichSpeciesTag's job below, and it runs after this returns.
function _tPromoteSpeciesChip(row, sp) {
  const L = window.tagsLib;
  if (!L || !sp) return null;
  let tag = _tFindTaxonTag(sp.sci);
  if (!tag) {
    let res = null;
    try { res = L.createTag({ label: sp.sci }); } catch (_) {}
    if (!res || !res.ok) return null;
    tag = L.get(res.id);
  }
  if (!tag) return null;
  if (!Array.isArray(row.tags)) row.tags = [];
  if (!row.tags.includes(tag.id)) row.tags = [...row.tags, tag.id];
  return tag;
}

// (dev0891) ── THE ANCESTOR CHAIN AND THE COMMON NAME ──────────────────────
// Runs AFTER the tag is already attached and the row already saved, so a slow
// or failed network call never delays the click that promoted the card —
// the ltype cell and the new chip are already on screen by the time this
// starts. Nothing here needs to be seen succeeding: the chip already said so.
//
// TWO THINGS, and each is a no-op if there is nothing to do:
//
//   1. THE COMMON NAME, the one Phil asked for by name (UID 2190, "acorn
//      barnacle") — set FIRST, from the card's own <h1>, before any network
//      call. (dev0892) THE CARD WINS, not WoRMS/GBIF: Phil writes the name
//      that appears on the card, so it is the one that belongs on the tag.
//      Setting it here means applyChainImport's own "only if the tag still
//      lacks one" guard (below) sees a filled field and leaves it alone — a
//      vernacular can still fill a genuine gap (an ANCESTOR tag the chain
//      creates, e.g. a family, that no card names directly) but can never
//      overwrite what a card already said. Just the FIRST character is
//      de-capitalised: it is capital only because an <h1> heading is always
//      capitalised, not because the name is a proper noun, and lowercasing
//      more than that would wreck "Anna's hummingbird" or "California
//      sheephead". A card-derived common name is a starting point, not a
//      final curatorial judgement — nothing stops it being corrected in D.
//
//   2. THE CHAIN. resolveTaxon + applyChainImport is exactly what the
//      Dictionary's own 🚀 Apply All button runs — same WoRMS-then-GBIF
//      lookup, same dedup against existing tags, same ecology-group and
//      kingdom-root wiring, same alias hygiene. Reusing it (rather than a
//      thinner copy) is what makes a right-click promotion put a species
//      under its family and order in D exactly the way a manual lookup would.
//      Only fires on an EXACT or FUZZY match — a HIGHERRANK or failed lookup
//      wires nothing rather than filing the tag under a guess.
async function _tEnrichSpeciesTag(tagId, cardCommon) {
  const L = window.tagsLib;
  if (!L || typeof L.get !== 'function') return;
  const tag = L.get(tagId);
  // Only a real taxon gets a taxonomic chain. createTag falls back to
  // kind:'topic' when guessTaxonShape doesn't recognise the label shape, and
  // filing a topic tag under a kingdom would be wrong, not just unhelpful.
  if (!tag || tag.kind !== 'taxon') return;
  try {
    if (!tag.common && cardCommon) {
      const c = cardCommon.charAt(0).toLowerCase() + cardCommon.slice(1);
      if (typeof L.updateTag === 'function') L.updateTag(tagId, { common: c });
    }
  } catch (_) {}
  try {
    if (typeof L.resolveTaxon === 'function' && typeof L.applyChainImport === 'function') {
      const rr = await L.resolveTaxon(tag.label, { vernacular: true });
      const res = rr && rr.primary;
      if (res && (res.matchType === 'EXACT' || res.matchType === 'FUZZY')) {
        await L.applyChainImport(tagId, res, { withAliasAndCommon: true });
      }
    }
  } catch (_) {}
  render();
}

function _tPromoteFlashLtype(di) {
  const row = data[di];
  if (!row) return false;
  const cur = String(row.ltype == null ? '' : row.ltype).trim();
  // Bare 'f' is the legacy MakeCard value. It already carries an answer, so it
  // joins the ladder at f1 rather than at the bottom of it.
  const m = /^f([0-3])?$/.exec(cur);
  if (!m) return false;
  const n = (m[1] === undefined) ? 0 : +m[1];
  if (n >= 3) {
    toast('ltype f3 — the top of the ladder (expert reviewed).'
        + '\n   Type in the cell to move it back down.', 3500);
    return true;                       // ours either way: no row menu
  }
  const next = 'f' + (n + 1);
  row.ltype = next;
  // (dev0891) f2 and above carry the species as a tag, attached synchronously
  // so it lands in the SAME write as the ltype flip. The chain + common-name
  // enrichment is network-bound and runs after, in the background — see
  // _tEnrichSpeciesTag. No toast: the ltype cell changing and the chip
  // appearing in the tags column are both already on screen, and saying so a
  // third time in a popup was the thing Phil asked to remove.
  const sp  = (n + 1 >= 2) ? _tCardSpecies(row) : null;
  const tag = sp ? _tPromoteSpeciesChip(row, sp) : null;
  row.DateModified = isoNow();
  save();
  render();
  if (tag) _tEnrichSpeciesTag(tag.id, sp.common);
  return true;
}

function showCtx(x, y, target) {
  const menu = document.getElementById('ctxmenu'); menu.innerHTML = '';
  if (target.type === 'col') {
    const col = target.col;
    menu.innerHTML = '<div class="ctx-hdr">COLUMN: '+escH(col)+'</div>';
    addCI(menu, 'Sort A→Z',       () => { sortCol=col; sortDir='asc';  buildSort(); render(); });
    addCI(menu, 'Sort Z→A',       () => { sortCol=col; sortDir='desc'; buildSort(); render(); });
    addCI(menu, 'Clear sort',     () => { sortCol=null; sortedIdx=null; if (typeof _cPersistSort === 'function') _cPersistSort(); render(); });
    addCS(menu);
    addCI(menu, 'Rename…',        () => renameCol(col));
    addCI(menu, 'Insert before…', () => insertCol(col, 'before'));
    addCI(menu, 'Insert after…',  () => insertCol(col, 'after'));
    addCS(menu);
    addCI(menu, 'Move left',      () => moveCol(col, -1));
    addCI(menu, 'Move right',     () => moveCol(col,  1));
    addCS(menu);
    addCI(menu, 'Reset width (auto)', () => { delete colWidths[col]; save(); render(); });
    addCI(menu, 'Hide',               () => { hidden.add(col); focus=null; pending=null; save(); render(); });
    addCS(menu);
    addCI(menu, 'Delete column…', () => deleteCol(col), true);
  } else if (target.type === 'row' || target.type === 'rownum') {
    const di = target.di;
    menu.innerHTML = '<div class="ctx-hdr">'+(di !== undefined ? 'ROW '+(di+1) : 'ROWS')+'</div>';
    if (di !== undefined) {
      // (dev1394) Delete comes first, so it is always the menu's `a` key.
      addCI(menu, 'Delete this row', () => deleteRow(di), true);
      addCS(menu);
      // (dev0785) Download this row's link to yt_media / vm_media / wiki_media,
      // (dev0911) reddit_media, or (dev0912) dl_media for a direct media file on
      // any host. Only offered when _tMediaFolderFor names a folder — the proxy
      // refuses anything else anyway, so a greyed-out-looking item would be noise.
      // (dev1020) The handler lives in d_yt.js, which the public build does not
      // load — without it _dlF is false and the item is simply never offered.
      const _dlF = (typeof _tMediaFolderFor === 'function')
                 && _tMediaFolderFor(data[di] && data[di].link);
      // (dev1021) Plain click skips a row whose file is already on disk (the proxy
      // checks by filename); Alt+click forces the download anyway.
      // (dev1058) YouTube / Vimeo: Download also writes a LosslessCut <name>-proj.llc
      // when the row has labelled segments, and each labelled segment gets its own
      // "✂ Segment only" item (that segment alone; Alt+click refetches).
      if (_dlF) {
        addCI(menu, '⬇ Download → ' + _dlF, ev => tDownloadRowMedia(di, !!(ev && ev.altKey)));
        if ((_dlF === 'yt_media' || _dlF === 'vm_media') && typeof _tLabelledSegs === 'function') {
          _tLabelledSegs(data[di]).forEach((s, si) => addCI(menu,
            '✂ Segment only: ' + s.name + '  (' + s.start + 's, ' + s.dur + 's)',
            ev => tDownloadRowSegment(di, si, !!(ev && ev.altKey))));
        }
        addCS(menu);
      }
      // (dev1187) Open the desktop mediafinder (Images | Videos | History) already
      // searching for this row's species — see tOpenMediaFinder.
      if (!(typeof _isUserMode === 'function' && _isUserMode())) {
        addCI(menu, '🔍 Find images for this row (p)', () => tOpenMediaFinder(di, 'image'));
        addCI(menu, '🎞 Find videos for this row', () => tOpenMediaFinder(di, 'video'));
        addCS(menu);
      }
      // (dev1192) TIB AV-Portal: (re)fill empty title / author / year / length / licence /
      // description / Mode from TIB's open API, and make it a video row (ltype v). For
      // a row added before dev1192 (an ltype 'w' web row) this is the fix. Covers the
      // checked TIB rows too when this row is one of them.
      if (!(typeof _isUserMode === 'function' && _isUserMode())
          && window.isTibLink && window.isTibLink(data[di] && data[di].link)) {
        const _tibChk = [...checkedRows].filter(i => data[i] && window.isTibLink(data[i].link));
        const _tibSet = _tibChk.includes(di) && _tibChk.length > 1 ? _tibChk : [di];
        addCI(menu, '\u{1F393} TIB: fill info' + (_tibSet.length > 1 ? ' \u2014 ' + _tibSet.length + ' checked rows' : ' for this row'),
              () => tibRefreshRows(_tibSet));
        addCS(menu);
      }
      // (dev1504) 3D models: fill info, or turn a model's still picture into the model.
      // A local helper adds its own items when it is loaded.
      if (!(typeof _isUserMode === 'function' && _isUserMode()) && data[di]) {
        const _m3 = r => !!(r && window.is3dLink && window.is3dLink(r.link));
        if (_m3(data[di])) {
          const _m3Chk = [...checkedRows].filter(i => _m3(data[i]));
          const _m3Set = _m3Chk.includes(di) && _m3Chk.length > 1 ? _m3Chk : [di];
          if (typeof window._salRowMenu3d === 'function') window._salRowMenu3d(menu, _m3Set);
          addCI(menu, '3D model: fill info' + (_m3Set.length > 1 ? ' — ' + _m3Set.length + ' checked rows' : ' for this row'),
                () => _fetch3dForNewRows(_m3Set.map(i => data[i])));
          addCS(menu);
        } else if (window.get3dThumbId && window.get3dThumbId(data[di].link)) {
          addCI(menu, '3D model: show it instead of this picture', () => m3dUseModel(di)); addCS(menu);
        }
      }
      // (dev1252) Flickr: fill this row (or the checked Flickr rows) again from Flickr:
      // best-size link, empty title / author / date, and the facts (tags, album, place,
      // licence) under the ftext divider when the ftext is empty or still the plain
      // description. Edited text is left alone. See flickrRefreshRows.
      if (!(typeof _isUserMode === 'function' && _isUserMode())
          && data[di] && (_flickrPhotoId(data[di].link) || _flickrPhotoId(data[di].linkpage))) {
        const _flChk = [...checkedRows].filter(i => data[i] && (_flickrPhotoId(data[i].link) || _flickrPhotoId(data[i].linkpage)));
        const _flSet = _flChk.includes(di) && _flChk.length > 1 ? _flChk : [di];
        addCI(menu, '\u{1F4F7} Flickr: fill info' + (_flSet.length > 1 ? ' \u2014 ' + _flSet.length + ' checked rows' : ' for this row'),
              () => flickrRefreshRows(_flSet));
        addCS(menu);
      }
      // (dev0851) A MakeCard row (image + <hr> + text) can be exported back to
      // the standalone .html the .ahk used to write, image re-inlined as base64.
      if (typeof makeCardRowIsCard === 'function' && makeCardRowIsCard(data[di])) {
        addCI(menu, '🃏 Card .html (image inlined)', () => makeCardExportRow(di)); addCS(menu);
      }
      // (dev0961) Fetch this row's YouTube caption track and run a local Ollama
      // summary over it into ytsummaries/ (see ytt.js + proxy /ytt/run). Minutes,
      // not seconds, which is why it is a deliberate menu pick and not a key: the
      // progress toast IS the feature. Offered only for a YouTube link, because
      // step 1 is YouTube's OWN caption API; every other host waits on the whisper
      // path. Reading a finished one is the z key.
      // (dev0987) BRIEF = TsumBrief.py: main point + 1-3 bullets + the transcript, no
      // timestamps, ~1 min a row instead of ~7. Offered for the CHECKED rows when
      // two or more YouTube rows are checked, and for this row on its own.
      if (typeof yttRunBriefRows === 'function') {
        const _yChk = [...checkedRows].filter(i => data[i] && yttVideoId(data[i].link));
        if (_yChk.length >= 2) {
          addCI(menu, 'Brief summary — ' + _yChk.length + ' checked rows', () => yttRunBriefRows(_yChk));
          // (dev1024) Transcript only (no AI summary) — seconds a row. (dev1129) Captions
          // only, retried; whisper (speech recognition on the audio) is its own pick.
          if (typeof yttRunTranscriptRows === 'function') {
            addCI(menu, 'Transcribe only — ' + _yChk.length + ' checked rows', () => yttRunTranscriptRows(_yChk));
            addCI(menu, 'Transcript — whisper — ' + _yChk.length + ' checked rows', () => yttRunTranscriptRows(_yChk, { whisper: true }));
          }
          if (!yttVideoId(data[di] && data[di].link)) addCS(menu);
        }
      }
      if (typeof yttVideoId === 'function' && yttVideoId(data[di] && data[di].link)) {
        const _yUid = String((data[di] && data[di].UID) || '');
        const _yHave = window._yttHave && window._yttHave[_yUid];
        if (_yHave && _yHave.brief) {
          addCI(menu, 'Read brief (z)', () => yttShowText(_yUid, 'brief'));
          addCI(menu, 'Brief summary AGAIN', () => yttRunRow(di, true, '', 'Brief'));
        } else {
          addCI(menu, 'Brief summary (fast)', () => yttRunRow(di, false, '', 'Brief'));
        }
        if (_yHave && _yHave.summary) {
          addCI(menu, 'Read summary (z)', () => yttShowText(_yUid, 'summary'));
          addCI(menu, 'Transcribe & summarise AGAIN', () => yttRunRow(di, true));
        } else {
          addCI(menu, 'Transcribe & summarise', () => yttRunRow(di, false));
        }
        if (typeof yttRunTranscriptRows === 'function') {
          // (dev1025) No "add to ftext": the transcript stays in ytsummaries/, and Ctrl+E
          // on the focused row edits it there.
          // (dev1129) A failed caption fetch no longer falls back to whisper: the row gets
          // the TranscriptFailed chip, and these two are the ways on from it.
          if (_yHave && _yHave.transcript) {
            addCI(menu, 'Read transcript', () => yttShowText(_yUid, 'transcript'));
          } else {
            const _yFailed = typeof yttRowFailed === 'function' && yttRowFailed(data[di]);
            addCI(menu, _yFailed ? 'Transcript — retry download' : 'Transcribe only', () => yttRunTranscriptRows([di]));
            addCI(menu, 'Transcript — whisper', () => yttRunTranscriptRows([di], { whisper: true }));
          }
        }
        addCS(menu);
      }
      // (dev0964) The whole "To transcribe" queue, serially. Deliberately NOT gated
      // on THIS row being YouTube: it is a screen-level action that merely lives in the
      // row menu. Offered only when something is actually queued, so the menu does not
      // carry a permanently dead item. yttRunQueue confirms before it starts - it is
      // rows x minutes and it holds the iGPU throughout.
      if (typeof yttQueueRows === 'function') {
        const _yQ = yttQueueRows().length;
        if (_yQ) {
          // (dev1024) Relabelled: this is the FULL summary for rows tagged "To transcribe",
          // not a transcript — "Transcribe all 1 queued" read as the latter.
          addCI(menu, 'Summarise all ' + _yQ + ' tagged “To transcribe”…', () => yttRunQueue());
          addCS(menu);
        }
      }
      addCI(menu, 'Insert row above', () => insertRow(di));
      addCI(menu, 'Insert row below', () => insertRow(di+1));
      addCS(menu);
      addCI(menu, checkedRows.has(di) ? 'Uncheck' : 'Check', () => { if(checkedRows.has(di))checkedRows.delete(di);else checkedRows.add(di); render(); });
    }
    if (checkedRows.size > 0) { addCS(menu); addCI(menu, 'Delete '+checkedRows.size+' checked…', () => deleteChecked(), true); }
    _ctxAddKeys(menu);
  }
  menu.classList.add('open');
  const mh = menu.children.length * 32;
  menu.style.left = Math.min(x, window.innerWidth-200-8)+'px';
  menu.style.top  = Math.min(y, window.innerHeight-mh-8)+'px';
}
// (dev1021) The click event is now forwarded to fn. Every existing handler takes no
// argument and is unaffected; it lets a handler read modifiers (Alt+click to force).
function addCI(menu, label, fn, danger) { const d=document.createElement('div'); d.className='ctx-item'+(danger?' red':''); d.textContent=label; d.addEventListener('click',ev=>{closeCtx();fn(ev);}); menu.appendChild(d); }
function addCS(m) { const s=document.createElement('div'); s.className='ctx-sep'; m.appendChild(s); }
// (dev1394) The row menu's keys, left hand: a s d f g, then q w e r t, x c v b, in
// menu order. p and z are left out because some labels end in "(p)" or "(z)", the T
// key for the same thing; with the menu open that letter picks that entry.
const _CTX_KEYS = 'asdfgqwertxcvb';
function _ctxAddKeys(menu) {
  [...menu.querySelectorAll('.ctx-item')].forEach((d, i) => {
    const k = _CTX_KEYS[i] || '';
    const own = /\(([a-z])\)$/.exec(d.textContent);
    if (k) d.dataset.key = k;
    if (own) d.dataset.key2 = own[1];
    const s = document.createElement('span');
    s.className = 'ctx-key'; s.textContent = k;
    d.prepend(s);
  });
}
// Called first by the window key listener near the top of this file. While the row
// menu is open it owns every plain key; true = handled.
function _ctxMenuKey(e) {
  const m = document.getElementById('ctxmenu');
  if (!m || !m.classList.contains('open') || !m.querySelector('.ctx-key')) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key === 'Escape') { closeCtx(); return true; }
  if (e.key.length !== 1) return false;
  if (e.repeat || e.shiftKey) return true;
  const k = e.key.toLowerCase();
  const hit = /^[a-z]$/.test(k)
    && (m.querySelector('[data-key="' + k + '"]') || m.querySelector('[data-key2="' + k + '"]'));
  if (hit) hit.click();
  return true;
}
function closeCtx() { document.getElementById('ctxmenu').classList.remove('open'); }
document.addEventListener('pointerdown', e => { const m=document.getElementById('ctxmenu'); if(m.classList.contains('open')&&!m.contains(e.target)) closeCtx(); }, true);

// Column / Row operations
function renameCol(col) { const nk=prompt('Rename "'+col+'" to:',col); if(!nk||nk===col)return; if(cols.includes(nk)){alert('"'+nk+'" exists.');return;} cols[cols.indexOf(col)]=nk; data.forEach(r=>{r[nk]=r[col]!==undefined?String(r[col]):'';delete r[col];}); if(hidden.has(col)){hidden.delete(col);hidden.add(nk);} if(colWidths[col]!==undefined){colWidths[nk]=colWidths[col];delete colWidths[col];} save();render(); }
function insertCol(col, where) { const nk=prompt('New column name:'); if(!nk||!nk.trim())return; if(cols.includes(nk)){alert('"'+nk+'" exists.');return;} const i=cols.indexOf(col); cols.splice(where==='after'?i+1:i,0,nk); data.forEach(r=>{if(r[nk]===undefined)r[nk]='';}); save();render(); }
function moveCol(col, dir) { const vc=visCols(),vi=vc.indexOf(col),ni=vi+dir; if(ni<0||ni>=vc.length)return; const ci=cols.indexOf(col),ci2=cols.indexOf(vc[ni]); [cols[ci],cols[ci2]]=[cols[ci2],cols[ci]]; save();render(); }
function deleteCol(col) { if(!confirm('Delete "'+col+'" from ALL rows?'))return; cols=cols.filter(c=>c!==col); hidden.delete(col); data.forEach(r=>delete r[col]); save();render(); }
function insertRow(at) { const r={}; cols.forEach(k=>r[k]=''); let mx=0; data.forEach(rr=>{const n=parseInt(rr.UID||'0',10);if(n>mx)mx=n;}); r.UID=String(mx+1); const now=isoNow(); r.DateAdded=now; r.DateModified=now; data.splice(at,0,r); save();buildSort();render(); }
// (dev1291) No confirm: deleted.json keeps the row and Ctrl+Z on T puts it back.
function deleteRow(di) { _salDeleteRows([di]); }
function deleteChecked() { _salDeleteRows([...checkedRows]); }

// (dev1020) The T-row "Download -> <folder>" handler moved to d_yt.js, a
// dev-only file that is not part of the published site and is not in this repo.
// The context-menu item that calls it is guarded on the function existing.

// (dev0580) Shift+T in the Table screen: insert a new empty TEXT row at grid
// cell 1a. The row currently holding 1a is the anchor — the new row takes UID
// "<anchorUID>_t", ltype 't', cell '1a', and is spliced immediately above the
// anchor in data order (under the default UID-desc sort, parseFloat ties
// "935_t" with "935" and the stable sort keeps it directly above). Every
// occupied cell shifts down one slot within the CURRENT grid layout; rows past
// the layout's last cell fall off the grid (cell cleared) without warning.
function tInsertTextRowAboveCellA() {
  const ai = data.findIndex(r => r && !r._salMeta && String(r.cell) === '1a');
  if (ai < 0) { toast('No row with cell 1a — fill a grid first (m)', 2200); return; }
  const anchor = data[ai];
  const now = isoNow();

  // (dev0586) Redistribute occupants within the CURRENT grid layout — do NOT
  // force a 5×5. `order` is the active layout's cell list in reading order
  // (4×4, portrait, and the 17/19 specials all supported); occupants slot in
  // consecutively starting at cell 2 (slot 0 = the first cell, taken by the new
  // text row). dev0585 fixed the hardcoded-5×5 bump (blank 2a/3a/4a on a 4×4)
  // but still resized to 5×5; this keeps the grid at its current size (e.g.
  // 16 → 4×4). Cells outside the current layout (stale assignments) keep their
  // data order and slot in after the layout's cells.
  const curLayout = (typeof _gridCurrentLayout === 'function') ? _gridCurrentLayout() : 'square';
  const curGsize  = (typeof _gridGsize === 'number') ? _gridGsize : 5;
  const cellSpecs = (typeof _gridCellList === 'function') ? _gridCellList(curGsize, curLayout) : [];
  const order = cellSpecs.map(s => s.cs);
  const curPos = new Map(order.map((cs, i) => [cs, i]));
  const occupants = data
    .map((r, i) => ({ r, i }))
    .filter(o => o.r && !o.r._salMeta && o.r.cell)
    .sort((a, b) => {
      const pa = curPos.has(a.r.cell) ? curPos.get(a.r.cell) : 1e9 + a.i;
      const pb = curPos.has(b.r.cell) ? curPos.get(b.r.cell) : 1e9 + b.i;
      return pa - pb;
    });
  let bumped = 0, dropped = 0;
  occupants.forEach((o, i) => {
    const ni = i + 1;                     // slot 0 (first cell) goes to the new text row
    if (ni >= order.length) { o.r.cell = ''; dropped++; }
    else { o.r.cell = order[ni]; bumped++; }
  });

  const nr = {};
  cols.forEach(k => nr[k] = '');
  nr.UID   = String(anchor.UID) + '_t';
  nr.ltype = 't';
  nr.cell  = order[0] || '1a';   // first cell of the current layout (always '1a')
  nr.show  = '1';           // grid renders only show===undefined/'1' rows
  nr.DateAdded = now; nr.DateModified = now;
  data.splice(ai, 0, nr);

  // (dev0586) Keep the CURRENT layout & size — Shift+T is a T-cell op, so force
  // T-source display so the row.cell reassignments above render (a stale C
  // config would ignore them), but preserve the grid's existing shape.
  if (!metaRow) metaRow = { _salMeta: true };
  _gridSource = 'T';
  metaRow._salLayout = curLayout;
  metaRow._salGsize = curGsize;
  if (typeof _gridGsize !== 'undefined' && _gridGsize !== curGsize) {
    _gridGsize = curGsize;
    if (typeof _gridApplyContainerCSS === 'function') _gridApplyContainerCSS();
  }

  save(); buildSort(); render();

  // Focus the new row + sync the UID badge.
  const di = data.indexOf(nr);
  const vi = sortedIdx ? sortedIdx.indexOf(di) : di;
  if (vi >= 0) {
    focus = { r: vi, c: 0 };
    render();
    if (typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(vi);
  }
  if (typeof window.setLastUID === 'function') window.setLastUID(nr.UID);
  const gl = (typeof _gridLayoutLabel === 'function') ? _gridLayoutLabel(curLayout, curGsize) : (curGsize + '×' + curGsize);
  toast('✓ New text row #' + nr.UID + ' → cell ' + nr.cell + '\n'
    + bumped + ' cell(s) bumped' + (dropped ? ' · ' + dropped + ' pushed off the grid' : '') + ' · grid ' + gl, 2600);
}

// Bulk popup
function openPopup() {
  const vc=visCols(),col=vc[pending.c],count=pending.r2-pending.r1+1;
  document.getElementById('ptitle').textContent = 'Bulk set "'+col+'"';
  document.getElementById('psub').textContent   = count+' row'+(count>1?'s':'')+' selected'+(sortCol?' · sorted by "'+sortCol+'"':'');
  document.getElementById('val').value = '';
  document.getElementById('overlay').classList.add('open');
  setTimeout(() => document.getElementById('val').focus(), 60);
}
function closePopup(clearSel) { document.getElementById('overlay').classList.remove('open'); if(clearSel)pending=null; render(); }
function doApply(r1, r2) {
  const vc  = visCols();
  const col = vc[pending.c];
  const val = document.getElementById('val').value;
  for (let vi = r1; vi <= r2; vi++) {
    const di = vr(vi);
    if (di < 0 || di >= data.length) continue;
    data[di][col] = val;
  }
  save();
}
function applyPopup()    { if(!pending){closePopup(true);return;} doApply(pending.r1,pending.r2); focus={r:pending.r2,c:pending.c}; pending=null; closePopup(false); }
function applyAllPopup() { if(!pending){closePopup(true);return;} doApply(0,data.length-1); focus={r:0,c:pending.c}; pending=null; closePopup(false); }
document.getElementById('applyBtn').addEventListener('click',    applyPopup);
document.getElementById('applyAllBtn').addEventListener('click', applyAllPopup);
document.getElementById('cancelBtn').addEventListener('click',   () => closePopup(true));
document.getElementById('val').addEventListener('keydown', e => { if(e.key==='Enter'){e.preventDefault();applyPopup();} if(e.key==='Escape')closePopup(true); });
document.getElementById('overlay').addEventListener('click', e => { if(e.target===document.getElementById('overlay'))closePopup(true); });

// Hamburger menu
const hmBtn=document.getElementById('hmBtn'), hmPanel=document.getElementById('hmPanel');
function openHM()  { 
  const r = hmBtn.getBoundingClientRect();
  // (zip0155) In user mode, the toolbar is display:none so hmBtn has zero
  // dimensions. Position the panel near the top-left of the viewport
  // instead of (0,0+6). Detect "hidden hmBtn" by checking for zero size.
  if (r.width === 0 && r.height === 0) {
    hmPanel.style.top  = '12px';
    hmPanel.style.left = '12px';
  } else {
    hmPanel.style.top  = (r.bottom + 6) + 'px';
    hmPanel.style.left = Math.min(r.left, window.innerWidth - 250) + 'px';
  }
  // (dev0554) "Message to Webmaster" is offered only to signed-in visitors —
  // reveal it each time the menu opens based on the current salAuth state.
  const _wm = document.getElementById('hm-webmaster');
  if (_wm) _wm.style.display = (window.salAuth && window.salAuth.loggedIn()) ? '' : 'none';
  hmPanel.classList.add('open');
  // Add keyboard handler when menu opens
  document.addEventListener('keydown', hmKeyHandler, true);
}
function closeHM() { 
  hmPanel.classList.remove('open'); 
  document.removeEventListener('keydown', hmKeyHandler, true);
}
function toggleHM(){
  // (dev0316) In user mode the menu opens via the top-left #userHmBtn and
  // is CSS-filtered to Slideshow + Help only (push/load/settings/folder/
  // dictionary all hidden). The dev0315 unconditional no-op was too
  // aggressive — it broke the slideshow launcher the user wanted in user
  // mode. The bare M-key hotkey is still blocked in vp.js _executeHotkey,
  // so this only opens via an explicit button tap.
  hmPanel.classList.contains('open') ? closeHM() : openHM();
}

// Keyboard handler for menu items
function hmKeyHandler(e) {
  if (!hmPanel.classList.contains('open')) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { e.preventDefault(); closeHM(); return; }
  if (k === 'f') { e.preventDefault(); closeHM(); pickFolder(); return; }
  if (k === 'w') { e.preventDefault(); closeHM(); if (typeof window._showShareableMenu === 'function') window._showShareableMenu(); return; }
  if (k === 's') { e.preventDefault(); closeHM(); openSettings(); return; }
  if (k === 'h') { e.preventDefault(); closeHM(); openHelp(); return; }
  if (k === 'm') {
    // Only actionable when the item is visible (signed in); ignore otherwise.
    const wm = document.getElementById('hm-webmaster');
    if (wm && wm.style.display !== 'none') { e.preventDefault(); closeHM(); openWebmasterMessage(); }
    return;
  }
}

hmBtn.addEventListener('click', e => { e.stopPropagation(); toggleHM(); });
// (zip0234) In-grid hamburger button — same panel, for user/mobile where
// #toolbar (and thus #hmBtn) is hidden. openHM() positions the panel at
// top:12px/left:12px when #hmBtn has zero size, which matches this button.
const _gridHmBtn = document.getElementById('gridHmBtn');
if (_gridHmBtn) _gridHmBtn.addEventListener('click', e => { e.stopPropagation(); toggleHM(); });
// (dev0316) User-mode top-left hamburger. Same panel, CSS hides every dev
// item in user mode so what remains is essentially the Slideshow launcher
// (plus Help). Position-wise this is what #hmBtn used to give devs — the
// toolbar is hidden in user mode so we need a dedicated button.
const _userHmBtn = document.getElementById('userHmBtn');
if (_userHmBtn) _userHmBtn.addEventListener('click', e => { e.stopPropagation(); toggleHM(); });
document.addEventListener('pointerdown', e => {
  if (!hmPanel.classList.contains('open')) return;
  if (hmPanel.contains(e.target)) return;
  if (e.target === hmBtn || e.target === _gridHmBtn || e.target === _userHmBtn) return;
  // Span children of the user-mode hamburger button also count as the button.
  if (_userHmBtn && _userHmBtn.contains(e.target)) return;
  closeHM();
}, true);

document.getElementById('hm-setfolder').addEventListener('click', async () => { closeHM(); await pickFolder(); });
// (dev0360) Welcome Menu — back to the welcome / shareable menu to pick a
// different grid or item. Shown in user mode (id not in the user-mode hide list).
document.getElementById('hm-changesel')?.addEventListener('click', () => {
  closeHM();
  if (typeof window._showShareableMenu === 'function') window._showShareableMenu();
  else if (typeof toast === 'function') toast('Menu not available', 1500);
});
document.getElementById('hm-settings').addEventListener('click', () => { closeHM(); openSettings(); });
document.getElementById('hm-help').addEventListener('click', () => { closeHM(); openHelp(); });
document.getElementById('hm-webmaster')?.addEventListener('click', () => { closeHM(); openWebmasterMessage(); });

// (dev0554) Message to Webmaster — any signed-in visitor sends a private note
// to the site owner via sal-api POST /messages (kind:general). Purely additive:
// the menu item is hidden unless salAuth reports a live session, and a failed
// send just shows an inline error (never blocks browsing).
function openWebmasterMessage() {
  const A = window.salAuth;
  if (!A || !A.loggedIn()) {
    if (typeof toast === 'function') toast('Please sign in first (Welcome Menu).', 2200);
    return;
  }
  const old = document.getElementById('wmMsgModal');
  if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'wmMsgModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:9999997;background:rgba(0,0,0,0.7);'
    + 'display:flex;align-items:center;justify-content:center;font-family:monospace;';
  modal.innerHTML = `
    <div style="background:#0d0d1e;border:2px solid #4af;border-radius:10px;padding:20px 24px;
                min-width:420px;max-width:560px;color:#eee;box-shadow:0 12px 40px rgba(0,0,0,0.9);">
      <div style="display:flex;align-items:center;margin-bottom:12px;">
        <h2 style="margin:0;font-size:16px;color:#8ef;flex:1;">✉ Message to Webmaster</h2>
        <button id="wmMsgClose" style="background:none;border:1px solid #555;color:#aaa;
                padding:3px 9px;border-radius:5px;cursor:pointer;font-family:monospace;">✕</button>
      </div>
      <div style="color:#9ab;font-size:11px;margin-bottom:10px;line-height:1.4;">
        Send a private note to the site owner. Your sign-in email travels with it so he can reply.
      </div>
      <textarea id="wmMsgText" maxlength="4000" placeholder="Type your message…"
                style="width:100%;height:140px;box-sizing:border-box;background:#111;border:1px solid #345;
                       border-radius:6px;color:#eee;font-family:monospace;font-size:13px;padding:10px;resize:vertical;"></textarea>
      <div style="display:flex;align-items:center;margin-top:12px;">
        <span id="wmMsgStatus" style="flex:1;color:#888;font-size:11px;"></span>
        <button id="wmMsgSend" style="background:#1a6;border:none;color:#fff;padding:7px 18px;border-radius:6px;
                cursor:pointer;font-family:monospace;font-size:13px;font-weight:bold;">Send</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  const ta = modal.querySelector('#wmMsgText');
  const sendBtn = modal.querySelector('#wmMsgSend');
  const statusEl = modal.querySelector('#wmMsgStatus');
  const close = () => modal.remove();
  modal.querySelector('#wmMsgClose').onclick = close;
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  setTimeout(() => ta.focus(), 30);
  function doSend() {
    const body = (ta.value || '').trim();
    if (!body) { statusEl.style.color = '#fc8'; statusEl.textContent = 'Nothing to send yet.'; return; }
    sendBtn.disabled = true; statusEl.style.color = '#888'; statusEl.textContent = 'Sending…';
    A.postMessage(body, { kind: 'general' }).then(d => {
      if (d && d.error) {
        sendBtn.disabled = false; statusEl.style.color = '#f88';
        statusEl.textContent = 'Send failed: ' + d.error + (d.detail ? '' : '');
      } else {
        statusEl.style.color = '#8f8'; statusEl.textContent = 'Sent — thank you!';
        if (typeof toast === 'function') toast('Message sent to webmaster.', 2000);
        setTimeout(close, 900);
      }
    });
  }
  sendBtn.onclick = doSend;
  ta.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSend(); }
  });
}
window.openWebmasterMessage = openWebmasterMessage;

// ── Settings modal (zip0124) ───────────────────────────────────────────────
// Persistent prefs stored in localStorage under 'ml-settings'. Currently:
//   ytPrivacy: 'normal' (default, signed-in session works) | 'nocookie'
//              (privacy-enhanced; for production deploys to GitHub Pages etc.)
// New settings can be added here; each one is read by the consuming module
// via window.getSetting(key).
window.getSetting = function(key) {
  try {
    const s = JSON.parse(localStorage.getItem('ml-settings') || '{}');
    return s[key];
  } catch(_) { return undefined; }
};
window.setSetting = function(key, val) {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('ml-settings') || '{}'); } catch(_) {}
  s[key] = val;
  try { localStorage.setItem('ml-settings', JSON.stringify(s)); } catch(_) {}
};

// (dev0598) "Fun keys" switch. When ON (the default), viewers on the public site
// (Gu / slam.com) get a harmless extra set of grid keys that are otherwise dev-only:
//   [ ]  whole-grid magnify · Ctrl+[ ]  per-cell magnify (hovered cell) ·
//   z / Shift+Z  zoom reset / restore · r  moving-cells conveyor · f  FallCells.
// None of these write c.json — they only tweak this browser's live view. Genuinely
// data-editing keys (Ctrl+V paste-source, Ctrl+B buffer, -/+ preroll, resize digits)
// are NEVER exposed by this switch. Turn it off if it misbehaves:
//   window.guFunKeys(false)   (or setSetting('guFunKeys', false)); window.guFunKeys() toggles.
window._guFunKeysOn = function() { return window.getSetting('guFunKeys') !== false; };
window.guFunKeys = function(on) {
  const next = (on === undefined) ? !window._guFunKeysOn() : !!on;
  window.setSetting('guFunKeys', next);
  if (typeof toast === 'function') toast('Fun grid keys ' + (next ? 'ON' : 'OFF'), 1400);
  return next;
};

function openSettings() {
  // Remove any existing
  const old = document.getElementById('settingsModal');
  if (old) old.remove();

  const ytPrivacy = window.getSetting('ytPrivacy') || 'normal';

  const modal = document.createElement('div');
  modal.id = 'settingsModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:9999997;background:rgba(0,0,0,0.7);'
    + 'display:flex;align-items:center;justify-content:center;font-family:monospace;';
  modal.innerHTML = `
    <div style="background:#0d0d1e;border:2px solid #4af;border-radius:10px;padding:20px 24px;
                min-width:420px;max-width:560px;color:#eee;box-shadow:0 12px 40px rgba(0,0,0,0.9);">
      <div style="display:flex;align-items:center;margin-bottom:14px;">
        <h2 style="margin:0;font-size:16px;color:#8ef;flex:1;">⚙ Settings</h2>
        <button id="settingsClose" style="background:none;border:1px solid #555;color:#aaa;
                padding:3px 9px;border-radius:5px;cursor:pointer;font-family:monospace;">✕</button>
      </div>

      <fieldset style="border:1px solid #333;border-radius:6px;padding:12px 14px;margin-bottom:14px;">
        <legend style="color:#8ef;font-size:12px;padding:0 6px;">YouTube embed mode</legend>
        <label style="display:block;cursor:pointer;margin-bottom:8px;">
          <input type="radio" name="ytPrivacy" value="normal"${ytPrivacy==='normal'?' checked':''} style="margin-right:8px;">
          <span style="color:#cfc;font-weight:bold;">Normal (youtube.com)</span> — recommended for development.
          <div style="color:#888;font-size:11px;margin:2px 0 0 22px;line-height:1.4;">
            Embeds use youtube.com so your signed-in browser session is visible to the iframe.
            Bot-detection rarely fires. Use this when working locally.
          </div>
        </label>
        <label style="display:block;cursor:pointer;">
          <input type="radio" name="ytPrivacy" value="nocookie"${ytPrivacy==='nocookie'?' checked':''} style="margin-right:8px;">
          <span style="color:#fca;font-weight:bold;">Privacy-enhanced (youtube-nocookie.com)</span> — for production.
          <div style="color:#888;font-size:11px;margin:2px 0 0 22px;line-height:1.4;">
            No cookies set, no session shared. Use when deploying to GitHub Pages or
            a public host where users won't have your YouTube login. May trigger
            bot-detection more often during heavy use.
          </div>
        </label>
        <div style="color:#777;font-size:10px;margin-top:10px;font-style:italic;">
          Change takes effect the next time a video player is created (close & reopen E or V).
        </div>
      </fieldset>

      <div style="text-align:right;">
        <button id="settingsSave" style="background:#0a3052;border:1px solid #4af;color:#8ef;
                padding:6px 18px;border-radius:5px;cursor:pointer;font-family:monospace;font-size:13px;">
          Save & Close
        </button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  function close() { modal.remove(); }
  modal.querySelector('#settingsClose').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  modal.querySelector('#settingsSave').addEventListener('click', () => {
    const choice = modal.querySelector('input[name="ytPrivacy"]:checked');
    if (choice) window.setSetting('ytPrivacy', choice.value);
    toast('⚙ Settings saved', 1200);
    close();
  });

  // Esc to close (use direct keydown, since the global Esc-toggle won't help
  // here — modal has no input focus to blur).
  function escClose(e) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      document.removeEventListener('keydown', escClose, true);
      close();
    }
  }
  document.addEventListener('keydown', escClose, true);
}

// Toolbar download button — tries FSA, then browser download
// (dev0353) Save ml.json button removed (data auto-saves on every change).
// Guarded so the now-absent #dlBtn doesn't throw.
document.getElementById('dlBtn')?.addEventListener('click', async () => {
  const payload = [buildMeta()].concat(data);
  const ok = await writeFileToDisk('ml.json', payload);
  if (!ok) { const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}); const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='ml.json';document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(a.href); }
});
document.getElementById('showAllBtn').addEventListener('click', () => { hidden.clear(); save(); render(); });

// Populate Cells: assign 1a-5e to visible rows only; clear cell on invisible rows
// Fill P/S — detect portrait/landscape orientation
// (dev0514) The orientation column is now 'Mode' (L/P/S/X). Prefer it; fall back to
// the legacy 'P/S'/'Portrait' names if a not-yet-migrated file is loaded; else create.
function getModeCol() {
  if (cols.includes('Mode'))     return 'Mode';
  if (cols.includes('P/S'))      return 'P/S';
  if (cols.includes('Portrait')) return 'Portrait';
  cols.push('Mode'); data.forEach(r => { if(r['Mode']===undefined) r['Mode']=''; });
  return 'Mode';
}
// Back-compat alias for any caller still referencing the old name.
function getPSCol() { return getModeCol(); }
async function fetchWithTimeout(url, ms, opts) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, Object.assign({}, opts, {signal: ctrl.signal})); clearTimeout(tid); return r; }
  catch(e) { clearTimeout(tid); return null; }
}
async function getImageDims(url) {
  return new Promise(res => {
    const img = new Image(); // no crossOrigin — we only need naturalWidth/Height, not pixel data
    const t = setTimeout(() => res(null), 8000);
    img.onload  = () => { clearTimeout(t); res({w:img.naturalWidth, h:img.naturalHeight}); };
    img.onerror = () => { clearTimeout(t); res(null); };
    img.src = url;
  });
}
// (dev0343) Probe a direct video file (mp4/webm/mov/…) for its pixel dimensions
// by loading only metadata. No CORS needed — videoWidth/Height are exposed even
// cross-origin. Works for http(s) and blob: (disk) URLs.
async function getVideoDims(url) {
  return new Promise(res => {
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true;
    let done = false;
    const finish = (val) => {
      if (done) return; done = true;
      clearTimeout(t);
      try { v.removeAttribute('src'); v.load(); } catch(e) {}
      res(val);
    };
    const t = setTimeout(() => finish(null), 9000);
    v.onloadedmetadata = () => finish(v.videoWidth && v.videoHeight ? {w:v.videoWidth, h:v.videoHeight} : null);
    v.onerror = () => finish(null);
    v.src = url;
  });
}
async function getOEmbedDims(url) {
  try {
    let ep;
    if (/vimeo\.com/i.test(url))               ep = 'https://vimeo.com/api/oembed.json?url=';
    else if (/youtu\.be|youtube\.com/i.test(url)) ep = 'https://www.youtube.com/oembed?format=json&url=';
    else return null;
    const r = await fetchWithTimeout(ep + encodeURIComponent(url), 7000);
    if (!r || !r.ok) return null;
    const j = await r.json();
    if (j.thumbnail_width && j.thumbnail_height) return {w:j.thumbnail_width, h:j.thumbnail_height};
    if (j.width && j.height) return {w:j.width, h:j.height};
  } catch(e) {}
  return null;
}
document.getElementById('fillPSBtn').addEventListener('click', async () => {
  const MODE_COL = getModeCol();
  // (dev0343) Process EVERY row, not just rows with a link — text/html/quiz rows
  // (no media link) must be stamped 'X' (n/a) rather than left blank/stale.
  const rows = data;
  if (!rows.length) { toast('No rows.'); return; }

  // (dev0506) YouTube is EXCLUDED from Fill Mode — its oEmbed thumbnail is always 16:9
  // (so even Shorts measure landscape) and yt-dlp's real W×H is now bot-walled, so
  // both mislead. YouTube orientation is the Mode source of truth instead: set at
  // import (/shorts/ → Mode=P) or via the E `s` hotkey. This pass therefore leaves
  // every YouTube row's Mode untouched and never calls the proxy. (dev0514) Measured
  // media classify L/P/S via orientFromDims (~5% of square → S).
  toast('\u{21ec}\u{21CC} Filling Mode\u2026 0/' + rows.length, 10000);
  let done = 0, changed = 0;
  for (const row of rows) {
    const link = String(row.link || '');
    const kind = rowMediaKind(row);   // 'video' | 'image' | 'other'
    const prev = rowMode(row);        // canonical letter (maps any legacy 0/1)
    let ps;
    if (kind === 'other') {
      ps = 'X';                       // teXt / html / quiz / non-media -> n/a
    } else if (/youtu\.be|youtube\.com/i.test(link)) {
      ps = prev;                      // (dev0506) YouTube — leave Mode as-is (manual / import)
    } else if (window.isInstagramLink && window.isInstagramLink(link) && /\/reel\//i.test(link)) {
      ps = 'P';                       // IG Reels are portrait by definition
    } else if (/vimeo\.com/i.test(link)) {
      const dims = await getOEmbedDims(link);
      ps = dims ? orientFromDims(dims.w, dims.h) : '';
    } else if (window.isDirectVideoLink && window.isDirectVideoLink(link)) {
      const dims = await getVideoDims(link);
      ps = dims ? orientFromDims(dims.w, dims.h) : '';
    } else if (kind === 'image') {
      const dims = await getImageDims(link);
      ps = dims ? orientFromDims(dims.w, dims.h) : '';
    } else {
      ps = '';                        // media we can't measure (e.g. IG post) -> leave for retry
    }
    // Don't clobber a previously-good orientation with a transient measurement
    // failure: keep any existing L/P/S letter if this pass came up blank. Blank is
    // distinct from 'X' (which means definitively n/a — text/html/quiz).
    if (ps === '' && (prev === 'L' || prev === 'P' || prev === 'S')) ps = prev;
    if (prev !== ps) { row[MODE_COL] = ps; changed++; }
    done++;
    if (done % 3 === 0 || done === rows.length)
      toast('Filling Mode\u2026 '+done+'/'+rows.length+' ('+changed+' changed)', 10000);
    await new Promise(r => setTimeout(r, 0));
  }
  save(); render();
  toast('\u2713 Fill Mode done: '+changed+' updated of '+done+'\n(col: '+MODE_COL+')', 5000);
});

// Fill Mpix — megapixels for images, V for videos
document.getElementById('fillMpixBtn').addEventListener('click', async () => {
  const rows = data.filter(r => r.link);
  if (!rows.length) { toast('No rows with links.'); return; }
  toast('📐 Filling Mpix… 0/' + rows.length, 10000);
  let done = 0, changed = 0;
  for (const row of rows) {
    const link = row.link || '';
    const isVid = isVideoRow(row);
    let mpix = '';
    if (isVid) {
      mpix = 'V';
    } else {
      const dims = await getImageDims(link);
      if (dims && dims.w > 0 && dims.h > 0) {
        const mp = (dims.w * dims.h) / 1_000_000;
        mpix = mp >= 0.1 ? mp.toFixed(1) : mp.toFixed(2);
      } else {
        mpix = 'X';
      }
    }
    if (String(row.MPix||'') !== mpix) { row.MPix = mpix; changed++; }
    done++;
    if (done % 3 === 0 || done === rows.length)
      toast('📐 Filling Mpix… '+done+'/'+rows.length+' ('+changed+' changed)', 10000);
    await new Promise(r => setTimeout(r, 0));
  }
  save(); render();
  toast('✓ Fill Mpix done: '+changed+' updated of '+done+' checked', 4000);
});

// ══════════════════════════════════════════════════════════════════════════════
// SAVE FTEXT IMAGES TO DISK
// ══════════════════════════════════════════════════════════════════════════════
// For each visible (filtered) row with ftext and FTLsaved !== '1':
//   1. Parse ftext for <img> tags
//   2. Derive folder name from the URL slug (last path segment of row.link)
//   3. Derive filename from the preceding <h4> caption (sanitized) — or img-N
//   4. fetch() each image; save bytes under jpgs/<slug>/<filename>.<ext>
//   5. Rewrite saved <img> tags to add onerror fallback to local path
//   6. Set FTLsaved: '1' if every image saved, '0' partial, '-1' none.
//
// CORS: many image hosts don't allow cross-origin fetch. Those will be
// reported as failures (not naming errors). Naming errors (illegal chars
// after sanitisation, empty captions, etc.) are collected separately and
// shown in a popup at the end.

// Replace illegal Windows filename chars. ':' → '-', " and curly quotes → '
// strip < > / \ | ? *, collapse whitespace, trim, limit to 200 chars.
function _sanitiseFsName(s) {
  if (!s) return '';
  let out = String(s)
    .replace(/:/g, '-')
    .replace(/["“”„‟]/g, "'")   // straight+curly double quotes → '
    .replace(/[<>\/\\|?*]/g, '')
    .replace(/[\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .trim();
  if (out.length > 200) out = out.slice(0, 200).trim();
  return out;
}

// Derive folder path parts from a row link: [domain, seg1, seg2, ...]
// e.g. https://121clicks.com/inspirations/fenqiang-liu-great-egret-bird-photography/
//   → ['121clicks.com', 'inspirations', 'fenqiang-liu-great-egret-bird-photography']
function _pathPartsFromLink(link) {
  if (!link) return [];
  try {
    const u = new URL(link);
    const parts = [u.hostname, ...u.pathname.split('/').filter(Boolean)];
    return parts.map(p => _sanitiseFsName(decodeURIComponent(p))).filter(Boolean);
  } catch(_) {
    const s = _sanitiseFsName(link.replace(/^https?:\/\//, '').replace(/\/+$/, ''));
    return s ? [s] : [];
  }
}

// Extract extension from image URL, defaulting to .jpg.
// Normalises .jpeg → .jpg.
function _imgExtFromUrl(url) {
  const path = String(url).split(/[?#]/)[0];
  const m = path.match(/\.([a-z0-9]{2,5})$/i);
  if (!m) return 'jpg';
  const ext = m[1].toLowerCase();
  return ext === 'jpeg' ? 'jpg' : ext;
}

// Walk an ftext HTML string and return an ordered list of { imgEl, caption, src, index }
// Caption priority:
//   1.  <figcaption> in parent <figure> or next sibling
//   1b. Per-image preceding heading: <h2-h5> as the STRICT immediate previous
//       sibling of <img>, gated by row-level uniqueness check so we don't tag
//       many images with the same article-level heading. See _perImgPrecedingHeadings.
//   2.  Nearest <p> above OR below (heuristic: 2+ <p>s after img → caption is above)
//   3.  alt attribute, after row-level cleaning — auto-generated "Image N:" prefix
//       stripped and the common trailing suffix shared across every alt in the row
//       (article-name boilerplate) stripped. See _cleanRowAlts.
//   4.  URL basename (filename slug, with hashes/dims stripped)
//   5.  Nearest preceding <h2-h5> heading (loose walk — fallback only)
//   6.  '' (falls back to img-N filename in caller)
// Uses a detached document so we can mutate the tree, then serialize back.
// Captions we never want as a JPG filename — they're section/UI labels, not
// descriptions of the image. Caller treats a matching candidate as "not found"
// and falls through to the next strategy (and ultimately to a URL-basename
// derivation).
const _BAD_CAPTION_RE = /^(image\s+\d+|highly\s+commended|view\s+fullsize|view\s+fullscreen|documentary\s+series|video\s+award|category\s+winner|runner[\s-]?up|advertisement|share|tags?:|related|©|order\s+now|collection\s+\d+)\s*$/i;

// Last-resort caption: derive from the image URL's basename.
// Decodes %xx, swaps + and _ for spaces, drops trailing hex hashes, and
// strips a few site-specific prefixes (e.g. "LowRes-WINNER-BWPA-2026-").
function _captionFromUrl(src) {
  try {
    const u = new URL(src);
    let base = decodeURIComponent(u.pathname.split('/').pop() || '');
    base = base.replace(/\.[^.]+$/, '');                              // drop extension
    base = base.replace(/<[^>]+>/g, '-');                             // <em> etc used as word separators → hyphen
    base = base.replace(/[_-][a-f0-9]{32}(?=[_\-.]|$)/ig, '');       // strip 32-char wp-uploads hash
    base = base.replace(/-\d+x\d+$/i, '');                            // strip trailing -WxH dimensions
    base = base.replace(/^LowRes[\s-]+(WINNER|RU)[\s-]+BWPA[\s-]+\d{4}[\s-]+/i, '');
    base = base.replace(/[+_-]+/g, ' ');                              // + _ - → space
    base = base.replace(/\s+/g, ' ').trim();
    if (base.length >= 3 && !/^\d+$/.test(base)) return base;
  } catch (_) {}
  return '';
}

// Pre-pass over a row's <img> alts:
//   1) strip auto-generated "Image N:" / "Photo 3 -" / "Fig. 12." prefixes
//   2) detect a common trailing suffix shared by every alt in the row
//      (e.g. " - 35 Photography Awards Macro Winners" appended by the CMS to
//      every image alt) and strip that too — it's article-level boilerplate,
//      not per-image content.
// Returns an array of cleaned alt strings, one per imgs[i] (may be '').
function _cleanRowAlts(imgs) {
  const ALT_PREFIX_RE = /^(image|photo|picture|img|fig(?:ure)?)\s*#?\s*\d+\s*[:\-.–—]\s*/i;
  const raw = imgs.map(img => (img.getAttribute('alt') || '').trim());
  const stripped = raw.map(a => a.replace(ALT_PREFIX_RE, '').trim());
  const nonEmpty = stripped.filter(Boolean);
  let commonSuffix = '';
  if (nonEmpty.length >= 2) {
    let s = nonEmpty[0];
    for (let i = 1; i < nonEmpty.length && s; i++) {
      const t = nonEmpty[i];
      const max = Math.min(s.length, t.length);
      let k = 0;
      while (k < max && s.charAt(s.length - 1 - k) === t.charAt(t.length - 1 - k)) k++;
      s = s.slice(s.length - k);
    }
    // Snap to a separator boundary so we don't chop mid-word.
    const m = s.match(/(\s+[\-–—|·:]\s+.+)$/);
    if (m && m[0].length >= 5) commonSuffix = m[0];
  }
  return stripped.map(a => {
    if (commonSuffix && a.endsWith(commonSuffix)) {
      a = a.slice(0, a.length - commonSuffix.length).trim();
    }
    return a.replace(/[\s\-–—|:·]+$/, '').trim();
  });
}

// Pre-pass: for each <img>, find the heading (h2-h5) that is STRICTLY its
// immediately-preceding DOM sibling (no <p>, <br>, or other non-heading
// element between). Return the array of heading-text-per-img, plus a flag
// that's true only when the row has many unique such headings — the
// "one heading per image" pattern (e.g. <h4>#1. ...</h4><img>...<h4>#2. ...</h4><img>).
// The flag prevents the "one article <h2> above many anonymous imgs" trap,
// which would otherwise tag every image with the same heading and collide.
function _perImgPrecedingHeadings(imgs) {
  const headings = imgs.map(img => {
    let sib = img.previousElementSibling;
    while (sib) {
      if (/^H[2-5]$/.test(sib.tagName)) {
        const t = sib.textContent.trim();
        if (t) return t;
        sib = sib.previousElementSibling;
        continue;
      }
      return '';
    }
    return '';
  });
  const nonEmpty = headings.filter(Boolean);
  const unique = new Set(nonEmpty);
  const useAsPrimary = unique.size >= 2 && nonEmpty.length >= imgs.length * 0.5;
  return { headings, useAsPrimary };
}

function _ftextExtractImages(ftext) {
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = ftext || '';
  const imgs = Array.from(doc.body.querySelectorAll('img'));
  const cleanedAlts = _cleanRowAlts(imgs);
  const { headings: precedingHeadings, useAsPrimary: useHeadingsFirst } = _perImgPrecedingHeadings(imgs);
  const items = [];
  imgs.forEach((img, i) => {
    const src = img.getAttribute('src') || '';
    if (!src || !/^https?:\/\//i.test(src)) return; // skip data: / relative / empty

    // Helper: only accept a candidate caption if it isn't a generic label
    // or a URL fragment. Empty / bad → return '' so the caller falls through.
    const cleanCap = (c) => {
      if (!c) return '';
      c = c.trim();
      if (!c) return '';
      if (_BAD_CAPTION_RE.test(c)) return '';
      if (/^https?[:\-_]/i.test(c)) return '';        // "https-anything"
      if (/^\[\]\(/.test(c)) return '';                // markdown link artifact
      return c;
    };

    let caption = '';

    // 1. <figcaption> — check parent <figure> or next sibling
    const fig = img.closest('figure');
    if (fig) {
      const fc = fig.querySelector('figcaption');
      if (fc) caption = cleanCap(fc.textContent);
    }
    if (!caption) {
      const ns = img.nextElementSibling;
      if (ns && ns.tagName === 'FIGCAPTION') caption = cleanCap(ns.textContent);
    }

    // 1b. Per-image preceding heading (only when the whole row exhibits the
    //     "one heading per image" pattern — see _perImgPrecedingHeadings).
    //     This is the strongest signal when present: an <h4> sitting as the
    //     immediate sibling above an <img> is the per-image label.
    if (!caption && useHeadingsFirst && precedingHeadings[i]) {
      caption = cleanCap(precedingHeadings[i]);
    }

    // 2. Decide BELOW vs ABOVE for the caption.
    //    Rule (zip0219): if the image is followed by 2+ consecutive <p>s,
    //    that's a description block, not a caption — the caption lives ABOVE
    //    instead (e.g., naturettl: <p>title</p><img><p>desc</p><p>desc</p>…).
    //    Otherwise (0 or 1 <p> after), use the next-sibling <p> as before.
    if (!caption) {
      let pAfterCount = 0;
      {
        let cur = img.nextElementSibling;
        while (cur && cur.tagName === 'P') { pAfterCount++; cur = cur.nextElementSibling; }
      }
      const lookAbove = pAfterCount >= 2;

      const tryP = (p) => {
        if (!p || p.tagName !== 'P') return '';
        const txt = p.textContent.trim();
        if (!txt || txt.length < 4 || txt.length >= 250) return '';
        if (/^(become|subscribe|sign up)/i.test(txt)) return '';
        const candidate = txt.length > 120 ? txt.slice(0, 120).trim() : txt;
        return cleanCap(candidate);
      };

      if (lookAbove) {
        const c = tryP(img.previousElementSibling);
        if (c) caption = c;
      } else {
        // Original BELOW walk: img or its block container's next <p>
        let container = img;
        for (let depth = 0; depth < 5 && container && container !== doc.body; depth++) {
          const c = tryP(container.nextElementSibling);
          if (c) { caption = c; break; }
          const par = container.parentElement;
          if (!par || par === doc.body) break;
          if (/^(ARTICLE|SECTION|MAIN|DIV)$/.test(par.tagName)) break;
          container = par;
        }
      }
    }

    // 3. alt attribute. Use the row-cleaned alt (prefix like "Image 1:" stripped,
    //    common per-row trailing suffix like " - Site Title" stripped). The alt
    //    is usually the most per-image-specific label authors/CMSes write.
    if (!caption) {
      const alt = cleanedAlts[i] || '';
      if (alt && !/^(image|photo|picture|img|\d+|\.{1,3})$/i.test(alt) && alt.length >= 4) {
        caption = cleanCap(alt);
      }
    }

    // 4. URL-derived slug — often more specific than a shared group heading
    //    (e.g., naturettl 2024/2025 embed the photo title in the filename).
    if (!caption) caption = _captionFromUrl(src);

    // 5. Nearest preceding <h2-h5>. Fallback when URL gives nothing useful.
    if (!caption) {
      let cur = img;
      while (cur && !caption) {
        let sib = cur.previousElementSibling;
        while (sib) {
          if (/^H[2-5]$/.test(sib.tagName)) {
            const c = cleanCap(sib.textContent);
            if (c) { caption = c; break; }
          } else {
            const h = sib.querySelector && sib.querySelector('h2,h3,h4,h5');
            if (h) {
              const c = cleanCap(h.textContent);
              if (c) { caption = c; break; }
            }
          }
          sib = sib.previousElementSibling;
        }
        if (caption) break;
        cur = cur.parentElement;
        if (!cur || cur === doc.body) break;
      }
    }

    items.push({ imgEl: img, src, caption, index: i + 1 });
  });
  return { doc, items };
}

// Try to fetch one image as a Blob. Returns Blob on success, or { error: msg }.
// Falls back to local cors-anywhere proxy (http://localhost:8080/) if direct fetch
// is blocked by CORS. Start proxy with: npx cors-anywhere
async function _fetchImageBlob(url) {
  async function _tryFetch(fetchUrl, opts) {
    const r = await fetch(fetchUrl, opts);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = await r.blob();
    if (!b || b.size === 0) throw new Error('empty body');
    return b;
  }
  // 1. Direct fetch
  try {
    return await _tryFetch(url, { mode: 'cors', credentials: 'omit' });
  } catch(e) {
    // 2. Local cors-anywhere proxy fallback
    try {
      return await _tryFetch('http://localhost:8081/' + url, { credentials: 'omit' });
    } catch(e2) {
      const direct = (e && e.message) ? e.message : 'CORS blocked';
      const proxy  = (e2 && e2.message) ? e2.message : 'proxy failed';
      return { error: direct + ' | proxy: ' + proxy };
    }
  }
}

// Get or create jpgs/<domain>/<path...>/ directory handle under the project folder.
async function _getJpgSubdir(pathParts) {
  const dir = await _getDir();
  if (!dir) throw new Error('No project folder set — click 📂 and pick M:\\jjj first');
  let cur = await dir.getDirectoryHandle('jpgs', { create: true });
  for (const part of pathParts) cur = await cur.getDirectoryHandle(part, { create: true });
  return cur;
}

// Return { w, h } from a Blob, or null on failure.
async function _blobDimensions(blob) {
  return new Promise(res => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const t = setTimeout(() => { URL.revokeObjectURL(url); res(null); }, 5000);
    img.onload  = () => { clearTimeout(t); URL.revokeObjectURL(url); res({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = () => { clearTimeout(t); URL.revokeObjectURL(url); res(null); };
    img.src = url;
  });
}

// Write a Blob to <subDir>/<filename>. Overwrites if exists.
async function _writeBlobToDir(subDir, filename, blob) {
  const fh = await subDir.getFileHandle(filename, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
}

// Main entry point — bound to the Save Imgs button.
async function saveFtextImages() {
  if (!window.showDirectoryPicker) {
    alert('Save Imgs: File System Access API not available in this browser.\nUse Chrome or Edge.');
    return;
  }
  const dir = await _getDir();
  if (!dir) {
    alert('Save Imgs: project folder not set.\nClick the 📂 button and pick M:\\jjj first.');
    return;
  }

  // Collect filtered/visible rows with ftext and FTLsaved !== '1'
  const targets = [];
  const total = data.length;
  for (let vi = 0; vi < total; vi++) {
    const di = vr(vi);
    const row = data[di];
    if (!row || !row.ftext) continue;
    if (sortedIdx && sortedIdx.indexOf(di) === -1) continue;
    if (!rowMatchesFilter(row)) continue;
    if (String(row.FTLsaved || '') === '1') continue;
    // (dev1052) '9' = a YouTube/Vimeo row whose video is downloaded (d_yt.js).
    // Not a Save Imgs state, and Save Imgs would overwrite it with 1/0/-1.
    // (dev1083) '8' = a segment of it is downloaded. Same reasoning.
    if (/^[89]$/.test(String(row.FTLsaved || ''))) continue;
    targets.push({ di, row });
  }
  if (!targets.length) { alert('Save Imgs: no eligible rows.\n(Need visible rows with ftext and FTLsaved ≠ 1.)'); return; }

  if (!confirm('Save Imgs: process ' + targets.length + ' row(s)?\n\nFor each row:\n• Parse <img> tags in ftext\n• fetch() and save under jpgs/<domain>/<path>/\n• Fill MPix (d-prefix) and Mode (L/P/S) from largest saved image\n• Rewrite img tags with disk-fallback onerror\n• Set FTLsaved (1=all, 0=partial, -1=none)\n\nCross-origin images without CORS will fail — start proxy.js on 8081 first.')) return;

  // Ensure required columns exist
  for (const c of ['FTLsaved', 'MPix']) {
    if (!cols.includes(c)) { cols.push(c); data.forEach(r => { if (r[c] === undefined) r[c] = ''; }); }
  }
  const PS_COL = getPSCol();

  const nameErrors = [];  // { rowUID, src, why }
  const fetchErrors = []; // { rowUID, src, why }
  let rowsAllOk = 0, rowsPartial = 0, rowsNone = 0;
  let imgsSaved = 0, imgsFailed = 0, imgsSkippedName = 0;

  toast('📥 Save Imgs: 0/' + targets.length + ' rows…', 60000);

  for (let ti = 0; ti < targets.length; ti++) {
    const { row } = targets[ti];
    try {
      const pathParts = _pathPartsFromLink(row.link);
      if (!pathParts.length) {
        nameErrors.push({ rowUID: row.UID, src: row.link, why: 'cannot derive folder path from link' });
        row.FTLsaved = '-1'; rowsNone++;
      } else {
        const { doc, items } = _ftextExtractImages(row.ftext);
        if (!items.length) {
          row.FTLsaved = '1'; rowsAllOk++;
        } else {
          let subDir;
          try { subDir = await _getJpgSubdir(pathParts); }
          catch(e) {
            nameErrors.push({ rowUID: row.UID, src: pathParts.join('/'), why: 'create folder failed: ' + e.message });
            row.FTLsaved = '-1'; rowsNone++;
            subDir = null;
          }

          if (subDir) {
            let okThisRow = 0, failThisRow = 0;
            let rowDims = null;
            const usedNames = new Set();
            for (const it of items) {
              let base = _sanitiseFsName(it.caption);
              if (!base) base = 'img-' + it.index;
              const ext = _imgExtFromUrl(it.src);
              let filename = base + '.' + ext;
              let n = 2;
              while (usedNames.has(filename.toLowerCase())) { filename = base + ' (' + n + ').' + ext; n++; }
              if (!base || /^[\s.]*$/.test(base)) {
                nameErrors.push({ rowUID: row.UID, src: it.src, why: 'caption sanitised to empty' });
                imgsSkippedName++; failThisRow++;
                continue;
              }
              usedNames.add(filename.toLowerCase());

              const blob = await _fetchImageBlob(it.src);
              if (blob && !blob.error) {
                try {
                  await _writeBlobToDir(subDir, filename, blob);
                  const localPath = 'jpgs/' + pathParts.join('/') + '/' + filename;
                  it.imgEl.setAttribute('data-localsrc', localPath);
                  if (!(it.imgEl.getAttribute('onerror') || '').includes('data-localsrc'))
                    it.imgEl.setAttribute('onerror', "this.onerror=null;this.src=this.getAttribute('data-localsrc');");
                  try {
                    const d = await _blobDimensions(blob);
                    if (d && d.w > 0) {
                      // Keep the largest image (by MPix) for the row's MPix/P/S values
                      if (!rowDims || (d.w * d.h) > (rowDims.w * rowDims.h)) rowDims = d;
                    }
                  } catch(_) {}
                  imgsSaved++; okThisRow++;
                } catch(e) {
                  nameErrors.push({ rowUID: row.UID, src: it.src, why: 'write failed: ' + e.message });
                  imgsFailed++; failThisRow++;
                }
              } else {
                fetchErrors.push({ rowUID: row.UID, src: it.src, why: (blob && blob.error) || 'fetch failed' });
                imgsFailed++; failThisRow++;
              }
            }

            if (okThisRow > 0) row.ftext = doc.body.innerHTML;
            if (rowDims && rowDims.w > 0) {
              const mp = (rowDims.w * rowDims.h) / 1_000_000;
              row.MPix = 'd' + (mp >= 0.1 ? mp.toFixed(1) : mp.toFixed(2));
              row[PS_COL] = orientFromDims(rowDims.w, rowDims.h);
            }
            if (okThisRow > 0 && failThisRow === 0) { row.FTLsaved = '1'; rowsAllOk++; }
            else if (okThisRow > 0) { row.FTLsaved = '0'; rowsPartial++; }
            else { row.FTLsaved = '-1'; rowsNone++; }
          }
        }
        row.DateModified = isoNow();
      }
    } catch(e) {
      // Catch-all: log and continue so one bad row never stops the loop
      const why = 'unexpected error: ' + (e && e.message ? e.message : String(e));
      fetchErrors.push({ rowUID: row.UID, src: row.link || '', why });
      row.FTLsaved = '-1'; rowsNone++;
      console.error('Save Imgs row UID', row.UID, e);
    }

    toast('📥 Save Imgs: ' + (ti + 1) + '/' + targets.length + ' rows, ' + imgsSaved + ' saved, ' + imgsFailed + ' failed', 60000);
    render();
  }
  // Single save at the end — avoids concurrent FSA writes inside the loop
  // (which can fail and fire an error toast that clobbers the done toast).
  // localStorage is updated synchronously by save() so no data is at risk.
  save(); render();

  const _errLines = (arr, label) => arr.length
    ? label + ' (' + arr.length + '):\n' + arr.slice(0, 20).map(e => '  UID ' + e.rowUID + ': ' + e.why + (e.src ? '\n    ' + e.src.slice(0, 80) : '')).join('\n') + (arr.length > 20 ? '\n  …and ' + (arr.length - 20) + ' more' : '')
    : '';
  const fullLog = '📥 Save Imgs done.\nRows: ' + rowsAllOk + ' ok, ' + rowsPartial + ' partial, ' + rowsNone + ' none\nImgs: ' + imgsSaved + ' saved, ' + imgsFailed + ' failed, ' + imgsSkippedName + ' name-skipped\n' + (_errLines(fetchErrors, 'Fetch failures') || 'No fetch failures.') + (nameErrors.length ? '\n' + _errLines(nameErrors, 'Naming issues') : '');
  console.log(fullLog);
  toast('📥 Save Imgs done — ' + rowsAllOk + ' rows ok, ' + rowsNone + ' failed | ' + imgsSaved + ' imgs saved, ' + imgsFailed + ' failed' + (fetchErrors.length + nameErrors.length ? ' | see console for errors' : ''), 2000);
}

document.getElementById('saveFtextImgsBtn')?.addEventListener('click', saveFtextImages);

// Delete Checked Rows button
document.getElementById('deleteCheckedBtn').addEventListener('click', () => {
  _tDeleteAction();   // (dev1436) checked rows, else the focused row
});

// (dev0242) Duplicate the focused row. Deep-copies all fields, assigns a fresh
// UID (max+1), refreshes DateAdded/DateModified, inserts directly below source,
// and moves T's focus to the new row.
document.getElementById('dupRowBtn')?.addEventListener('click', () => {
  if (!focus || focus.r == null) { toast('No active row — click a row first', 1600); return; }
  const di = vr(focus.r);
  const src = data[di];
  if (!src) { toast('Active row not found', 1600); return; }
  const now = isoNow();
  const uid = String(src.UID || '');
  // (dev0733) Duplicating a duplicate continues the SAME series rather than
  // stacking suffixes: 904_d3 → 904_d4, never 904_d3_d. Strip any trailing
  // _d / _d<N> so every copy numbers off the one original UID. Only the marker
  // this handler itself writes counts — other suffixes (1728_t) stay put, and
  // the segment split below keeps numbering off the row's own UID.
  const base = uid.replace(/_d\d*$/i, '');
  // Track existing UIDs so generated suffixes never collide.
  const used = new Set(data.map(rr => String(rr.UID)));
  const uniqueUID = want => {
    let u = want, k = 2;
    while (used.has(u)) { u = want + '_' + (k++); }
    used.add(u);
    return u;
  };
  // (dev0733) The duplicate marker walks its own numbered series off `base`:
  // 904_d, 904_d2, 904_d3 … — one suffix per row, however many copies exist.
  const nextDupUID = () => {
    let u = base + '_d';
    for (let n = 2; used.has(u); n++) u = base + '_d' + n;
    used.add(u);
    return u;
  };
  const mkCopy = uid => {
    const c = JSON.parse(JSON.stringify(src));
    c.UID = uid;
    c.cell = '';            // duplicates start unassigned — never fight the
                            // original (or each other) for a grid slot
    c.DateAdded = now;
    c.DateModified = now;
    return c;
  };

  // (dev0334) Segmented-video split: a video row with N>1 VidRange segments
  // duplicates into N single-segment rows UID_1..UID_N, so each segment can be
  // assigned to its own grid cell straight from T (no per-cell segment syntax
  // needed). Every other row duplicates once as UID_d.
  const segs = (window.parseVideoAsset && isVideoRow(src))
    ? window.parseVideoAsset(src.VidRange) : null;
  let newRows;
  if (segs && segs.length >= 2) {
    newRows = segs.map((seg, i) => {
      const c = mkCopy(uniqueUID(uid + '_' + (i + 1)));
      c.VidRange = window.serializeSegments([seg]);
      return c;
    });
  } else {
    // (dev1292) A plain duplicate gets a NEW UID: the next number after the
    // highest one in T (no more 904_d). Segment splits above keep UID_1..UID_N.
    let mx = 0;
    data.forEach(rr => { const n = parseInt(rr && rr.UID, 10); if (n > mx) mx = n; });
    newRows = [mkCopy(String(mx + 1))];
  }

  data.splice(di + 1, 0, ...newRows);
  // (dev1282) The copy always shows at once: past the filter, and scrolled to (a date
  // sort can put it far from its original).
  if (rowFilter !== _dupShownFor || _kindFilter !== _dupShownKind) _dupShown = new Set();
  _dupShownFor = rowFilter; _dupShownKind = _kindFilter;
  _dupShown = new Set();   // (dev1292) only the newest copy is pinned on top
  newRows.forEach(r => _dupShown.add(String(r.UID)));
  save(); buildSort(); render();
  const newDi = data.indexOf(newRows[0]);
  if (newDi >= 0) {
    const newVi = sortedIdx ? sortedIdx.indexOf(newDi) : newDi;
    focus = { r: newVi, c: focus.c || 0 };
    render();
    if (newVi >= 0) _tScrollRowIntoView(newVi);
  }
  if (newRows.length > 1) {
    toast('✓ Split ' + base + ' into ' + newRows.length + ' segment rows: '
      + newRows[0].UID + ' … ' + newRows[newRows.length - 1].UID, 2400);
  } else {
    toast('✓ Duplicated UID ' + uid + ' → new UID ' + newRows[0].UID + ' (top of T)', 2000);
  }
});

// (dev0353) Delete UID range action removed — button gone, action retired.

// Mark for Grid → "Mark4Grid" (dev0504 rework)
// The chooser now sets THREE independent things:
//   • SHAPE  — the grid's geometry, from the size chip: 'P' portrait (3/12/27),
//              'L' square (4/9/16/25), or '17'/'19' special non-square layouts.
//   • MEDIA  — which media types are eligible: 'all' (images+Xs+Quiz+video),
//              'image', or 'video'.
//   • the START × ORIENTATION mode, chosen by the clicked marking item (which is
//              what runs the assignment) — from top / from focused, crossed with
//              landscape-only / portrait-only / either.
let _markGridSize  = 25;     // (dev0581) default 25 (5×5 landscape) — was 12 P
let _markGridShape = 'L';    // 'P' | 'L' | '17' | '19' — geometry of the grid
let _markGridMedia = 'all';  // 'all' | 'image' | 'video' — candidate media filter
// (dev0581) NoText: when ON (default) grid fills skip web-article text rows
// (ltype='w') — they have no visual media to show in a cell. IG image rows are
// ltype='i' (see makeRow) so they are NOT skipped; dev0580 slide rows (ltype='t')
// are intentionally kept too.
let _markGridNoText = true;

function markGridMenuOpen() {
  const menu = document.getElementById('markGridMenu');
  const isOpen = menu.style.display !== 'none';
  menu.style.display = isOpen ? 'none' : 'block';
}
function markGridMenuClose() {
  document.getElementById('markGridMenu').style.display = 'none';
}
// (dev0504) Pick the grid size + shape (does NOT close the menu — you pick a size,
// a media type, then a start/orientation mode; that last click runs the fill).
// Each size chip's data-orient carries the SHAPE: 'P'/'L' for portrait/square,
// or '17'/'19' for the special layouts.
function markGridSetSize(size, shape) {
  _markGridSize = size;
  // (dev0846) '16F' is gone: the fold is a MODE on the grid (Modes → D), not a
  // shape you build a grid AS. Nothing offers it here any more.
  if (shape === 'P' || shape === 'L' || shape === '17' || shape === '19') _markGridShape = shape;
  document.querySelectorAll('.mgsize').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.size, 10) === size);
  });
}
// (dev0504) Pick the media-type filter for the candidate pool.
function markGridSetMedia(media) {
  _markGridMedia = media;
  document.querySelectorAll('.mgmedia').forEach(el => {
    el.classList.toggle('active', el.dataset.media === media);
  });
}
// (dev0581) Toggle the NoText option (skip ltype='w' rows). On by default.
function markGridToggleNoText() {
  _markGridNoText = !_markGridNoText;
  const el = document.getElementById('mgNoText');
  if (el) {
    el.classList.toggle('active', _markGridNoText);
    el.textContent = (_markGridNoText ? '✓ ' : '') + 'NoText';
  }
}
// (dev0574) Digit keys while the chooser is open select a size by its leading
// digit (same effect as clicking the chip). 3/4/9 pick 3P/4L/9L directly; 1
// cycles 12P→16L→17→19 and 2 cycles 25L→27P on repeated presses (a current
// size outside the digit's sequence starts at its first entry).
// (dev0846) 13/16F left this cycle with its chip — see markGridSetSize.
const _MG_DIGIT_SIZES = {
  '1': [[12, 'P'], [16, 'L'], [17, '17'], [19, '19']],
  '2': [[25, 'L'], [27, 'P']],
  '3': [[3, 'P']],
  '4': [[4, 'L']],
  '9': [[9, 'L']],
};
function markGridDigit(d) {
  const seq = _MG_DIGIT_SIZES[d];
  if (!seq) return;
  const at = seq.findIndex(p => p[0] === _markGridSize);
  const pick = seq[(at + 1) % seq.length];
  markGridSetSize(pick[0], pick[1]);
}
window._markGridDigit = markGridDigit;
// (dev0572) Menu open/close toggle, exposed for the bare-m hotkey in T.
window._markGridMenuToggle = markGridMenuOpen;

// (dev0504) The whole button opens the dropdown. Pick a SIZE, a MEDIA type, then a
// START × ORIENTATION mode — the mode click runs the assignment.
document.getElementById('markGridArrow').addEventListener('click', e => { e.stopPropagation(); markGridMenuOpen(); });
document.getElementById('markGridBtn').addEventListener('click', e => { e.stopPropagation(); markGridMenuOpen(); });
document.querySelectorAll('.mgsize').forEach(el => {
  el.addEventListener('click', e => { e.stopPropagation(); markGridSetSize(parseInt(el.dataset.size, 10), el.dataset.orient); });
});
document.querySelectorAll('.mgmedia').forEach(el => {
  el.addEventListener('click', e => { e.stopPropagation(); markGridSetMedia(el.dataset.media); });
});
document.getElementById('mgNoText')?.addEventListener('click', e => { e.stopPropagation(); markGridToggleNoText(); });
document.querySelectorAll('.mgitem').forEach(el => {
  el.addEventListener('click', e => { e.stopPropagation(); runMarkGrid(el.dataset.start, el.dataset.orient); });
});
document.addEventListener('pointerdown', e => {
  const wrap = document.getElementById('markGridWrap');
  if (wrap && !wrap.contains(e.target)) markGridMenuClose();
}, true);

// ── (zip0151) Housekeeping dropdown wiring ─────────────────────────────────
// The 4 legacy buttons (Fill P/S, Fill Mpix, Fix vRange, Calc Lengths) are
// hidden in the toolbar but still present in the DOM. Their .click() handlers
// are bound elsewhere in this file (search for fillPSBtn/fillMpixBtn/etc.
// addEventListener). Each menu item just dispatches that click — keeps the
// handler logic in one place.
function housekeepingMenuOpen() {
  const menu = document.getElementById('housekeepingMenu');
  // (dev0721) The Need Source item carries a live count, so read it as the menu
  // opens rather than keeping a stale number on screen.
  const lbl = document.getElementById('hkNeedSourceLbl');
  if (lbl && typeof _countNoLinkpageYet === 'function') {
    const n = _countNoLinkpageYet();
    lbl.textContent = n
      ? 'Need Source — ' + n + ' rows with no source page'
      : 'Need Source — none, all rows have one';
  }
  menu.style.display = (menu.style.display === 'none' ? 'block' : 'none');
  // (dev1495) The menu is three times as wide (index.html), so each line fits on
  // one row. Keep it inside the window: slide it left when it would pass the
  // right edge, and close up the rows when the window is too low for the list.
  if (menu.style.display !== 'none') {
    const items = menu.querySelectorAll('.hkitem');
    const setPad = p => items.forEach(el => { el.style.paddingTop = el.style.paddingBottom = p + 'px'; });
    menu.style.left = '0px'; menu.style.maxHeight = ''; setPad(8);
    const r = menu.getBoundingClientRect();
    const over = r.right - (window.innerWidth - 8);
    if (over > 0) menu.style.left = -Math.max(0, Math.min(over, r.left - 8)) + 'px';
    const room = window.innerHeight - r.top - 8;
    for (let p = 7; p >= 2 && menu.getBoundingClientRect().height > room; p--) setPad(p);
    menu.style.maxHeight = Math.max(120, room) + 'px';
  }
}
function housekeepingMenuClose() {
  const menu = document.getElementById('housekeepingMenu');
  if (menu) menu.style.display = 'none';
}
document.getElementById('housekeepingBtn').addEventListener('click', e => {
  e.stopPropagation(); housekeepingMenuOpen();
});
document.addEventListener('pointerdown', e => {
  const wrap = document.getElementById('housekeepingWrap');
  if (wrap && !wrap.contains(e.target)) housekeepingMenuClose();
}, true);
document.querySelectorAll('.hkitem').forEach(el => {
  // Hover highlight (since these aren't <button>s)
  el.addEventListener('mouseenter', () => { el.style.background = 'rgba(80,80,180,0.4)'; });
  el.addEventListener('mouseleave', () => { el.style.background = ''; });
  el.addEventListener('click', e => {
    e.stopPropagation();
    const act = el.dataset.act;
    housekeepingMenuClose();
    // (zip0151) toast() shows balloon — most legacy handlers already toast
    // their own results. We add a "starting" balloon here for the heavier
    // operations so the user knows the click registered.
    if (act === 'fillps') {
      toast('🧹 Fill Mode — scanning rows for orientation…', 1800);
      document.getElementById('fillPSBtn').click();
    } else if (act === 'fillmpix') {
      toast('🧹 Fill Mpix — measuring images…', 1800);
      document.getElementById('fillMpixBtn').click();
    } else if (act === 'fixvrange') {
      toast('🧹 Fix vRange — sorting segments…', 1500);
      document.getElementById('fixVRangeBtn').click();
    } else if (act === 'calclengths') {
      toast('🧹 Calc Lengths — computing durations…', 1500);
      document.getElementById('calcLengthsBtn').click();
    } else if (act === 'cleanmute') {
      housekeepingCleanMute();
    } else if (act === 'fillytmeta') {
      housekeepingFillYTMeta();
    } else if (act === 'fillytlen') {
      // (dev1273) spaced vidLength backfill; lives in d_yt.js (local dev only)
      if (typeof window.ytFillLengths === 'function') window.ytFillLengths();
      else toast('Fill YT Length needs the local dev tools (d_yt.js)', 3000);
    } else if (act === 'tagwords') {
      // (dev1494) animal tags from a row's own words, with D's full look-up; lives in d_yt.js (local dev only)
      if (typeof window.autoTagRows === 'function') window.autoTagRows();
      else toast('Tag from words needs the local dev tools (d_yt.js)', 3000);
    } else if (act === 'fillytorient') {
      housekeepingFillYTOrient();
    } else if (act === 'igltype') {
      housekeepingFixIgLtype();
    } else if (act === 'needsource') {
      housekeepingNeedSource();
    } else if (act === 'selnew') {
      housekeepingSelectedToNew();
    } else if (act === 'wmnew') {
      housekeepingWatermarkNew();
    } else if (act === 'addwm') {
      housekeepingAddWatermarked();
    } else if (act === 'syncr2') {
      housekeepingSyncR2();
    } else if (act === 'tagmyr2') {
      housekeepingTagMyR2();   // (dev1265)
    } else if (act === 'flashsweep') {
      housekeepingSweepFlashCandidates();
    } else if (act === 'addblank') {
      housekeepingAddBlank();   // (dev1189)
    } else if (act === 'samplecard') {
      housekeepingSampleFlashCard();
    } else if (act === 'samplerawcard') {
      housekeepingSampleRawFlashCard();
    } else if (act === 'rmsamplecards') {
      housekeepingRemoveSampleCards();
    } else if (act === 'resetftlsaved') {
      // (dev1052) '9' (video downloaded, d_yt.js) is not a Save Imgs state — kept.
      // (dev1083) …and so is '8' (a segment downloaded).
      const _clr = r => r.FTLsaved !== undefined && r.FTLsaved !== '' && !/^[89]$/.test(String(r.FTLsaved));
      const n = data.filter(_clr).length;
      if (!confirm('Clear FTLsaved on all ' + n + ' rows that have it set?\n(Rows will be re-processed next time Save Imgs runs. 9 = video downloaded and 8 = segment downloaded are kept.)')) return;
      data.forEach(r => { if (_clr(r)) r.FTLsaved = ''; });
      save(); render();
      toast('✓ FTLsaved cleared on ' + n + ' rows', 3000);
    }
  });
});

// (dev0721) Need Source — the rows whose `linkpage` is still the TODO marker
// "noLinkpageYet": the picture or video is in the table, but the page it came
// from was never recorded, so G's `g` (open source page) has nowhere to go.
// This was the grid's bottom-left backlog pill until dev0721; a whole-table
// count belongs where the whole table is. Toggles a filter down to those rows.
function housekeepingNeedSource() {
  const n = (typeof _countNoLinkpageYet === 'function') ? _countNoLinkpageYet() : 0;
  const cur = (typeof getRowFilter === 'function') ? getRowFilter() : rowFilter;
  if (cur && cur._needSource) {
    setRowFilter(null);
    toast('Need Source filter off', 1500);
    return;
  }
  if (!n) { toast('✓ Every row has a source page', 2000); return; }
  setRowFilter({ composite: true, _needSource: true, tags: [],
                 text: { linkpage: 'noLinkpageYet' } });
  toast('🔗 ' + n + ' rows need a source page — Housekeeping ▸ Need Source again to clear', 3500);
}

// (dev1027) Selected to New — the checked T rows go to the TOP of the c.json
// "New" row's ctxt, newest DateAdded first, each as the same Large (700px),
// centered markup Xe's 🖼 modal writes for a UID, so Xe edits them in place
// like any other picture. Rows already in that ctxt (same link) are skipped,
// and rows whose link isn't a direct image/video file are listed, not added.
async function housekeepingSelectedToNew() {
  if (typeof _cMode !== 'undefined' && _cMode) { toast('⚠ Not on the C screen — go back to T first', 3000); return; }
  if (!checkedRows.size) { toast('Tick the rows to add first (checkbox column)', 2500); return; }
  try { await _cEnsureLoaded(); } catch (_) {}
  const target = (_cData || []).find(r => r && !r._salMeta
    && String(r.gname || '').trim().toLowerCase() === 'new');
  if (!target) { toast('⚠ No row with gname "New" in c.json', 3000); return; }
  if (String(target.Lock || '').trim()) { toast('🔒 "New" is locked — clear its Lock column in C first', 3500); return; }
  const rows = [...checkedRows].map(i => data[i]).filter(Boolean)
    .sort((a, b) => String(b.DateAdded || '').localeCompare(String(a.DateAdded || '')));
  const ctxt = String(target.ctxt || '');
  const w = teSizeToWidth('large');
  const added = [], dup = [], bad = [];
  rows.forEach(r => {
    const url = String(r.link || '').trim();
    const isVid = teIsVideoUrl(url);
    if (!url || (!isVid && !teIsImageUrl(url))) { bad.push(r.UID); return; }
    if (ctxt.includes('src="' + url + '"')) { dup.push(r.UID); return; }
    const css = 'max-width:100%;width:' + w + ';display:inline-block;border-radius:4px;';
    const tag = isVid
      ? '<video src="' + url + '" style="' + css + '" controls playsinline preload="metadata"></video>'
      : '<img src="' + url + '" style="' + css + '" alt="">';
    added.push('<div style="text-align:center;margin:12px 0;">' + tag + '</div>');
  });
  if (added.length) {
    target.ctxt = added.join('') + ctxt;
    target.DateModified = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const ok = await cSaveToFile();
    if (!ok) { toast('⚠ c.json write failed — kept in this browser only', 4000); return; }
  }
  toast((added.length ? '✓ ' + added.length + ' added to the top of "New"' : 'Nothing added')
    + (dup.length ? '\n' + dup.length + ' already there (UID ' + dup.join(', ') + ')' : '')
    + (bad.length ? '\n' + bad.length + ' not a direct image/video file (UID ' + bad.join(', ') + ')' : ''),
    bad.length || dup.length ? 5000 : 3000);
}

// (zip0151) Clean Mute Column: for each row, if it's NOT a video link,
// blank the Mute field; if it IS a video, leave Mute unchanged. This
// keeps the column as a video-only attribute and removes spurious
// values that may have been set by past auto-fills or imports.
function housekeepingCleanMute() {
  let blanked = 0, videos = 0, alreadyBlank = 0;
  data.forEach(r => {
    if (!r) return;
    const link = r.link || '';
    const isVid =
      (window.isYouTubeLink    && window.isYouTubeLink(link)) ||
      (window.isVimeoLink      && window.isVimeoLink(link)) ||
      (window.isDirectVideoLink && window.isDirectVideoLink(link));
    if (isVid) {
      videos++;
    } else {
      if (r.Mute === undefined || r.Mute === null || r.Mute === '') {
        alreadyBlank++;
      } else {
        r.Mute = '';
        blanked++;
      }
    }
  });
  if (blanked) save();
  // Refresh the table so users see the column update
  if (window._salTab) {
    try { window._salTab.replaceData(data); } catch (_) {}
  }
  toast(
    '✓ Clean Mute Column complete\n'
    + '   ' + blanked + ' non-video row(s) blanked\n'
    + '   ' + videos + ' video row(s) preserved\n'
    + '   ' + alreadyBlank + ' already blank',
    4500
  );
}

// (dev0581) Fix IG ltype: Instagram rows were imported as web-text (ltype='w')
// because their /p/ URLs carry no media extension. The user only collects IG
// image posts, so reassign every IG-link row from 'w' to 'i' (image). Idempotent
// — rows already 'i' are untouched — and scoped strictly to Instagram links, so
// genuine web-article 'w' rows are never affected.
function housekeepingFixIgLtype() {
  if (!(window.isInstagramLink)) { toast('IG link detector unavailable', 2500); return; }
  const hits = data.filter(r => r && r.link && r.ltype === 'w' && window.isInstagramLink(r.link));
  if (!hits.length) { toast('No Instagram rows with ltype=w — nothing to fix', 2500); return; }
  if (!confirm('Reassign ' + hits.length + ' Instagram row(s) from ltype=w to ltype=i (image)?')) return;
  const now = isoNow();
  hits.forEach(r => { r.ltype = 'i'; r.DateModified = now; });
  save(); render();
  toast('✓ Fixed IG ltype — ' + hits.length + ' row(s) reassigned w → i', 3500);
}

// (dev0862) ── Watermark & Upload New Media ────────────────────────────────
// The everyday M:\wm run, started from the menu instead of from a .bat whose
// name nobody remembers. It used to be three separate things: find
// WmUploadNew.bat, double-click it, come back here and run Add Watermarked
// Media. Now it is one item, and the third step happens by itself.
//
// THE RUN STAYS IN ITS OWN CONSOLE WINDOW — ffmpeg's progress is the only sign
// a long stamp is still alive. See proxy wmRun for why that is not worth
// swallowing. (dev1049) It no longer asks before uploading to R2: uploadnew
// always uploads, straight after stamping.
//
// WHAT IS AUTOMATED IS THE WAITING. watermark_r2.ps1 writes .wm_uploaded.txt
// only AFTER the upload loop, and the proxy reports its timestamp as
// /wm/list's `uploadedAt`, so "the files are live now" is a fact rather than a
// guess. When it moves, Add Watermarked Media runs — and that already confirms
// with the file list before writing a row, which is the safety net either way.
//
// FALLBACK for an M:\wm that predates the marker (that folder is outside the
// repo, so a restore from .bak can quietly take it away — see the memory note):
// if uploadedAt never moves but the folder has GROWN and then held still for a
// full minute, offer anyway and say the upload is unconfirmed.
const _WM_POLL_MS    = 5000;
const _WM_POLL_MAX   = 45 * 60 * 1000;   // a big photo batch runs a long time
const _WM_STABLE_N   = 12;               // 12 × 5s = 60s unchanged, fallback only
let _wmWatch = null;

async function _wmSnapshot(PROXY) {
  try {
    const r = await fetch(PROXY + '/wm/list');
    const j = await r.json();
    if (!j || !j.ok || !Array.isArray(j.files)) return null;
    return { keys: new Set(j.files.map(f => f.key)), uploadedAt: +j.uploadedAt || 0,
             // (dev0976) originals\ files with no watermarked\ twin; null = proxy older than dev0976
             pending: Array.isArray(j.pending) ? j.pending : null };
  } catch (_) { return null; }
}

// (dev1314) One message for both Housekeeping items when this tab is stale.
function _wmStaleStop(what) {
  try { toast('\u26a0 ' + what + ': NOTHING ADDED. Another SLAM tab saved ml.json after this tab\n'
    + 'loaded it, so this tab cannot save. Reload it (Ctrl+R), then run\n'
    + 'Housekeeping \u25b8 Add Watermarked Media: files already uploaded are added then.', 12000); } catch (_) {}
  try { setFsaStatus('\u26a0 ml.json is newer on disk - reload this tab (Ctrl+R)', true); } catch (_) {}
}

async function housekeepingWatermarkNew() {
  const PROXY = 'http://127.0.0.1:8081';
  if (_wmWatch) {
    if (!confirm('A watermark run is already being watched.\n\n'
      + 'Stop watching? (the console window keeps going either way — you would\n'
      + 'just add the files with Housekeeping > Add Watermarked Media yourself)')) return;
    clearTimeout(_wmWatch.timer);
    _wmWatch = null;
    toast('Stopped watching — use Add Watermarked Media when the run finishes', 3500);
    return;
  }

  // (dev1314) A STALE tab can't save the rows this run ends with: save() refuses
  // (dev1185 guard) and the new rows vanish on reload. Say so before starting.
  if (await _mlDiskIsNewer()) { _wmStaleStop('Watermark & Upload New Media'); return; }
  const before = await _wmSnapshot(PROXY);
  if (!before) {
    toast('\u26a0 Watermark run: proxy not reachable on 8081 — start proxy.js', 4000);
    return;
  }
  // (dev0976) Say how many new files there are before anything starts.
  const pend = before.pending;
  if (pend && !pend.length) {
    toast('0 new files \u2014 everything in M:\\wm\\originals\\ already has a watermarked copy', 4500);
    return;
  }
  const SHOW = 8;
  const head = pend
    ? pend.length + ' NEW FILE' + (pend.length === 1 ? '' : 'S') + ' to watermark and upload:\n'
      + pend.slice(0, SHOW).map(k => '   ' + k).join('\n')
      + (pend.length > SHOW ? '\n   \u2026and ' + (pend.length - SHOW) + ' more' : '') + '\n\n'
    : 'Watermark and upload everything new in M:\\wm\\originals\\ ?\n'
      + '(RESTART proxy.js to see the new-file count here)\n\n';
  if (!confirm(head
    + '\u2022 A console window opens and runs WmUploadNew.bat. Only files with no\n'
    + '  watermarked\\ twin are stamped, so nothing already published is redone.\n'
    + '\u2022 It uploads to R2 straight after stamping \u2014 no question to answer.\n'
    + '\u2022 T watches the folder and offers to add the new rows itself —\n'
    + '  it will NOT open a second tab.\n\n'
    // (dev1136) The stamp is just "sealifeandmore.com" (WM_TEXT); no venue, no date.
    + 'Stamp: "sealifeandmore.com", white at the .bat\'s WM_ALPHA, sized to the\n'
    + 'shorter side (24px at 1080). Only a _wm.txt in a folder changes it.\n'
    + 'The folder is part of the public URL. Rename or move a file afterwards\n'
    + 'and Housekeeping \u25b8 Sync R2 with Originals moves its link, same row.')) return;

  let j = null;
  try {
    const r = await fetch(PROXY + '/wm/run', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    j = await r.json();
  } catch (_) {}
  if (!j || !j.ok) {
    toast('\u26a0 Could not start the run: ' + ((j && j.error) || 'no answer from the proxy')
      + '\n(needs proxy dev0862+ — RESTART proxy.js if you just updated it)', 6000);
    return;
  }

  toast('\ud83c\udfac Watermark run started in its console window.\n'
    + 'T is watching, and will offer to add the files once they are uploaded.', 6500);
  _wmWatch = { before: before.keys, wasUploadedAt: before.uploadedAt,
               deadline: Date.now() + _WM_POLL_MAX, lastN: before.keys.size,
               stable: 0, timer: null };
  _wmWatchPoll(PROXY);
}

async function _wmWatchPoll(PROXY) {
  const w = _wmWatch;
  if (!w) return;
  if (Date.now() > w.deadline) {
    _wmWatch = null;
    toast('Stopped watching the watermark folder after 45 minutes.\n'
      + 'Run Housekeeping \u25b8 Add Watermarked Media when the console is done.', 6000);
    return;
  }
  const now = await _wmSnapshot(PROXY);
  if (now) {
    const added = Array.from(now.keys).filter(k => !w.before.has(k));
    // The real signal: the script says it has uploaded since we started.
    const uploaded = now.uploadedAt > w.wasUploadedAt;
    // The fallback: new files, and the folder has not changed for a minute.
    if (now.keys.size === w.lastN) w.stable++; else w.stable = 0;
    w.lastN = now.keys.size;
    const settled = added.length && w.stable >= _WM_STABLE_N;
    if (uploaded || settled) {
      _wmWatch = null;
      if (uploaded) {
        toast('\u2713 Upload finished — ' + added.length + ' new file(s). Adding them to T\u2026', 5000);
      } else {
        toast('\u26a0 ' + added.length + ' file(s) stamped, but the run never confirmed an upload.\n'
          + 'Only add them if the console said the upload was done.', 7000);
      }
      housekeepingAddWatermarked({ auto: true });
      return;
    }
  }
  w.timer = setTimeout(() => _wmWatchPoll(PROXY), _WM_POLL_MS);
}

// (dev0766) ── Add Watermarked Media ───────────────────────────────────────
// (dev0819) Photos too: M:\wm now stamps .jpg/.png in the same run as video,
// so this adds whichever it finds. An image row differs in two fields —
// MPix carries megapixels instead of the literal 'V', and there is no
// vidLength — and that is the whole difference.
// Every file the M:\wm tooling stamps lands in M:\wm\watermarked\ and is
// uploaded to the R2 bucket `media` at the same relative path, so its
// public URL is deterministic: R2_VIDEO_BASE + that path. Until now the last
// step was manual — build the URL by hand, paste a row into T — which is how
// files drift out of ml.json (5 of them had, when this was written).
//
// So: list the folder, diff it against the links already in ml.json, and add
// a row for each one that is missing. Idempotent — run it after every upload.
//
// CAVEAT worth knowing: the folder is a stand-in for the bucket, not the
// bucket itself. A file stamped but never uploaded (a run closed mid-upload, or
// a pull-mode upload answered No) IS in watermarked\ and is NOT in R2 — its row
// would 404 until you upload it. (dev1049: uploadnew no longer asks, so the
// Housekeeping run itself can't leave one behind that way.)
const R2_VIDEO_BASE = 'https://media.sealifeandmore.com/';

// (dev1265) Phil's own uploads carry the D tag `myvideo`. A new row gets it
// when Add Watermarked Media makes it; Housekeeping > Tag My R2 Videos does the
// rows that were already there. NOT his: media in a folder with a _link.txt
// (it came from somebody else's page, like the CC BY octopus clips, so the row
// has a linkpage), and the MakeCard folder. Sound files never get the tag.
const WM_MY_TAG = 'myvideo';
function _wmIsMine(key, linkpage) {
  const lp = String(linkpage || '').trim();
  if (lp && lp !== 'noLinkpageYet') return false;
  if (/^(flashimages|models3d)\//i.test(String(key || ''))) return false;   // (dev1504) models3d = other people's 3D models
  return true;
}

// Relative key → public URL. Each segment is encoded separately so the slashes
// survive: "bb main.mp4" → "bb%20main.mp4", matching the rows already in
// ml.json. encodeURIComponent leaves `~` alone, which the chiton filenames
// rely on.
function _wmKeyToUrl(key) {
  return R2_VIDEO_BASE + key.split('/').map(encodeURIComponent).join('/');
}

// The comparison key for "is this already in T". Decoded (ml.json stores
// %20 but the folder gives a space) and lowercased — R2 object keys really are
// case-sensitive, but two rows differing only in case would be a typo far more
// often than two genuine files, and a skipped row is cheaper than a duplicate.
function _wmLinkKey(link) {
  let s = String(link || '').trim();
  if (!s.toLowerCase().startsWith(R2_VIDEO_BASE.toLowerCase())) return '';
  s = s.slice(R2_VIDEO_BASE.length).split(/[?#]/)[0];
  try { s = decodeURIComponent(s); } catch (_) {}
  return s.toLowerCase();
}

function _wmFmtDur(sec) {
  sec = Math.round(+sec || 0);
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p2 = n => String(n).padStart(2, '0');
  return h ? (h + ':' + p2(m) + ':' + p2(s)) : (m + ':' + p2(s));
}

// (dev0872) opts.auto — this run was not asked for by a human. The two
// automatic callers (the ?addwm=1 boot hook and the folder watcher) pass it,
// and it silences the two "nothing to do" toasts: a T that loads with every
// watermarked file already in it is the NORMAL case, and it was announcing
// itself on every reload. A run from the Housekeeping menu still reports, since
// there a silent no-op looks like a broken button.
async function housekeepingAddWatermarked(opts) {
  const auto = !!(opts && opts.auto === true);
  const PROXY = 'http://127.0.0.1:8081';
  let list;
  try {
    const r = await fetch(PROXY + '/wm/list');
    list = await r.json();
  } catch (_) {
    toast('⚠ Add Watermarked: proxy not reachable on 8081 — start proxy.js', 4000);
    return;
  }
  if (!list || !list.ok) {
    toast('⚠ Add Watermarked: ' + ((list && list.error) || 'proxy returned no list')
          + '\n(needs proxy dev0766+ — RESTART it if you just updated)', 5000);
    return;
  }
  const files = Array.isArray(list.files) ? list.files : [];
  if (!files.length) { if (!auto) toast('No media found in ' + list.dir, 3000); return; }
  // (dev1314) 2026-12-09: two barnacle clips reached R2 but never ml.json. The
  // tab was stale, so the rows were pushed into memory, save() refused, and
  // the "Added" toast below covered the NOT SAVED one. Check first, add nothing.
  if (await _mlDiskIsNewer()) { _wmStaleStop('Add Watermarked Media'); return; }
  const now = isoNow();

  // (dev1008) A folder's _link.txt names the page its media came from (the
  // proxy reports it per file as `linkpage`), and that is what G's `g` opens.
  // Filled on rows already in T as well as new ones — but only where linkpage
  // is empty or the noLinkpageYet sentinel: a source page set by hand wins.
  const pageByKey = new Map(files.filter(f => f.linkpage).map(f => [f.key.toLowerCase(), f.linkpage]));
  let linked = 0;
  if (pageByKey.size) {
    data.forEach(r => {
      const k = r && _wmLinkKey(r.link);
      const lp = k && pageByKey.get(k);
      if (!lp) return;
      const cur = String(r.linkpage || '').trim();
      if (cur && cur !== 'noLinkpageYet') return;
      r.linkpage = lp; r.DateModified = now; linked++;
    });
  }
  const linkedNote = linked ? '\n🔗 ' + linked + ' row(s) got their source page from _link.txt' : '';

  const have = new Set();
  data.forEach(r => { const k = r && _wmLinkKey(r.link); if (k) have.add(k); });
  const missing = files.filter(f => !have.has(f.key.toLowerCase()));

  if (!missing.length) {
    if (linked) { save(); render(); toast(linkedNote.slice(1), 3500); return; }
    if (!auto) toast('✓ All ' + files.length + ' watermarked file(s) are already in T', 3000);
    return;
  }
  // (dev0977) No confirm — Phil wants the missing rows added straight away.
  // Each becomes a row with link = R2_VIDEO_BASE + key, plus Mode and
  // vidLength (video) / MPix (photo) measured off the local file; tags empty.

  toast('🎬 Adding ' + missing.length + ' file(s)…', 2500);
  let probed = 0;
  for (const f of missing) {
    // Best-effort probe: a row with no duration is still a good row, and Calc
    // Lengths / Fill Mode can finish it later.
    let meta = null;
    try {
      const pr = await fetch(PROXY + '/wm/probe?key=' + encodeURIComponent(f.key));
      const pj = await pr.json();
      if (pj && pj.ok) { meta = pj; probed++; }
    } catch (_) {}
    // (dev0819) The proxy says which it is; the extension is the fallback for
    // an older proxy that predates the `image` flag.
    const isImg = meta ? !!meta.image : /\.(jpg|jpeg|png|gif)$/i.test(f.key);   // (dev1105) +gif
    // (dev1191) Sound files (TTS lines for slideshows) come through this path too.
    const isAud = meta && meta.audio != null ? !!meta.audio : /\.(ogg|opus|m4a|mp3)$/i.test(f.key);
    const row = {
      UID: nextUID(),
      link: _wmKeyToUrl(f.key),
      show: '1',
      DateAdded: now,
      DateModified: now,
      tags: [],
      Mute: '0',
      ftextSize: '0',
      FtextJunk: '0',
      MPix: 'V',
      vidLength: meta ? _wmFmtDur(meta.seconds) : ''
    };
    if (isImg) {
      // Same shape the ftext/link image paths use: megapixels to 1 dp (2 below
      // 0.1), and no vidLength at all rather than an empty one.
      delete row.vidLength;
      row.MPix = '';
      if (meta && meta.w && meta.h) {
        const mp = (meta.w * meta.h) / 1000000;
        row.MPix = mp >= 0.1 ? mp.toFixed(1) : mp.toFixed(2);
      }
    }
    if (meta && meta.w && meta.h) row.Mode = orientFromDims(meta.w, meta.h);
    // (dev1191) A sound file has no picture: ltype 'a', MPix 'A' (neither a
    // picture size nor 'V' for video), vidLength = how long it plays, no Mode.
    if (isAud) { row.ltype = 'a'; row.MPix = 'A'; delete row.Mode; }
    if (f.linkpage) row.linkpage = f.linkpage;   // (dev1008) from the folder's _link.txt
    if (!isAud && _wmIsMine(f.key, f.linkpage)) row.tags = [WM_MY_TAG];   // (dev1265) his own upload
    data.push(row);
  }
  save(); render();
  const nImg = missing.filter(f => /\.(jpg|jpeg|png|gif)$/i.test(f.key)).length;
  const nAud = missing.filter(f => /\.(ogg|opus|m4a|mp3)$/i.test(f.key)).length;   // (dev1191)
  const nVid = missing.length - nImg - nAud;
  const what = [nVid ? nVid + ' video(s)' : '', nImg ? nImg + ' photo(s)' : '',
                nAud ? nAud + ' sound file(s)' : ''].filter(Boolean).join(' + ');
  toast('✓ Added ' + what + ' to T'
        + (probed < missing.length
            ? '\n⚠ ' + (missing.length - probed) + ' could not be probed — run Calc Lengths / Fill Mode'
            : '\n   Mode + length/MPix filled from the local files')
        + linkedNote,
        5000);
}

// (dev1265) -- Tag My R2 Videos ----------------------------------------------
// Every VIDEO row on the media bucket that lacks the `myvideo` tag gets it.
// Photos, GIFs and sound files are left alone (Phil asked for videos), and so
// is anything _wmIsMine() says is not his. It works on the rows in memory and
// writes through save(), so no script edit of ml.json can be overwritten by an
// open tab. DateModified is NOT touched: a filing tag is not an edit, and fifty
// rows jumping to the top of a by-date sort would bury the real recent work.
function housekeepingTagMyR2() {
  // On the C screen `data` IS c.json and save() writes ml.json.
  if (typeof _cMode !== 'undefined' && _cMode) { toast('\u26a0 Not on the C screen \u2014 go back to T first', 3000); return; }
  const NOT_VIDEO = /\.(jpg|jpeg|png|gif|webp|ogg|opus|m4a|mp3|wav)$/i;
  const todo = [], notMine = [];
  let already = 0;
  data.forEach(r => {
    const k = r && _wmLinkKey(r.link);
    if (!k || NOT_VIDEO.test(k)) return;
    if (Array.isArray(r.tags) && r.tags.includes(WM_MY_TAG)) { already++; return; }
    (_wmIsMine(k, r.linkpage) ? todo : notMine).push(r);
  });
  // Chrome cuts a dialog off after 32 lines, so the names run on, not one a line.
  const name = r => {
    let n = String(r.link || '').split(/[?#]/)[0];
    n = n.slice(n.lastIndexOf('/') + 1);
    try { n = decodeURIComponent(n); } catch (_) {}
    n = n.replace(/\.[a-z0-9]+$/i, '');
    return r.UID + ' ' + (n.length > 34 ? n.slice(0, 33) + '\u2026' : n);
  };
  if (!todo.length) {
    toast('\u2713 Every R2 video of yours already has the ' + WM_MY_TAG + ' tag (' + already + ')'
          + (notMine.length ? '\n   ' + notMine.length + ' with a source page left alone' : ''), 4000);
    return;
  }
  if (!confirm('Tag ' + todo.length + ' R2 video row(s) with "' + WM_MY_TAG + '"?\n'
      + '(' + already + ' already have it. Photos, GIFs and sound files are not touched.)\n\n'
      + todo.map(name).join(';  ')
      + (notMine.length
          ? '\n\nLeft alone, ' + notMine.length + ' with a source page (somebody else\u2019s work):\n'
            + notMine.map(name).join(';  ')
          : ''))) return;
  todo.forEach(r => { r.tags = [...(Array.isArray(r.tags) ? r.tags : []), WM_MY_TAG]; });
  save(); render();
  toast('\u2713 Tagged ' + todo.length + ' R2 video row(s) ' + WM_MY_TAG, 4000);
}

// (dev1006) ── Sync R2 with Originals ─────────────────────────────────────────
// Rename, move or delete a master in M:\wm\originals\ and this makes the rest
// follow it: the R2 object, the watermarked\ twin, and T. How a rename is told
// apart from a delete (the original's size + mtime) is in proxy wmSyncPlan.
//   rename   the row keeps its UID, tags and ftext; only `link` changes, and the
//            same URL is rewritten wherever else ml.json or c.json carries it
//   restamp  the same, but the new folder stamps differently, so the next
//            Watermark & Upload stamps + uploads it under the new name; the
//            row (already pointing there) is blank until then
//   retire   a Watermark & Upload ran first and already published the new name;
//            the old rows are repointed at it. The bare row that run added is
//            left alone — a duplicate row is insurance here, not clutter.
//   delete   the rows go to deleted.json and out of T.
//            (dev1195) Phil's removal rule: a file removed from originals\ is
//            removed EVERYWHERE. So c.json grid cells holding its UID or its
//            link are emptied, and a <video>/<img> of it inside any c.json
//            ctxt or other ml.json row's ftext is taken out (a link to it
//            keeps its words, loses the link). A mention in plain prose is
//            only listed: only Phil knows what that sentence should say now.
//            Everything is listed in the confirm BEFORE anything changes.
// (dev1195) Old R2 objects and old twins are ERASED, not parked: they are
// copies with an old watermark of a master that is gone, and they took up R2
// space. Until dev1195 they went to _deleted/<date>/ and M:\wm\deleted\.
let _wmSyncRunning = false;
let _wmSyncAbort = false;

// Every media-bucket URL in a string. Stops only at whitespace, quotes and
// markup: `(` and `)` are legal in a key and encodeURIComponent leaves them
// bare — "(CC BY)" is in a live folder name.
const _WM_URL_RE = new RegExp(R2_VIDEO_BASE.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '[^\\s"\'<>]+', 'gi');

// Every URL that resolves to `fromLower` (compared like _wmLinkKey) → the URL
// of `toKey`, keeping any ?query/#fragment. Returns the new string + a count.
function _wmRewriteUrls(str, fromLower, toKey) {
  let n = 0;
  const s = String(str).replace(_WM_URL_RE, m => {
    if (_wmLinkKey(m) !== fromLower) return m;
    n++;
    return _wmKeyToUrl(toKey) + ((m.match(/[?#].*$/) || [''])[0]);
  });
  return { s, n };
}

// (dev1195) Take a deleted file out of HTML: every <video> (with its <source>s),
// <img> or stray <source> whose URL resolves to `fromLower` goes; an <a> to it
// is unwrapped, keeping its words. Returns the new string + how many went.
function _wmStripEmbeds(str, fromLower) {
  let n = 0;
  const hit = tag => (tag.match(_WM_URL_RE) || []).some(m => _wmLinkKey(m) === fromLower);
  const s = String(str)
    .replace(/<video\b[\s\S]*?<\/video\s*>/gi, m => (hit(m) ? (n++, '') : m))
    .replace(/<(?:img|source)\b[^>]*>/gi, m => (hit(m) ? (n++, '') : m))
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (m, attrs, inner) => (hit(attrs) ? (n++, inner) : m));
  return { s, n };
}
// Does any URL left in `str` still resolve to `fromLower`? (plain prose)
function _wmStillNamed(str, fromLower) {
  return (String(str).match(_WM_URL_RE) || []).some(m => _wmLinkKey(m) === fromLower);
}

// (dev1195) A c.json grid cell holding one of `uids`, or a link cell of the
// deleted file. Emptied to '' — or to its bare slide-grid marker ("4*"), which
// says what kind of slot it is, not what is in it (dev1189).
function _wmCellPointsAt(v, uids, fromLower) {
  if (v === undefined || v === null || !String(v).trim()) return false;
  const p = (typeof _gridParseCellVal === 'function') ? _gridParseCellVal(v) : { uid: String(v).trim(), link: '' };
  return !!((p.uid && uids.has(String(p.uid))) || (p.link && _wmLinkKey(p.link) === fromLower));
}
function _wmClearedCell(v) {
  const m = /^\s*([345]\s*\*)/.exec(String(v));
  return m ? m[1].replace(/\s+/g, '') : '';
}
function _wmIsCellKey(k) {
  return (typeof _isGridConfigCellKey === 'function') ? _isGridConfigCellKey(k)
    : (/^[1-9][a-i]$/.test(k) || k === '1L' || /^[123]P$/.test(k));
}

async function housekeepingSyncR2() {
  if (_wmSyncRunning) { toast('Sync R2 already running… (Esc to stop)', 2000); return; }
  // On the C screen `data` IS c.json and save() writes ml.json.
  if (typeof _cMode !== 'undefined' && _cMode) { toast('⚠ Not on the C screen — go back to T first', 3000); return; }
  const PROXY = 'http://127.0.0.1:8081';
  toast('🔄 Sync R2 — comparing originals\\, watermarked\\ and the bucket…', 60000);
  let plan;
  try {
    const r = await fetch(PROXY + '/wm/sync-plan');
    plan = await r.json();
  } catch (_) {
    toast('⚠ Sync R2: proxy not reachable on 8081 — start proxy.js', 4000);
    return;
  }
  if (!plan || !plan.ok) {
    toast('⚠ Sync R2: ' + ((plan && plan.error) || 'proxy returned no plan')
          + '\n(needs proxy dev1006+ — RESTART it if you just updated)', 6000);
    return;
  }
  // (dev1195) An older proxy parks removed files in _deleted/ instead of erasing
  // them, which is not what the confirm below says. Stop before anything changes.
  if (!plan.erases) {
    toast('⚠ Sync R2: proxy.js is older than dev1195 — RESTART proxy.js, then run this again', 6000);
    return;
  }
  const renames = plan.renames || [], deletes = plan.deletes || [], amb = plan.ambiguous || [];
  const r2Only = plan.r2Only || [], notInR2 = plan.notInR2 || [];
  // c.json from the same store the C screen uses, so a rewrite lands in what C shows.
  let cRows = [];
  try { if (typeof _cEnsureLoaded === 'function') { await _cEnsureLoaded(); cRows = _cData || []; } } catch (_) {}
  const rowsFor = key => data.filter(r => r && _wmLinkKey(r.link) === key.toLowerCase());

  const SHOW = 6;
  const listed = (arr, fmt) => arr.slice(0, SHOW).map(fmt).join('\n')
    + (arr.length > SHOW ? '\n   …and ' + (arr.length - SHOW) + ' more' : '');
  // Report-only. Nothing here is ever acted on.
  const notes = [];
  if (amb.length) notes.push('LEFT ALONE — more than one file matches (' + amb.length + '):\n'
    + listed(amb, a => '   ' + a.key + '  →?  ' + a.candidates.join('  |  ')));
  if (notInR2.length) notes.push('Stamped but NOT in R2 — an upload answered No? (' + notInR2.length + '):\n'
    + listed(notInR2, k => '   ' + k));
  if (r2Only.length) notes.push('In R2 with no local original or twin (' + r2Only.length + '):\n'
    + listed(r2Only, k => '   ' + k));
  if (plan.r2Error) notes.push('⚠ Could not list the bucket: ' + plan.r2Error);

  if (!renames.length && !deletes.length) {
    const ok = '✓ R2 is in sync — ' + ((plan.counts && plan.counts.published) || 0)
             + ' published file(s), nothing renamed or deleted in originals\\';
    if (notes.length) alert(ok + '\n\n' + notes.join('\n\n')); else toast(ok, 4000);
    return;
  }
  if (deletes.length && !(await _getDir())) {
    toast('⚠ Sync R2: set the project folder first — deleted rows are archived to deleted.json', 5000);
    return;
  }

  const rowCount = k => { const n = rowsFor(k).length; return n ? n + ' row' + (n === 1 ? '' : 's') : 'no row in T'; };
  const MODE_NOTE = {
    rename:  '',
    restamp: '\n      (new folder stamps differently — re-stamped by the next Watermark & Upload)',
    retire:  '\n      (already uploaded under the new name)'
  };
  let msg = plan.suspicious ? '⚠⚠ ' + plan.suspicious + '\n\n' : '';
  if (renames.length) msg += 'RENAMED / MOVED (' + renames.length + ') — rows keep their UID, tags and ftext:\n'
    + listed(renames, x => '   ' + x.from + '\n      → ' + x.to + '   [' + rowCount(x.from) + ']' + (MODE_NOTE[x.mode] || ''))
    + '\n\n';
  // (dev1195) What removing a deleted file touches besides its own rows, so the
  // confirm shows every grid cell and text it will change before it changes them.
  const delEffects = key => {
    const lk = key.toLowerCase();
    const own = rowsFor(key);
    const uids = new Set(own.map(r => String(r.UID)));
    const cells = [], embeds = [], left = [];
    cRows.forEach(r => {
      if (!r || r._salMeta) return;
      const g = 'c.json "' + (r.gname || '?') + '"';
      for (const k in r) {
        if (_wmIsCellKey(k)) { if (_wmCellPointsAt(r[k], uids, lk)) cells.push(g + ' ' + k); continue; }
        if (typeof r[k] !== 'string' || r[k].indexOf('sealifeandmore') < 0) continue;
        const x = _wmStripEmbeds(r[k], lk);
        if (x.n) embeds.push(g + ' ' + k);
        if (_wmStillNamed(x.s, lk)) left.push(g + ' ' + k);
      }
    });
    data.forEach(r => {
      if (!r || own.indexOf(r) >= 0) return;
      for (const k in r) {
        if (k === 'link' || typeof r[k] !== 'string' || r[k].indexOf('sealifeandmore') < 0) continue;
        const x = _wmStripEmbeds(r[k], lk);
        if (x.n) embeds.push('UID ' + r.UID + ' ' + k);
        if (_wmStillNamed(x.s, lk)) left.push('UID ' + r.UID + ' ' + k);
      }
    });
    return { cells, embeds, left };
  };
  const few = a => a.slice(0, 3).join(', ') + (a.length > 3 ? ' … (' + a.length + ' in all)' : '');
  if (deletes.length) msg += 'DELETED (' + deletes.length + ') — their rows go to deleted.json:\n'
    + listed(deletes, x => {
        const fx = delEffects(x.key);
        return '   ' + x.key + '   [' + rowCount(x.key) + ']'
          + (fx.cells.length  ? '\n      grid cells emptied: ' + few(fx.cells) : '')
          + (fx.embeds.length ? '\n      video/picture taken out of: ' + few(fx.embeds) : '')
          + (fx.left.length   ? '\n      ⚠ still named in (left as is): ' + few(fx.left) : '');
      })
    + '\n\n';
  msg += (deletes.length
           ? 'Deleted files: the R2 object and the watermarked copy are ERASED for good\n'
           + '(an old-watermark copy whose original is already gone).\n' : '')
       + (renames.length
           ? 'Renamed files: the old R2 object is erased once it has been copied to the\n'
           + 'new name (or, in a folder that stamps differently, re-stamped by the\n'
           + 'next Watermark & Upload).\n' : '')
       + 'The old URLs stop working (a browser that already fetched one may show\n'
       + 'its cached copy for a few hours). Esc stops between files.'
       + (notes.length ? '\n\n' + notes.join('\n\n') : '');
  if (plan.suspicious) {
    if (prompt(msg + '\n\nType SYNC to go ahead anyway') !== 'SYNC') { toast('Sync R2 cancelled', 2000); return; }
  } else if (!confirm(msg)) return;

  _wmSyncRunning = true;
  _wmSyncAbort = false;
  const onEsc = e => {
    if (e.key === 'Escape') { _wmSyncAbort = true; e.stopPropagation(); e.preventDefault(); }
  };
  window.addEventListener('keydown', onEsc, true);

  const now = isoNow();
  const ops = renames.map(x => Object.assign({ kind: x.mode }, x))
    .concat(deletes.map(x => ({ kind: 'delete', from: x.key })));
  const doomed = [], fails = [], warns = [], restamped = [], goneKeys = [];
  let nDone = 0, nLinks = 0, nRefs = 0, cChanged = false;
  try {
    let i = 0;
    for (const op of ops) {
      if (_wmSyncAbort) break;
      i++;
      toast('🔄 Sync R2  ' + i + '/' + ops.length + '\n   ' + op.from + '\n   (Esc to stop)', 120000);
      let j = null;
      try {
        const r = await fetch(PROXY + '/wm/sync-op', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: op.kind === 'rename' ? 'rename' : 'retire', from: op.from, to: op.to || '' })
        });
        j = await r.json();
      } catch (e) {
        j = { ok: false, error: String((e && e.message) || e) };
      }
      if (!j || !j.ok) fails.push(op.from + ' — ' + ((j && j.error) || 'no answer'));
      // `partial`: R2 changed but the local twin could not move. R2 is what the
      // public sees, so the rows still follow it.
      if (!j || !(j.ok || j.partial)) continue;
      nDone++;
      (j.warnings || []).forEach(w => warns.push(op.from + ' — ' + w));
      if (op.kind === 'delete') {
        goneKeys.push(op.from);
        rowsFor(op.from).forEach(r => { if (doomed.indexOf(r) < 0) doomed.push(r); });
        continue;
      }
      if (op.kind === 'restamp') restamped.push(op.to);
      const fromLower = op.from.toLowerCase();
      const newUrl = _wmKeyToUrl(op.to);
      rowsFor(op.from).forEach(r => { r.link = newUrl; r.DateModified = now; nLinks++; });
      data.forEach(r => {
        if (!r) return;
        let touched = false;
        for (const k in r) {
          if (k === 'link' || typeof r[k] !== 'string' || r[k].indexOf('sealifeandmore') < 0) continue;
          const x = _wmRewriteUrls(r[k], fromLower, op.to);
          if (x.n) { r[k] = x.s; nRefs += x.n; touched = true; }
        }
        if (touched) r.DateModified = now;
      });
      cRows.forEach(r => {
        if (!r || r._salMeta) return;
        for (const k in r) {
          if (typeof r[k] !== 'string' || r[k].indexOf('sealifeandmore') < 0) continue;
          const was = r[k];
          const x = _wmRewriteUrls(was, fromLower, op.to);
          if (!x.n) continue;
          r[k] = x.s; nRefs += x.n; cChanged = true;
          // A Lock holds ctxt to its last-saved text (collection.js dev0942). This is
          // the file the text points at being renamed, not an edit, so the lock's
          // baseline moves with it — otherwise cSaveToFile would revert it.
          if (k === 'ctxt' && typeof _cLockedCtxt !== 'undefined' && _cLockedCtxt.get(r) === was) {
            _cLockedCtxt.set(r, x.s);
          }
        }
      });
      // The bucket has already moved, so an interrupted run must not lose the
      // links that follow it.
      if (nDone % 10 === 0) save();
    }
  } finally {
    window.removeEventListener('keydown', onEsc, true);
    _wmSyncRunning = false;
  }

  // Archive first, remove second: if deleted.json cannot be written the rows stay.
  let nArchived = 0, archiveFailed = false;
  if (doomed.length) {
    if (await _saveToDeletedJson(doomed)) {
      for (let di = data.length - 1; di >= 0; di--) if (doomed.indexOf(data[di]) >= 0) data.splice(di, 1);
      nArchived = doomed.length;
      try { checkedRows.clear(); } catch (_) {}
    } else archiveFailed = true;
  }
  // (dev1195) The removal rule: nothing is left pointing at a deleted file.
  // UID cells only when the rows really went (deleted.json written) — a kept row
  // keeps its cells. Link cells and embeds go regardless: the object is gone.
  let nCells = 0, nEmbeds = 0;
  if (goneKeys.length) {
    const goneUids = new Set(archiveFailed ? [] : doomed.map(r => String(r.UID)));
    for (const key of goneKeys) {
      const lk = key.toLowerCase();
      cRows.forEach(r => {
        if (!r || r._salMeta) return;
        for (const k in r) {
          if (_wmIsCellKey(k)) {
            if (_wmCellPointsAt(r[k], goneUids, lk)) { r[k] = _wmClearedCell(r[k]); nCells++; cChanged = true; }
            continue;
          }
          if (typeof r[k] !== 'string' || r[k].indexOf('sealifeandmore') < 0) continue;
          const was = r[k];
          const x = _wmStripEmbeds(was, lk);
          if (!x.n) continue;
          r[k] = x.s; nEmbeds += x.n; cChanged = true;
          // Same Lock-baseline move as a rename: the file went, nobody edited the text.
          if (k === 'ctxt' && typeof _cLockedCtxt !== 'undefined' && _cLockedCtxt.get(r) === was) {
            _cLockedCtxt.set(r, x.s);
          }
        }
      });
      data.forEach(r => {
        if (!r) return;
        let touched = false;
        for (const k in r) {
          if (k === 'link' || typeof r[k] !== 'string' || r[k].indexOf('sealifeandmore') < 0) continue;
          const x = _wmStripEmbeds(r[k], lk);
          if (x.n) { r[k] = x.s; nEmbeds += x.n; touched = true; }
        }
        if (touched) r.DateModified = now;
      });
    }
  }
  if (nDone) { save(); try { buildSort(); } catch (_) {} }
  if (cChanged && typeof cSaveToFile === 'function') { try { await cSaveToFile(); } catch (_) {} }
  render();

  const lines = ['✓ Sync R2' + (_wmSyncAbort ? ' (stopped)' : '') + ' — ' + nDone + '/' + ops.length + ' file(s) done'];
  if (nLinks) lines.push('   ' + nLinks + ' row link(s) moved to the new name');
  if (nRefs) lines.push('   ' + nRefs + ' other reference(s) rewritten' + (cChanged ? ' (incl. c.json)' : ''));
  if (nArchived) lines.push('   ' + nArchived + ' row(s) archived to deleted.json and removed');
  if (nCells) lines.push('   ' + nCells + ' c.json grid cell(s) emptied');
  if (nEmbeds) lines.push('   ' + nEmbeds + ' video/picture(s) taken out of c.json text or ftext');
  if (archiveFailed) lines.push('⚠ deleted.json could not be written — ' + doomed.length + ' row(s) KEPT; delete them by hand');
  if (fails.length) lines.push('⚠ ' + fails.length + ' failed:\n   ' + fails.slice(0, 4).join('\n   '));
  if (warns.length) lines.push('⚠ ' + warns.slice(0, 3).join('\n   '));
  toast(lines.join('\n'), (fails.length || warns.length || archiveFailed) ? 10000 : 5000);

  if (restamped.length && !_wmSyncAbort && confirm(restamped.length + ' file(s) moved into a folder that stamps differently:\n'
      + restamped.slice(0, SHOW).map(k => '   ' + k).join('\n')
      + '\n\nTheir rows already point at the new name, but show nothing until they\n'
      + 'are stamped and uploaded. Run Watermark & Upload New Media now?')) {
    housekeepingWatermarkNew();
  }
}

// (dev0874) ── Sweep Flash Candidates ─────────────────────────────────────────
// The batch end of MakeCard. Drop a pile of screenshots in
// M:\wm\flashcandidates\ and this walks them: JPEG → M:\wm\flashimages\ → R2 →
// one ml.json row each, ltype 'f0'.
//
// THE ltype LADDER (dev0874). A flash card's ltype records how far along it is,
// so the LTYPE filter pills double as the worklist:
//   f0  picture only — swept in, nothing identified yet
//   f1  identified — title, confidence, alternatives, sources filled in
//   f2  Phil has reviewed it and agrees — production
//   f3  reviewed by an expert
// The grid renders f1+ as turnable cards; f0 shows its picture with an empty
// back, because there is nothing to turn to yet. See _gridCardParts in grid.js.
//
// One request per candidate, not one for the folder: 200 screenshots is 200 R2
// uploads, and a single request that runs for minutes shows no progress and
// cannot be stopped. Esc aborts between files; every file already uploaded
// keeps its row, because the proxy has already moved the source to _done\.
let _flashSweepRunning = false;
let _flashSweepAbort = false;

async function housekeepingSweepFlashCandidates() {
  if (_flashSweepRunning) { toast('Flash sweep already running… (Esc to abort)', 2000); return; }
  // On the C screen `data` IS c.json and save() writes ml.json — pushing rows
  // here would drop flash cards into the grid config. Same guard as MakeCard.
  if (typeof _cMode !== 'undefined' && _cMode) { toast('⚠ Not on the C screen — go back to T first', 3000); return; }
  const PROXY = 'http://127.0.0.1:8081';

  let list;
  try {
    const r = await fetch(PROXY + '/card/candidates', { method: 'POST', body: '{}' });
    list = await r.json();
  } catch (_) {
    toast('⚠ Sweep Flash: proxy not reachable on 8081 — start proxy.js', 4000);
    return;
  }
  if (!list || !list.ok) {
    toast('⚠ Sweep Flash: ' + ((list && list.error) || 'proxy returned no list')
          + '\n(needs proxy dev0874+ — RESTART it if you just updated)', 5000);
    return;
  }
  const files = Array.isArray(list.files) ? list.files : [];
  if (!files.length) { toast('No candidates in ' + list.dir + ' — drop some screenshots in there first', 4000); return; }

  const preview = files.slice(0, 12).map(f => '  • ' + f.name).join('\n')
                + (files.length > 12 ? '\n  … and ' + (files.length - 12) + ' more' : '');
  if (!confirm('Sweep ' + files.length + ' flash-card candidate(s) into T?\n\n' + preview
               + '\n\nEach one is converted to JPEG, uploaded to R2, and added as an'
               + '\nltype "f0" row — the picture only, no answer yet.'
               + '\nThe original moves to _done\\ once R2 confirms, so a re-run'
               + '\nnever duplicates. Esc aborts.')) return;

  _flashSweepRunning = true;
  _flashSweepAbort = false;
  // Capture phase, so it pre-empts T's own Escape handling during the run.
  const onEsc = e => {
    if (e.key === 'Escape') { _flashSweepAbort = true; e.stopPropagation(); e.preventDefault(); }
  };
  window.addEventListener('keydown', onEsc, true);

  const TOTAL = files.length;
  let done = 0, failed = 0, i = 0;
  const failSamples = [];
  const now = isoNow();
  try {
    for (const f of files) {
      if (_flashSweepAbort) break;
      i++;
      toast('🃏 Sweeping flash candidates…  ' + i + '/' + TOTAL + '\n   ' + f.name + '\n   (Esc to abort)', 120000);
      let j = null;
      try {
        const r = await fetch(PROXY + '/card/sweep', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: f.name })
        });
        j = await r.json();
      } catch (e) {
        j = { ok: false, error: String((e && e.message) || e) };
      }
      if (!j || !j.ok || !j.url) {
        failed++;
        if (failSamples.length < 4) failSamples.push(f.name + ' — ' + ((j && j.error) || 'no url returned'));
        continue;
      }
      const row = {
        UID: nextUID(),
        link: '',
        show: '1',
        DateAdded: now,
        DateModified: now,
        tags: [],
        // 'f0' = swept, not yet identified. A STRING, not a number: dev0856
        // learned that `ltype: 0` is falsy and collapses into the "none" bucket.
        ltype: 'f0',
        ftext: _flashCardFtext(j.url),
        // The source filename, so the row is recognisable in T before anything
        // has identified it. The identify pass overwrites this with the real name.
        VidTitle: String(f.name).replace(/\.[^.]+$/, '')
      };
      if (j.w && j.h) {
        row.Mode = orientFromDims(j.w, j.h);
        const mp = (j.w * j.h) / 1000000;
        row.MPix = mp >= 0.1 ? mp.toFixed(1) : mp.toFixed(2);
      }
      data.push(row);
      done++;
      // Save in batches: the bytes are already live on R2 and the source is
      // already in _done\, so an interrupted run must not lose the rows that
      // point at them.
      if (done % 10 === 0) save();
    }
  } finally {
    window.removeEventListener('keydown', onEsc, true);
    _flashSweepRunning = false;
  }

  if (done) {
    save();
    try { sortCol = 'DateAdded'; sortDir = 'desc'; buildSort(); } catch (_) {}
  }
  render();
  toast('✓ Flash sweep' + (_flashSweepAbort ? ' (aborted)' : '') + ' — ' + done + '/' + TOTAL + ' added as ltype f0'
        + (failed ? '\n⚠ ' + failed + ' failed:\n   ' + failSamples.join('\n   ') : '')
        + (done ? '\n   Filter LTYPE ▸ f0 to see them' : ''),
        failed ? 9000 : 5000);
}

// The picture half of a flash card's ftext — byte-identical to the first
// section makecard.js's _mcBuildFtext writes, so a swept card and a MakeCard
// card are the same shape. No <hr> yet: the sections after the first break are
// the answer, and an f0 has none. makeCardSplit's "no break at all" branch
// already handles that.
// (dev0875) cardtypes.js owns the canonical definition, because the identify
// pass rebuilds the whole ftext — picture and both answer sections — from one
// place. The inline copy is the fallback for a load order where cardtypes.js
// has not run yet, and must stay byte-identical to it.
function _flashCardFtext(imgUrl) {
  if (window.CardTypes && typeof window.CardTypes.pictureSection === 'function') {
    return window.CardTypes.pictureSection(imgUrl);
  }
  const u = String(imgUrl).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return '<p style="text-align:center;margin:0 0 10px 0;">'
       + '<img src="' + u + '" alt="" '
       + 'style="max-width:100%;max-height:82vh;height:auto;border-radius:8px;">'
       + '</p>';
}

// (dev0876) ── Sample flash card → a real, throwaway row ────────────────────
// Reviewing a card type by reading its rendered HTML in a console, or by
// staring at the source in Xe, tells you almost nothing about the thing that
// actually matters: whether the turn face reads at grid-cell size. The only
// honest preview is a row going through the real pipeline — Xs, G, the turn,
// the F badge — so this makes one.
//
// The row is marked `sampleCard:'1'`, which is what Remove Sample Cards finds.
// A marker beats matching on the title: a title is editable, and a review row
// is exactly the kind of thing you scribble on before deleting it.
function housekeepingSampleFlashCard() {
  if (typeof _cMode !== 'undefined' && _cMode) { toast('⚠ Not on the C screen — go back to T first', 3000); return; }
  if (!window.CardTypes) { toast('⚠ cardtypes.js not loaded — hard-refresh (Ctrl+Shift+R)', 4000); return; }
  const typeId = window.CardTypes.DEFAULT;
  const t = window.CardTypes.get(typeId);
  if (!t) { toast('⚠ unknown cardType: ' + typeId, 3000); return; }

  const cardData = t.sample();
  const now = isoNow();
  const row = {
    UID: nextUID(),
    link: '',
    show: '1',
    DateAdded: now,
    DateModified: now,
    tags: [],
    // f1 = identified. The whole point is to see a card WITH a back, which is
    // the state the identify pass will leave rows in.
    ltype: 'f1',
    cardType: typeId,
    // The answer as data, kept beside the HTML it rendered to. This is the row
    // shape the identify pass will write, so exercising it now means the
    // renderer and the storage are proven before any API call exists.
    cardData: JSON.stringify(cardData),
    // A real image already on R2, so the card has a genuine picture front
    // rather than a broken-image box.
    ftext: window.CardTypes.sampleFtext(typeId),
    VidTitle: 'SAMPLE CARD — ' + typeId,
    sampleCard: '1'
  };
  data.push(row);
  save();
  try { sortCol = 'DateAdded'; sortDir = 'desc'; buildSort(); } catch (_) {}
  render();
  toast('🧪 Sample ' + typeId + ' card added — UID ' + row.UID + ', ltype f1'
        + '\n   It is at the top of T. Open it in Xs to see the card,'
        + '\n   or put it in a grid to check the turn face at cell size.'
        + '\n   Housekeeping ▸ Remove Sample Cards clears it.', 8000);
}

// (dev1189) AddBlank - a new row with a fresh UID and nothing else in it: the
// start of a slide grid's script (its 1b), or any text written from scratch.
// It lands at the top of T (DateAdded, newest first) with focus on it, so E
// opens it in Xe straight away.
// (dev1307) quiet = no toast (tNewRowXe opens the editor straight away). Returns the row.
function housekeepingAddBlank(quiet) {
  if (typeof _cMode !== 'undefined' && _cMode) { toast('\u26A0 Not on the C screen \u2014 go back to T first', 3000); return; }
  const now = isoNow();
  const row = { UID: nextUID(), link: '', show: '1', DateAdded: now, DateModified: now, tags: [] };
  data.push(row);
  save();
  try { sortCol = 'DateAdded'; sortDir = 'desc'; buildSort(); } catch (_) {}
  render();
  const di = data.indexOf(row);
  const vi = sortedIdx ? sortedIdx.indexOf(di) : di;
  if (vi >= 0) {
    focus = { r: vi, c: 0 };
    render();
    if (typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(vi);
  }
  if (typeof window.setLastUID === 'function') window.setLastUID(row.UID);
  if (quiet !== true) toast('\u2795 Blank row added \u2014 UID ' + row.UID + '\n   E opens it in Xe.', 4000);
  return row;
}
// (dev1307) New row: AddBlank, then straight into Xe to write its ftext.
// Alt+N on T, and the top choice of the MakeCard window.
function tNewRowXe() {
  const row = housekeepingAddBlank(true);
  if (!row) return;
  if (typeof gridOpenTextEditor === 'function') gridOpenTextEditor('', row);
  else toast('Blank row added - UID ' + row.UID + ' (text editor not available)', 3000);
}
window.tNewRowXe = tNewRowXe;

// (dev0877) The stage BEFORE formatting. Same picture, but both back sections
// carry the research dump verbatim — no headings, no lists, no emphasis. The
// point is to decide the formatting by doing it: cut section 2 down by hand in
// Xe until it says what a card should say, leave section 3 as the untouched
// original, and let the shape you arrive at drive what the schema and the
// renderer ought to be. Formatting it here first would be answering the
// question the card is being made to ask.
function housekeepingSampleRawFlashCard() {
  if (typeof _cMode !== 'undefined' && _cMode) { toast('⚠ Not on the C screen — go back to T first', 3000); return; }
  if (!window.CardTypes || typeof window.CardTypes.rawFtext !== 'function') {
    toast('⚠ cardtypes.js not loaded (or pre-dev0877) — hard-refresh (Ctrl+Shift+R)', 4500); return;
  }
  const typeId = window.CardTypes.DEFAULT;
  const t = window.CardTypes.get(typeId);
  if (!t || typeof t.sampleRaw !== 'function') { toast('⚠ cardType ' + typeId + ' has no raw sample', 3000); return; }

  const now = isoNow();
  const row = {
    UID: nextUID(),
    link: '',
    show: '1',
    DateAdded: now,
    DateModified: now,
    tags: [],
    ltype: 'f1',
    cardType: typeId,
    // The dump as text, beside the HTML it was wrapped in — so a reformat can
    // start from the source rather than from unpicked markup.
    cardRaw: t.sampleRaw(),
    ftext: window.CardTypes.rawFtext(typeId),
    VidTitle: 'SAMPLE RAW CARD — ' + typeId,
    sampleCard: '1'
  };
  data.push(row);
  save();
  try { sortCol = 'DateAdded'; sortDir = 'desc'; buildSort(); } catch (_) {}
  render();
  toast('🧪 RAW ' + typeId + ' card added — UID ' + row.UID
        + '\n   Both back sections hold the research dump verbatim.'
        + '\n   Cut section 2 down in Xe; section 3 is the untouched original.', 8000);
}

// The other half — because a review row you cannot get rid of in one action is
// a review row you stop making.
function housekeepingRemoveSampleCards() {
  if (typeof _cMode !== 'undefined' && _cMode) { toast('⚠ Not on the C screen — go back to T first', 3000); return; }
  const hits = data.filter(r => r && String(r.sampleCard || '') === '1');
  if (!hits.length) { toast('No sample cards in the table — nothing to remove', 2500); return; }
  if (!confirm('Delete ' + hits.length + ' sample flash-card row(s)?\n\n'
               + hits.slice(0, 10).map(r => '  • UID ' + r.UID + ' — ' + (r.VidTitle || '')).join('\n')
               + (hits.length > 10 ? '\n  … and ' + (hits.length - 10) + ' more' : '')
               + '\n\nThey are archived to deleted.json like any other delete.')) return;
  // Archived, not vaporised — the same courtesy deleteChecked gives every other
  // row. _saveToDeletedJson takes an array or a single row.
  const uids = new Set(hits.map(r => r.UID));
  try { _saveToDeletedJson(hits); } catch (_) {}
  for (let i = data.length - 1; i >= 0; i--) if (uids.has(data[i].UID)) data.splice(i, 1);
  checkedRows.clear();
  save(); buildSort(); render();
  toast('✓ Removed ' + hits.length + ' sample card row(s)', 3000);
}

function _extractYTVideoId(url) {
  // Matches ?v= or &v= — handles any parameter order (fixes watch?v= as first param)
  let m = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (m) return m[1];
  m = url.match(/(?:shorts|embed)\/([a-zA-Z0-9_-]{11})/);
  if (m) return m[1];
  m = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (m) return m[1];
  return null;
}

async function housekeepingFillYTMeta() {
  // (dev0504) YouTube rows missing title, author OR ftext. ftext is included so this
  // can backfill the cookieless oEmbed ftext on videos added while YouTube bot-walls
  // yt-dlp (which is why new YT rows currently come in with an author but no ftext).
  // (dev0807) A row whose ftext is ONLY the oEmbed stub is now a candidate too:
  // it was left that way by a yt-dlp timeout/bot-wall, so it looks "done" and every
  // pass since has skipped it (that's how the last two YouTube adds ended up with
  // no real description).
  const rows = data.filter(r => {
    if (!r || !r.link) return false;
    if (!_extractYTVideoId(r.link)) return false;
    return !r.VidTitle || !r.VidAuthor || !r.ftext || _isOembedStubFtext(r.ftext);
  });
  if (!rows.length) { toast('No YouTube rows with missing title / author / ftext', 2500); return; }
  // (dev0807) Newest first — the rows the user just added are the ones they are
  // asking about, and a long run can be aborted with Esc part-way.
  rows.sort((a, b) => String(b.DateAdded || '').localeCompare(String(a.DateAdded || '')));
  const needFtext = rows.filter(r => !r.ftext || _isOembedStubFtext(r.ftext)).length;
  // (dev0807) RICH mode asks yt-dlp for the real description first (proxy, cookieless)
  // and only falls back to oEmbed per row. It is far slower than the oEmbed-only pass,
  // so it is opt-in per run.
  let rich = needFtext > 0 && confirm(
    '📺 YT Meta — ' + rows.length + ' row(s) need title / author / ftext'
    + ' (' + needFtext + ' need real ftext).\n\n'
    + 'OK  = RICH pass: yt-dlp fetches the full description for each row that needs\n'
    + '      ftext (newest first). Slower — allow roughly '
    + Math.max(1, Math.round(needFtext * 6 / 60)) + '–' + Math.max(2, Math.round(needFtext * 20 / 60))
    + ' min for ' + needFtext + ' row(s).\n'
    + '      Press Esc to stop; everything fetched so far is kept.\n\n'
    + 'Cancel = FAST pass: oEmbed only (title + @author stub ftext), no descriptions.'
  );
  toast('📺 Fetching YouTube metadata for ' + rows.length + ' row(s)…'
    + (rich ? '\n   (rich yt-dlp pass — Esc to stop)' : ''), 3000);
  let done = 0, skipped = 0, richDone = 0;
  // (dev0808) Bot-wall detection. A VPN/datacenter exit IP gets "Sign in to confirm
  // you're not a bot" from YouTube in ~2s, so a rich run over hundreds of rows races
  // through producing NOTHING and looks like the feature is broken (it isn't — it's
  // the exit IP). Count consecutive walled rows and give up on rich after a few,
  // saying WHY, then finish with the fast oEmbed pass. See the dev0508/0509 pass,
  // which bails the same way.
  const BOTWALL_LIMIT = 3;
  const isBotWall = m => /not a bot|Sign in to confirm|cookies-from-browser/i.test(String(m || ''));
  let botWallRun = 0, botWalled = false, richErr = '';
  const failed = [];
  // (dev0807) Esc aborts a rich run mid-flight (capture phase, same idea as the
  // orientation pass), and the handler is removed in the finally below.
  let ytMetaAbort = false;
  const onYtMetaEsc = e => {
    if (e.key === 'Escape') { ytMetaAbort = true; e.stopPropagation(); e.preventDefault(); }
  };
  if (rich) window.addEventListener('keydown', onYtMetaEsc, true);
  try {
  let idx = 0;
  for (const row of rows) {
    if (ytMetaAbort) break;
    idx++;
    try {
      const vid = _extractYTVideoId(row.link);
      // (dev0807) RICH: real description via the yt-dlp proxy bridge. Only for rows
      // that actually need ftext — a row here only for a missing title/author costs
      // nothing extra. On any failure we fall straight through to oEmbed below.
      if (rich && (!row.ftext || _isOembedStubFtext(row.ftext)) && typeof _ytdlpFetchMeta === 'function') {
        toast('📺 yt-dlp ' + idx + '/' + rows.length + ' — ' + (row.VidTitle || row.link).slice(0, 48)
          + '\n   ✓ ' + richDone + ' rich'
          + (botWallRun ? '  ·  🚫 ' + botWallRun + ' bot-walled' : '')
          + '  ·  (Esc to stop)', 120000);
        try {
          const ymeta = await _ytdlpFetchMeta(row.link);
          const ydesc = String((ymeta && ymeta.description) || '').trim();
          botWallRun = 0;                     // a clean answer clears the wall streak
          if (ydesc) {
            row.ftext = _ytdlpBuildFtext(ymeta, row.link);
            const yh = _ytdlpAuthorHandle(ymeta);
            if (!row.VidAuthor && yh) row.VidAuthor = yh;
            if (!row.VidTitle && ymeta.title) row.VidTitle = _normalizeText(ymeta.title).replace(/\s+/g, ' ').trim();
            // (dev1272) keep yt-dlp's duration as vidLength (was only set by opening E)
            if (!row.vidLength && +ymeta.duration > 0 && typeof _ytdlpFmtDur === 'function') row.vidLength = _ytdlpFmtDur(ymeta.duration);
            const ud = String((ymeta && ymeta.upload_date) || '');
            if (!row.VidDate && /^\d{8}$/.test(ud)) {
              row.VidDate = ud.slice(0, 4) + '-' + ud.slice(4, 6) + '-' + ud.slice(6, 8);
            }
            row.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
            done++; richDone++;
            save(); if (typeof render === 'function') render();
            continue;                       // rich ftext landed — no oEmbed needed
          }
        } catch (err) {
          const em = (err && err.message) || 'error';
          console.warn('[ytMeta] yt-dlp failed, falling back to oEmbed:', row.link, em);
          if (isBotWall(em)) {
            botWallRun++;
            if (!richErr) richErr = em.slice(0, 160);
            if (!richDone && botWallRun >= BOTWALL_LIMIT) {
              // Every rich attempt so far was walled → the IP is the problem, not the
              // rows. Stop asking yt-dlp and let the fast oEmbed pass finish the run.
              rich = false; botWalled = true;
              toast('🚫 YouTube is bot-walling this IP — every yt-dlp call returned\n'
                + '   "Sign in to confirm you\'re not a bot".\n\n'
                + '   That is the VPN, not the videos: a datacenter exit gets walled,\n'
                + '   a home IP does not. Turn the VPN off (or rotate the exit) and\n'
                + '   re-run for full descriptions.\n\n'
                + '   Continuing with the fast oEmbed pass (title + author only).', 9000);
            }
          } else { botWallRun = 0; }
        }
        if (ytMetaAbort) break;
      }
      // Always use canonical watch URL for oEmbed — avoids Shorts/embed quirks
      const canonUrl = 'https://www.youtube.com/watch?v=' + vid;
      const res = await fetch('https://www.youtube.com/oembed?url=' + encodeURIComponent(canonUrl) + '&format=json');
      if (!res.ok) {
        // 401 = age-restricted/private, 404 = deleted/unavailable
        failed.push(vid + ' (HTTP ' + res.status + ')');
        continue;
      }
      const meta = await res.json();
      let changed = false;
      // Prefer @handle from author_url if YouTube exposes the /@handle path.
      let author = meta.author_name ? '@' + meta.author_name : '';
      if (meta.author_url) { const m = meta.author_url.match(/\/@([^/?#]+)/); if (m) author = '@' + m[1]; }
      if (meta.title && !row.VidTitle) { row.VidTitle = meta.title; changed = true; }
      if (author && !row.VidAuthor) { row.VidAuthor = author; changed = true; }
      // (dev0504) Minimal cookieless ftext (title + @author + source link) when absent.
      if (!row.ftext && (meta.title || author)) {
        row.ftext = _oembedBuildFtext(meta.title || '', author, row.link); changed = true;
      }
      if (changed) {
        row.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
        done++;
      } else { skipped++; }
    } catch(e) { failed.push(row.link.slice(0, 60) + ' (network err)'); }
  }
  } finally {
    if (rich) window.removeEventListener('keydown', onYtMetaEsc, true);
  }
  if (done) { save(); render(); }
  let msg = '📺 YT Meta: ' + done + ' updated';
  if (richDone) msg += ' (' + richDone + ' with a full yt-dlp description)';
  if (ytMetaAbort) msg += ' — stopped with Esc';
  if (botWalled) {
    msg += '\n🚫 No descriptions: YouTube bot-walled every yt-dlp call.'
         + '\n   Almost always the VPN — turn it off / rotate the exit, then re-run.'
         + (richErr ? '\n   ' + richErr : '');
  }
  if (skipped) msg += ', ' + skipped + ' already complete';
  if (failed.length) {
    msg += '\n⚠ ' + failed.length + ' unavailable (age-restricted / private / deleted):\n';
    msg += failed.slice(0, 5).join('\n');
    if (failed.length > 5) msg += '\n…and ' + (failed.length - 5) + ' more';
  }
  toast(msg, failed.length ? 7000 : 4000);
}

// ── (dev0508/0509) Check YT Orientation ────────────────────────────────────
// Classify every YouTube row portrait (Shorts) vs landscape by querying real
// width×height via yt-dlp (proxy /exec/ytdlp → _ytdlpFetchMeta). The cookieless
// path only works OFF-VPN — a VPN/datacenter IP gets bot-walled (that was the
// "no dimensions" failure); a residential IP returns dims fine.
// (dev0509) RATE-LIMIT SAFETY: ~700 cookieless calls in one burst can still trip
// YouTube's per-IP throttle / bot-wall even from home. So requests are PACED with
// a randomized per-row gap plus occasional longer "rest" pauses (irregular,
// human-ish cadence). Esc short-circuits any pending delay and aborts. Reports
// clearly WHETHER dims came back, shows a live progress toast, bails early if the
// first rows all come back empty (bot-wall signature), and tallies portrait/landscape.
let _ytOrientRunning = false;
let _ytOrientAbort = false;
// Abortable sleep: resolves after ms OR as soon as _ytOrientAbort flips (so Esc
// doesn't have to wait out a multi-second gap / rest).
function _ytOrientSleep(ms) {
  return new Promise(resolve => {
    const start = Date.now();
    const id = setInterval(() => {
      if (_ytOrientAbort || Date.now() - start >= ms) { clearInterval(id); resolve(); }
    }, 150);
  });
}
async function housekeepingFillYTOrient() {
  if (_ytOrientRunning) { toast('YT orientation check already running… (Esc to abort)', 2000); return; }
  if (typeof _ytdlpFetchMeta !== 'function') { toast('yt-dlp pipeline not loaded', 2500); return; }
  const allYT = data.filter(r => r && r.link && _extractYTVideoId(r.link));
  if (!allYT.length) { toast('No YouTube rows found', 2500); return; }
  // (dev0514) Skip rows already classified with a Mode letter (L/P/S); only process
  // cells that are empty or hold an obsolete number. rowMode() maps legacy 0/1 → L/P,
  // so a not-yet-migrated '0'/'1' reads as a letter and is correctly skipped; truly
  // obsolete numerics (e.g. 50) read as '' and fall into the to-do set.
  // (dev0535) Process a row if it lacks a Mode letter OR a VidDate — one yt-dlp call
  // returns both, so the same pass fills orientation and the upload date.
  const hasMode = r => /^[LPS]$/.test(rowMode(r));
  const hasDate = r => !!String(r.VidDate || '').trim();
  const rows = allYT.filter(r => !hasMode(r) || !hasDate(r));
  const skipped = allYT.length - rows.length;
  if (!rows.length) {
    toast('✓ All ' + allYT.length + ' YouTube row(s) already have a Mode (L/P/S) and a date — nothing to do.', 4000);
    return;
  }
  if (!confirm(
    'Check portrait/landscape + upload date for ' + rows.length + ' YouTube row(s) via yt-dlp?\n\n'
    + (skipped ? '(' + skipped + ' already have both a Mode letter and a date — skipped.)\n\n' : '')
    + 'Each video is queried once for its real width×height and upload date;\n'
    + 'Mode is set (P = portrait / Shorts, L = landscape) and the date → VidDate.\n'
    + 'Runs one row at a time with randomized delays + occasional rests to avoid\n'
    + 'tripping YouTube\'s per-IP rate-limit — expect roughly 1–1.5 hours for ' + rows.length + ' rows.\n'
    + 'Press Esc to abort at any point.\n\n'
    + 'NOTE: only works OFF-VPN. On a VPN, YouTube bot-walls and you\'ll\n'
    + 'get a clear "no dimensions" report (Mode/date left unchanged).'
  )) return;

  _ytOrientRunning = true;
  _ytOrientAbort = false;
  // Esc → abort (capture-phase so it pre-empts T/other Escape handlers during the run).
  const onEsc = e => {
    if (e.key === 'Escape') { _ytOrientAbort = true; e.stopPropagation(); e.preventDefault(); }
  };
  window.addEventListener('keydown', onEsc, true);

  const psCol = (typeof getPSCol === 'function') ? getPSCol() : 'P/S';
  const TOTAL = rows.length;
  const PROBE_FAIL_LIMIT = 5;   // first N rows empty + 0 successes ⇒ assume bot-wall, bail
  // (dev0509) Pacing knobs — randomized gap between rows + irregular longer rests.
  const GAP_MIN = 1000, GAP_MAX = 4000;          // per-row delay (ms), random in range
  const REST_ROWS_MIN = 35, REST_ROWS_MAX = 60;  // take a rest after a random row count
  const REST_MIN = 20000, REST_MAX = 45000;      // rest duration (ms), random in range
  const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
  let nextRestAt = randInt(REST_ROWS_MIN, REST_ROWS_MAX);
  let portrait = 0, landscape = 0, noInfo = 0, failed = 0, changed = 0, datesFilled = 0, i = 0;
  let consecutiveEmpty = 0;
  let botWalled = false;
  const failSamples = [];
  try {
    for (const row of rows) {
      if (_ytOrientAbort) break;
      i++;
      toast('📐 Checking YT orientation…  ' + i + '/' + TOTAL
        + '\n   ▯ portrait ' + portrait + '  ·  ▭ landscape ' + landscape
        + '  ·  ✕ ' + (noInfo + failed)
        + '\n   (Esc to abort)', 120000);
      let dims = null, errMsg = '', vidDate = '';
      try {
        const meta = await _ytdlpFetchMeta(row.link);
        const w = +(meta && meta.width) || 0, h = +(meta && meta.height) || 0;
        if (w > 0 && h > 0) dims = { w: w, h: h };
        // (dev0535) the same yt-dlp document carries the upload date → VidDate.
        const ud = String((meta && meta.upload_date) || '').trim();
        if (/^\d{8}$/.test(ud)) vidDate = ud.slice(0, 4) + '-' + ud.slice(4, 6) + '-' + ud.slice(6, 8);
        else if (meta && Number.isFinite(meta.timestamp)) vidDate = new Date(meta.timestamp * 1000).toISOString().slice(0, 10);
      } catch (e) { errMsg = (e && e.message) || 'error'; }
      if (_ytOrientAbort) break;

      // (dev0535) fill the date whenever one came back, independent of dims.
      if (vidDate && String(row.VidDate || '') !== vidDate) {
        row.VidDate = vidDate;
        row.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
        datesFilled++;
      }

      if (dims) {
        consecutiveEmpty = 0;
        // (dev0514) YT orientation is binary L/P only — never S (Shorts vs widescreen).
        const ps = dims.h > dims.w ? 'P' : 'L';
        if (dims.h > dims.w) portrait++; else landscape++;
        if (row[psCol] !== ps) {
          row[psCol] = ps;
          row.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
          changed++;
        }
      } else if (vidDate) {
        consecutiveEmpty = 0;   // yt-dlp answered (date came back) — not a bot-wall
      } else {
        consecutiveEmpty++;
        if (errMsg) {
          failed++;
          if (failSamples.length < 4) failSamples.push(_extractYTVideoId(row.link) + ': ' + errMsg.slice(0, 70));
        } else {
          noInfo++;   // proxy answered but yt-dlp gave no width/height
        }
        // Bot-wall signature: several rows in a row yield nothing and none have
        // succeeded yet → stop grinding and report that info isn't available.
        if (consecutiveEmpty >= PROBE_FAIL_LIMIT && (portrait + landscape) === 0) {
          botWalled = true;
          break;
        }
      }

      // (dev0509) Pace before the next row (skip after the last / on abort). An
      // occasional longer rest at an irregular interval keeps the request pattern
      // from looking like a steady scrape.
      if (i < TOTAL && !_ytOrientAbort) {
        if (i >= nextRestAt) {
          const restMs = randInt(REST_MIN, REST_MAX);
          toast('💤 Resting ' + Math.round(restMs / 1000) + 's to stay under YouTube\'s rate-limit…'
            + '\n   ' + i + '/' + TOTAL + '  (▯ ' + portrait + ' · ▭ ' + landscape + ')'
            + '\n   (Esc to abort)', restMs + 800);
          await _ytOrientSleep(restMs);
          nextRestAt = i + randInt(REST_ROWS_MIN, REST_ROWS_MAX);
        } else {
          await _ytOrientSleep(randInt(GAP_MIN, GAP_MAX));
        }
      }
    }
  } finally {
    window.removeEventListener('keydown', onEsc, true);
    _ytOrientRunning = false;
  }

  if (changed || datesFilled) { save(); render(); }

  const gotInfo = (portrait + landscape) > 0;
  let msg;
  if (!gotInfo) {
    msg = '⚠ No dimensions obtained from yt-dlp for any YouTube row.\n'
      + (botWalled
          ? '   YouTube is still bot-walling cookieless yt-dlp\n   (bailed after '
            + i + ' empty row(s)). '
          : '   ')
      + 'Orientation could not be determined; Mode left unchanged.';
    if (failSamples.length) msg += '\n\n   e.g. ' + failSamples[0];
  } else {
    msg = '✓ YT Orientation + Date' + (_ytOrientAbort ? ' (aborted)' : '') + ' — checked ' + i + '/' + TOTAL + ':\n'
      + '   ▯ portrait (Shorts): ' + portrait + '\n'
      + '   ▭ landscape: ' + landscape + '\n'
      + '   Mode updated on ' + changed + ' row(s)'
      + '\n   📅 date filled on ' + datesFilled + ' row(s)'
      + (skipped ? '\n   ⏭ already have both (skipped): ' + skipped + ' row(s)' : '');
    const miss = noInfo + failed;
    if (miss) msg += '\n   ✕ no info: ' + miss + ' row(s)';
  }
  toast(msg, 10000);
}

// (dev0504) start = 'top' | 'focused' | 'selected' (dev0728); rowOrient = 'L' | 'P' | 'any'. The grid SHAPE
// (_markGridShape) + size + media filter (_markGridMedia) are set by the chips above.
function runMarkGrid(start, rowOrient) {
  // (dev0331/0502) Build the ordered cell list (ALL) + capacity from the chooser's
  // shape + size. A Mark-Grid run is always a T-source grid, so force the source to
  // T — otherwise a previously-activated C config would keep showing.
  if (!metaRow) metaRow = { _salMeta: true };
  _gridSource = 'T';
  let layout, gsize;
  const ALL = [];
  const sz = _markGridSize;
  if (_markGridShape === 'P') {
    // (dev0502) Portrait shorts grid (3/12/27 → 1×3 / 2×6 / 3×9). Park the layout
    // token in meta so G renders the rows×cols rectangle (portrait ignores gsize).
    // Cells fill in reading order: 1a,1b,1c, then 2a,2b,… using a..i columns.
    const pd = (typeof _gridPortraitDims === 'function') ? _gridPortraitDims('P' + sz) : null;
    if (!pd) { toast('Unknown portrait size ' + sz, 1800); return; }
    layout = 'P' + sz;
    gsize = (typeof _gridGsize === 'number') ? _gridGsize : 5;
    for (let r = 1; r <= pd.rows; r++) for (let c = 1; c <= pd.cols; c++) ALL.push(mkGridCell(r, c));
  } else if (_markGridShape === '17' || _markGridShape === '19') {
    // (dev0504) Special non-square: a 5×5 footprint with the 16-cell outer ring and a
    // merged center — 17 = one big landscape cell (1L); 19 = three portrait cells
    // (1P/2P/3P). _gridCellList enumerates the ring + the special center cells in
    // reading order, so the "4 special grid designations" (1L / 1P / 2P / 3P) are
    // AUTO-ASSIGNED here just like every other cell.
    layout = _markGridShape;
    gsize = 5;
    if (gsize !== _gridGsize) {
      _gridGsize = gsize;
      if (typeof _gridApplyContainerCSS === 'function') _gridApplyContainerCSS();
    }
    metaRow._salGsize = gsize;
    for (const spec of _gridCellList(gsize, layout)) ALL.push(spec.cs);
  } else {
    // (dev0331) Landscape/square (25/16/9/4 → 5/4/3/2). Cell labels use the
    // 1a/1b/2a… scheme, constrained to the top-left gsize × gsize square.
    layout = 'square';
    gsize = Math.max(2, Math.min(5, Math.round(Math.sqrt(sz))));  // 25→5, 16→4, 9→3, 4→2
    if (gsize !== _gridGsize) {
      _gridGsize = gsize;
      if (typeof _gridApplyContainerCSS === 'function') _gridApplyContainerCSS();
    }
    metaRow._salGsize = gsize;
    for (let r = 1; r <= gsize; r++) for (let ci = 0; ci < gsize; ci++) ALL.push(r + 'abcde'.charAt(ci));
  }
  metaRow._salLayout = layout;

  // Collect visible rows (respecting sort + filter) and remember each one's
  // position so a "from focused" run can start at the right spot even after the
  // media/orientation filters drop the focused row itself.
  const visAll = [];
  for (let vi = 0; vi < data.length; vi++) {
    const di = vr(vi);
    if (rowMatchesFilter(data[di])) visAll.push(di);
  }
  if (!visAll.length) { toast('No visible rows to assign.', 1500); return; }
  const posInVis = new Map(visAll.map((di, i) => [di, i]));

  // (dev0504) MEDIA-TYPE filter: All = everything (images + Xs/Quiz + video).
  let eligible = visAll;
  // (dev0728) "Only selected rows": restrict the pool to the checkbox selection
  // (checkedRows holds DATA indices) before any other filter, keeping visible order.
  if (start === 'selected') {
    if (!checkedRows.size) { toast('No rows checked — use the checkboxes to select rows first', 2200); return; }
    eligible = eligible.filter(di => checkedRows.has(di));
    if (!eligible.length) { toast('None of the checked rows are visible under the current filter', 2600); return; }
  }
  if (_markGridMedia === 'image') {
    eligible = eligible.filter(di => rowMediaKind(data[di]) === 'image');
  } else if (_markGridMedia === 'video') {
    eligible = eligible.filter(di =>
      (typeof isVideoRow === 'function' && isVideoRow(data[di])) || rowMediaKind(data[di]) === 'video');
  }
  // (dev0581) NoText (default ON): drop web-article text rows (ltype='w') — no
  // visual media for a grid cell. IG image rows (ltype='i') and slide rows
  // (ltype='t') are unaffected.
  let noTextDropped = 0;
  if (_markGridNoText) {
    const before = eligible.length;
    eligible = eligible.filter(di => !/^(w|wiki)$/.test(String(data[di] && data[di].ltype || '')));   // (dev1480) wiki as w
    noTextDropped = before - eligible.length;
  }
  // (dev0514) ORIENTATION filter from the chosen mode. 'L' → Mode=L, 'P' → Mode=P,
  // 'any' → no filter. Rows whose orientation is unknown ('')/square ('S')/n-a ('X')
  // drop out of an L/P run (run Fill Mode to classify them first).
  if (rowOrient === 'L' || rowOrient === 'P') {
    const wantMode = rowOrient;
    eligible = eligible.filter(di =>
      (typeof rowMode === 'function' ? rowMode(data[di]) : String(data[di]['Mode'] || '')) === wantMode);
  }
  if (!eligible.length) {
    const ml = _markGridMedia === 'all' ? '' : (_markGridMedia + ' ');
    const ol = rowOrient === 'L' ? 'landscape (Mode=L) ' : rowOrient === 'P' ? 'portrait (Mode=P) ' : '';
    toast('No ' + ml + ol + 'rows among the '
      + (start === 'selected' ? checkedRows.size + ' checked' : visAll.length + ' visible') + '.'
      + (rowOrient === 'L' || rowOrient === 'P' ? '\nRun “Fill Mode” to classify orientation, then retry.' : ''),
      4000);
    return;
  }

  // "From focused" starts at the focused row (or the first eligible row after it if
  // the focus was filtered out); "from top" starts at the first eligible row.
  if (start === 'focused') {
    if (focus === null) { toast('No row focused — click a row first', 1800); return; }
    const fPos = posInVis.has(vr(focus.r)) ? posInVis.get(vr(focus.r)) : 0;
    eligible = eligible.filter(di => posInVis.get(di) >= fPos);
    if (!eligible.length) { toast('No eligible rows at/after the focused row', 2000); return; }
  }

  // Clear ALL cell assignments first, then fill in order.
  data.forEach(r => { r.cell = ''; });
  let toAssign, orientPlaced = 0;
  if (layout === '19') {
    // (dev0761) The 19 layout is the one grid whose cells are not all the same
    // shape: the three centre cells (1P/2P/3P) are tall 1×3 slots, the 16 ring
    // cells are square-ish and read as landscape. Filling it in flat reading
    // order dropped landscape pictures into the tall slots (pillarboxed) and
    // portrait ones into the ring. So match orientation to cell shape FIRST,
    // in cell reading order, then let a second pass mop up with whatever is
    // left — availability wins over shape, nothing is dropped, and the count
    // assigned is identical to the flat fill.
    // The row SET stays anchored to the top of the eligible list (the window =
    // the first ALL.length rows, exactly what the flat fill would have taken).
    // A cell only reaches PAST the window when the window holds nothing of its
    // shape at all — that is what "until availability runs out" buys us, and it
    // keeps a mostly-landscape selection from scattering across the whole table.
    const want = cs => (/^[123]P$/.test(cs) ? 'P' : 'L');
    const modeOf = di => (typeof rowMode === 'function' ? rowMode(data[di]) : String(data[di]['Mode'] || ''));
    const used = new Set();
    const placed = new Array(ALL.length).fill(-1);
    const take = (from, to, w) => {
      for (let j = from; j < to; j++) {
        const di = eligible[j];
        if (used.has(di) || modeOf(di) !== w) continue;
        used.add(di); return di;
      }
      return -1;
    };
    const win = Math.min(ALL.length, eligible.length);
    // Pass 1 — shape-matched, inside the window.
    ALL.forEach((cs, i) => {
      const di = take(0, win, want(cs));
      if (di >= 0) { placed[i] = di; orientPlaced++; }
    });
    // Pass 2 — still-empty cells reach beyond the window for their shape.
    ALL.forEach((cs, i) => {
      if (placed[i] >= 0) return;
      const di = take(win, eligible.length, want(cs));
      if (di >= 0) { placed[i] = di; orientPlaced++; }
    });
    // Pass 3 — whatever is left over (wrong shape, or no Mode set) in order.
    let p = 0;
    for (let i = 0; i < ALL.length; i++) {
      if (placed[i] >= 0) continue;
      while (p < eligible.length && used.has(eligible[p])) p++;
      if (p >= eligible.length) break;
      used.add(eligible[p]); placed[i] = eligible[p];
    }
    toAssign = [];
    placed.forEach((di, i) => { if (di >= 0) { data[di].cell = ALL[i]; toAssign.push(di); } });
  } else {
    toAssign = eligible.slice(0, ALL.length);
    toAssign.forEach((di, i) => { data[di].cell = ALL[i]; });
  }
  save(); render();
  markGridMenuClose();
  // (dev0502) Label by the actual layout (portrait shows "▯ R×C portrait").
  const _gridLbl = (typeof _gridLayoutLabel === 'function')
    ? _gridLayoutLabel(layout, gsize)
    : (gsize + '×' + gsize);
  toast('✓ Assigned ' + toAssign.length + ' rows to ' + _gridLbl + ' grid cells'
    + (eligible.length > ALL.length ? '\n(' + (eligible.length - ALL.length) + ' more eligible beyond ' + ALL.length + ' cells)' : '')
    + (noTextDropped ? '\n(NoText skipped ' + noTextDropped + ' web-text row' + (noTextDropped === 1 ? '' : 's') + ')' : '')
    + (layout === '19'
        ? '\n(shape-matched ' + orientPlaced + '/' + toAssign.length
          + ' cells — ▯ centre, ▭ ring)' : ''),
    2200);
}

// Fix vRange/vComment — sort segments earliest to latest, keep VidComment mapped
document.getElementById('fixVRangeBtn').addEventListener('click', () => {
  let fixedCount = 0;
  const now = isoNow();
  
  data.forEach(row => {
    if (!row.VidRange || row.VidRange === 'i') return;
    
    // Parse segments from VidRange
    const segs = window.parseVideoAsset ? window.parseVideoAsset(row.VidRange) : null;
    if (!segs || segs.length < 2) return; // Nothing to sort if < 2 segments
    
    // Parse VidComment (pipe-separated, same count as segments)
    const comments = (row.VidComment || '').split('|').map(s => s.trim());
    
    // Create paired array for sorting
    const paired = segs.map((seg, i) => ({
      start: seg.start,
      dur: seg.dur,
      comment: comments[i] || ''
    }));
    
    // Check if already sorted
    let needsSort = false;
    for (let i = 1; i < paired.length; i++) {
      if (paired[i].start < paired[i-1].start) { needsSort = true; break; }
    }
    if (!needsSort) return;
    
    // Sort by start time
    paired.sort((a, b) => a.start - b.start);
    
    // Reconstruct VidRange and VidComment
    row.VidRange = window.serializeSegments
      ? window.serializeSegments(paired)
      : paired.map(p => p.start + ' ' + p.dur).join(', ');
    row.VidComment = paired.map(p => p.comment).join('|');
    row.DateModified = now;
    fixedCount++;
  });
  
  if (fixedCount > 0) {
    save(); render();
    toast('✓ Fixed ' + fixedCount + ' rows (sorted segments)');
  } else {
    toast('All VidRange values already sorted');
  }
});

// Calc Lengths — calculate segLength (selected clips) for video rows with segments.
// vidLength (total video duration) cannot be computed from segments alone —
// it is auto-saved by the Video Editor when the player reports getDuration().
document.getElementById('calcLengthsBtn').addEventListener('click', () => {
  let updatedCount = 0;
  const now = isoNow();

  // mm:ss formatter
  const fmtTime = (secs) => {
    if (!secs || isNaN(secs) || secs <= 0) return '';
    const m = Math.floor(secs / 60);
    const s = Math.round(secs % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  data.forEach(row => {
    const link = row.link || '';
    const isVid = isVideoRow(row);
    if (!isVid) return;

    const segs = window.parseVideoAsset ? window.parseVideoAsset(row.VidRange) : null;

    // segLength = total selected clip duration (sum of segment durs)
    // Only meaningful when segments are defined
    const segTotal = segs ? segs.reduce((sum, seg) => sum + (seg.dur || 0), 0) : 0;
    const segLengthStr = segs && segTotal > 0 ? fmtTime(segTotal) : (row.segLength || '');

    // vidLength: total video duration — only the player knows this.
    // Do NOT overwrite an existing value; leave blank if unknown.
    // (VE auto-saves vidLength when it loads the video.)
    const vidLengthStr = row.vidLength || '';

    if (row.segLength !== segLengthStr) {
      row.segLength = segLengthStr;
      row.DateModified = now;
      updatedCount++;
    }
  });

  if (updatedCount > 0) {
    save(); render();
    toast('✓ Updated segLength for ' + updatedCount + ' rows\n(vidLength auto-fills when you open a video in E)', 3000);
  } else {
    toast('segLength already up to date\n(Open videos in E to fill vidLength)', 2500);
  }
});

// (dev0353) Reassign UIDs action removed — button gone, action retired.

document.getElementById('clearFilterBtn').addEventListener('click', () => {
  rowFilter = null;
  render();
  _tCenterFocusedRow();   // (dev1312)
});

// (dev0538) Top-of-T "kind" dropdown — filters to Image / Video / WebOrText /
// Quiz, independent of (and AND'd with) the f/F filter. Changing it re-focuses
// the first row that survives, so E/A/preview act on a visible row immediately.
(function () {
  const sel = document.getElementById('kindFilter');
  if (!sel) return;
  // Adopt whatever value the browser restored (defaults to '' = All) so the
  // dropdown and the filter state agree from the first render.
  _kindFilter = sel.value || '';
  sel.addEventListener('change', () => {
    _kindFilter = sel.value || '';
    // Move focus to the first surviving row so nav/preview stay on-screen.
    let firstVi = -1;
    for (let vi = 0; vi < data.length; vi++) {
      if (rowMatchesFilter(data[vr(vi)])) { firstVi = vi; break; }
    }
    focus = firstVi >= 0 ? { r: firstVi, c: (focus && focus.c) || 0 } : null;
    const wrap = document.getElementById('wrap'); if (wrap) wrap.scrollTop = 0;
    render();
    if (focus !== null && typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(focus.r);
  });
})();

// ── Filter bar (F hotkey in T) ────────────────────────────────────────────
// Thin horizontal strip in DOM flow (no overlay). Composite filter: tags
// AND'd + text-field substring matches (VidAuthor, VidTitle, link, ftext).
// Updates live as you type. Initialized once on load; F shows/hides it.
(function () {
  const bar      = document.getElementById('filterBar');
  const tagInp   = document.getElementById('fbTagInput');
  const chipsEl  = document.getElementById('fbChips');
  const countEl  = document.getElementById('fbCount');
  const clearBtn = document.getElementById('fbClear');
  const closeBtn = document.getElementById('fbClose');
  if (!bar || !tagInp) return;

  let chips = [];   // tag IDs currently selected (AND'd)
  const text = { VidAuthor:'', VidTitle:'', link:'', ftext:'', UID:'', anywhere:'' };
  let media  = [];  // (dev0343) media-type toggles: 'image'|'video'|'other' (OR)
  let orient = [];  // (dev0343) orientation toggles: 'landscape'|'portrait' (OR)
  let source = [];  // (dev0549) source-page toggle: 'needs' = linkpage=='noLinkpageYet'
  let lic = '';     // (dev1492) lic column: '' off, a licence name, or '-' = none; one at a time
  let dl = '';      // (dev1460) DL column: '' off, '1', 'A' or '*' (either); one at a time
  const ltype = []; // (dev0585) ltype toggles: exact ltype values + 'none' = blank (OR)
  let dd = null, ddIdx = -1, ddMatches = [];

  function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  let _flTimer = null;
  function applyLive() {
    const hasAny = chips.length || media.length || orient.length || source.length || ltype.length || dl || lic
                || Object.values(text).some(v => v && v.trim());
    rowFilter = hasAny ? { composite: true, tags: chips.slice(), text: Object.assign({}, text),
                           media: media.slice(), orient: orient.slice(), source: source.slice(),
                           ltype: ltype.slice(), dl: dl, lic: lic } : null;
    if (rowFilter) _lastRowFilter = rowFilter;
    // (dev0326) Debounce the expensive render + count scan: typing in the filter
    // otherwise rebuilds the whole tbody (O(rows)) on EVERY keystroke. rowFilter
    // state is set synchronously above; only the paint waits 120ms. This survives
    // virtualization — render() gets cheap then, but this still throttles the
    // O(rows) rowMatchesFilter count scan that runs regardless of windowing.
    clearTimeout(_flTimer);
    _flTimer = setTimeout(() => {
      render();
      const cnt = rowFilter ? data.filter(r => rowMatchesFilter(r)).length : data.length;
      countEl.textContent = cnt + '/' + data.length;
    }, 120);
  }

  function renderChips() {
    if (!chips.length) { chipsEl.innerHTML = ''; return; }
    chipsEl.innerHTML = chips.map(id => {
      const t = window.tagsLib && window.tagsLib.get(id);
      const lbl = t ? t.label + (t.common ? ' ('+t.common+')' : '') : id;
      return '<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 6px;'
        + 'background:rgba(200,100,140,0.2);border:1px solid #c78;border-radius:10px;'
        + 'color:#fdf;font-size:11px;font-family:monospace;">'
        + esc(lbl)
        + ' <span data-chip-x="'+esc(id)+'" style="cursor:pointer;color:#f99;font-weight:bold;line-height:1;">×</span>'
        + '</span>';
    }).join('');
  }

  // Delegated chip removal
  chipsEl.addEventListener('click', e => {
    const id = e.target.dataset && e.target.dataset.chipX;
    if (!id) return;
    chips = chips.filter(x => x !== id);
    renderChips();
    applyLive();
  });

  // ── (dev0343) Media-type + orientation toggle pills ──
  // Multi-select: clicking toggles membership; several may be active (OR within
  // each bar). Media is live-computed from the link; orientation reads P/S.
  const mediaBtns  = Array.from(document.querySelectorAll('#fbMediaBar  [data-media]'));
  const orientBtns = Array.from(document.querySelectorAll('#fbOrientBar [data-orient]'));
  const sourceBtns = Array.from(document.querySelectorAll('#fbSourceBar [data-source]'));
  const dlBtns     = Array.from(document.querySelectorAll('#fbDlBar [data-dl]'));
  const licBtns    = Array.from(document.querySelectorAll('#fbLicBar [data-lic]'));   // (dev1492)
  function paintToggles() {
    dlBtns.forEach(b => b.classList.toggle('on', dl === b.dataset.dl));
    licBtns.forEach(b => b.classList.toggle('on', lic === b.dataset.lic));
    mediaBtns.forEach(b  => b.classList.toggle('on', media.includes(b.dataset.media)));
    orientBtns.forEach(b => b.classList.toggle('on', orient.includes(b.dataset.orient)));
    sourceBtns.forEach(b => b.classList.toggle('on', source.includes(b.dataset.source)));
  }
  function wireToggle(btn, arr, key) {
    btn.addEventListener('click', () => {
      const i = arr.indexOf(key);
      if (i >= 0) arr.splice(i, 1); else arr.push(key);
      paintToggles(); applyLive();
    });
  }
  mediaBtns.forEach(b  => wireToggle(b, media,  b.dataset.media));
  orientBtns.forEach(b => wireToggle(b, orient, b.dataset.orient));
  sourceBtns.forEach(b => wireToggle(b, source, b.dataset.source));
  dlBtns.forEach(b => b.addEventListener('click', () => {
    dl = dl === b.dataset.dl ? '' : b.dataset.dl;
    paintToggles(); applyLive();
  }));
  licBtns.forEach(b => b.addEventListener('click', () => {
    lic = lic === b.dataset.lic ? '' : b.dataset.lic;
    paintToggles(); applyLive();
  }));

  // ── (dev0585) ltype toggle pills — built from the values actually present in
  // the data (plus 'none' for blank), rebuilt each time the bar opens so new
  // ltype values show up automatically. OR within the group, like media/orient.
  const ltypeBar = document.getElementById('fbLtypeBar');
  function renderLtypePills() {
    if (!ltypeBar) return;
    const counts = new Map();
    for (const r of data) {
      if (!r || r._salMeta) continue;
      const v = ltypeBucket(r);
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    // (dev0891) The individual flash rungs (f0/f1/f2/f3/f4, and legacy bare
    // 'f') no longer get their own pill — the dropdown below is now the only
    // way to pick a rung, exact or "and above". Left in `vals` they would
    // have been a second, redundant control for the same thing.
    // (dev1480) The chips stand in groups, in a fixed order, and each says in a
    // word what its letter means (the longer line is its hover text). A value
    // this list does not know, and 'none', go under Other. A group with no rows
    // is not drawn; Activity always is, since it holds the flash drop-down.
    const LT_WORD = {
      yt: ['YouTube', 'A YouTube link'],
      vimeo: ['', 'A Vimeo link'],
      v: ['other video', 'A video file, or a video on another site'],
      j: ['one frame', 'One frame kept from a video'],
      a: ['sound', 'A sound file'],
      i: ['picture', 'A picture file, or an Instagram post or reel'],
      w: ['web page', 'A web page as text; the row keeps its link'],
      wiki: ['Wikipedia card', 'A short card of a Wikipedia article: the lead section, a picture, links to the rest'],
      '0': ['pasted text', 'Text pasted with no link'],
      t: ['text page', 'Text with no link: slides and pages'],
      q: ['questions', 'A question row: the questions of a quiz'],
      p: ['presentation', 'A presentation'],
      s: ['speech script', 'A script that text-to-speech reads'],
      none: ['', 'No ltype: the row fits none of the kinds']
    };
    const LT_GROUPS = [['Video', ['yt', 'vimeo', 'v', 'j']], ['Picture', ['i']], ['Sound', ['a']],
                       ['Text', ['w', 'wiki', '0', 't']], ['Activity', ['q', 'p', 's']]];
    const known = new Set([].concat(...LT_GROUPS.map(g => g[1])));
    const pill = v => {
      const w = LT_WORD[v] || ['', ''];
      const n = counts.get(v) + ' row' + (counts.get(v) === 1 ? '' : 's');
      return '<button type="button" class="fb-toggle" data-ltype="' + esc(v) + '" title="' + esc((w[1] ? w[1] + ' - ' : '') + n) + '">'
        + esc(v) + (w[0] ? ' <span style="opacity:.6;font-weight:normal;">' + esc(w[0]) + '</span>' : '') + '</button>';
    };
    const others = [...counts.keys()]
      .filter(v => !FLASH_LTYPE_RE.test(v) && !known.has(v))
      .sort((a, b) => (a === 'none') - (b === 'none') || counts.get(b) - counts.get(a));
    const groupRow = (name, html) => '<span style="display:flex;flex:1 1 100%;gap:6px;align-items:flex-start;">'
      + '<span style="flex:0 0 80px;color:#abc;font-size:14px;white-space:nowrap;padding-top:2px;">' + name + '</span>'
      + '<span style="display:flex;flex-wrap:wrap;gap:3px 4px;flex:1;min-width:0;align-items:center;">' + html + '</span></span>';
    const FLASH_SEL = '<select class="fb-toggle fb-flash-select" id="fbFlashSelect"></select>';
    ltypeBar.innerHTML = LT_GROUPS.map(g => {
      const html = g[1].filter(v => counts.has(v)).map(pill).join('') + (g[0] === 'Activity' ? FLASH_SEL : '');
      return html ? groupRow(g[0], html) : '';
    }).join('') + (others.length ? groupRow('Other', others.map(pill).join('')) : '');
    // (dev0891) f0..f4 offered ALWAYS, not just for rungs present in the data
    // -- f4 has no rows yet (the rung itself is still just a plan), and a
    // control that only appears once the first row reaches it is not there
    // when you need to build toward it.
    const sel = document.getElementById('fbFlashSelect');
    if (sel) {
      const rungCount = (n) => {
        let c = 0;
        for (const [v, ct] of counts) if (_flashRung(v) === n) c += ct;
        return c;
      };
      const exactOpts = [0, 1, 2, 3, 4].map(n =>
        '<option value="f' + n + '">f' + n + ' only (' + rungCount(n) + ')</option>').join('');
      const geOpts = [0, 1, 2, 3].map(n => {
        let c = 0;
        for (const [v] of counts) { const r = _flashRung(v); if (r !== null && r >= n) c += counts.get(v); }
        return '<option value="*flash>=' + n + '">'
          + (n === 0 ? '≥f0 · all flash cards' : '≥f' + n) + ' (' + c + ')</option>';
      }).join('');
      sel.innerHTML = '<option value="">🃏 flash…</option>' + exactOpts
        + '<option disabled>──────────</option>' + geOpts;
    }
    paintLtype();
  }
  function paintLtype() {
    if (!ltypeBar) return;
    ltypeBar.querySelectorAll('[data-ltype]').forEach(b =>
      b.classList.toggle('on', ltype.includes(b.dataset.ltype)));
    // (dev0891) Reflect whatever flash token is currently in the filter back
    // onto the dropdown -- it can arrive via _lastRowFilter restore same as
    // any other pill, and the select has to show it, not just silently hold
    // whatever it last displayed.
    const sel = document.getElementById('fbFlashSelect');
    if (sel) sel.value = ltype.find(v => /^f[0-4]$/.test(v) || /^\*flash>=\d$/.test(v)) || '';
  }
  if (ltypeBar) ltypeBar.addEventListener('change', e => {
    // (dev0891) A <select> replaces its own previous choice -- remove ANY
    // prior flash token (exact or >=) before adding the new one, so picking a
    // new rung doesn't OR onto the last one the way the button pills do.
    const sel = e.target.closest('#fbFlashSelect');
    if (!sel) return;
    for (let i = ltype.length - 1; i >= 0; i--) {
      if (/^f[0-4]$/.test(ltype[i]) || ltype[i] === '*flash' || /^\*flash>=\d$/.test(ltype[i])) ltype.splice(i, 1);
    }
    if (sel.value) ltype.push(sel.value);
    paintLtype(); applyLive();
  });
  if (ltypeBar) ltypeBar.addEventListener('click', e => {
    const b = e.target.closest('[data-ltype]');
    if (!b) return;
    const i = ltype.indexOf(b.dataset.ltype);
    if (i >= 0) ltype.splice(i, 1); else ltype.push(b.dataset.ltype);
    paintLtype(); applyLive();
  });

  // ── Tag dropdown ──
  function closeDd() { if (dd) { dd.remove(); dd = null; } ddIdx = -1; ddMatches = []; }

  function showDd() {
    closeDd();
    const q = tagInp.value.trim();
    if (!q) return;
    const lib = window.tagsLib;
    if (!lib) return;
    ddMatches = lib.search(q, 25).filter(t => !chips.includes(t.id));
    if (!ddMatches.length) return;
    const rect = tagInp.getBoundingClientRect();
    dd = document.createElement('div');
    dd.style.cssText = 'position:fixed;z-index:32000;background:#0d0d1e;border:1px solid #c78;'
      + 'border-top:none;border-radius:0 0 5px 5px;max-height:280px;overflow-y:auto;'
      + 'font-family:monospace;font-size:14px;min-width:220px;'
      + 'box-shadow:0 6px 20px rgba(0,0,0,0.9);left:'+rect.left+'px;'+fbDdY(rect);
    ddMatches.forEach((t, i) => {
      const r = document.createElement('div');
      r.style.cssText = 'padding:5px 10px;cursor:pointer;border-bottom:1px solid #1a1a2e;color:#ddf;';
      r.innerHTML = '<span style="color:#f8a;">'+esc(t.label)+'</span>'
        + (t.common ? ' <span style="color:#999;font-size:11px;">'+esc(t.common)+'</span>' : '')
        + (t.rank  ? ' <span style="color:#556;font-size:10px;">'+esc(t.rank)+'</span>' : '');
      r.addEventListener('mouseenter', () => { ddIdx = i; hilite(); });
      r.addEventListener('mousedown',  e => { e.preventDefault(); pick(i); });
      dd.appendChild(r);
    });
    document.body.appendChild(dd);
    ddIdx = 0; hilite();
  }

  function hilite() {
    if (!dd) return;
    [...dd.children].forEach((c, i) => { c.style.background = i === ddIdx ? 'rgba(200,100,140,0.28)' : ''; });
    if (dd.children[ddIdx]) dd.children[ddIdx].scrollIntoView({block:'nearest'});
  }

  function pick(idx) {
    const t = ddMatches[idx];
    if (!t) return;
    if (!chips.includes(t.id)) chips.push(t.id);
    tagInp.value = ''; closeDd();
    renderChips(); applyLive();
    tagInp.focus();
  }

  tagInp.addEventListener('input', showDd);
  tagInp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!dd) { showDd(); return; }
      ddIdx = Math.min(ddIdx + 1, ddMatches.length - 1); hilite();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!dd) return;
      ddIdx = Math.max(ddIdx - 1, 0); hilite();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (dd && ddMatches.length) {
        pick(ddMatches.length === 1 ? 0 : Math.max(0, ddIdx));
      } else if (tagInp.value.trim() && window.tagsLib) {
        const id = window.tagsLib.resolve(tagInp.value.trim());
        if (id && !chips.includes(id)) { chips.push(id); tagInp.value = ''; renderChips(); applyLive(); }
      }
    } else if (e.key === 'Escape') {
      if (dd) { closeDd(); e.stopPropagation(); }
      else    { window.closeFilterBar(); e.stopPropagation(); }
    }
  });

  // ── Text inputs with typeahead (VidAuthor, link) ──
  function uniqueValuesFor(field) {
    const seen = new Set(), out = [];
    for (const r of data) {
      const v = r[field];
      if (v && typeof v === 'string' && !seen.has(v)) { seen.add(v); out.push(v); if (out.length > 800) break; }
    }
    return out;
  }

  function attachTypeahead(input, field) {
    let tdd = null, tIdx = -1, tMatches = [];
    function tc() { if (tdd) { tdd.remove(); tdd = null; } tIdx = -1; tMatches = []; }
    function ts() {
      tc();
      const q = input.value.trim().toLowerCase();
      if (!q || q.length < 2) return;
      tMatches = uniqueValuesFor(field).filter(v => v.toLowerCase().includes(q)).slice(0, 12);
      if (!tMatches.length) return;
      const rect = input.getBoundingClientRect();
      tdd = document.createElement('div');
      tdd.style.cssText = 'position:fixed;z-index:32000;background:#0d0d1e;border:1px solid #345;'
        + 'border-top:none;max-height:200px;overflow-y:auto;font-family:monospace;font-size:13px;'
        + 'min-width:220px;box-shadow:0 6px 20px rgba(0,0,0,0.9);'
        + 'left:'+rect.left+'px;'+fbDdY(rect);
      tMatches.forEach((v, i) => {
        const r = document.createElement('div');
        r.style.cssText = 'padding:4px 8px;cursor:pointer;border-bottom:1px solid #1a1a2e;color:#ccf;'
          + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        r.title = v; r.textContent = v;
        r.addEventListener('mouseenter', () => { tIdx = i; th(); });
        r.addEventListener('mousedown', e => { e.preventDefault(); input.value = v; text[field] = v; tc(); applyLive(); });
        tdd.appendChild(r);
      });
      document.body.appendChild(tdd); tIdx = -1;
    }
    function th() {
      if (!tdd) return;
      [...tdd.children].forEach((c, i) => c.style.background = i === tIdx ? 'rgba(100,140,200,0.28)' : '');
      if (tdd.children[tIdx]) tdd.children[tIdx].scrollIntoView({block:'nearest'});
    }
    input.addEventListener('input', () => { text[field] = input.value; applyLive(); ts(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!tdd) { ts(); return; } tIdx = Math.min(tIdx+1, tMatches.length-1); th(); }
      else if (e.key === 'ArrowUp')  { e.preventDefault(); if (!tdd) return; tIdx = Math.max(tIdx-1,0); th(); }
      else if (e.key === 'Enter')    { if (tdd && tIdx >= 0) { e.preventDefault(); input.value = tMatches[tIdx]; text[field] = tMatches[tIdx]; tc(); applyLive(); } }
      else if (e.key === 'Escape')   { if (tdd) { tc(); e.stopPropagation(); } else { window.closeFilterBar(); e.stopPropagation(); } }
    });
    input.addEventListener('blur', () => setTimeout(tc, 150));
  }

  attachTypeahead(document.getElementById('fbAuthor'), 'VidAuthor');
  attachTypeahead(document.getElementById('fbLink'),   'link');

  // Plain text fields (fbUid is plain too — it parses as a list, not a substring)
  ['fbTitle','fbFtext','fbUid'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('input', () => { text[el.dataset.field] = el.value; applyLive(); });
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (document.getElementById('filterBar').style.display !== 'none') { window.closeFilterBar(); e.stopPropagation(); } }
    });
  });

  // Anywhere field (OR search across all text fields + tag labels)
  const anywhereInp = document.getElementById('fbAnywhere');
  if (anywhereInp) {
    anywhereInp.addEventListener('input', () => { text.anywhere = anywhereInp.value; applyLive(); });
    anywhereInp.addEventListener('keydown', e => {
      if (e.key === 'Escape') { window.closeFilterBar(); e.stopPropagation(); }
    });
  }

  // Buttons
  clearBtn.addEventListener('click', () => {
    chips = []; Object.keys(text).forEach(k => text[k] = '');
    media.length = 0; orient.length = 0; source.length = 0; ltype.length = 0; dl = ''; lic = '';   // mutate in place — toggle handlers hold these refs
    ['fbTagInput','fbAuthor','fbTitle','fbLink','fbFtext','fbUid','fbAnywhere'].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = '';
    });
    closeDd(); renderChips(); paintToggles(); paintLtype(); applyLive();
    tagInp.focus();
  });
  closeBtn.addEventListener('click', () => window.closeFilterBar());
  // (dev1412) Right-click anywhere on the filter box closes it (no browser menu).
  bar.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); window.closeFilterBar(); });

  // (dev1413) The box is dragged by its header and stays where it is left
  // (localStorage 'sal-fb-pos' = {x,y} of its top-left corner). No saved place
  // = the page's own bottom-centre spot.
  function fbDdY(rect) {
    return rect.top > window.innerHeight / 2 ? 'bottom:' + (window.innerHeight - rect.top) + 'px;'
                                             : 'top:' + rect.bottom + 'px;';
  }
  function fbSavedPos() {
    try { const p = JSON.parse(localStorage.getItem('sal-fb-pos') || 'null');
          return p && isFinite(p.x) && isFinite(p.y) ? p : null; } catch (e) { return null; }
  }
  function fbPlace(x, y) {
    x = Math.max(0, Math.min(x, window.innerWidth  - Math.min(bar.offsetWidth, 80)));
    y = Math.max(0, Math.min(y, window.innerHeight - 30));
    bar.style.left = x + 'px'; bar.style.top = y + 'px';
    bar.style.bottom = 'auto'; bar.style.transform = 'none';
    bar.style.maxHeight = Math.max(120, window.innerHeight - y - 4) + 'px';
    return { x: x, y: y };
  }
  (function () {
    const head = bar.querySelector('.fb-head');
    if (!head) return;
    let drag = null, last = null;
    head.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = bar.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      closeDd(); e.preventDefault();
    });
    document.addEventListener('mousemove', e => {
      if (!drag) return;
      last = fbPlace(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    document.addEventListener('mouseup', () => {
      if (!drag) return;
      drag = null;
      if (last) { try { localStorage.setItem('sal-fb-pos', JSON.stringify(last)); } catch (e) {} last = null;
                  const w = document.getElementById('wrap'); if (w) w.style.paddingBottom = ''; }
    });
  })();

  // (dev0344) Esc closes the filter bar from anywhere — the per-input handlers
  // only fire when a text field is focused, so clicking a toggle pill (or the
  // table) used to leave Esc dead. Bubble phase + a visibility guard so an open
  // typeahead/tag dropdown (which stops propagation on its own Esc) still gets
  // first crack, and so this never interferes when the bar is hidden.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (bar.style.display === 'none') return;
    window.closeFilterBar();
  });

  // Public API — called by F hotkey (vp.js) and Shift-F
  window.openFilterBar = function () {
    media.length = 0; orient.length = 0; source.length = 0; ltype.length = 0; dl = ''; lic = '';   // reset toggles (refilled below if composite)
    if (rowFilter && rowFilter.composite) {
      // Restore full composite filter state
      chips = (rowFilter.tags || []).slice();
      Object.assign(text, rowFilter.text || {});
      (rowFilter.media  || []).forEach(v => media.push(v));
      (rowFilter.orient || []).forEach(v => orient.push(v));
      (rowFilter.source || []).forEach(v => source.push(v));
      (rowFilter.ltype  || []).forEach(v => ltype.push(v));
      dl = rowFilter.dl || '';
      lic = rowFilter.lic || '';
      document.getElementById('fbAuthor').value  = text.VidAuthor || '';
      document.getElementById('fbTitle').value   = text.VidTitle  || '';
      document.getElementById('fbLink').value    = text.link      || '';
      document.getElementById('fbFtext').value   = text.ftext     || '';
      const uidEl = document.getElementById('fbUid');
      if (uidEl) uidEl.value = text.UID || '';
      const aw = document.getElementById('fbAnywhere');
      if (aw) aw.value = text.anywhere || '';
    } else if (rowFilter && rowFilter.col === 'tags' && rowFilter.hierarchical) {
      chips = [rowFilter.val];
    } else {
      // No active filter (e.g. after Shift-F) — start completely fresh
      chips = [];
      Object.keys(text).forEach(k => text[k] = '');
      ['fbTagInput','fbAuthor','fbTitle','fbLink','fbFtext','fbUid','fbAnywhere'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
      });
      closeDd();
    }
    renderChips(); paintToggles(); renderLtypePills();
    bar.style.display = 'flex';
    // (dev1410) The box floats over the bottom of the table: leave room under the last row.
    { const sp = fbSavedPos(); if (sp) fbPlace(sp.x, sp.y);
      const w = document.getElementById('wrap'); if (w) w.style.paddingBottom = sp ? '' : (bar.offsetHeight + Math.round(window.innerHeight * 0.05) + 12) + 'px'; }
    setTimeout(() => anywhereInp.focus(), 30);
    applyLive();
  };

  window.closeFilterBar = function () {
    closeDd(); bar.style.display = 'none';
    { const w = document.getElementById('wrap'); if (w) w.style.paddingBottom = ''; }
  };

  // Legacy alias kept for vp.js references
  window.openFilterModal  = window.openFilterBar;
  window.closeFilterModal = window.closeFilterBar;
})();

// (old modal fully removed)

// Reusable autocomplete
// getChoices(): returns array of strings
// container: the element to append the dropdown to (defaults to document.body)
function addAutocomplete(inp, getChoices, container) {
  if (!inp) return;
  let dd = null;
  let ddIdx = -1;

  function removeDd() {
    if (dd) { dd.remove(); dd = null; ddIdx = -1; }
  }

  function showDd() {
    removeDd();
    const q = inp.value.trim().toLowerCase();
    const choices = getChoices();
    const matches = q
      ? choices.filter(c => { const lc=c.toLowerCase(); return (_dictMatchMode==='start'?lc.startsWith(q):lc.includes(q)) && lc!==q; })
      : choices.filter(c => c);
    if (!matches.length) return;

    dd = document.createElement('div');
    dd.style.cssText = 'position:fixed;z-index:999999;background:#14142a;border:1px solid #4af;'
      + 'border-radius:0 0 6px 6px;max-height:200px;overflow-y:auto;'
      + 'font-family:monospace;font-size:12px;box-shadow:0 4px 18px rgba(0,0,0,0.9);min-width:180px;';

    matches.slice(0, 30).forEach((val, i) => {
      const item = document.createElement('div');
      item.textContent = val;
      item.style.cssText = 'padding:6px 10px;cursor:pointer;color:#ccc;border-bottom:1px solid #1a1a2e;white-space:nowrap;';
      item.addEventListener('mouseenter', () => setDdIdx(i));
      item.addEventListener('mouseleave', () => { item.style.background=''; item.style.color='#ccc'; });
      item.addEventListener('mousedown', e => { e.preventDefault(); selectDd(val); });
      dd.appendChild(item);
    });

    // Position below the input
    const r = inp.getBoundingClientRect();
    dd.style.left  = r.left + 'px';
    dd.style.top   = r.bottom + 'px';
    dd.style.width = Math.max(r.width, 180) + 'px';
    document.body.appendChild(dd);
    ddIdx = -1;
  }

  function setDdIdx(i) {
    ddIdx = i;
    if (!dd) return;
    [...dd.children].forEach((item, j) => {
      item.style.background = j === i ? '#1a3a6a' : '';
      item.style.color      = j === i ? '#fff'    : '#ccc';
    });
  }

  function selectDd(val) {
    inp.value = val;
    inp.dispatchEvent(new Event('input'));
    removeDd();
    inp.focus();
  }

  inp.addEventListener('input',   showDd);
  inp.addEventListener('focus',   showDd);
  inp.addEventListener('blur',    () => setTimeout(removeDd, 150));
  inp.addEventListener('keydown', e => {
    if (!dd) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault(); setDdIdx(Math.min(ddIdx+1, dd.children.length-1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault(); setDdIdx(Math.max(ddIdx-1, 0));
    } else if (e.key === 'Enter' && ddIdx >= 0) {
      e.preventDefault(); e.stopPropagation();
      selectDd(dd.children[ddIdx].textContent);
    } else if (e.key === 'Escape') {
      removeDd();
    }
  });
}

// Wire autocomplete to Browse fields (after DOM ready)
function updateDictBtn() {
  const btn = document.getElementById('dictModeBtn');
  if (!btn) return;
  btn.textContent = 'Lookup: ' + _dictMatchMode;
  btn.style.borderColor = _dictMatchMode === 'start' ? '#fa8' : '#4af';
  btn.style.color       = _dictMatchMode === 'start' ? '#fa8' : '#8ef';
}

function setupBrowseAutocomplete() {
  const getCol = col => [...new Set(data.map(r => String(r[col]||'').trim()).filter(Boolean))].sort();
  const getT2  = () => {
    const t1 = (document.getElementById('brt1') || {}).value || '';
    const seed = T2_BY_T1[t1] || [];
    const fromData = getCol('t2');
    return [...new Set([...seed, ...fromData.filter(v => !seed.includes(v))])];
  };
  // Direct key handler on t1 select: H/A/L/O sets value immediately + advances to t2
  const _brt1 = document.getElementById('brt1');
  if (_brt1) {
    _brt1.addEventListener('keydown', e => {
      const k = e.key.toUpperCase();
      if (k==='H'||k==='A'||k==='L'||k==='O') {
        e.preventDefault();
        _brt1.value = k;
        _brt1.dispatchEvent(new Event('change'));
        document.getElementById('brt2').dispatchEvent(new Event('input'));
        setTimeout(() => brFocusField('brt2'), 20);
      }
    });
  }

  addAutocomplete(document.getElementById('brn1'),     () => getCol('n1'));
  addAutocomplete(document.getElementById('brn2'),     () => getCol('n2'));
  addAutocomplete(document.getElementById('brn3'),     () => getCol('n3'));
  addAutocomplete(document.getElementById('brt2'),     getT2);
  // (dev1247) brComment edits the ftext caption now, so it has no autocomplete.
}
// video.js references global `linksData` and `window.saveData`
Object.defineProperty(window, 'linksData', {
  get: () => data, set: v => { data = v; }, configurable: true
});
window.saveData = () => save();

// Navigation helpers needed by video.js for E up/down arrows (visible-row nav)
// (zip0162) sortedIdx is now declared with var at top of file, so window.sortedIdx
// is automatically live. The previous Object.defineProperty getter is no longer
// needed (and would throw on a var-created non-configurable window property).
window.vr = vr;
window.isVideoRow = isVideoRow;
window.toast = toast;

// (zip0183) Update T's focused row to match the given data row object.
// Called by textEditorClose() so that returning to T always highlights the
// row that was last open in Xe, regardless of how many rows were walked
// with ArrowUp/Down while Xe was open.
window._setFocusToRow = function(row) {
  if (!row || !Array.isArray(data)) return;
  const di = data.indexOf(row);
  if (di < 0) return;
  for (let vi = 0; vi < data.length; vi++) {
    if (vr(vi) === di) {
      focus = { r: vi, c: focus !== null ? focus.c : 0 };
      return;
    }
  }
};

// Browse Filtered (Annotate panel)
let _brRows   = [];
let _brIdx    = 0;
let _dictMatchMode = 'anywhere'; // 'anywhere' | 'start'

// (zip0178) _brRows / _brIdx are `let` so NOT auto-promoted to window.
// Expose them as live window properties so xe.js and vp.js can participate
// in cross-editor row navigation (Xe ↑/↓ and Ie ↑/↓, like Ev already has).
Object.defineProperty(window, '_brRows', {
  get() { return _brRows; }, set(v) { _brRows = v; }, configurable: true
});
Object.defineProperty(window, '_brIdx', {
  get() { return _brIdx; }, set(v) { _brIdx = v; }, configurable: true
});

function brGetVisibleRows() {
  const result = [];
  for (let vi = 0; vi < data.length; vi++) {
    const di = vr(vi);
    if (rowMatchesFilter(data[di]))
      result.push(di);
  }
  return result;
}

function brOpen(startDi) {
  _brRows = brGetVisibleRows();
  if (!_brRows.length) { toast('No visible rows to annotate.\nApply a filter or ensure data is loaded.'); return; }
  _brIdx = 0;
  // Start from focused row or passed di
  if (startDi !== undefined) {
    const fi = _brRows.indexOf(startDi);
    if (fi >= 0) _brIdx = fi;
  } else if (focus !== null) {
    const di = vr(focus.r);
    const fi = _brRows.indexOf(di);
    if (fi >= 0) _brIdx = fi;
  }
  document.getElementById('browseOverlay').style.display = 'flex';
  document.getElementById('wrap').style.marginRight = '340px'; // shrink table area
  brShow(_brIdx);
  requestAnimationFrame(() => {
    const chipInput = document.querySelector('#brTagChips input');
    if (chipInput) chipInput.focus();
    else {
      const el = document.getElementById('brt1');
      if (el) el.focus();
    }
  });
}

// Open Annotate for a specific row (used from Grid and tag-cell dblclick)
function openBrowseForRow(row) {
  const di = data.indexOf(row);
  if (di < 0) { toast('Row not found'); return; }
  _brRows = [di];
  _brIdx = 0;
  document.getElementById('browseOverlay').style.display = 'flex';
  brShow(0);
  requestAnimationFrame(() => {
    // Focus the tag chip input's inner <input>, falling back to legacy brt1
    const chipInput = document.querySelector('#brTagChips input');
    if (chipInput) chipInput.focus();
    else {
      const el = document.getElementById('brt1');
      if (el) el.focus();
    }
  });
}
window.openBrowseForRow = openBrowseForRow;

function brClose() {
  document.getElementById('browseOverlay').style.display = 'none';
  document.getElementById('wrap').style.marginRight = ''; // restore full width
  brClearThumb();
  render(); // ensure table reflects saves
  if (_cameFromGrid) {
    _cameFromGrid = false;
    gridShow();
  }
}

function brClearThumb() {
  const inner = document.getElementById('brThumbInner');
  if (inner) inner.innerHTML = '';
  const area = document.getElementById('brThumbArea');
  if (area) area.style.display = 'none';
}

// Legacy alias used by video editor close path
function brClearMedia() { brClearThumb(); }

function brBuildThumb(row) {
  const area  = document.getElementById('brThumbArea');
  const inner = document.getElementById('brThumbInner');
  if (!area || !inner) return;
  inner.innerHTML = '';
  const isVid = isVideoRow(row);
  const link = row.link || '';

  if (isVid && link) {
    area.style.display = 'block';
    const ytId = window.getYouTubeId ? window.getYouTubeId(link)
      : (link.match(/(?:youtu\.be\/|shorts\/|[?&]v=)([A-Za-z0-9_-]{11})/)?.[1] || '');
    if (ytId) {
      // YouTube / Shorts — instant thumbnail
      const img = document.createElement('img');
      img.src = 'https://img.youtube.com/vi/' + ytId + '/mqdefault.jpg';
      img.style.cssText = 'width:100%;height:100%;object-fit:contain;';
      const badge = document.createElement('div');
      badge.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;';
      badge.innerHTML = '<div style="background:rgba(0,0,0,0.55);border-radius:50%;width:44px;height:44px;display:flex;align-items:center;justify-content:center;font-size:22px;">▶</div>';
      inner.style.position = 'relative';
      inner.appendChild(img);
      inner.appendChild(badge);
    } else if (/vimeo\.com/i.test(link)) {
      // Vimeo — check cache, fetch if needed
      const cached = _vimeoThumbCache[link];
      if (cached && cached.state === 'ok') {
        const img = document.createElement('img');
        img.src = cached.src;
        img.style.cssText = 'width:100%;height:100%;object-fit:contain;';
        const badge = document.createElement('div');
        badge.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;';
        badge.innerHTML = '<div style="background:rgba(0,0,0,0.55);border-radius:50%;width:44px;height:44px;display:flex;align-items:center;justify-content:center;font-size:22px;">▶</div>';
        inner.style.position = 'relative';
        inner.appendChild(img); inner.appendChild(badge);
      } else {
        inner.innerHTML = '<div style="color:#6af;font-size:11px;padding:10px;text-align:center;">⏳ Loading Vimeo thumb…<br><span style="color:#445;font-size:10px;">' + escH(link.slice(0,50)) + '</span></div>';
        fetchVimeoThumb(link, src => {
          // Re-run when ready
          brBuildThumb(row);
        });
      }
    } else {
      // Other video
      inner.innerHTML = '<div style="color:#8ef;font-size:11px;padding:10px;text-align:center;">▶ Video<br><span style="color:#556;font-size:10px;word-break:break-all;">'+escH(link.slice(0,60))+'</span></div>';
    }
  } else if (!isVid && link) {
    area.style.display = 'block';
    const img = document.createElement('img');
    img.src = link;
    img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;display:block;margin:auto;';
    img.onerror = () => { inner.innerHTML = '<div style="color:#f88;font-size:10px;padding:8px;word-break:break-all;">Image failed:<br>'+escH(link)+'</div>'; };
    inner.appendChild(img);
  } else {
    area.style.display = 'none';
  }
}

function brShow(idx) {
  if (idx < 0 || idx >= _brRows.length) return;
  _brIdx = idx;
  const di  = _brRows[idx];
  const row = data[di];

  // (zip0122) Update last-record memory
  if (row && row.UID && typeof window.setLastUID === 'function') {
    window.setLastUID(row.UID);
  }

  // Highlight this row in the table
  focus = { r: sortedIdx ? sortedIdx.indexOf(di) : di, c: 0 };
  render();
  // (dev0329) Windowed table: scroll the focus row into the window (mounts it)
  // rather than an nth-child lookup, which the spacer rows would throw off.
  if (typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(focus.r);

  // Counter
  document.getElementById('brCounter').textContent = (idx+1) + ' / ' + _brRows.length;

  // Row info
  const cell  = row.cell || '—';
  const isVid = isVideoRow(row);
  document.getElementById('brRowInfo').textContent =
    'Row '+(di+1)+'  ·  cell: '+cell+'  ·  '+(isVid ? '▶ vid' : '🖼 img');

  // VidRange info (hidden if not video)
  const vri = document.getElementById('brVidRangeInfo');
  if (isVid && row.VidRange) {
    vri.textContent = 'VidRange: ' + row.VidRange;
    vri.style.display = 'block';
  } else {
    vri.style.display = 'none';
  }

  // Load field values
  document.getElementById('brt1').value      = row.t1      || '';
  document.getElementById('brt2').value      = row.t2      || '';
  document.getElementById('brn1').value      = row.n1      || row.cname || '';
  document.getElementById('brn2').value      = row.n2      || row.sname || '';
  document.getElementById('brn3').value      = row.n3      || '';
  // (dev1247) The Comment box shows the ftext CAPTION (before the first divider). It is
  // editable only when that part is plain paragraphs; otherwise read-only (edit in Xe).
  { const cap = _brCapGet(row.ftext), el = document.getElementById('brComment');
    el.value = cap.text; el.readOnly = !cap.editable; el.style.opacity = cap.editable ? '' : '0.6';
    el.title = cap.editable ? 'Caption: the ftext before the first divider line'
                            : 'This caption has formatting (headings, links, pictures): edit it in Xe'; }
  document.getElementById('brVal').value     = row.Val     || '';

  // Mount / remount the tag chip input for this row
  if (window.mountTagChipInput && window.tagsLib) {
    const chipHost = document.getElementById('brTagChips');
    if (chipHost) {
      if (!Array.isArray(row.tags)) row.tags = [];
      window.mountTagChipInput({
        container: chipHost,
        getIds: () => row.tags,
        setIds: (next) => {
          row.tags = next;
          row.DateModified = isoNow();
          save();
          if (typeof render === 'function') render();
          brUpdateAncestors(di);
        },
        placeholder: 'add tag… (type species, common name, topic, technique)'
      });
      brUpdateAncestors(di);
    }
  }

  // Thumbnail
  brBuildThumb(row);

  // Wire up LIVE update on every field change for this row
  brWireLiveUpdate(di);
}

// Show derived ancestor chain below the tag input as a hint of what's implied
function brUpdateAncestors(di) {
  const el = document.getElementById('brTagAncestors');
  if (!el || !window.tagsLib) return;
  const row = data[di];
  const ids = Array.isArray(row && row.tags) ? row.tags : [];
  if (!ids.length) { el.innerHTML = ''; return; }

  // 1) Ancestor chain from explicit tags
  const eff = window.tagsLib.expand(ids);
  ids.forEach(id => eff.delete(id));
  const ancestorLabels = [...eff].map(id => window.tagsLib.labelFor(id));

  // 2) Orphan tags on this record (no parent → no ancestor chain)
  // Show inline "set parent" affordance so hierarchy can be created at
  // annotation time, when the concept is fresh in the user's mind.
  const orphans = ids.filter(id => {
    const t = window.tagsLib.get(id);
    if (!t) return false;
    if (t.kind === 'root') return false;            // roots are intentionally rootless
    return !t.parents || !t.parents.length;
  });

  let html = '';
  if (ancestorLabels.length) {
    html += '↑ implies: <span style="color:#7a8;">' + ancestorLabels.join(' · ') + '</span>';
  }
  if (orphans.length) {
    if (html) html += '<br>';
    const tagsLib = window.tagsLib;
    const labels = orphans.map(id => '<a href="#" data-orphan-id="' + id + '" class="br-set-parent" style="color:#fc8;text-decoration:none;border-bottom:1px dotted #fc8;">' + tagsLib.labelFor(id) + '</a>').join(', ');
    html += '<span style="color:#996;">⚠ no parent yet:</span> ' + labels
      + ' <span style="color:#666;font-size:9px;">(click to set — gives this tag an ancestor so search/filter implies it)</span>';
  }
  el.innerHTML = html;

  // Wire orphan click → tiny inline parent-picker
  [...el.querySelectorAll('.br-set-parent')].forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      brOpenParentPicker(a.dataset.orphanId, di);
    });
  });
}

// Inline parent picker: floats below the orphan-link line and lets you pick
// (or create) a single parent without leaving the Annotate panel.
function brOpenParentPicker(tagId, di) {
  // Close any existing picker
  const existing = document.getElementById('brParentPicker');
  if (existing) existing.remove();

  const anchor = document.querySelector('.br-set-parent[data-orphan-id="' + tagId + '"]');
  if (!anchor) return;

  const t = window.tagsLib.get(tagId);
  if (!t) return;

  const wrap = document.createElement('div');
  wrap.id = 'brParentPicker';
  wrap.style.cssText = 'margin:6px 0;padding:8px 10px;background:rgba(255,200,100,0.06);'
    + 'border:1px solid #764;border-radius:5px;font-size:11px;';
  wrap.innerHTML = '<div style="color:#fc8;margin-bottom:4px;">Set parent for <b>' + window.tagsLib.labelFor(tagId) + '</b>:</div>'
    + '<div id="brpp-input"></div>'
    + '<div style="color:#666;font-size:10px;margin-top:5px;">Type to search; Enter accepts. Pick a parent that makes sense — taxa and topic hierarchies both work. Esc cancels.</div>';

  anchor.parentNode.insertBefore(wrap, anchor.nextSibling);

  // Mount a single-select chip input
  let pickedParent = null;
  window.mountTagChipInput({
    container: wrap.querySelector('#brpp-input'),
    getIds: () => pickedParent ? [pickedParent] : [],
    setIds: (next) => {
      pickedParent = next.length ? next[next.length - 1] : null;
      if (pickedParent) commitParent();
    },
    placeholder: 'parent tag…',
    // Filter out the tag itself and its descendants (no cycles)
    filter: (id) => {
      if (id === tagId) return false;
      const desc = window.tagsLib.descendants(tagId);
      return !desc.has(id);
    }
  });

  function commitParent() {
    if (!pickedParent) return;
    const r = window.tagsLib.updateTag(tagId, { parents: [pickedParent] });
    if (r.ok) {
      if (typeof toast === 'function') {
        toast('✓ ' + window.tagsLib.labelFor(tagId) + ' → child of ' + window.tagsLib.labelFor(pickedParent), 1400);
      }
      wrap.remove();
      brUpdateAncestors(di);
      if (typeof render === 'function') render();
    }
  }

  // Focus the input
  setTimeout(() => {
    const inp = wrap.querySelector('input');
    if (inp) inp.focus();
    const escHandler = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.tag-dd')) {
        e.stopPropagation();
        document.removeEventListener('keydown', escHandler, true);
        wrap.remove();
      }
    };
    document.addEventListener('keydown', escHandler, true);
  }, 30);
}

// Wire live field updates → data[] → render() on every keystroke
let _brLiveHandlers = []; // cleanup previous row's handlers
function brWireLiveUpdate(di) {
  // Remove previous handlers
  _brLiveHandlers.forEach(({el, fn, evt}) => el.removeEventListener(evt, fn));
  _brLiveHandlers = [];
  const row = data[di];
  if (!row) return;

  function wire(id, col, trim) {
    const el = document.getElementById(id);
    if (!el) return;
    const fn = () => {
      const v = trim ? el.value.trim() : el.value;
      if (String(row[col]||'') !== v) {
        row[col] = v;
        row.DateModified = isoNow();
        // Live render: update just the affected cells without losing focus
        brLiveRenderRow(di);
      }
    };
    el.addEventListener('input', fn);
    el.addEventListener('change', fn);
    _brLiveHandlers.push({el, fn, evt:'input'});
    _brLiveHandlers.push({el, fn, evt:'change'});
  }

  wire('brt1', 't1', true);
  wire('brt2', 't2', true);
  wire('brn1', 'n1', true);
  wire('brn2', 'n2', true);
  wire('brn3', 'n3', true);
  // (dev1247) brComment writes the ftext caption (_brCapSet), not row.comment.
  (function () {
    const el = document.getElementById('brComment');
    if (!el) return;
    const fn = () => {
      if (el.readOnly || !_brCapChanged(row.ftext, el.value)) return;
      row.ftext = _brCapSet(row.ftext, el.value);
      row.DateModified = isoNow();
      brLiveRenderRow(di);
    };
    el.addEventListener('input', fn);
    el.addEventListener('change', fn);
    _brLiveHandlers.push({el, fn, evt:'input'});
    _brLiveHandlers.push({el, fn, evt:'change'});
  })();
  wire('brVal', 'Val', true);
}

// Re-render only the cells for a specific data row without destroying focus
function brLiveRenderRow(di) {
  const vc = visCols();
  const vi = sortedIdx ? sortedIdx.indexOf(di) : di;
  const trs = document.querySelectorAll('#tbody tr');
  // Find the tr that corresponds to this vi
  let tr = null;
  trs.forEach(r => {
    const firstTd = r.querySelector('td[data-vi]');
    if (firstTd && parseInt(firstTd.getAttribute('data-vi')) === vi) tr = r;
  });
  if (!tr) return;
  const row = data[di];
  // Update each data td
  tr.querySelectorAll('td[data-ci]').forEach(td => {
    const ci = parseInt(td.getAttribute('data-ci'));
    const col = vc[ci];
    if (col === undefined) return;
    if (td.classList.contains('editing')) return; // don't clobber inline edit
    const val = row[col] !== undefined ? String(row[col]) : '';
    td.textContent = val;
    td.title = col === 'ftext' ? '' : val;
  });
}

// (dev1247) The row form's Comment box = the ftext caption: everything before the
// first divider (<hr>), or the whole ftext when there is none. It is editable as
// plain text only when that part is nothing but bare <p>/<div>/<br> and plain
// entities, so a heading, link, picture, styled line or quiz can never be
// flattened by the box.
const _BR_HR_RE = /<hr\b[^>]*>/i;
function _brCapGet(ftext) {
  const ft = String(ftext == null ? '' : ftext);
  const t = ft.trim();
  if (t.charAt(0) === '[' || t.charAt(0) === '{') return { text: '', editable: false };
  const m = _BR_HR_RE.exec(ft);
  const head = m ? ft.slice(0, m.index) : ft;
  const tagsPlain = (head.match(/<[^>]*>/g) || []).every(g => /^<\/?(p|div)>$|^<br\s*\/?>$/i.test(g));
  const entsPlain = (head.match(/&[a-z][a-z0-9]*;/gi) || []).every(e => /^&(amp|lt|gt|quot|nbsp);$/i.test(e));
  const text = head.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .replace(/&#x([0-9a-f]+);/gi, (x, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (x, n) => String.fromCodePoint(+n)).replace(/&amp;/gi, '&')
    .split('\n').map(l => l.trim()).filter(Boolean).join('\n');
  return { text: text, editable: tagsPlain && entsPlain };
}
function _brCapSet(ftext, text) {
  const ft = String(ftext == null ? '' : ftext);
  const m = _BR_HR_RE.exec(ft);
  return textToFtext(text) + (m ? ft.slice(m.index) : '');
}
// Did the box's text change the caption? (Whitespace-only differences do not count,
// so opening a row and saving it never rewrites its ftext.)
function _brCapChanged(ftext, text) {
  const norm = v => String(v == null ? '' : v).split(/\r?\n/).map(l => l.trim()).filter(Boolean).join('\n');
  return norm(_brCapGet(ftext).text) !== norm(text);
}

function brSave() {
  if (_brRows.length === 0) return;
  const di  = _brRows[_brIdx];
  const row = data[di];
  const now = isoNow();
  const t1  = document.getElementById('brt1').value.trim();
  const t2  = document.getElementById('brt2').value.trim();
  const n1  = document.getElementById('brn1').value.trim();
  const n2  = document.getElementById('brn2').value.trim();
  const n3  = document.getElementById('brn3').value.trim();
  const com = document.getElementById('brComment').value;
  const val = document.getElementById('brVal').value.trim();
  let changed = false;
  function setf(col, v) { if (String(row[col]||'') !== String(v)) { row[col] = v; changed = true; } }
  setf('t1', t1); setf('t2', t2);
  setf('n1', n1); setf('n2', n2); setf('n3', n3); setf('Val', val);
  // (dev1247) the Comment box is the ftext caption
  if (!document.getElementById('brComment').readOnly && _brCapChanged(row.ftext, com)) setf('ftext', _brCapSet(row.ftext, com));
  if (changed) {
    row.DateModified = now;
    save();
    render();
    toast('✓ Saved row '+(di+1), 1200);
  }
}

// Wire Annotate buttons
document.getElementById('browseBtn')?.addEventListener('click', brOpen);

// ── LinkAdd: paste clipboard → one new row per non-empty line (zip0101) ──────
// ── LinkAdd dropdown menu (zip0106) ──────────────────────────────────────────
//
// Pressing L (or clicking the toolbar button) opens a dropdown anchored to
// the LinkAdd button. Two items:
//   1. LinksBare in clipboard      — each line → one row, link only
//   2. LinksSpecial (stub)         — placeholder for clipboard with
//                                    additional info (titles etc.) to be
//                                    parsed before adding to ml.json
// First-letter shortcuts (B, S) work while the menu is open.
// On successful add: first new row is selected, table re-sorted by DateAdded
// desc so it's at top, then Annotate (A) is auto-triggered on it.

// (zip0128) Smart clipboard import for W (and L, which is now an alias).
// Detects the clipboard format and dispatches:
//   Rule 1 (BARE LINKS): every non-empty line is a video or image URL,
//                        no other text → add each as a new row.
//   Rule 2 (CHANNEL CSV): first line starts with @ → treat as channel
//                         export from a YouTube downloader. CSV lines that
//                         follow get parsed; rows are added or updated.
//   Otherwise: toast "Need rule or new clipboard".
//
// W is the canonical entry point; the L button calls the same function.

// Read clipboard text once (shared by all paths). Falls back to prompt() if
// the browser denies clipboard access.
async function readClipboardOrPrompt(promptMsg) {
  let txt = '';
  try {
    if (navigator.clipboard && navigator.clipboard.readText) {
      txt = await navigator.clipboard.readText();
    }
  } catch (e) { /* fall through */ }
  if (!txt) txt = prompt(promptMsg || 'Paste content:') || '';
  return txt;
}

// (dev1390) A picture link with no file ending (an image CDN address such as
// media.rnztools.nz/.../Name_jpg) carries "#.jpg" at its end. The server never sees
// a #fragment, and every picture test in the site reads the ending, so the row is a
// picture row on every screen. W adds the mark by itself (_salMarkBareImageLinks);
// a mark typed by hand counts the same.
var _SAL_IMG_MARK_RE = /#\.(jpe?g|png|gif|webp|svg|bmp|avif)$/i;

// Detect whether a single line looks like a media URL (video or image).
// Used by Rule 1 to decide if the clipboard is "all-links, no text".
function _looksLikeMediaUrl(s) {
  if (!s) return false;
  const t = s.trim();
  if (!/^https?:\/\//i.test(t)) return false;
  if (/youtu\.be|youtube\.com|vimeo\.com/i.test(t)) return true;
  if (window.isMacaulayVideoLink && window.isMacaulayVideoLink(t)) return true;
  if (window.isTibLink && window.isTibLink(t)) return true;   // (dev1192) av.tib.eu/media/<id>
  if ((window.is3dLink && window.is3dLink(t)) || (window.isSketchfabShort && window.isSketchfabShort(t))) return true;   // (dev1504)
  // (dev0693) A pin URL has no extension but always points at media — without this
  // a clipboard of pure pin links failed Rule 1's "all-links, no text" test.
  if (window.isPinterestLink && window.isPinterestLink(t)) return true;
  // (dev0911) Same shape as a pin: a reddit post URL has no extension but a video
  // post always points at media, so a clipboard of pure reddit links has to pass
  // Rule 1's "all-links, no text" test.
  if (window.isRedditLink && window.isRedditLink(t)) return true;
  if (window.isNytVideoLink && window.isNytVideoLink(t)) return true;   // (dev1270)
  if (_SAL_IMG_MARK_RE.test(t)) return true;   // (dev1390) "#.jpg" = a picture link with no file ending
  const path = t.split(/[?#]/)[0];
  if (/\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v)$/i.test(path)) return true;
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp|avif)$/i.test(path)) return true;
  return false;
}

// (zip0166) Bare URL test — any http(s) URL, including non-media (article pages).
function _looksLikeAnyUrl(s) {
  if (!s) return false;
  return /^https?:\/\/\S+$/i.test(s.trim());
}

// (zip0166) Classify a URL → 'video' | 'image' | 'web' | null
// Used by W to route each line to the right importer.
function _classifyUrl(s) {
  if (!s) return null;
  const t = s.trim();
  if (!/^https?:\/\/\S+$/i.test(t)) return null;
  if (/youtu\.be|youtube\.com|vimeo\.com/i.test(t)) return 'video';
  // Macaulay Library /mp4/ asset — extensionless direct video (else it would
  // fall through to 'web' and be mis-imported as an article row).
  if (window.isMacaulayVideoLink && window.isMacaulayVideoLink(t)) return 'video';
  // (dev1192) TIB AV-Portal media / player page or its 10.5446 DOI: a video page with
  // no extension, which would otherwise import as an ltype='w' article.
  if (window.isTibLink && window.isTibLink(t)) return 'video';
  // (dev1504) A 3D model's page: shown in a player frame, never read as an article.
  if ((window.is3dLink && window.is3dLink(t)) || (window.isSketchfabShort && window.isSketchfabShort(t))) return 'video';
  // (dev0693) A pin can be either photo or video and only /pinterest/resolve knows
  // which, so this is the placeholder answer, not the verdict: 'video' matches what
  // isVideoRow says about an unresolved pin, and the resolver rewrites the row to
  // VidRange='i' the moment it comes back "image". The one thing it must NOT be is
  // 'web' — that was the original bug (ltype='w', article row, no media).
  if (window.isPinterestLink && window.isPinterestLink(t)) return 'video';
  // (dev0911) Reddit, same reasoning, with one fewer unknown than Pinterest: if
  // /reddit/resolve answers at all it is a VIDEO post (yt-dlp has nothing to say
  // about an image, gallery or text post, and the resolver fails loudly there).
  // So this is the verdict, not a placeholder. The one thing it must NOT be is
  // 'web' - that was the bug: ltype='w', article row, no media.
  if (window.isRedditLink && window.isRedditLink(t)) return 'video';
  // (dev1270) NYT video page: /nyt/resolve rewrites it to NYT's own mp4.
  if (window.isNytVideoLink && window.isNytVideoLink(t)) return 'video';
  // (dev0783) `ogv` joined this list — and the four other copies of it in
  // core.js/vp.js. video.js's isDirectVideoLink has always known the extension,
  // but these lists did not, so a Wikimedia Commons .ogv classified as 'web',
  // imported as an article row (ltype='w'), and was then skipped by the grid's
  // NoText filter and read as text by V. Nothing was wrong with the row.
  if (_SAL_IMG_MARK_RE.test(t)) return 'image';   // (dev1390) "#.jpg" mark, see _SAL_IMG_MARK_RE
  const path = t.split(/[?#]/)[0];
  if (/\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v)$/i.test(path)) return 'video';
  if (/\.(jpg|jpeg|png|gif|webp|svg|bmp|avif)$/i.test(path)) return 'image';
  return 'web';
}

// Normalize a pasted link before storing. ALL YouTube variants (watch / embed /
// shorts / youtu.be) → canonical youtu.be/<id>.
// (dev0506) Orientation is NOT encoded in the URL — P/S is the single source of
// truth (decision: keep canonical URLs, mark portrait in the P/S field instead).
// A Short pasted as /shorts/ still gets P/S=1, but it's captured at IMPORT (see
// _importBareLinks) before this collapses the URL; thereafter the E `s` hotkey sets
// it manually. Canonical URLs also let the `w` dedup match every form of a video by
// its 11-char id. (Supersedes dev0505's /shorts/-in-URL preservation.)
function _normalizeLink(link) {
  // (dev1192) TIB AV-Portal: media page, player page and DOI all name one video by
  // one number; store the media page so every spelling dedups to one row.
  if (window.getTibId && window.tibMediaUrl && window.getTibId(link)) return window.tibMediaUrl(link);
  if (window.isSketchfabLink && window.isSketchfabLink(link)) return window.sketchfabPageUrl(link);   // (dev1504)
  if (/youtu\.be|youtube\.com/i.test(link)) {
    const ytId = _extractYTVideoId(link)
      || (window.getYouTubeId && window.getYouTubeId(link));
    if (ytId) return 'https://youtu.be/' + ytId;
  }
  // (dev0424) Strip Cloudflare `?turnstile=...` (and other tracking junk) that
  // Vimeo appends when copying a URL after its bot check — keep only the clean
  // path plus the privacy `h` param for unlisted clips.
  if (/vimeo\.com\/\d+/i.test(link) && window.sanitizeVimeoUrl) {
    return window.sanitizeVimeoUrl(link);
  }
  // (dev0784) Drop campaign-tracking params. Wikimedia Commons is the reason
  // this exists: its own download/API links carry `?utm_source=…&utm_campaign=
  // …&utm_content=original`, so a Commons file lands in ml.json wearing three
  // params that mean nothing to the server and only make the stored link harder
  // to read and to dedup against the same file pasted from elsewhere.
  //
  // Deliberately a NAMED list, not "strip the query": plenty of media URLs
  // carry a query that IS the address (signed CDN links, IG's _nc_* params,
  // Flickr sizes). Only keys that are purely analytics come off.
  // (dev0814) Next.js image proxy: the real file lives in the QUERY
  // (`/_next/image?url=<encoded>&w=1920&q=75`), so the path has no extension and
  // every extension test — _classifyUrl included — called it 'web' and imported
  // an article row. Unwrap to the inner URL: it classifies as an image AND it is
  // the full-resolution original rather than the `w`-capped, `q`-recompressed
  // proxy render.
  link = _unwrapImageProxy(link);
  return _stripTrackingParams(link);
}
// (dev0814) Unwrap a Next.js image-optimizer URL to the file it wraps.
// Inner `url` may be absolute (another host's CDN) or site-relative — a relative
// one resolves against the proxy's own origin. Anything that isn't this exact
// shape, or that doesn't decode to an http(s)/relative path, comes back
// UNCHANGED: a no-op fallback, never a guess.
function _unwrapImageProxy(link) {
  const s = String(link || '');
  if (!/\/_next\/image\?/i.test(s)) return s;
  try {
    const u = new URL(s);
    const inner = u.searchParams.get('url');
    if (!inner) return s;
    if (/^https?:\/\//i.test(inner)) return inner;
    if (inner.charAt(0) === '/') return u.origin + inner;
    return s;
  } catch (e) { return s; }   // not parseable — leave exactly as pasted
}
window._unwrapImageProxy = _unwrapImageProxy;

const _TRACK_PARAMS = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|ref_src|ref_url|spm)$/i;
function _stripTrackingParams(link) {
  const s = String(link || '');
  if (s.indexOf('?') < 0) return s;
  try {
    const u = new URL(s);
    let hit = false;
    for (const k of [...u.searchParams.keys()]) {
      if (_TRACK_PARAMS.test(k)) { u.searchParams.delete(k); hit = true; }
    }
    if (!hit) return s;
    // Don't leave a bare "?" behind when every param was tracking.
    return u.search ? u.toString() : (u.origin + u.pathname + u.hash);
  } catch (e) { return s; }   // not a parseable URL — leave it exactly as pasted
}
window._stripTrackingParams = _stripTrackingParams;

// Fetch metadata (title, author, P/S, Mpix) for rows just added via W.
// Runs async after save/render so the import isn't blocked.
async function _fetchMetaForNewRows(rows) {
  const PS_COL = getPSCol();
  const now = (typeof isoNow === 'function') ? isoNow : () => new Date().toISOString();
  for (const row of rows) {
    const link = row.link || '';
    const path = link.split(/[?#]/)[0];
    const isYT    = /youtu\.be|youtube\.com/i.test(link);
    const isVimeo = /vimeo\.com/i.test(link);
    const isImg   = row.VidRange === 'i';
    const isDirVid = /\.(mp4|mov|webm|ogv|ogg|avi|mkv|m4v)$/i.test(path)
      || (window.isMacaulayVideoLink && window.isMacaulayVideoLink(link));
    try {
      if (isYT) {
        const ytId = _extractYTVideoId(link) || (window.getYouTubeId && window.getYouTubeId(link));
        if (!ytId) continue;
        const res = await fetchWithTimeout(
          'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + ytId), 8000);
        if (!res || !res.ok) continue;
        const meta = await res.json();
        let changed = false;
        if (meta.title      && !row.VidTitle)  { row.VidTitle  = meta.title; changed = true; }
        if (meta.author_name && !row.VidAuthor) {
          let author = '@' + meta.author_name;
          if (meta.author_url) { const m = meta.author_url.match(/\/@([^/?#]+)/); if (m) author = '@' + m[1]; }
          row.VidAuthor = author; changed = true;
        }
        if (!row[PS_COL]) {
          const ps = /youtube\.com\/shorts\//i.test(link) ? 'P'
            : orientFromDims(meta.thumbnail_width, meta.thumbnail_height);
          if (ps) { row[PS_COL] = ps; changed = true; }
        }
        if (changed) { row.DateModified = now(); save(); render(); }
      } else if (isVimeo) {
        const res = await fetchWithTimeout(
          'https://vimeo.com/api/oembed.json?url=' + encodeURIComponent(link), 8000);
        if (!res || !res.ok) continue;
        const meta = await res.json();
        let changed = false;
        if (meta.title       && !row.VidTitle)  { row.VidTitle  = meta.title; changed = true; }
        if (meta.author_name && !row.VidAuthor)  { row.VidAuthor = meta.author_name; changed = true; }
        if (!row[PS_COL] && meta.thumbnail_width && meta.thumbnail_height) {
          row[PS_COL] = orientFromDims(meta.thumbnail_width, meta.thumbnail_height); changed = true;
        }
        if (changed) { row.DateModified = now(); save(); render(); }
      } else if (isImg) {
        const dims = await getImageDims(link);
        if (dims && dims.w > 0 && dims.h > 0) {
          let changed = false;
          if (!row.MPix) {
            const mp = (dims.w * dims.h) / 1_000_000;
            row.MPix = mp >= 0.1 ? mp.toFixed(1) : mp.toFixed(2);
            changed = true;
          }
          if (!row[PS_COL]) { row[PS_COL] = orientFromDims(dims.w, dims.h); changed = true; }
          if (changed) { row.DateModified = now(); save(); render(); }
        }
      } else if (isDirVid) {
        if (!row.MPix) { row.MPix = 'V'; row.DateModified = now(); save(); render(); }
      }
    } catch(_) {}
  }
}

// Single CSV row parser used by the channel-import path. Handles
// "double-quoted" fields containing commas. No escaped quotes (YouTube
// channel exports don't use them).
function _parseCsvRow(line) {
  const fields = [];
  let i = 0, n = line.length;
  while (i < n) {
    while (i < n && (line[i] === ' ' || line[i] === ',')) i++;
    if (i >= n) break;
    if (line[i] === '"') {
      i++;
      let val = '';
      while (i < n && line[i] !== '"') { val += line[i]; i++; }
      if (i < n) i++; // skip closing quote
      fields.push(val);
    } else {
      let val = '';
      while (i < n && line[i] !== ',') { val += line[i]; i++; }
      fields.push(val.trim());
    }
  }
  return fields;
}

// Smart import: looks at clipboard, picks rule, runs it. This is what W and
// L are wired to.
async function wantLinks() {
  try {
  return await _wantLinksInner();
  } catch(e) {
    console.error('wantLinks error:', e);
    alert('W — unexpected error:\n' + (e && e.message ? e.message : String(e)));
  }
}
async function _wantLinksInner() {
  const txt = await readClipboardOrPrompt(
    'Paste either:\n' +
    '  • One or more URLs (newline-separated) — videos, images, or web articles, OR\n' +
    '  • A channel export with @channelname on line 1 and CSV rows below.'
  );
  if (!txt.trim()) { toast('Clipboard empty.', 1400); return; }

  const lines = txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) { toast('No content found.', 1400); return; }

  // (dev1064) Rule 0 (a pasted Firefox "Save Page As → Text" of an Instagram page)
  // is gone with its importer; such a paste now falls through to the rules below.

  // Rule 2: first line is @channelname → channel CSV import
  if (lines[0].startsWith('@')) {
    return _importChannelCSV(lines);
  }

  // (dev1023) Rule 2b: every line is a channel-list TILDE line — url~title~duration~flag,
  // the .txt twin of the channel CSV (YTChannelList / YT_fetchLinks2). Before this rule
  // the titles' spaces made Rule 1 refuse them and Rule 3 turned the whole paste into
  // ONE text row. Rewritten as CSV rows and handed to the channel importer, with no
  // @handle line, so VidAuthor is left blank.
  const TILDE_RE = /^(https?:\/\/[^\s~]+)~(.*)~([^~]*)~([^~]*)$/;
  if (lines.every(l => TILDE_RE.test(l))) {
    const q = s => '"' + String(s).replace(/"/g, "'") + '"';
    return _importChannelCSV([''].concat(lines.map(l => {
      const m = TILDE_RE.exec(l);
      return [m[1], m[2].trim(), m[3].trim(), m[4].trim()].map(q).join(',');
    })));
  }

  // Rule 1: every line is a URL (any kind) → bare-links import.
  // The bare-links importer now classifies each line as video/image/web
  // and writes ltype + ftext for web URLs (zip0166).
  // (dev1192) Rule 1t: ONE TIB AV-Portal series or search address -> list it with
  // TIB's open API and add every video not already in ml.json (BA=1).
  if (lines.length === 1 && window.isTibListUrl && window.isTibListUrl(lines[0])) {
    return await _importTibList(lines[0]);
  }

  // (dev1252) Rule 1f: ONE Flickr album / photostream / favorites / gallery / group
  // address -> every photo on it that is not already in ml.json (BA=1), filled in.
  // The helper is a local dev file; without it the address falls to Rule 1 as before.
  if (lines.length === 1 && window.isFlickrListUrl && window.importFlickrList && window.isFlickrListUrl(lines[0])) {
    return await window.importFlickrList(lines[0]);
  }

  if (lines.every(_looksLikeAnyUrl)) {
    return await _importBareLinks(lines);
  }

  // (dev0341) Rule 3: no URL on line 1 -> new row, ltype=0, clean formatted ftext.
  // Prefer text/html (sanitized to a small semantic subset: headings, bullets,
  // links, bold — no inline-style/class/framework junk). Fall back to plain
  // text with every line break preserved.
  if (!_looksLikeAnyUrl(lines[0])) {
    let html = '';   // the formatted copy, when the clipboard holds one
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/html')) {
            html = await (await item.getType('text/html')).text();
            break;
          }
        }
      }
    } catch (e) { /* fall through to plain text */ }
    // (dev1501) The very same copy already became a row by itself: do not make a second.
    const auto = window._salLastAutoRow;
    if (auto && auto.key === txt.replace(/\s+/g, '') && data.some(r => r && String(r.UID) === auto.uid)) {
      toast('Already added: UID ' + auto.uid, 2500);
      return;
    }
    const made = await _salAddPastedText(html, txt);
    if (made && made.row) {
      toast(made.already ? 'Already in UID ' + made.row.UID
        : made.joined ? '✓ Same conversation: added under UID ' + made.row.UID + made.note
        : '✓ New ftext row (ltype=0) · ' + made.row.ftext.length.toLocaleString() + ' chars' + made.note, 3500);
    }
    return;
  }

  // Neither rule matches — show a blocking popup so it isn't missed
  const preview = lines.slice(0, 3).map(s => s.length > 70 ? s.slice(0, 67) + '…' : s).join('\n  ');
  alert(
    'W — clipboard format not recognised.\n\n'
    + 'Expected:\n'
    + '  • One or more URLs (videos, images, articles)\n'
    + '  • @channel on line 1 then CSV rows\n'
    + '  • Plain article text (no URL on line 1)\n\n'
    + 'Got:\n  ' + preview
  );
}

// (dev1501) Copied text -> one new text row: W's Rule 3 as a function of its own, so
// a local dev file can add a row exactly the way W does. html = the formatted copy ('' =
// none), txt = the plain one. given = { url, title } when the caller already knows where
// the text was copied from. Returns { row, note }, or null when a site's own importer
// (dev1433) made the row instead. (dev1502) A further answer of the same AI conversation
// goes under the first one, in the same row, after a line: { row, note, joined: true };
// an answer that row already holds changes nothing: { row, note, already: true }.
async function _salAddPastedText(html, txt, given) {
  let ftext = '';
  // (dev1390) A Google AI answer: its numbered source links (google.com/goto)
  // are turned into the real pages first, then it is cleaned like any paste.
  const prep = html ? await _salGooglePrep(html) : null;
  // (dev1390) Say where the text was copied from: VidAuthor on T (Google AI,
  // Perplexity, or the site's name) and a small last line in the text.
  const src = await _salPasteSource(prep, given);
  if (prep) ftext = _sanitizePastedHtml(prep.html, { google: prep.google || src.name === 'Google AI', title: src.title });
  if (!ftext) ftext = _textToLineHtml(txt);
  const now = isoNow();
  // (dev1455) No yellow highlight in a paste from Google, also when the answer
  // carried none of Google's links and is known only by where it was copied from.
  if (/^Google/.test(src.name || '')) ftext = ftext.replace(/<\/?mark\b[^>]*>/gi, '');
  // (dev1433) A paste from a site that a local dev file knows how to turn into a
  // finished row is handed to that file first; it answers ok when the row is made.
  // Without the file, or with any other answer, the paste is added as before.
  if (src.url && typeof window._salPasteSiteHook === 'function') {
    let site = null;
    try { site = await window._salPasteSiteHook(src, prep); } catch (e) { site = null; }
    if (site && site.ok) return null;
  }
  const first = _salTalkRow(src, now);   // (dev1502)
  if (first) {
    const bare = h => String(h).replace(/<[^>]+>/g, '').replace(/&nbsp;|\s+/g, '');
    const say = bare(ftext.replace(/<h4>References<\/h4>[\s\S]*$/, ''));
    if (say.length > 60 && bare(first.ftext).includes(say)) return { row: first, note: '', already: true };
    // Blank lines and a rule left at the end give way to the one new rule.
    first.ftext = String(first.ftext).replace(/(?:\s|<hr\b[^>]*>|<(p|div)>(?:\s|<br>)*<\/\1>)+$/i, '') + '<hr>' + ftext;
    first.DateModified = now;
    save();
    if (typeof render === 'function') render();
    _salLateLinksSoon(first.UID, prep);
    return { row: first, note: _salPasteNote(src, prep), joined: true };
  }
  if (src.name) ftext += _salPasteSourceLine(src, now);
  const row = { UID: nextUID(), link: '', show: '1', DateAdded: now, DateModified: now, ltype: 0, ftext, tags: [] };
  if (src.name) row.VidAuthor = src.name;
  if (src.title) row.VidTitle = src.title;
  // (dev1392) A paste from Google also gets the tag Phil gives such rows by hand,
  // 'google', when the dictionary has it. (dev1394) Perplexity the same way; both
  // tags sit under "AI search" in D.
  const srcTag = /^Google/.test(src.name) ? 'google' : src.name === 'Perplexity' ? 'perplexity' : '';
  if (srcTag && window.tagsLib && typeof window.tagsLib.has === 'function' && window.tagsLib.has(srcTag)) row.tags.push(srcTag);
  data.push(row);
  save();
  if (typeof buildSort === 'function') { sortCol = 'DateAdded'; sortDir = 'desc'; buildSort(); }
  if (typeof render === 'function') render();
  _salLateLinksSoon(row.UID, prep);
  return { row, note: _salPasteNote(src, prep) + (row.tags.length ? ' \u00b7 tag ' + row.tags.join(', ') : '') };
}

// (dev1502) Which AI conversation an address belongs to, '' = none. A Perplexity thread
// has its own address. Google AI Mode keeps the FIRST question in the address all through
// a conversation (UID 3709 and 3712), so that question is the key.
function _salTalkKey(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return ''; }
  const host = u.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'perplexity.ai') {
    const m = /^\/search\/([^\/]+)/.exec(u.pathname);
    return m ? 'p:' + m[1].toLowerCase() : '';
  }
  if (/^google\.[a-z.]{2,8}$/.test(host)) {
    const q = (u.searchParams.get('q') || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return q ? 'g:' + q : '';
  }
  return '';
}

// The first row made from the same conversation, found by its "Pasted from" line. For
// Google only within a day: the same question asked again later is a new conversation.
function _salTalkRow(src, now) {
  if (!src || !/^(?:Google AI|Perplexity)$/.test(src.name || '')) return null;
  const key = _salTalkKey(src.url);
  if (!key) return null;
  const at = s => Date.parse(String(s || '').replace(' ', 'T') + 'Z');
  for (const r of data) {
    if (!r || !r.ftext || r.link || r.VidAuthor !== src.name) continue;
    if (key[0] === 'g' && !(at(now) - at(r.DateAdded) < 24 * 3600 * 1000)) continue;
    for (const m of String(r.ftext).matchAll(/Pasted from[\s\S]{0,60}?<a\b[^>]*?\bhref="([^"]+)"/g)) {
      if (_salTalkKey(m[1].replace(/&amp;/g, '&')) === key) return r;
    }
  }
  return null;
}

// (dev1502) Google's numbered source links -> the pages they lead to: Map(link -> page).
// One request to the local proxy for the lot (POST /resolve); an older proxy is asked
// link by link.
async function _salLookUpGoto(tokens) {
  const map = new Map();
  const put = (g, u) => { if (/^https?:\/\//i.test(u || '')) map.set(g, String(u)); };
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), 30000);
  try {
    const r = await fetch('http://127.0.0.1:8081/resolve', { method: 'POST', credentials: 'omit', signal: ac.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: tokens }) });
    const j = r.ok ? await r.json() : null;
    if (j && j.ok && Array.isArray(j.found)) { tokens.forEach((g, i) => put(g, j.found[i])); return map; }
  } catch (e) {
  } finally { clearTimeout(tm); }
  for (const g of tokens) {
    try {
      const a1 = new AbortController();
      const t1 = setTimeout(() => a1.abort(), 6000);
      const r = await fetch('http://127.0.0.1:8081/resolve?url=' + encodeURIComponent(g), { credentials: 'omit', signal: a1.signal });
      clearTimeout(t1);
      const j = r.ok ? await r.json() : null;
      if (!j) break;               // no such road: do not ask for every link
      if (j.ok) put(g, j.url);
    } catch (e) { break; }
  }
  return map;
}

// Put found pages in place of Google's links in a finished text, its References lines
// too. The text editor turns the "google.com" of such a line into a link of its own, so
// that form (three links in a row) is one of the two looked for.
function _salSwapGoto(ftext, map) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const un = s => String(s).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  let out = String(ftext || '');
  for (const [g, u] of map) for (const form of new Set([g, esc(g)])) out = out.split(form).join(esc(u));
  const known = new Set(Array.from(map.values()).map(esc));
  return out
    .replace(/<a ([^>]*?)href="([^"]+)"([^>]*)>(\d+\. )<\/a><a [^>]*href="https?:\/\/google\.com\/?"[^>]*>google\.com<\/a><a [^>]*href="([^"]+)"[^>]*> \(source link, not looked up\)<\/a>/g,
      (m, a, h, c, n, h2) => h === h2 && known.has(h) ? '<a ' + a + 'href="' + h + '"' + c + '>' + n + esc(_salRefLabel(un(h))) + '</a>' : m)
    .replace(/(<a [^>]*?href="([^"]+)"[^>]*>\d+\. )(?:google\.[a-z.]{2,8} \()?source link, not looked up\)?(?=<\/a>)/g,
      (m, a, h) => known.has(h) ? a + esc(_salRefLabel(un(h))) : m);
}

// (dev1503) At the paste Google often answers a source link with a page of its own and no
// address; from about a minute on the same link leads where it should (UID 3714: 2 of 12
// at the paste, the other 10 a minute later). So a row with such links is looked at again
// 1, 3 and 8 minutes after the paste. While the text editor is open its answer waits (a
// row changed underneath would be overwritten when the editor closes) and goes in after.
const _SAL_LATE_MIN = [1, 2, 5];
function _salLateLinksSoon(uid, prep) {
  if (!prep || !(prep.links > prep.found)) return;
  _salLateLinks(uid, 0);
}
function _salLateLinks(uid, n, firstMs) {
  if (typeof _salIsLocalHost !== 'function' || !_salIsLocalHost()) return;
  const row = () => data.find(r => r && String(r.UID) === String(uid));
  const open = () => window._cMode || document.getElementById('textEditorOverlay');
  setTimeout(async () => {
    const tokens = Array.from(new Set(String((row() || {}).ftext || '').match(/https:\/\/www\.google\.[a-z.]{2,8}\/goto\?url=[\w%-]+/g) || []));
    if (!tokens.length) return;
    const map = await _salLookUpGoto(tokens);
    if (map.size < tokens.length && n + 1 < _SAL_LATE_MIN.length) _salLateLinks(uid, n + 1);
    if (!map.size) return;
    const words = map.size + ' source link' + (map.size === 1 ? '' : 's');
    let waited = 0;
    const put = () => {
      if (open()) {
        if (!waited) toast('UID ' + uid + ': ' + words + ' found; they go in when the editor is closed', 3000);
        if (++waited < 1200) setTimeout(put, 3000);   // an hour, then the next load of the page does it
        return;
      }
      const r = row();
      if (!r) return;
      const next = _salSwapGoto(r.ftext, map);
      if (next === r.ftext) return;
      r.ftext = next;
      save();
      if (typeof render === 'function') render();
      toast('UID ' + uid + ': ' + words + ' looked up', 2500);
    };
    put();
  }, firstMs || _SAL_LATE_MIN[n] * 60000);
}
// Once after the page has loaded: rows whose later look was cut off (the tab was reloaded
// or closed in between). Only the tab in front, and only where ml.json can be written.
setTimeout(() => {
  if (typeof _salIsLocalHost !== 'function' || !_salIsLocalHost() || document.visibilityState !== 'visible') return;
  if (/[?&]vect=/.test(location.search) || !Array.isArray(data)) return;
  if (typeof _mlLoadedFile !== 'undefined' && typeof ML_PUBLIC !== 'undefined' && _mlLoadedFile === ML_PUBLIC) return;
  data.filter(r => r && r.VidAuthor === 'Google AI' && /google\.[a-z.]{2,8}\/goto\?url=/.test(r.ftext || '')).slice(-10)
    .forEach((r, i) => _salLateLinks(r.UID, _SAL_LATE_MIN.length, 1000 + i * 4000));
}, 15000);

// Append duplicate-link records to duplicateTries.txt in the project folder,
// then focus T on the first duplicate's existing row (scrolled to top).
// Returns the first duplicate's link string (used in toast messages).
async function _writeDuplicateLinksReport(dupRecords, source) {
  if (!dupRecords || !dupRecords.length) return null;
  const ts = new Date().toISOString();
  const lines = dupRecords.map(d =>
    ts + '\t' + (source || '') + '\t' + (d.UID === undefined ? '' : d.UID) + '\t' + d.link + '\t' + (d.title || '')
  ).join('\n') + '\n';
  _appendTextFileToDisk('duplicateTries.txt', lines); // async, fire-and-forget
  // Focus T on the first duplicate and scroll it to top
  const firstLink = dupRecords[0] && dupRecords[0].link;
  if (firstLink) {
    const existingRow = data.find(r => r && r.link === firstLink);
    if (existingRow) {
      const di = data.indexOf(existingRow);
      let targetVi = -1;
      for (let vi = 0; vi < data.length; vi++) { if (vr(vi) === di) { targetVi = vi; break; } }
      if (targetVi >= 0) {
        focus = { r: targetVi, c: focus !== null ? focus.c : 0 };
        render();
        // (dev0329) Windowed table: scroll the row into the window (mounts it).
        if (typeof _tScrollRowIntoView === 'function') _tScrollRowIntoView(targetVi);
      }
    }
  }
  return firstLink;
}

// ══════════════════════════════════════════════════════════════════════════════
// PASTE-AS-ARTICLE PICKER (zip0167)
// ══════════════════════════════════════════════════════════════════════════════
// When W is pressed and the clipboard's first line is not a URL, the user is
// pasting article text directly (e.g. they copy-selected the body of a
// paywalled NYT article, since jina/r.jina.ai can't bypass paywalls). Show
// a 3-option picker:
//   [W] No stripping       — paste verbatim, just wrap in <p> tags
//   [S] Some stripping     — remove obvious chrome (ads, nav, share buttons,
//                            inline link annotations, footer)
//   [A] Aggressive strip   — newspaper-tuned: also remove captions, byline,
//                            date stamps, "Editors' Picks" mid-block, and
//                            related-article tails
// The user picks by pressing w/s/a (or clicking) — Esc cancels.

function _showStripPicker(rawText) {
  // (zip0169) Pre-process: unwrap soft-wrapped URLs so detection finds the
  // article URL whole, not truncated at a line-break hyphen. Also prefer
  // a standalone-line URL (the article URL is typically on its own line)
  // over the first URL anywhere (which is usually a nav/section link).
  const prepped = _unwrapWrappedUrls(rawText);
  const detectedUrl = _detectArticleUrl(prepped);
  const lineCount = rawText.split(/\r?\n/).filter(s => s.trim()).length;

  // Remove any existing picker (defensive)
  const existing = document.getElementById('stripPickerOverlay');
  if (existing) existing.remove();

  const ov = document.createElement('div');
  ov.id = 'stripPickerOverlay';
  ov.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;'
    + 'background:rgba(0,0,0,0.85);z-index:10000;display:flex;'
    + 'align-items:center;justify-content:center;font-family:sans-serif;';

  const safeUrl = detectedUrl ? escH(detectedUrl) : '';
  const urlLine = detectedUrl
    ? '<span style="color:#8ef;">URL detected:</span> <span style="color:#ddd;font-size:12px;word-break:break-all;">' + safeUrl + '</span>'
    : '<span style="color:#fa6;">No URL detected — you\'ll be prompted</span>';

  ov.innerHTML =
    '<div style="background:#1a1a2e;border:2px solid #6af;border-radius:10px;'
    + 'padding:24px 28px;max-width:640px;width:92%;color:#ddd;'
    + 'box-shadow:0 8px 32px rgba(0,0,0,0.6);">'
    + '<h2 style="margin:0 0 6px;color:#8ef;font-weight:600;">Paste as Article</h2>'
    + '<div style="font-size:13px;color:#aaa;margin-bottom:6px;">'
    + rawText.length.toLocaleString() + ' chars · ' + lineCount + ' non-blank lines'
    + '</div>'
    + '<div style="font-size:13px;margin-bottom:18px;">' + urlLine + '</div>'
    + '<div style="display:flex;flex-direction:column;gap:10px;">'
    +   '<button data-mode="w" style="text-align:left;padding:14px 16px;'
    +     'background:#27293d;color:#ddd;border:1px solid #444;border-radius:6px;'
    +     'cursor:pointer;font-size:14px;">'
    +     '<span style="display:inline-block;min-width:36px;color:#8ef;font-weight:bold;">[W]</span>'
    +     '<span style="font-weight:600;">Strip + photos</span>'
    +     '<span style="color:#888;"> — strip chrome but keep image URLs as inline centered images</span>'
    +   '</button>'
    +   '<button data-mode="s" style="text-align:left;padding:14px 16px;'
    +     'background:#27293d;color:#ddd;border:1px solid #444;border-radius:6px;'
    +     'cursor:pointer;font-size:14px;">'
    +     '<span style="display:inline-block;min-width:36px;color:#8ef;font-weight:bold;">[S]</span>'
    +     '<span style="font-weight:600;">Strip, no photos</span>'
    +     '<span style="color:#888;"> — text only: ads, nav, captions, byline, related, photos</span>'
    +   '</button>'
    +   '<button data-mode="esc" style="text-align:left;padding:10px 16px;'
    +     'background:transparent;color:#888;border:1px solid #333;border-radius:6px;'
    +     'cursor:pointer;font-size:13px;margin-top:6px;">'
    +     '<span style="display:inline-block;min-width:36px;">[Esc]</span>'
    +     'Cancel'
    +   '</button>'
    + '</div>'
    + '</div>';

  document.body.appendChild(ov);

  // Hover effect via JS (avoid injecting <style>)
  ov.querySelectorAll('button[data-mode]').forEach(b => {
    if (b.dataset.mode === 'esc') return;
    b.addEventListener('mouseenter', () => { b.style.background = '#34374f'; b.style.borderColor = '#6af'; });
    b.addEventListener('mouseleave', () => { b.style.background = '#27293d'; b.style.borderColor = '#444'; });
  });

  function close(mode) {
    document.removeEventListener('keydown', keyHandler, true);
    ov.remove();
    if (mode === 'esc' || !mode) { toast('Paste cancelled', 1200); return; }
    _doPasteArticle(rawText, mode, detectedUrl);
  }

  function keyHandler(e) {
    const k = (e.key || '').toLowerCase();
    if (k === 'w' || k === 's') {
      e.preventDefault(); e.stopPropagation();
      close(k);
    } else if (k === 'escape') {
      e.preventDefault(); e.stopPropagation();
      close('esc');
    }
    // Note: 'a' is intentionally NOT handled here — it would conflict
    // with the Annotate-screen hotkey. To pick aggressive strip, use S.
  }
  document.addEventListener('keydown', keyHandler, true);

  ov.querySelectorAll('button[data-mode]').forEach(b => {
    b.addEventListener('click', () => close(b.dataset.mode));
  });

  // Click outside box to cancel
  ov.addEventListener('click', e => { if (e.target === ov) close('esc'); });
}

function _doPasteArticle(rawText, mode, detectedUrl) {
  let url = detectedUrl;
  if (!url) {
    url = (prompt('Enter the article URL (or leave blank):') || '').trim();
  }

  // (zip0171) Picker now offers W (strip + keep photos) or S (strip
  // without photos). Both apply the same aggressive newspaper-tuned
  // cleanup; W additionally preserves standalone image-URL lines and
  // renders them as inline centered <img> tags.
  let cleaned;
  if (mode === 'w')      cleaned = _articleAggressiveStrip(rawText, { keepImages: true });
  else if (mode === 's') cleaned = _articleAggressiveStrip(rawText, { keepImages: false });
  else if (mode === 'a') cleaned = _articleAggressiveStrip(rawText, { keepImages: false }); // legacy
  else                   cleaned = _articleAggressiveStrip(rawText, { keepImages: true });

  // (zip0168) Prepend the article URL as a clickable link at top of ftext.
  // The URL is stored in row.link too; having it visible as a link in the
  // slide gives the reader a way to click through to the original article.
  if (url) {
    const linkAttrs = ' target="_blank" rel="noopener" style="color:#5bf;word-break:break-all;"';
    cleaned = '<p><a href="' + url + '"' + linkAttrs + '>' + url + '</a></p>\n' + cleaned;
  }

  const now = isoNow();
  const row = {
    UID: nextUID(),
    link: url || '',
    show: '1',
    DateAdded: now,
    DateModified: now,
    ltype: 'w',
    ftext: cleaned,
    tags: []
  };
  data.push(row);
  save();
  if (typeof buildSort === 'function') { sortCol = 'DateAdded'; sortDir = 'desc'; buildSort(); }
  if (typeof render === 'function') render();
  const modeName = mode === 'w' ? 'with photos' : 'no photos';
  toast('✓ Added pasted article (' + modeName + ') · ' + cleaned.length.toLocaleString() + ' chars', 2400);
}

// ── Stripping processors ─────────────────────────────────────────────────────

// (zip0169) Pre-processor: fix soft-wrapped URLs in pasted text. Two
// patterns are common from email/text exports:
//   1. Bare URL wraps mid-path at a hyphen:
//        https://example.com/foo-bar-
//        baz.html
//      → https://example.com/foo-bar-baz.html
//   2. Angle-bracketed URL gains an internal space at the wrap point:
//        <https://example.com/foo- bar.html>
//      → <https://example.com/foo-bar.html>
// Both forms break URL detection and linkification. Apply this universally
// before any other processing or detection.
function _unwrapWrappedUrls(text) {
  if (!text) return text;
  // Pattern 2 first: collapse all whitespace inside <URL> annotations
  text = text.replace(/<(https?:\/\/[^>]+)>/g, (m, url) => {
    return '<' + url.replace(/\s+/g, '') + '>';
  });
  // Pattern 1: rejoin bare URLs split at a trailing hyphen
  // Allow optional trailing whitespace before the newline
  text = text.replace(/(https?:\/\/[^\s<>"]+-)\s*\n([^\s<>"]+)/g, '$1$2');
  return text;
}

// (zip0170) Find the article's own URL. Multi-strategy approach:
//
//   Strategy 1 (most reliable): if "Share full article" or "reporter
//   headshot" appears in the text, take the LAST URL before that marker.
//   These chrome lines bracket the article header in NYT-style pastes,
//   and the article URL is reliably the last URL above them.
//
//   Strategy 2 (newspaper-generic): prefer URLs with a date path like
//   /YYYY/MM/DD/ or /YYYY-MM-DD/. Article URLs at almost every newspaper
//   include a publication date in the path (NYT, WaPo, Guardian, BBC
//   feature, Bloomberg, Atlantic, etc.). Take the longest such URL.
//
//   Strategy 3 (fallback): skip obvious nav URLs (/section/, /by/,
//   homepage, /subscription/, etc.), take the longest remaining URL.
//
//   Strategy 4 (last resort): first URL anywhere.
//
// Each strategy is per-newspaper-pattern conservative — works for sites
// where the chrome marker is absent (BBC News, evergreen articles, etc.)
// without false-positive on nav URLs.
function _detectArticleUrl(text) {
  // Collect all URLs with positions, in document order
  const allUrls = [];
  const urlRe = /https?:\/\/[^\s<>"]+/g;
  let mm;
  while ((mm = urlRe.exec(text)) !== null) {
    // Trim trailing punctuation that's likely sentence/paragraph end
    let url = mm[0].replace(/[.,;:!?)]+$/, '');
    allUrls.push({ url: url, pos: mm.index });
  }
  if (!allUrls.length) return '';

  // Strategy 1: chrome-marker bracketing. "Share full article" is a NYT
  // share-button label, "reporter headshot" is the alt-text of the
  // author photo block. Either appears RIGHT AFTER the article URL line
  // in NYT-style pastes.
  const markers = [
    /Share full article/i,
    /reporter headshot/i
  ];
  let cutAt = Infinity;
  for (const re of markers) {
    const m = text.match(re);
    if (m && m.index !== undefined && m.index < cutAt) cutAt = m.index;
  }
  if (cutAt !== Infinity) {
    const before = allUrls.filter(u => u.pos < cutAt);
    if (before.length) return before[before.length - 1].url;
  }

  // Strategy 2: URLs with date in path. /2025/10/29/ (NYT/WaPo/etc) or
  // /2025-10-29/ (Bloomberg) or /2025/oct/29/ (Guardian — text month).
  const dateRe = /\/(19|20)\d{2}[\/\-]/;
  const dated = allUrls.filter(u => dateRe.test(u.url));
  if (dated.length) {
    return dated.sort((a, b) => b.url.length - a.url.length)[0].url;
  }

  // Strategy 3: skip obvious nav URLs, take longest non-nav URL with
  // meaningful path content.
  const navRe = /\/(section|topic|spotlight|category|categories|by|author|authors|people|profile|contributors?|subscription|subscribe|account|gift|todayspaper|todays?-paper|search|login|signin|signup|register|home|tag|tags|tagged|crosswords|games|jobs|wirecutter|store|help|sitemap|trending|video|audio|podcasts|newsletters|cooking|athletic|wirecutter)\b/i;
  const nonNav = allUrls.filter(u => !navRe.test(u.url));
  const longNonNav = nonNav.filter(u =>
    u.url.replace(/^https?:\/\/[^\/]+/, '').length > 5
  );
  if (longNonNav.length) {
    return longNonNav.sort((a, b) => b.url.length - a.url.length)[0].url;
  }
  if (nonNav.length) {
    return nonNav.sort((a, b) => b.url.length - a.url.length)[0].url;
  }

  // Strategy 4: anything
  return allUrls[0].url;
}

// (zip0168) Render-time linkifier. Converts plain-text URL patterns inside
// ftext to clickable <a> tags. Used in both:
//   • Storage time — _textToParagraphs runs this on freshly-pasted articles
//     so the saved ftext has anchors baked in.
//   • Render time — Xs slide views (grid.js, vp.js, xe.js) call renderFtext()
//     before injecting ftext into the DOM, so existing ftext content also
//     gets URLs linkified at display.
//
// Patterns handled:
//   • <https://...>  (markdown angle-bracket form, common from email/text exports)
//   • &lt;https://...&gt;  (the same after HTML escaping)
//   • Bare URLs in text (with whitespace/punctuation boundaries)
//
// Skips:
//   • URLs already inside <a>...</a>
//   • URLs inside other tags' attributes (e.g. <img src="...">)
//
// Implementation: tokenize the HTML into anchors / tags / text, only
// touch text segments. This avoids the classic "linkifier ate my image
// src" bug.
// (dev0712) ⊘ Hide has TWO shapes, and only one of them was honoured at render
// time:
//   • a te-cut div WITH content  → hide just that block (dev0594). Unchanged:
//     the global .te-cut{display:none} rule already does it, and everything
//     after it keeps rendering.
//   • an EMPTY te-cut div        → a CUT LINE. It hides nothing by itself (it
//     has no content), so it only ever meant "stop here": nothing from this
//     line down renders. boot.js has treated the greeting that way since
//     dev0700, but the slide views did not — hence "Hide line doesn't hide
//     what's below when looked at in slide".
// v2 now tags the marker `te-cut-below` on save; an untagged empty block is
// still read as one, so rows written before this keep working.
//
// Everything after the marker goes: its following siblings, and the following
// siblings of every ancestor up to the root (the ancestors themselves stay —
// they may hold content from BEFORE the marker). That matches the string slice
// boot.js was doing, minus the orphaned tags.
// (dev1075) AN INERT PARSE HOST. A <div> made by `document` and given HTML
// through innerHTML is detached but LIVE: every <img> in it starts downloading
// and every <video> loads its metadata, then the div is thrown away. The menu
// round-trips every tab's prose through such divs (cut, balance, captions), so
// opening slam.com fired ~20 clip downloads plus a 13.8 MB GIF — on a slow line
// all of them competing with the Welcome slideshow's first clip, which is what
// kept Welcome black. A div owned by a document with no window fetches nothing;
// it parses and serializes the same.
let _salInertDoc = null;
function _salInertDiv() {
  if (!_salInertDoc) { try { _salInertDoc = document.implementation.createHTMLDocument(''); } catch (e) {} }
  return (_salInertDoc || document).createElement('div');
}
window._salInertDiv = _salInertDiv;
function _salIsCutLine(el) {
  return !(el.textContent || '').trim()
    && !el.querySelector('img,video,iframe,audio,svg,table,details,hr');
}
function _salApplyCutBelow(html) {
  if (!html || html.indexOf('te-cut') < 0) return html || '';
  const host = _salInertDiv();
  host.innerHTML = html;
  let marker = null;
  for (const el of host.querySelectorAll('div.te-cut')) {
    if (el.classList.contains('te-cut-below') || _salIsCutLine(el)) { marker = el; break; }
  }
  if (!marker) return html;
  let node = marker;
  const parent = node.parentNode;
  while (node.nextSibling) parent.removeChild(node.nextSibling);
  parent.removeChild(node);
  node = parent;
  while (node && node !== host) {
    const up = node.parentNode;
    if (!up) break;
    while (node.nextSibling) up.removeChild(node.nextSibling);
    node = up;
  }
  return host.innerHTML;
}
window._salApplyCutBelow = _salApplyCutBelow;

// ─────────────────────────────────────────────────────────────────────────────
// (dev0810) Image captions BELOW the image, not wrapped around its corner.
//
// Article pastes (euronews, Guardian, …) come over as one paragraph holding the
// picture and its credit line together:
//
//     <p><img src="…" alt="…"> A toad swims across a woodland pond. Paul Hobson</p>
//
// An <img> is inline, so the caption text starts on the image's LAST line and
// runs off its bottom-right corner — the "jammed into the corner" look. This is
// a RENDER-TIME fix, not a data fix: ml.json keeps the paragraph exactly as
// pasted, and every existing row (plus anything pasted tomorrow) displays right
// without being touched.
//
// Only fires on the ambiguous shape — a leading <img> in a <p> that has trailing
// content. An image alone in its own <p>, or an inline icon mid-sentence, is
// left alone. Styles are INLINE because the display path spans several CSS
// contexts (#teSlideContent, #gridFsContent, .grid-html-thumb, the V reader's
// srcdoc iframe, the greeting) that do not share a stylesheet.
// (dev0811) Same white as the surrounding prose, and only a shade smaller --
// the caption should read as part of the text, not as fine print. No opacity
// dimming; color:inherit so a .te-slide colour wrapper still wins.
const _SAL_CAP_STYLE = 'display:block;font-size:0.92em;color:inherit;'
  + 'line-height:1.4;margin-top:0.35em;';
// The picture at the head of the paragraph is usually a bare <img>, but article
// pastes often wrap it in a link to the full-size file. Either counts, as long
// as the wrapper carries no words of its own.
function _salLeadPicture(p) {
  const el = p.firstElementChild;
  if (!el) return null;
  if (el.tagName === 'IMG') return el;
  if ((el.tagName === 'A' || el.tagName === 'FIGURE')
      && el.querySelector('img') && !(el.textContent || '').trim()) return el;
  return null;
}
function _salFigureCaptions(html) {
  if (!html || html.indexOf('<img') < 0) return html || '';
  const host = _salInertDiv();
  host.innerHTML = html;
  let touched = false;
  host.querySelectorAll('p').forEach(p => {
    // The picture must LEAD the paragraph — nothing but whitespace ahead of it.
    const pic = _salLeadPicture(p);
    if (!pic) return;
    for (let n = p.firstChild; n && n !== pic; n = n.nextSibling) {
      if (n.nodeType === 3 && (n.nodeValue || '').trim()) return;
    }
    // …and there must be real caption content after it.
    let hasTail = false;
    for (let n = pic.nextSibling; n; n = n.nextSibling) {
      if (n.nodeType === 1) { hasTail = true; break; }
      if (n.nodeType === 3 && (n.nodeValue || '').trim()) { hasTail = true; break; }
    }
    if (!hasTail) return;
    // Break the line under the picture, then collect the tail into one span so
    // the credit reads as a caption instead of as body prose.
    const st = (pic.getAttribute('style') || '').trim().replace(/;+$/, '');
    pic.setAttribute('style', (st ? st + ';' : '')
      + 'display:block;max-width:100%;height:auto;');
    const cap = host.ownerDocument.createElement('span');
    cap.className = 'te-imgcap';
    cap.setAttribute('style', _SAL_CAP_STYLE);
    while (pic.nextSibling) cap.appendChild(pic.nextSibling);
    p.appendChild(cap);
    touched = true;
  });
  return touched ? host.innerHTML : html;
}
window._salFigureCaptions = _salFigureCaptions;

// ─────────────────────────────────────────────────────────────────────────────
// (dev0989) A blank line in Xe is a blank line in Xs.
//
// Pressing Enter twice in the editor leaves an EMPTY paragraph between the two
// blocks. ProseMirror paints one of those as a real line (it plants a trailing
// <br> in every empty block), so Xe shows the gap the author typed — but the
// render contexts get the serialized `<p></p>`, which has no content, hence no
// line box, hence no height: every deliberate blank line vanished the moment
// the text was looked at as a slide.
//
// The fix is one <br>, added at RENDER time. Doing it here rather than in the
// editor's serializer means the ~80 rows already carrying empty paragraphs (423
// of them) come right without being rewritten, and ml.json keeps the plain
// shape every other tool reads. Regex, not a DOM pass: a <p> cannot nest, the
// match is empty by definition, and this runs on every G cell.
//
// Only <p> is touched. An empty DIV is how a cut line marks itself (.te-cut,
// display:none) and must stay dimensionless.
function _salBlankLines(html) {
  if (!html || html.indexOf('<p') < 0) return html || '';
  return html.replace(/<p\b([^>]*)>\s*<\/p>/gi, '<p$1><br></p>');
}
window._salBlankLines = _salBlankLines;

// ─────────────────────────────────────────────────────────────────────────────
// (dev0763) ▼▼ / ▶▶ — expand-all / collapse-all icons the AUTHOR drops into the
// text with Xe, so a reader can open or shut every collapsible on the slide with
// one tap. Two triangles overlapped (CSS letter-spacing, not a font glyph —
// ⏬/⏩ render as coloured emoji on Android and would not inherit the slide's
// colour). The markup is a single span, which is all the Xe schema has to carry:
//
//     <span class="te-xall" data-xall="open">▼▼</span>   (close = ▶▶)
//
// SCOPE is the nearest slide-ish container, so an icon inside one menu card
// doesn't shut the collapsibles in the card next to it. querySelectorAll only
// sees descendants, so an icon inside a <details> can never close the block it
// is sitting in — one tap, one direction, no surprises.
// (dev1138) #slideshowText — a text page in the slideshow, whose own Show all
// bar sits outside any .te-slide wrapper; without it the scope was <body> and
// the pill opened every collapsible in the grid cells under the show too.
const _XALL_SCOPES = '.te-slide,.grid-html-thumb,#teSlideContent,#gridFsContent,'
  + '#slideshowText,.sm-detcard,.smGreeting,body';
// (dev0888) The reader's auto Show all / Hide all wording, in ONE place. vp.js
// writes it into the injected control and the toggle below rewrites it on every
// press, so two copies of the string would drift on the first edit. The label
// advertises the double-click because a button is discoverable and a gesture is
// not — the gesture is the one people will actually use.
const _SAL_XALL_LABELS = {
  open:  '\u25BC\u25BC Show all  ·  or double click off details line',
  close: '\u25B6\u25B6 Hide all  ·  or double click off details line'
};
window._SAL_XALL_LABELS = _SAL_XALL_LABELS;

function _salXAllToggle(el) {
  if (!el) return;
  const open  = el.getAttribute('data-xall') !== 'close';
  const scope = (el.closest && el.closest(_XALL_SCOPES)) || el.ownerDocument.body;
  if (!scope) return;
  scope.querySelectorAll('details').forEach(d => {
    if (open) d.setAttribute('open', ''); else d.removeAttribute('open');
  });
  // (dev0882) A control the READER injected flips to its opposite, so one
  // button both opens and shuts. Author-placed icons (dev0763) carry no
  // data-xall-toggle and are left alone: they say one thing and keep saying it.
  if (el.hasAttribute('data-xall-toggle')) {
    el.setAttribute('data-xall', open ? 'close' : 'open');
    // (dev0933) Translated at the REWRITE, not at the constant above: that
    // object is built at parse time, before lang.es.json has landed, so a T()
    // up there would bake the English in for the whole session. vp.js
    // translates the label it injects for the same reason.
    const _lab = open ? _SAL_XALL_LABELS.close : _SAL_XALL_LABELS.open;
    el.textContent = (typeof window.T === 'function') ? window.T(_lab) : _lab;
  }
}
window._salXAllToggle = _salXAllToggle;

// Delegated, once per document — the same call wires the main page and the V
// reader's iframe (srcdoc is same-origin, so vp.js hands us its document rather
// than injecting a script into every slide it builds).
// NOT used by grid cells: their content is pointer-events:none under the
// interactor, so grid.js routes its own tap probe to _salXAllToggle instead.
function _salWireXAll(doc) {
  const d = doc || document;
  if (!d || d._salXAllWired) return;
  d._salXAllWired = true;
  d.addEventListener('click', e => {
    const t = (e.target && e.target.closest) ? e.target.closest('.te-xall') : null;
    if (!t) return;
    // Inside an editor the icon is CONTENT being edited, not a control — a
    // click there is the author placing the caret next to it.
    if (t.closest('#xe2Editor,#teEditor')) return;
    e.preventDefault();
    e.stopPropagation();
    _salXAllToggle(t);
  }, true);
}
window._salWireXAll = _salWireXAll;
_salWireXAll(document);

// ═════════════════════════════════════════════════════════════════════════════
// (dev0902) TICK BOXES — .te-cb
//
// Two-colour check boxes an author drops at the START of a line in Xe:
//
//   kind 'q'  BLUE  ☐/☑  — Phil's flag: use this line in a quiz.
//   kind 'r'  RED   ☐/☒  — a reviewer's flag: I question this line.
//
// In ftext each box is one `<span class="te-cb" data-cb="q" data-checked="1">`,
// and in the xe2 schema one inline atom (checkBox) — same shape as the ▼▼
// expand-all icon (te-xall, dev0763), and for the same reason: without a schema
// node the span is dropped on the way IN and on the way OUT, so opening a slide
// and letting autosave fire would DELETE every box on it.
//
// The glyph lives in the span's TEXT, not in CSS content, so a context that
// never received the stylesheet — a grid thumbnail, a copy-paste out of the
// page — still shows a box rather than a blank. Every toggle therefore rewrites
// data-checked AND textContent, the same pairing _salXAllToggle uses.
//
// WHERE A TICK GOES (dev0902 scope, deliberately small):
//   Xe            → the editor document → autosave → ml.json.        persists
//   Xs preview    → pushed back into the live Xe document (XE2).     persists
//   V reader, dev → row.ftext + save().                              persists
//   public site   → the DOM only; gone on reload.
// The public half is a visual affordance, not a data channel. Anything that
// has to reach Phil from a stranger's browser needs a backend, which this is
// explicitly not.
const _SAL_CB_GLYPH = { q: ['☐', '☑'], r: ['☐', '☒'] };

function _salCbKind(k) { return k === 'r' ? 'r' : 'q'; }
function _salCbGlyph(kind, checked) { return _SAL_CB_GLYPH[_salCbKind(kind)][checked ? 1 : 0]; }
window._salCbGlyph = _salCbGlyph;

// The rules, in one place, because FOUR documents need them and the te-xall
// precedent (index.html plus a hand-copied duplicate inside vp.js's srcdoc) has
// already drifted once. core.js injects them here for the main document and
// vp.js pastes this same string into its iframe.
//
// Boxes are HIDDEN by default everywhere. A reader on sealifeandmore.com must
// see clean prose — two glyphs in front of every line is exactly the "wouldn't
// have good appearance" problem — so visibility is opt-in per render:
//   .sal-cb-on    boxes shown
//   .sal-cb-only  boxes shown, and every BOXED line that is not ticked is
//                 hidden. Lines carrying no box at all stay put, so headings
//                 and intro text still frame what is left.
// The editor is the exception: in Xe a box is content being edited, always
// visible. Colours are !important because a coloured .te-slide section forces
// color:inherit onto every span inside it (dev0619) — which for these would
// destroy the one thing that tells the two kinds apart.
const _SAL_CB_CSS = [
  '.te-cb{display:none;font-size:1.15em;line-height:1;vertical-align:-0.08em;',
  'margin-right:0.22em;cursor:pointer;user-select:none;-webkit-user-select:none;}',
  '.sal-cb-on .te-cb,.sal-cb-only .te-cb{display:inline-block;}',
  '.te-cb[data-cb="q"]{color:#2563eb!important;}',
  '.te-cb[data-cb="r"]{color:#d92626!important;}',
  '.sal-cb-only :is(p,li,div,blockquote,h1,h2,h3,h4,h5,h6):has(> .te-cb):not(:has(> .te-cb[data-checked="1"])){display:none;}',
  '#xe2Editor .te-cb,#teEditor .te-cb{display:inline-block;}',
  '#xe2Editor .te-cb[data-cb="q"]{color:#6ab6ff!important;}',
  '#xe2Editor .te-cb[data-cb="r"]{color:#ff7b7b!important;}'
].join('');
window._SAL_CB_CSS = _SAL_CB_CSS;

(function _salInjectCbCss() {
  if (document.getElementById('salCbStyles')) return;
  const s = document.createElement('style');
  s.id = 'salCbStyles';
  s.textContent = _SAL_CB_CSS;
  (document.head || document.documentElement).appendChild(s);
})();

// (dev0907) @@@ citation markers (xe2.js insertCite). Same one-place rule as the
// tick boxes above, for the same reason: the main document and the V reader's
// srcdoc iframe both need them.
//
// The marker has to be readable as a link and ignorable as prose — a fact line
// carrying one should still scan as a sentence. So it is raised, shrunk to about
// half size, tightened (three @ at full tracking is a wide blot), and painted a
// muted slate that only goes link-blue under the cursor.
//
// !important throughout because both render contexts fight it: a coloured
// .te-slide section forces color:inherit onto everything inside it (dev0619),
// and the V iframe opens with a blanket a{color:#5bf!important}.
const _SAL_CITE_CSS = [
  'a.te-cite{font-size:0.58em;line-height:1;vertical-align:0.5em;letter-spacing:-0.12em;',
  'padding-right:0.12em;margin-left:0.32em;white-space:nowrap;cursor:pointer;',
  'text-decoration:none!important;color:#8fa4bf!important;}',
  'a.te-cite:hover{color:#2563eb!important;text-decoration:underline!important;}',
  // In the editor it is content being worked on, so it sits brighter — the same
  // exception the tick boxes make.
  '#xe2Editor a.te-cite,#teEditor a.te-cite{color:#6ab6ff!important;}'
].join('');
window._SAL_CITE_CSS = _SAL_CITE_CSS;

(function _salInjectCiteCss() {
  if (document.getElementById('salCiteStyles')) return;
  const s = document.createElement('style');
  s.id = 'salCiteStyles';
  s.textContent = _SAL_CITE_CSS;
  (document.head || document.documentElement).appendChild(s);
})();

// Number every box in a row's ftext so a tick made in a RENDER can be written
// back to the right box in the SOURCE. Stamped in renderFtext, i.e. before
// _salSplitSections cuts the slide into pages, so the index stays global to the
// row even though the reader only ever holds one section on screen.
//
// The index survives the two transforms renderFtext applies ahead of it:
// _salApplyCutBelow only deletes TRAILING content (everything it removes sorts
// after every box that is still on screen), and _salFigureCaptions re-parents
// nodes without reordering them.
function _salStampCheckboxes(html) {
  if (!html || html.indexOf('te-cb') < 0) return html || '';
  const d = _salInertDiv();
  d.innerHTML = html;
  const list = d.querySelectorAll('.te-cb');
  if (!list.length) return html;
  list.forEach((el, i) => el.setAttribute('data-cbi', String(i)));
  return d.innerHTML;
}
window._salStampCheckboxes = _salStampCheckboxes;

// Set the idx-th box in RAW ftext. Returns the new ftext, or null when the
// index does not resolve — a null must be reported, never saved, because
// writing a row's ftext back on a miss would be a silent data change.
function _salSetCbInFtext(ftext, idx, checked) {
  if (!ftext) return null;
  const d = _salInertDiv();
  d.innerHTML = ftext;
  const el = d.querySelectorAll('.te-cb')[idx];
  if (!el) return null;
  if (checked) el.setAttribute('data-checked', '1'); else el.removeAttribute('data-checked');
  el.textContent = _salCbGlyph(el.getAttribute('data-cb'), checked);
  return d.innerHTML;
}
window._salSetCbInFtext = _salSetCbInFtext;

// Flip one box in whatever document it is living in, then hand the change to
// whoever owns this render. window._salCbApply is set by that owner (xe.js's Xs
// preview, vp.js's reader) and cleared when it closes; unset means the tick is
// visual only, which is what the public site gets.
function _salCbToggle(el) {
  if (!el) return;
  const on = el.getAttribute('data-checked') !== '1';
  if (on) el.setAttribute('data-checked', '1'); else el.removeAttribute('data-checked');
  el.textContent = _salCbGlyph(el.getAttribute('data-cb'), on);
  const i = parseInt(el.getAttribute('data-cbi'), 10);
  if (Number.isFinite(i) && typeof window._salCbApply === 'function') {
    try { window._salCbApply(i, on); } catch (e) { console.warn('[cb] write-back failed', e); }
  }
}
window._salCbToggle = _salCbToggle;

// Delegated, once per document — the same call wires the main page and the V
// reader's iframe, exactly as _salWireXAll does above.
function _salWireCheckboxes(doc) {
  const d = doc || document;
  if (!d || d._salCbWired) return;
  d._salCbWired = true;
  d.addEventListener('click', e => {
    const t = (e.target && e.target.closest) ? e.target.closest('.te-cb') : null;
    if (!t) return;
    // Inside an editor a box is CONTENT, and xe2's own node view owns that
    // click (it ticks the schema node, which is what actually gets saved).
    if (t.closest('#xe2Editor,#teEditor')) return;
    e.preventDefault();
    e.stopPropagation();
    _salCbToggle(t);
  }, true);
}
window._salWireCheckboxes = _salWireCheckboxes;
_salWireCheckboxes(document);

// The three-way view control the Xs preview and the V reader both put in their
// top bar. Cycling, not three buttons: it is a dev/reviewer affordance and the
// bar is already crowded.
const _SAL_CB_MODES = ['off', 'on', 'only'];
const _SAL_CB_LABELS = {
  off:  '☐ Boxes',
  on:   '☑ Boxes shown',
  only: '☑ Ticked only'
};
window._SAL_CB_MODES = _SAL_CB_MODES;
window._SAL_CB_LABELS = _SAL_CB_LABELS;

function _salCbNextMode(mode) {
  const i = _SAL_CB_MODES.indexOf(mode);
  return _SAL_CB_MODES[(i < 0 ? 0 : i + 1) % _SAL_CB_MODES.length];
}
window._salCbNextMode = _salCbNextMode;

function _salCbSetMode(el, mode) {
  if (!el || !el.classList) return;
  _SAL_CB_MODES.forEach(m => el.classList.remove('sal-cb-' + m));
  el.classList.add('sal-cb-' + (_SAL_CB_MODES.indexOf(mode) < 0 ? 'off' : mode));
}
window._salCbSetMode = _salCbSetMode;

// Who gets the control at all: dev always, plus anyone handed a ?boxes=1 link.
// That URL flag is how a reviewer works without a dev build — it reveals the
// boxes, nothing else.
function _salCbAllowed() {
  try { if (/[?&]boxes=1(&|$)/.test(location.search)) return true; } catch (e) {}
  return (typeof _isUserMode === 'function') ? !_isUserMode() : true;
}
window._salCbAllowed = _salCbAllowed;

function _salCbHasBoxes(html) { return !!html && html.indexOf('te-cb') >= 0; }
window._salCbHasBoxes = _salCbHasBoxes;

// (dev0771) IN-COLLECTION LINKS (`v.709` / `c.<gname>` from Xe's link button,
// written as this app's own `?i=` / `?c=` deep-links). Wired PER DOCUMENT, the
// same shape as _salWireXAll above and for the same reason: the V reader builds
// its slide in a srcdoc IFRAME, so a listener on the main document never sees a
// click in there. That is exactly why such a link read as INERT on a full-window
// slide while the identical link worked on the landing page.
//
// Following the href as a plain URL would work, but it costs a reload AND lands
// the reader in locked-mode — that is what a bare ?i= means to a stranger with a
// shared link. In-app we want the item to open in place with the usual controls
// and the back arrow, so intercept and hand it to boot.js's openers.
function _salWireLinks(doc) {
  const d = doc || document;
  if (!d || d._salLinksWired) return;
  d._salLinksWired = true;
  d.addEventListener('click', e => {
    const a = (e.target && e.target.closest) ? e.target.closest('a[href]') : null;
    if (!a) return;
    // Inside an EDITOR a link click means "edit this link" — xe2 owns that and
    // opens its link prompt. Never navigate out from under someone typing.
    //
    // This guard is LOAD-BEARING, not belt-and-braces: this listener is on the
    // document in the CAPTURE phase, so it sees the click before the editor's
    // own listener on its container ever does, and the stopPropagation below
    // would otherwise mean the editor never hears about it. Matched on what an
    // editor IS — a contenteditable / ProseMirror mount — rather than on two
    // hard-coded ids, so a container that gets renamed or a second editor
    // instance can't silently start hijacking its own links.
    if (a.closest('[contenteditable="true"],.ProseMirror,.tiptap,#xe2Editor,#teEditor')) return;
    // getAttribute, not .href: the DOM property resolves "?i=709" against the
    // current page into an absolute URL these patterns would never match.
    const h = a.getAttribute('href') || '';
    const mi = h.match(/^\?i=([^&]+)/);
    const mc = h.match(/^\?c=([^&]+)/);
    if (!mi && !mc) return;
    e.preventDefault();
    e.stopPropagation();
    let v; try { v = decodeURIComponent((mi || mc)[1]); } catch (_) { v = (mi || mc)[1]; }
    // Strip a /unlock suffix if one ever reaches authored HTML: opening in-app is
    // already unlocked, so the suffix would only corrupt the UID / gname.
    v = v.replace(/\/unlock$/i, '').trim();
    if (!v) return;
    const go = () => {
      if (mi) { if (window._salOpenUid) window._salOpenUid(v); }
      else    { if (window._salOpenConfig) window._salOpenConfig(v); }
    };
    // (dev0772) WHAT WE ARE ABOUT TO OPEN GOES UNDERNEATH. V is #gridFullscreen
    // at z-index 28500; the Xs preview is 36000 and the xe2 editor 35000. So a
    // link clicked on an Xs slide DID everything it was asked to — intercepted
    // the click, opened V — and V mounted invisibly below the slide still
    // covering it. Reported, reasonably, as "clicking does nothing".
    //
    // Xs is a preview, so closing it to show the thing you asked for is right.
    // The EDITOR is not: closing it would throw away an editing session to
    // follow a link. Say so instead of opening something no one can see.
    const slideOv = document.getElementById('teSlideOverlay');
    if (slideOv) slideOv.remove();
    // (dev0773) The EDITOR under the preview: dev0772 refused with a toast, and
    // the author's verdict was that the link should simply work — the report
    // "goes back to Xs" was this refusal seen from the outside. xe2 autosaves
    // anyway, so save-and-close (the same call as ✓ Save) costs nothing, and
    // then the item opens where it can be seen. The toast remains only for the
    // dead v1 editor, which has no exported commit.
    if (document.getElementById('xe2Overlay')) {
      if (window.XE2 && typeof window.XE2._commitAndClose === 'function') {
        try { window.XE2._commitAndClose(); } catch (_) {}
        setTimeout(go, 120);
      } else if (typeof window.toast === 'function') {
        window.toast('Close the editor to follow this link — it opens under Xe', 2600);
      }
      return;
    }
    // A slide in the V reader sits ON TOP of whatever we are about to open, so
    // close it first or the new item mounts behind the one being left.
    if (d !== document && typeof window.vpClose === 'function') {
      try { window.vpClose(); } catch (_) {}
      setTimeout(go, 80);
      return;
    }
    go();
  }, true);
}
window._salWireLinks = _salWireLinks;
_salWireLinks(document);

// (dev1283) "UIDnnnn" written in a row's ftext names another row. Rest the mouse on the word wherever the text
// is shown (the Xe editor, Xs, V's text reader, T's row preview, slideshows, T's ftext column) and that row's
// video, picture or text pops up beside it; the mouse off the word and off the box = it goes. Nothing in the
// ftext changes: the word is found under the mouse (caretRangeFromPoint), so xe2's schema never sees a new tag
// and the text reads the same everywhere else. sealifeandmore.exe shows the same word as the row's title (v16).
//
// The box lives in the top document at z-index 40000, over V (28500), Xe (35000) and Xs (36000). A word inside
// V's srcdoc iframe reports in that frame's coordinates, so the frame's own box is added. Each document is wired
// once (d._salUidWired), the way _salWireLinks is; vp.js wires every reader page. Rows come from teMlRows(), not
// `data`, which holds c.json's rows on the C screen. A UID no row has: nothing pops up.
const _salUidPop = { uid: null, el: null, frame: null, showT: 0, hideT: 0, watch: 0 };

function _salUidAt(doc, x, y) {
  let node = null, off = 0;
  if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; off = r.startOffset; } }
  else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; off = p.offset; } }
  if (!node || node.nodeType !== 3 || node.data.indexOf('UID') < 0) return null;
  const re = /\bUID(\d+)\b/g;
  let m;
  while ((m = re.exec(node.data))) {
    if (off < m.index || off > m.index + m[0].length) continue;
    const rg = doc.createRange();
    rg.setStart(node, m.index); rg.setEnd(node, m.index + m[0].length);
    for (const b of rg.getClientRects()) if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1) return { uid: m[1], rect: rg.getBoundingClientRect() };
    return null;                                     // the caret is near the word, the mouse is not on it
  }
  return null;
}

function _salUidRow(uid) {
  const rows = (typeof window.teMlRows === 'function' ? window.teMlRows() : null) || window.data || [];
  return rows.find(r => r && String(r.UID) === String(uid)) || null;
}

function _salUidHide(now) {
  clearTimeout(_salUidPop.showT); _salUidPop.showT = 0;
  clearTimeout(_salUidPop.hideT); _salUidPop.hideT = 0;
  if (!now) { _salUidPop.hideT = setTimeout(() => _salUidHide(true), 350); return; }
  clearInterval(_salUidPop.watch); _salUidPop.watch = 0;
  if (_salUidPop.el) {
    try { if (typeof window.stopCellVideoLoop === 'function') window.stopCellVideoLoop('salUidPopVid'); } catch (_) {}
    _salUidPop.el.remove();
  }
  _salUidPop.el = null; _salUidPop.uid = null; _salUidPop.frame = null;
}

function _salUidShow(uid, rect, frame) {
  const row = _salUidRow(uid);
  _salUidHide(true);
  if (!row) return;
  // (dev1350) a question row holds the right answers: no card of it for a viewer
  if (String(row.ltype || '').trim().toLowerCase() === 'q' && typeof _isUserMode === 'function' && _isUserMode()) return;
  // The word's box in the top document.
  let L = rect.left, T = rect.top, B = rect.bottom;
  if (frame) { const f = frame.getBoundingClientRect(); L += f.left; T += f.top; B += f.top; }
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.max(320, Math.min(640, Math.round(vw * 0.6))), mh = Math.round(w * 9 / 16);
  const el = document.createElement('div');
  el.id = 'salUidPop';
  el.style.cssText = 'position:fixed;z-index:40000;width:' + w + 'px;background:#0b0f14;color:#e8e8e8;border:1px solid #4a6074;'
    + 'border-radius:6px;box-shadow:0 6px 24px rgba(0,0,0,.6);overflow:hidden;font:13px "Segoe UI",Arial,sans-serif;';
  const head = document.createElement('div');
  head.style.cssText = 'padding:5px 9px;background:#14202b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  const words = String(row.ftext || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const title = row.VidTitle || words.slice(0, 90) || String(row.link || '').split('/').pop() || '';
  head.innerHTML = '<b style="color:#8ec8ff">UID ' + uid + '</b>';
  if (title) head.appendChild(document.createTextNode('  ·  ' + title));
  el.appendChild(head);
  const link = String(row.link || '');
  const kind = (typeof isVideoRow === 'function' && link && isVideoRow(row)) ? 'video'
    : (typeof rowMediaKind === 'function' && rowMediaKind(row) === 'image') ? 'image'
    : words ? 'text' : 'other';
  if (kind === 'video') {
    const box = document.createElement('div');
    box.id = 'salUidPopVid';
    box.style.cssText = 'position:relative;width:100%;height:' + mh + 'px;background:#000;overflow:hidden;';
    el.appendChild(box);
    document.body.appendChild(el);
    const segs = (window.parseVideoAsset && window.parseVideoAsset(row.VidRange)) || [{ start: 0, dur: 99999 }];
    try {
      if (window.isYouTubeLink && window.isYouTubeLink(link) && window.mountYouTubeClip) window.mountYouTubeClip(box, link, segs[0].start, segs[0].dur, true, undefined, segs);
      else if (window.isVimeoLink && window.isVimeoLink(link) && window.mountVimeoClip) window.mountVimeoClip(box, link, segs[0].start, segs[0].dur, true, undefined, segs);
      else if (window.isDirectVideoLink && window.isDirectVideoLink(link) && window.mountDirectVideoClip) window.mountDirectVideoClip(box, link, segs[0].start, segs[0].dur, true, undefined, segs);
      else if (typeof _gridMountVideo === 'function') _gridMountVideo(box, row, segs, true);
    } catch (_) {}
  } else if (kind === 'image') {
    const img = document.createElement('img');
    img.src = link;
    img.style.cssText = 'display:block;width:100%;max-height:' + Math.round(vh * 0.6) + 'px;object-fit:contain;background:#000;';
    el.appendChild(img);
    document.body.appendChild(el);
  } else {
    const box = document.createElement('div');
    box.style.cssText = 'padding:8px 12px;max-height:' + mh + 'px;overflow:auto;line-height:1.4;';
    if (kind === 'text') box.innerHTML = typeof renderFtext === 'function' ? renderFtext(row.ftext) : row.ftext;
    else box.textContent = link || '(nothing to show)';
    el.appendChild(box);
    document.body.appendChild(el);
  }
  // Above the word if it fits, else below; never off the window.
  const h = el.offsetHeight, gap = 6;
  const top = T - gap - h >= 4 ? T - gap - h : Math.min(B + gap, vh - h - 4);
  el.style.left = Math.max(4, Math.min(vw - w - 4, L)) + 'px';
  el.style.top = Math.max(4, top) + 'px';
  el.addEventListener('mouseenter', () => { clearTimeout(_salUidPop.hideT); _salUidPop.hideT = 0; });
  el.addEventListener('mouseleave', () => _salUidHide(false));
  _salUidPop.el = el; _salUidPop.uid = uid; _salUidPop.frame = frame || null;
  // The page the word was on went away (V closed, Xe closed): so does the box.
  _salUidPop.watch = setInterval(() => { if (_salUidPop.frame && !_salUidPop.frame.isConnected) _salUidHide(true); }, 500);
}

function _salWireUidHover(doc, frame) {
  const d = doc || document;
  if (!d || d._salUidWired) return;
  d._salUidWired = true;
  let pend = null, raf = 0;
  const look = () => {
    raf = 0;
    const e = pend; pend = null;
    if (!e) return;
    if (_salUidPop.el && d === document && _salUidPop.el.contains(e.target)) return;      // on the box itself
    const hit = _salUidAt(d, e.clientX, e.clientY);
    if (hit) {
      clearTimeout(_salUidPop.hideT); _salUidPop.hideT = 0;
      if (hit.uid === _salUidPop.uid && _salUidPop.el) return;
      clearTimeout(_salUidPop.showT);
      _salUidPop.showT = setTimeout(() => { _salUidPop.showT = 0; _salUidShow(hit.uid, hit.rect, frame); }, 300);
    } else {
      clearTimeout(_salUidPop.showT); _salUidPop.showT = 0;
      if (_salUidPop.el && !_salUidPop.hideT) _salUidHide(false);
    }
  };
  d.addEventListener('mousemove', e => { pend = { clientX: e.clientX, clientY: e.clientY, target: e.target }; if (!raf) raf = requestAnimationFrame(look); }, true);
  d.addEventListener('mouseleave', () => { clearTimeout(_salUidPop.showT); _salUidPop.showT = 0; }, true);
  d.addEventListener('mousedown', e => { if (_salUidPop.el && !(d === document && _salUidPop.el.contains(e.target))) _salUidHide(true); }, true);
  d.addEventListener('keydown', e => { if (e.key === 'Escape' && _salUidPop.el) _salUidHide(true); }, true);
}
window._salWireUidHover = _salWireUidHover;
_salWireUidHover(document);


// NOTE: renderFtext is the DISPLAY path (Xs, G thumbs/cells, V fullscreen).
// Never use it to fill an editor — the cut above would delete the author's
// parked notes on the next save. Editors call _linkifyHtml directly.
function renderFtext(ftext) {
  if (!ftext) return '';
  // (dev1354) the overlay and question commands of a page (f0000 …) are not words of it
  if (typeof ftext === 'string' && ftext.indexOf('f0000') >= 0 && typeof window._salStillStrip === 'function') ftext = window._salStillStrip(ftext);
  // (dev0902) …then number every tick box, so a tick made in ANY render can be
  // written back to the right box in the source. Last, because the two
  // transforms above are the ones that could otherwise shift the count.
  return _salStampCheckboxes(_linkifyHtml(_salFigureCaptions(_salBlankLines(_salApplyCutBelow(ftext)))));
}

// (dev0278) ftext size / junk readout. "Junk" = bytes a cleanup would strip
// (inline style/class, data-*/js*/aria-* attrs, framework custom elements,
// empty div/span wrappers). Image src/href URLs are NOT counted as junk —
// they're real content/data — so galleries and link lists aren't false-flagged.
// Pure regex (no DOM) so it's cheap enough to run over every row on save.
function ftextStats(html) {
  html = html || '';
  const bytes = html.length;
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ').trim().length;
  // Exclude <img …> so image sizing-styles + src URLs don't count as junk.
  // (dev0716) …and <video …>, which carries the same deliberate sizing style.
  const scan = html.replace(/<img\b[^>]*>/gi, '').replace(/<video\b[^>]*>/gi, '');
  let junk = 0;
  // (dev1061) Xe's small text sizes (style="font-size: 0.6em") are formatting,
  // not junk; anything else in the same style still counts in full.
  for (const m of scan.matchAll(/\sstyle="([^"]*)"/gi)) {
    if (!m[1].replace(/font-size:\s*0?\.\d+em;?/gi, '').trim()) continue;
    junk += m[0].length;
  }
  for (const m of scan.matchAll(/\sclass="([^"]*)"/gi)) {
    const c = (m[1] || '').trim();
    if (c !== 'te-cut' && c !== 'te-slide') junk += m[0].length;
  }
  for (const m of scan.matchAll(/\s(?:data-[\w-]+|js[a-z]+|aria-[\w-]+)="[^"]*"/gi)) junk += m[0].length;
  for (const m of scan.matchAll(/<(div|span)>\s*<\/\1>/gi)) junk += m[0].length;
  for (const m of scan.matchAll(/<\/?[a-z][a-z0-9]*-[a-z0-9-]+[^>]*>/gi)) junk += m[0].length;
  if (junk > bytes) junk = bytes;
  return {
    bytes,
    text,
    textPct: bytes ? Math.round(100 * text / bytes) : 0,
    junkBytes: junk,
    junkPct: bytes ? Math.round(100 * junk / bytes) : 0
  };
}
window.ftextStats = ftextStats;

// (dev0341) Clean rich clipboard HTML down to the small semantic subset used by
// ftext slides. Mirrors the junk model in ftextStats(): drops <style>/<script>,
// inline style=/class=/data-*/aria-* attrs, span/div soup, and custom
// (hyphenated framework) tags — keeping only headings, paragraphs, lists, links,
// emphasis, images, and <details>. DOM-based (DOMParser) so nested-quote tricks
// can't fool it the way a regex would. Used by W-paste and the Xe paste handler.
// (dev0755) Unwrap <slot> elements, keeping their children. Chrome's clipboard
// serializer leaks the <details> element's own shadow-DOM plumbing — <slot
// id="details-content" pseudo="details-content"> — into the copied HTML when
// the selection came off a RENDERED slide (Xs, the greeting page), where
// <details> is a real element. Xe v1's paste handler inserts <details> pastes
// VERBATIM (structure preservation), so that alien skeleton reached ftext and
// survived every save; nothing in the editor knows how to select or delete
// media inside it. Kept separate from _sanitizePastedHtml because that path
// drops <video> and every inline style, which a media block cannot survive.
function _teStripSlots(html) {
  if (!html || !/<slot[\s>]/i.test(html)) return html || '';
  let doc;
  try { doc = new DOMParser().parseFromString(html, 'text/html'); }
  catch (e) { return html; }
  const body = doc && doc.body;
  if (!body) return html;
  let slot;
  while ((slot = body.querySelector('slot'))) {
    const parent = slot.parentNode;
    if (!parent) { slot.remove(); continue; }
    while (slot.firstChild) parent.insertBefore(slot.firstChild, slot);
    parent.removeChild(slot);
  }
  return body.innerHTML;
}

const _SAL_PASTE_KEEP = new Set(['H1','H2','H3','H4','H5','H6','P','UL','OL','LI','A',
  'STRONG','B','EM','I','U','BR','IMG','BLOCKQUOTE','DIV','SMALL','SUP','SUB','MARK','S',
  'DETAILS','SUMMARY',
  // (dev1182) Tables stay tables (Perplexity answers); the xe2 schema has them.
  'TABLE','THEAD','TBODY','TFOOT','TR','TH','TD']);

function _sanitizePastedHtml(html, opts) {
  if (!html) return '';
  let doc;
  try { doc = new DOMParser().parseFromString(html, 'text/html'); }
  catch (e) { return ''; }
  const body = doc && doc.body;
  if (!body) return '';

  // Remove whole-subtree noise and comment nodes.
  body.querySelectorAll('style,script,meta,link,title,noscript').forEach(n => n.remove());
  const tw = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT, null);
  const comments = [];
  while (tw.nextNode()) comments.push(tw.currentNode);
  comments.forEach(c => c.remove());

  const isGoogle = _salGoogleAiTidy(body, !!(opts && opts.google));   // (dev1390)
  if (isGoogle) _salSplitGluedBoxes(doc, body);                       // (dev1501)

  const KEEP = _SAL_PASTE_KEEP;

  // Depth-first: unwrap disallowed tags (keep their children); strip attrs on
  // kept tags. Static list because we mutate the tree as we go.
  const all = Array.from(body.querySelectorAll('*'));
  for (const el of all) {
    const tag = el.tagName;
    if (!KEEP.has(tag)) {
      const parent = el.parentNode;
      if (!parent) continue;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const keep = (tag === 'A' && name === 'href') ||
                   (tag === 'IMG' && (name === 'src' || name === 'alt')) ||
                   ((tag === 'TD' || tag === 'TH') && (name === 'colspan' || name === 'rowspan'));
      if (!keep) el.removeAttribute(attr.name);
    }
    if (tag === 'A' && el.getAttribute('href')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener');
    }
  }

  if (isGoogle) _salGoogleHints(doc, body, (opts && opts.title) || '');   // (dev1501)
  _salNumberBracketCites(doc, body);

  // Drop now-empty wrappers (no text, no media). Repeat until stable so
  // <div><div></div></div> fully collapses.
  let changed = true;
  while (changed) {
    changed = false;
    body.querySelectorAll('div,span,p').forEach(el => {
      if (el.querySelector('img,br,details,a,ul,ol')) return;
      if (el.textContent.trim()) return;
      el.remove(); changed = true;
    });
  }

  const out = _literalTagsToReal(body.innerHTML.trim());
  return typeof _linkifyHtml === 'function' ? _linkifyHtml(out) : out;
}

// (dev1390) ---- W paste: a Google AI answer, and where a paste came from ----
// A Google AI answer links its topic words to more Google searches (search?kgmid=)
// and carries its source thumbnails as inline data (four of them made UID 3390
// 225 KB). The search links become plain words and the inline pictures go. Runs
// inside _sanitizePastedHtml, so a paste in Xe is tidied the same way.
function _salGoogleAiTidy(body, force) {
  const G = /^https?:\/\/(?:www\.)?google\.[a-z.]{2,8}\//i;
  const as = Array.from(body.querySelectorAll('a[href]'));
  const kg = as.filter(a => { const h = a.getAttribute('href') || ''; return G.test(h) && /\/search\?[^#]*kgmid=/i.test(h); });
  const go = as.some(a => { const h = a.getAttribute('href') || ''; return G.test(h) && /\/goto\?/i.test(h); });
  if (!force && !kg.length && !go) return false;
  // (dev1455) Google marks one phrase of its answer in yellow. Phil: take it out.
  // Only here, where the paste is known to be Google's own answer: a piece of one
  // of Phil's own pages never gets this far and keeps the highlights he made.
  body.querySelectorAll('mark').forEach(m => {
    const p = m.parentNode;
    if (!p) return;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    p.removeChild(m);
  });
  kg.forEach(a => {
    a.querySelectorAll('u').forEach(u => { while (u.firstChild) u.parentNode.insertBefore(u.firstChild, u); u.remove(); });
    const p = a.parentNode;
    if (!p) return;
    while (a.firstChild) p.insertBefore(a.firstChild, a);
    p.removeChild(a);
  });
  // (dev1391) Inline pictures go only on W's own paste (force): there the whole
  // clipboard is Google's answer. Any other caller may hand over a piece of one of
  // Phil's own pages (Xe's Undetail), and UID 3266 holds his own inline pictures
  // beside Google snippets.
  if (force) body.querySelectorAll('img').forEach(img => { if (/^data:/i.test(img.getAttribute('src') || '')) img.remove(); });
  return true;
}

// (dev1501) A Google AI answer closes with two or three suggestions. On the page they
// are buttons side by side with nothing between them, so once the cleaner has unwrapped
// the buttons their words ran together: "... Pacific vs. AtlanticHow phyllosoma larvae"
// (UID 3390, 3709, 3710). This runs BEFORE the unwrapping, while the buttons are still
// there: a run of such boxes whose words would touch gets a line break between them.
function _salSplitGluedBoxes(doc, body) {
  const BLOCKS = 'p,div,ul,ol,li,table,h1,h2,h3,h4,h5,h6,blockquote,details';
  for (const par of [body].concat(Array.from(body.querySelectorAll('*')))) {
    const kids = Array.from(par.childNodes).filter(n => (n.textContent || '').trim());
    if (kids.length < 2 || kids.length > 8) continue;
    if (!kids.every(n => n.nodeType === 1 && !_SAL_PASTE_KEEP.has(n.tagName)
      && n.textContent.trim().length >= 10 && !n.querySelector(BLOCKS))) continue;
    for (let i = 1; i < kids.length; i++) {
      if (/\s$/.test(kids[i - 1].textContent) || /^\s/.test(kids[i].textContent)) continue;
      if (!/^["'\u201c\u2018(]?[\p{L}\p{N}]/u.test(kids[i].textContent)) continue;
      par.insertBefore(doc.createElement('br'), kids[i]);
    }
  }
}

// (dev1501) The same suggestions once the answer is clean: each on its own line, and
// each a link that asks Google's AI Mode that question. On Google's page a suggestion
// has no address (nothing to right-click) and picking one takes the others away; from
// the row all of them can be opened. Only the closing lines count: a last sentence such
// as "Would you like to explore:" and the few short lines after it.
function _salGoogleHints(doc, body, title) {
  const BLOCKS = 'p,div,ul,ol,li,table,h1,h2,h3,h4,h5,h6,blockquote,details,tr,td,th';
  const txt = n => (n.textContent || '').replace(/\s+/g, ' ').trim();
  const leaves = Array.from(body.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,td,th'))
    .filter(el => txt(el) && !Array.from(el.querySelectorAll(BLOCKS)).some(txt));
  let at = -1;
  for (let i = leaves.length - 1; i >= 0 && i >= leaves.length - 7; i--) {
    const t = txt(leaves[i]);
    if (/[:?]$/.test(t) && /\b(?:would you like|let me know|tell me|if you|i can|do you want|interested|should i|shall i)\b/i.test(t)) { at = i; break; }
  }
  if (at < 0 || at === leaves.length - 1) return 0;
  const tail = leaves.slice(at + 1);
  if (tail.some(el => /^T[DH]$/.test(el.tagName)) || tail.reduce((n, el) => n + txt(el).length, 0) > 1500) return 0;
  let made = 0;
  for (const el of tail) {
    // Cut the line at each break, and where a bold word starts right against the
    // word before it.
    const parts = [[]];
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 1 && n.tagName === 'BR') { parts.push([]); continue; }
      const before = parts[parts.length - 1].map(x => x.textContent).join('');
      if (n.nodeType === 1 && /^(?:STRONG|B)$/.test(n.tagName) && /[\p{L}\p{N})\]."'?!\u201d\u2019]$/u.test(before)
          && /^["'\u201c\u2018]?[\p{Lu}\p{N}]/u.test(n.textContent)) parts.push([]);
      parts[parts.length - 1].push(n);
    }
    const lines = parts.filter(p => p.some(txt));
    for (const p of lines) {
      const line = doc.createElement(el.tagName);
      const words = p.map(x => x.textContent).join('').replace(/\s+/g, ' ').trim();
      let into = line;
      if (words.length >= 10 && !/^AI (?:responses|can|may)\b/i.test(words)
          && !p.some(n => n.nodeType === 1 && (n.tagName === 'A' || n.querySelector('a')))) {
        into = doc.createElement('a');
        const q = (words + (title ? ' (about: ' + title + ')' : '')).slice(0, 400);
        into.setAttribute('href', 'https://www.google.com/search?udm=50&q=' + encodeURIComponent(q));
        into.setAttribute('target', '_blank');
        into.setAttribute('rel', 'noopener');
        line.appendChild(into);
        made++;
      }
      p.forEach(n => into.appendChild(n));
      el.parentNode.insertBefore(line, el);
    }
    el.remove();
  }
  return made;
}

// Is this link one end of a bracketed run of cites? dir -1 looks left for "[", +1
// looks right for "]". Across a comma it steps on only from one bare number to the next.
function _salCiteEdge(a, dir) {
  const isNum = n => !!n && n.nodeType === 1 && n.tagName === 'A' && /^\s*\d{1,3}\s*$/.test(n.textContent || '');
  let node = a;
  for (let i = 0; i < 40; i++) {
    const t = dir < 0 ? node.previousSibling : node.nextSibling;
    if (!t || t.nodeType !== 3) return false;
    const v = t.nodeValue;
    if (dir < 0 ? /\[\s*$/.test(v) : /^\s*\]/.test(v)) return true;
    if (!/^\s*,\s*$/.test(v) || !isNum(node)) return false;
    const nx = dir < 0 ? t.previousSibling : t.nextSibling;
    if (!isNum(nx)) return false;
    node = nx;
  }
  return false;
}

// Before the cleaner: find a Google AI answer, read the question out of its topic
// links (each searches for "<question> <the linked words>"), and ask the local proxy
// where every numbered source link leads (GET /resolve). Returns the html with the
// real addresses in place. No proxy, or an older one: the links stay as Google's.
async function _salGooglePrep(html) {
  const out = { html: html || '', google: false, title: '', links: 0, found: 0 };
  if (!html || !/google\.[a-z.]{2,8}\/(?:goto\?|search\?)/i.test(html)) return out;
  let doc;
  try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { return out; }
  if (!doc || !doc.body) return out;
  const G = /^https?:\/\/(?:www\.)?google\.[a-z.]{2,8}\//i;
  const as = Array.from(doc.body.querySelectorAll('a[href]'));
  const kg = as.filter(a => { const h = a.getAttribute('href') || ''; return G.test(h) && /\/search\?[^#]*kgmid=/i.test(h); });
  const go = as.filter(a => { const h = a.getAttribute('href') || ''; return G.test(h) && /\/goto\?/i.test(h); });
  if (!kg.length && !go.length) return out;
  out.google = true;
  for (const a of kg) {
    let q = '';
    try { q = new URL(a.getAttribute('href')).searchParams.get('q') || ''; } catch (e) {}
    const w = (a.textContent || '').replace(/\s+/g, ' ').trim();
    if (q && w && q.length > w.length + 3 && q.toLowerCase().endsWith(w.toLowerCase())) {
      out.title = q.slice(0, q.length - w.length).trim();
      break;
    }
  }
  const tokens = Array.from(new Set(go.map(a => a.getAttribute('href'))));
  out.links = tokens.length;
  if (!tokens.length || typeof _salIsLocalHost !== 'function' || !_salIsLocalHost()) return out;
  const map = await _salLookUpGoto(tokens);   // (dev1502)
  out.found = map.size;
  if (map.size) {
    go.forEach(a => { const u = map.get(a.getAttribute('href')); if (u) a.setAttribute('href', u); });
    out.html = doc.body.innerHTML;
  }
  return out;
}

// Where a W paste was copied from. Every browser stores the page address with a
// copy; the local proxy reads it (GET /clip/source, that one address only). Without
// the proxy, Google's own marks in the paste still say "Google AI".
// name -> VidAuthor, title -> VidTitle (the question asked, when it is known).
async function _salPasteSource(prep, given) {
  const out = { name: '', url: '', title: '' };
  if (!prep) return out;   // plain text: nothing came with it
  let url = String((given && given.url) || '');
  if (!url && typeof _salIsLocalHost === 'function' && _salIsLocalHost()) {
    try {
      const ac = new AbortController();
      const tm = setTimeout(() => ac.abort(), 7000);
      const r = await fetch('http://127.0.0.1:8081/clip/source', { credentials: 'omit', signal: ac.signal });
      clearTimeout(tm);
      if (r.ok) {
        const j = await r.json();
        if (j && j.ok && /^https?:\/\/\S+$/i.test(j.url || '')) url = String(j.url);
      }
    } catch (e) {}
  }
  let u = null, host = '';
  // (dev1501) The Perplexity desktop app calls its own pages http://perplexity.localhost/...,
  // an address that opens nowhere else (UID 3711): the same thread on the web.
  url = url.replace(/^https?:\/\/perplexity\.localhost(?::\d+)?(?=\/|$)/i, 'https://www.perplexity.ai');
  if (url) { try { u = new URL(url); host = u.hostname.replace(/^www\./i, '').toLowerCase(); } catch (e) { u = null; } }
  // A copy made on this site itself is not a source.
  if (u && (u.hostname === window.location.hostname || /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) { u = null; host = ''; }
  if (u && /^google\.[a-z.]{2,8}$/.test(host)) {
    const q = u.searchParams.get('q') || '';
    const udm = u.searchParams.get('udm') || '';
    out.name = (prep.google || udm === '50') ? 'Google AI' : 'Google';
    out.title = q || prep.title || '';
    // Only the question is kept of Google's long address.
    out.url = u.origin + u.pathname + (q ? '?q=' + encodeURIComponent(q) + (udm ? '&udm=' + encodeURIComponent(udm) : '') : '');
  } else if (u) {
    const ai = /(^|\.)perplexity\.ai$/.test(host) ? 'Perplexity'
             : host === 'gemini.google.com' ? 'Gemini'
             : (host === 'chatgpt.com' || host === 'chat.openai.com') ? 'ChatGPT'
             : host === 'claude.ai' ? 'Claude'
             : host === 'copilot.microsoft.com' ? 'Copilot'
             : '';
    out.name = ai || host;
    // An AI thread keeps its whole address; any other page loses what follows ? or #.
    out.url = ai ? url : (u.origin + u.pathname);
  } else if (prep.google) {
    out.name = 'Google AI';
    out.title = prep.title || '';
  }
  if (!out.title && given && given.title) out.title = String(given.title);   // (dev1501)
  return out;
}

// The small last line of a pasted row: "Pasted from <name>, <date>".
function _salPasteSourceLine(src, now) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const day = String(now || '').slice(0, 10);
  const who = src.url
    ? '<a href="' + esc(src.url) + '" target="_blank" rel="noopener">' + esc(src.name) + '</a>'
    : esc(src.name);
  return '<p><small>Pasted from ' + who + (day ? ', ' + day : '') + '</small></p>';
}

// The tail of W's toast.
function _salPasteNote(src, prep) {
  let s = '';
  if (src && src.name) s += ' \u00b7 from ' + src.name;
  if (prep && prep.links) s += ' \u00b7 ' + prep.found + ' of ' + prep.links + ' source links looked up';
  return s;
}

// (dev1390) W, link paste: a picture link with no .jpg / .png ending (an image CDN
// address) used to import as a web page: ltype 'w', and the text fetch then wrote
// junk into ftext (UID 3392). The local proxy is asked what each such link serves
// (headers only); a picture gets "#.jpg" added, see _SAL_IMG_MARK_RE. No proxy (the
// live site), no answer, or more than 10 such links in one paste: nothing changes.
async function _salMarkBareImageLinks(links) {
  if (typeof _salIsLocalHost !== 'function' || !_salIsLocalHost()) return;
  const todo = [];
  for (let i = 0; i < links.length; i++) {
    const l = links[i];
    if (_classifyUrl(l) !== 'web') continue;
    if (_flickrPhotoId(l) || _inatPhotoId(l)) continue;
    if ((window.isInstagramLink && window.isInstagramLink(l)) || (window.isTikTokLink && window.isTikTokLink(l))) continue;
    todo.push(i);
  }
  if (!todo.length || todo.length > 10) return;
  await Promise.all(todo.map(async (i) => {
    try {
      const ac = new AbortController();
      const tm = setTimeout(() => ac.abort(), 6000);
      const r = await fetch('http://127.0.0.1:8081/' + links[i], { method: 'HEAD', credentials: 'omit', signal: ac.signal });
      clearTimeout(tm);
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      if (r.ok && /^image\//.test(ct)) links[i] = links[i].replace(/#.*$/, '') + '#.jpg';
    } catch (e) {}
  }));
}

// (dev1182) Perplexity (and similar AI answers) cite as "text [<a>site</a>][<a>site</a>]."
// Each bracketed web link becomes a small raised NUMBER (the te-cite link style of
// the @@@ marker), one number per distinct URL in first-seen order, and the paste
// ends with a References list: "1. site/path" lines. Clicking either the number or
// the reference line opens the web page. Plain <p> lines, not <ol>: Xs hides list
// numbers. Needs 2+ bracketed links so an ordinary "[link]" paste is left alone.
function _salNumberBracketCites(doc, body) {
  body.normalize();
  const hits = [];
  body.querySelectorAll('a[href]').forEach(a => {
    const href = a.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(href)) return;
    const prev = a.previousSibling, next = a.nextSibling;
    if (!prev || prev.nodeType !== 3 || !next || next.nodeType !== 3) return;
    // (dev1390) Google writes "[1, 2, 3]": between two numbered links a comma stands
    // where a bracket would. _salCiteEdge allows it for bare numbers in a bracketed run.
    if (!_salCiteEdge(a, -1) || !_salCiteEdge(a, 1)) return;
    hits.push({ a, href, prev, next });
  });
  if (hits.length < 2) return;
  const num = new Map();
  for (const h of hits) {
    if (!num.has(h.href)) num.set(h.href, num.size + 1);
    h.prev.nodeValue = h.prev.nodeValue.replace(/^\s*,\s*$/, '').replace(/\s*\[\s*$/, '');
    h.next.nodeValue = h.next.nodeValue.replace(/^\s*,\s*$/, '').replace(/^\s*\]/, '');
    h.a.textContent = String(num.get(h.href));
    h.a.setAttribute('class', 'te-cite');
    h.a.setAttribute('title', h.href);
  }
  const head = doc.createElement('h4');
  head.textContent = 'References';
  body.appendChild(head);
  for (const [href, n] of num) {
    const label = _salRefLabel(href);
    const p = doc.createElement('p');
    const a = doc.createElement('a');
    a.setAttribute('href', href);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
    a.textContent = n + '. ' + label;
    p.appendChild(a);
    body.appendChild(p);
  }
}

// The words of a References line: the address without its https://www.
function _salRefLabel(href) {
  let label = String(href).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  // (dev1390) A Google source link the proxy could not look up keeps its address.
  if (/^google\.[a-z.]{2,8}\/goto\?/i.test(label)) label = 'source link, not looked up';
  try { label = decodeURI(label); } catch (e) {}
  if (label.length > 90) label = label.slice(0, 87) + '...';
  return label;
}

// (dev1168) AI-written text often carries formatting tags AS TEXT — "(<em>Polybius
// henslowii</em>)", even a mangled "<entity>Polybius henslowii</em>". Pasted, they
// land in ftext escaped and show on screen as literal tags (UID 2727). Matched pairs
// become real italic/bold; strays are dropped. Works only on text between real tags,
// so an attribute value (alt="…") is never touched.
function _literalTagsToReal(html) {
  if (!html || !/&lt;\/?(?:em|i|b|strong|entity)&gt;/i.test(html)) return html || '';
  return html.replace(/(<[^>]+>)|([^<]+)/g, (m, tag, text) => {
    if (tag !== undefined) return tag;
    return text
      .replace(/&lt;(?:em|i|entity)&gt;([\s\S]*?)&lt;\/(?:em|i|entity)&gt;/gi, '<em>$1</em>')
      .replace(/&lt;(?:b|strong)&gt;([\s\S]*?)&lt;\/(?:b|strong)&gt;/gi, '<strong>$1</strong>')
      .replace(/&lt;\/?(?:em|i|b|strong|entity)&gt;/gi, '');
  });
}

// (dev0341) Plain-text -> minimal HTML preserving every line break as its own
// line (one <div> per line, <div><br></div> for blanks — the contenteditable
// line model). W-paste fallback when the clipboard carries no text/html.
function _textToLineHtml(txt) {
  if (!txt) return '';
  return txt.split(/\r?\n/).map(line => {
    const t = line.trim();
    return t ? '<div>' + escH(t) + '</div>' : '<div><br></div>';
  }).join('');
}


function _linkifyHtml(html) {
  if (!html) return '';
  return html.replace(/(<a\b[^>]*>[\s\S]*?<\/a>)|(<[^>]+>)|([^<]+)/gi,
    (match, anchor, tag, text) => {
      if (anchor !== undefined) return anchor;
      if (tag !== undefined) return tag;
      if (text !== undefined) return _linkifyTextSegment(text);
      return match;
    });
}

function _linkifyTextSegment(text) {
  if (!text || !/https?:\/\//.test(text)) return text;
  const linkAttrs = ' target="_blank" rel="noopener" style="color:#5bf;word-break:break-all;"';
  // 1. Already-escaped <URL> (from HTML-escaped paste content)
  let s = text.replace(/&lt;(https?:\/\/[^&\s<>]+?)&gt;/g, (m, url) => {
    return '<a href="' + url + '"' + linkAttrs + '>' + url + '</a>';
  });
  // 2. Raw <URL> in text (defensive — shouldn't normally hit a text segment)
  s = s.replace(/<(https?:\/\/[^\s<>]+?)>/g, (m, url) => {
    return '<a href="' + url + '"' + linkAttrs + '>' + url + '</a>';
  });
  // 3. Bare URLs — boundary at start-of-string or after whitespace/punctuation
  s = s.replace(/(^|[\s(\[{])(https?:\/\/[^\s<>"()\[\]{}]+[^\s<>"()\[\]{}.,;!?])/g,
    (m, pre, url) => {
      return pre + '<a href="' + url + '"' + linkAttrs + '>' + url + '</a>';
    });
  return s;
}

// Common: convert paragraph-broken plain text to HTML <p> blocks.
// (zip0168) Also linkifies URL patterns after HTML-escaping so anchors
// are baked into the saved ftext.
// (zip0171) Paragraphs containing only an image URL are rendered as a
// centered medium-size <img> instead of a <p>. The strip pipeline must
// be run with keepImages=true for image URLs to survive to this point.
function _textToParagraphs(text) {
  const paras = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  return paras.map(p => {
    // Collapse single newlines within a paragraph to spaces
    const flat = p.replace(/\s*\n\s*/g, ' ').trim();
    // Image-URL-only paragraph → centered inline img
    if (_isStandaloneImageUrl(flat)) {
      const url = _extractImageUrl(flat);
      return '<p style="text-align:center;margin:14px 0;">'
        + '<img src="' + url + '" alt="" '
        + 'style="max-width:60%;max-height:70vh;height:auto;border-radius:4px;'
        + 'box-shadow:0 2px 8px rgba(0,0,0,0.3);">'
        + '</p>';
    }
    return '<p>' + _linkifyTextSegment(escH(flat)) + '</p>';
  }).join('\n');
}

// (W) No stripping — wrap verbatim in <p> tags. Preserves all junk.
// (zip0169) But still unwraps soft-wrapped URLs so they become clickable.
// "No stripping" means no content removal, not "leave URLs broken."
function _articleNoStrip(text) {
  return _textToParagraphs(_unwrapWrappedUrls(text));
}

// (S) Some stripping — remove obvious chrome that almost nobody wants:
//   • Browser/site nav: "Skip to ...", "Section Navigation", "Search", "Account"
//   • Ad markers: "Advertisement", "SKIP ADVERTISEMENT", "Supported by"
//   • Share UI: "Share full article", "reporter headshot"
//   • Standalone digit lines (comment counts)
//   • Standalone "Image" markers
//   • Inline <https://...> markdown link annotations within paragraphs
//   • Standalone <https://...> URL lines (except the article URL on its own line)
//   • Horizontal-rule lines (----)
//   • "GIVE THE TIMES" lines
//   • Date-only header lines (e.g. "Tuesday, May 5, 2026")
//   • Cut from end markers: "A version of this article appears in print",
//     "Site Index", "Site Information"
function _articleSomeStrip(text, opts) {
  opts = opts || {};
  let s = _unwrapWrappedUrls(text);
  // (zip0168) Don't strip inline <URL> annotations anymore — they're
  // converted to clickable <a> tags during _textToParagraphs / render.

  // Cut at end markers (first match wins)
  s = _cutAtEndMarkers(s, [
    /^A version of this article appears in print/im,
    /^Site Index\s*$/im,
    /^Site Information Navigation\s*$/im,
    /^©\s*\d{4}\s+The New York Times Company/im
  ]);

  // Per-line filtering. Strip leading markdown bullet markers first so
  // chrome lines like "* reporter headshot" can match the junk patterns.
  const lines = s.split(/\r?\n/);
  const out = [];
  for (let raw of lines) {
    let ln = raw.trim();
    if (!ln) { out.push(''); continue; } // preserve paragraph breaks
    // Strip leading "* " / "- " / "• " bullet markers (one or more)
    ln = ln.replace(/^([\*\-\u2022]+\s*)+/, '');
    if (!ln) continue; // line was JUST bullets
    if (_isJunkLineSome(ln, opts)) continue;
    out.push(ln);
  }
  // Collapse 3+ blank lines to 2
  let cleaned = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return _textToParagraphs(cleaned);
}

function _isJunkLineSome(ln, opts) {
  opts = opts || {};
  // (zip0171) When keepImages is set, standalone image-URL lines pass
  // through unfiltered so _textToParagraphs can render them as <img>.
  if (opts.keepImages && _isStandaloneImageUrl(ln)) return false;
  // Markdown bullet residue (lines that are just *, **, * *, etc.)
  if (/^[\*\-\u2022]+\s*$/.test(ln)) return true;
  // After leading-bullet strip below, common chrome lines
  // Site chrome / nav
  if (/^Skip to\b/i.test(ln)) return true;
  if (/^Section Navigation\s*$/i.test(ln)) return true;
  if (/^Search\s*$/i.test(ln)) return true;
  if (/^Search\s*&\s*Section Navigation\s*$/i.test(ln)) return true;
  if (/^Account\s*$/i.test(ln)) return true;
  // (zip0171) Both apostrophe variants: ASCII ' (U+0027) and curly ' (U+2019)
  if (/^Today['\u2019\u2018]s Paper\b/i.test(ln)) return true;
  if (/^GIVE THE TIMES\b/i.test(ln)) return true;
  // Ads — broaden to allow trailing anchor refs like "<#after-top>"
  if (/^Advertisement\b/i.test(ln)) return true;
  if (/^SKIP ADVERTISEMENT\b/i.test(ln)) return true;
  if (/^Supported by\s*$/i.test(ln)) return true;
  // Share UI
  if (/^Share full article\s*$/i.test(ln)) return true;
  if (/^reporter headshot\s*$/i.test(ln)) return true;
  // Image markers
  if (/^Image\s*$/i.test(ln)) return true;
  // Standalone digit lines (comment counts)
  if (/^\d{1,5}\s*$/.test(ln)) return true;
  // Horizontal rules
  if (/^[-*_]{3,}\s*$/.test(ln)) return true;
  // Standalone URL line (residual after annotation strip)
  if (/^<?https?:\/\/\S+>?\s*$/i.test(ln)) return true;
  // Bare day-date headers like "Tuesday, May 5, 2026"
  if (/^(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day,\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\s+\d{1,2},\s*\d{4}\s*$/i.test(ln)) return true;
  return false;
}

// (zip0171) Recognize a line that's nothing but an image URL (with optional
// surrounding angle brackets). Used by W mode to preserve image URLs as
// inline <img> tags rather than filtering them out as junk.
function _isStandaloneImageUrl(ln) {
  if (!ln) return false;
  const t = ln.trim().replace(/^<+|>+$/g, '');
  if (!/^https?:\/\/\S+$/.test(t)) return false;
  return /\.(jpg|jpeg|png|gif|webp|svg|avif|bmp)(\?|#|$)/i.test(t);
}

// (zip0171) Extract the URL from a standalone image-URL line.
function _extractImageUrl(ln) {
  return ln.trim().replace(/^<+|>+$/g, '');
}

// (A) Aggressive — Some + newspaper-tuned removals:
//   • Photo captions (lines/paragraphs containing "Credit..." or "Credit:")
//   • Author byline ("By Name")
//   • Publication date stamps ("Published ...Updated ...")
//   • Bilingual coverage notices
//   • Mid-article "Editors' Picks" promo block (cut from heading to next ad)
//   • Author bio paragraph (typically near end: "Author covers... for The Times")
//   • Read-more / related-content footers: cut from FIRST occurrence of
//     "Discover More in", "Related Content", "More in [Section]",
//     "Trending in", "Read NN comments"
function _articleAggressiveStrip(text, opts) {
  opts = opts || {};
  let s = _unwrapWrappedUrls(text);

  // (zip0168) Don't strip inline <URL> annotations anymore — they're
  // converted to clickable <a> tags during _textToParagraphs / render.

  // Cut at end markers (try each, take earliest hit)
  s = _cutAtEndMarkers(s, [
    /^A version of this article appears in print/im,
    /^Discover More in\b/im,
    /^Related Content\s*$/im,
    /^More in\s+\S/im,
    /^Trending in\b/im,
    /^Editors[''\u2018\u2019]?\s*Picks\s*$/im, // footer one — but mid-article one removed below first
    /^Read\s+\d[\d,]*\s+comments?\s*$/im,
    /^Site Index\s*$/im,
    /^Site Information/im,
    /^©\s*\d{4}\s+The New York Times/im
  ]);

  // Remove mid-article "Editors' Picks" block: from heading to next
  // "Advertisement" or "SKIP ADVERTISEMENT" within ~30 lines.
  s = _cutMidArticleEditorsPicks(s);

  // Per-line and per-paragraph filtering. Strip leading markdown bullet
  // markers first so chrome lines like "* reporter headshot" can match.
  // (zip0171) When keepImages is set, standalone image-URL lines pass
  // through to _textToParagraphs for rendering as inline <img> tags.
  const lines = s.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let ln = lines[i].trim();
    if (!ln) { out.push(''); continue; }
    ln = ln.replace(/^([\*\-\u2022]+\s*)+/, '');
    if (!ln) continue;
    if (_isJunkLineSome(ln, opts)) continue;
    if (_isJunkLineAggressive(ln)) continue;
    out.push(ln);
  }

  // Strip caption paragraphs (any paragraph containing "Credit..."/"Credit:")
  // and author-bio paragraphs (zip0172): the paragraph that says
  // "Author covers X for The Times and writes the Y column." It typically:
  //   • contains "for The (New York) Times"
  //   • contains "covers" or "writes" in a biographical context
  //   • links to a /column/ or /by/ URL
  // We catch either of two conditions independently (OR logic) to be robust
  // even if the paragraph is soft-wrapped and the URL lands on a different line.
  let body = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  body = body.split(/\n{2,}/)
    .filter(p => {
      if (/Credit\s*[.:]{1,3}\s*\S/i.test(p)) return false;
      // Author bio: "covers ... for The Times"
      if (/covers\b[^.]{0,120}for The (New York )?Times\b/i.test(p)) return false;
      // Author bio: paragraph mentioning "for The Times" AND a /column/ or /by/ URL
      if (/for The (New York )?Times\b/i.test(p) && /\/(column|by|author)\//i.test(p)) return false;
      return true;
    })
    .join('\n\n');

  return _textToParagraphs(body);
}

function _isJunkLineAggressive(ln) {
  // Byline "By <Author>" — match even if a trailing URL annotation or
  // date follows on the same line (e.g. "By Carl Zimmer <https://...>")
  if (/^By\s+[A-Z][\w'-]+(\s+[A-Z][\w'-]+){1,3}\b/.test(ln)) return true;
  // Author-headshot pattern: "<Name> <URL containing /by/ or /author/>"
  // The URL path differs per site but these are common conventions.
  if (/^[A-Z][\w'-]+(\s+[A-Z][\w'-]+){1,3}\s+<https?:\/\/[^>]*\/(by|author|authors|people|profile|contributors?)\b/i.test(ln)) return true;
  // Section/topic header: "<Section> <URL containing /section/ or /topic/>"
  if (/^[A-Z][\w'-]+(\s+[A-Z][\w'-]+){0,2}\s+<https?:\/\/[^>]*\/(section|topic|spotlight|category|categories)\b/i.test(ln)) return true;
  // Date stamps: "Published Oct. 29, 2025Updated Nov. 17, 2025"
  if (/^Published\s+\w+\.?\s+\d{1,2},?\s*\d{4}/i.test(ln)) return true;
  if (/^Updated\s+\w+\.?\s+\d{1,2},?\s*\d{4}/i.test(ln)) return true;
  // NYT bilingual coverage notice — match anywhere in line (not anchored).
  // The notice is one long run-on line that soft-wraps at ~80 chars, so
  // we need patterns for EACH fragment that could land on its own line:
  //   Frag 1: "See more of our coverage in your search results.Encuentra..."
  //   Frag 2: "cobertura en los resultados de búsqueda. Add The New York Times on"
  //   Frag 3: "GoogleAgrega The New York Times en Google<URL>"
  if (/See more of our coverage in your search results/i.test(ln)) return true;
  if (/Encuentra m[aá]s de nuestra cobertura/i.test(ln)) return true;   // frag 1 w/ Spanish
  if (/cobertura en los resultados/i.test(ln)) return true;              // frag 2 start
  if (/Add The New York Times on Google/i.test(ln)) return true;         // frag 2 end / frag 3
  if (/GoogleAgrega\b/.test(ln)) return true;                            // frag 3 (smushed)
  if (/Agrega\s+The\s+New\s+York\s+Times/i.test(ln)) return true;       // frag 3 variant
  // Section name pipe-prefix (e.g. "Science|Life Lessons From...")
  if (/^[A-Z][a-z]+\|/.test(ln)) return true;
  return false;
}

function _cutAtEndMarkers(text, regexList) {
  let earliest = -1;
  for (const re of regexList) {
    const m = text.match(re);
    if (m && m.index !== undefined) {
      if (earliest === -1 || m.index < earliest) earliest = m.index;
    }
  }
  if (earliest >= 0) return text.slice(0, earliest).trim();
  return text;
}

function _cutMidArticleEditorsPicks(text) {
  const lines = text.split(/\r?\n/);
  // Find FIRST "Editors' Picks" line. Then look ahead up to 40 lines for
  // "Advertisement" / "SKIP ADVERTISEMENT". If found, splice out.
  const epRe = /^Editors[''’]?\s*Picks\s*$/i;
  const adRe = /^(Advertisement|SKIP ADVERTISEMENT)\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    if (epRe.test(lines[i].trim())) {
      // Look forward
      for (let j = i + 1; j < Math.min(i + 40, lines.length); j++) {
        if (adRe.test(lines[j].trim())) {
          // Splice out [i..j], keep i (before) and j+1+ (after). But also drop
          // the SKIP ADVERTISEMENT/Advertisement run that follows.
          let endCut = j + 1;
          while (endCut < lines.length && /^(Advertisement|SKIP ADVERTISEMENT|Supported by|\s*)$/i.test(lines[endCut].trim())) {
            endCut++;
          }
          lines.splice(i, endCut - i);
          break;
        }
      }
      break;
    }
  }
  return lines.join('\n');
}

// Rule 1 implementation. `lines` is the already-split, trimmed, non-empty
// array — every entry must be a media URL.
// (dev0599) Pull a Flickr photo id out of a photo-page URL or a staticflickr CDN
// URL. Used to (a) route Flickr links to the image-row + resolver path and (b)
// dedup by photo id regardless of URL spelling (page vs CDN vs upgraded best-res).
function _flickrPhotoId(url) {
  if (!url) return null;
  const s = String(url);
  let m = s.match(/flickr\.com\/photos\/[^/]+\/(\d+)/i);  if (m) return m[1];
  m = s.match(/staticflickr\.com\/\d+\/(\d+)_/i);          if (m) return m[1];
  m = s.match(/staticflickr\.com\/video\/(\d+)\//i);      if (m) return m[1];   // (dev1508) a video's file address
  m = s.match(/flickr\.com\/photo\.gne\?id=(\d+)/i);       if (m) return m[1];
  return null;
}

// (dev1181) iNaturalist photo id from a photo page (inaturalist.org/photos/<id>)
// or either image host. The page itself is behind a Cloudflare check, so it can't
// be read (it fell to the article reader: "cannot fetch"). The image is at a
// predictable address instead: inaturalist-open-data (CC-licensed photos, CORS
// open) or static.inaturalist.org (all-rights-reserved ones).
function _inatPhotoId(url) {
  if (!url) return null;
  const m = String(url).match(/(?:inaturalist\.org\/photos|inaturalist-open-data\.s3\.amazonaws\.com\/photos|static\.inaturalist\.org\/photos)\/(\d+)/i);
  return m ? m[1] : null;
}
const _inatIsPage = url => /inaturalist\.org\/photos\/\d+/i.test(String(url || '')) && !/\/photos\/\d+\/[a-z]+\.[a-z]+/i.test(String(url || ''));

// (dev1024) An import leaves exactly the rows it ADDED checked, replacing whatever was
// checked before, so the next step (Brief / Transcribe only / Download ...) can act on
// the batch straight away. Updated duplicates are not checked, since nothing new arrived.
// checkedRows holds data indices; data is only ever appended to here (sorting builds
// sortedIdx and never reorders data), so indexOf is stable.
function _checkImportedRows(rows) {
  if (!rows || !rows.length) return;
  checkedRows.clear();
  for (const r of rows) { const i = data.indexOf(r); if (i >= 0) checkedRows.add(i); }
}

async function _importBareLinks(lines, opts) {
  // (dev1120) opts.quiet = the Firefox hotkey add (d_yt.js _slamInboxAdd): nobody is
  // looking at this tab, so no confirm() and the checked rows are left alone.
  opts = opts || {};
  // Normalize (YouTube → youtu.be/<id>) then de-dup within paste.
  // (dev0506) A line pasted in /shorts/ form identifies a portrait Short — record its
  // normalized link so makeRow can stamp Mode=P (orientation → Mode, not the URL).
  const seen = new Set();
  const links = [];
  const shortLinks = new Set();
  for (const line of lines) {
    const norm = _normalizeLink(line);
    if (/\/shorts\//i.test(line)) shortLinks.add(norm);
    if (!seen.has(norm)) { seen.add(norm); links.push(norm); }
  }

  // (dev1390) A picture link with no .jpg / .png ending gets "#.jpg" added here, so it
  // imports as a picture and not as a web page (UID 3392). See _salMarkBareImageLinks.
  await _salMarkBareImageLinks(links);

  const now = isoNow();
  let added = 0;
  const dupRecords = [];
  const newRows = [];

  // (zip0129) Build O(1) lookup of existing rows by link. With Set this is
  // ~constant per check; the build itself is O(N) where N = data.length.
  // For 100K rows × 100 import lines: build ~5–15ms, total check ~5–15ms.
  // See chat: scaling discussion.
  const linkToDi = new Map();
  // (dev0506) Also index existing YouTube rows by their 11-char video id, so a
  // re-paste in ANY form (watch / shorts / youtu.be — or an old /shorts/ row stored
  // before dev0506) is caught as "Already there" regardless of URL spelling.
  const ytIdToDi = new Map();
  // (dev0599) Same idea for Flickr: index by photo id (from link OR linkpage) so a
  // re-paste as page URL / CDN URL / already-upgraded best-res URL is caught.
  const flickrIdToDi = new Map();
  const inatIdToDi = new Map();   // (dev1181)
  // (dev0693) And for Pinterest — this one MATTERS, because a resolved pin's link is
  // an i./v1.pinimg.com file that looks nothing like the pin URL that was pasted. The
  // id only survives in linkpage, so without indexing it every re-paste of an
  // already-imported pin would sail past the dup check and add a second row.
  const pinIdToDi = new Map();
  const tibIdToDi = new Map();   // (dev1192) TIB AV-Portal id, from link or linkpage
  const m3dIdToDi = new Map();   // (dev1504) 3D model id, from a Sketchfab link or an own copy
  data.forEach((r, di) => {
    if (r && r.link) {
      linkToDi.set(String(r.link).trim(), di);
      const yid = _extractYTVideoId(r.link) || (window.getYouTubeId && window.getYouTubeId(r.link));
      if (yid) ytIdToDi.set(yid, di);
      const fpid = _flickrPhotoId(r.link) || _flickrPhotoId(r.linkpage);
      if (fpid) flickrIdToDi.set(fpid, di);
      const ipid = _inatPhotoId(r.link) || _inatPhotoId(r.linkpage);
      if (ipid) inatIdToDi.set(ipid, di);
      const ppid = window.getPinterestId
        && (window.getPinterestId(r.link) || window.getPinterestId(r.linkpage));
      if (ppid) pinIdToDi.set(ppid, di);
      const tbid = window.getTibId && (window.getTibId(r.link) || window.getTibId(r.linkpage));
      if (tbid) tibIdToDi.set(tbid, di);
      const mdid = window.get3dId && window.get3dId(r.link);
      if (mdid) m3dIdToDi.set(mdid, di);
    }
  });

  // Build a fresh row from a media link. Used for genuinely new links and,
  // when the user opts to "add anyway", for links that duplicate an existing
  // row.
  // (zip0151) Default Mute='0' for video links added via W clipboard import.
  // Rationale: most YouTube/Vimeo videos have useful audio (the user's main
  // reason for collecting them); the user is opt-in to Mute='1' for obnoxious
  // or low-value soundtracks via the E-screen mute-toggle button. Non-video
  // rows leave Mute unset so the field stays empty (Clean Mute Column
  // maintains this).
  const makeRow = (link) => {
    const row = {
      UID: nextUID(),
      link: link,
      show: '1',
      DateAdded: now,
      DateModified: now,
      tags: []
    };
    // (dev0599) Flickr link (photo page or CDN) → always an image row. The async
    // resolver below (keyed off _flickrPhotoId(link), no temp field to leak into
    // ml.json) upgrades link→best-res and fills VidTitle/VidAuthor/VidDate/comment/
    // MPix/Mode. Checked before _classifyUrl so a flickr.com/photos/… page URL
    // isn't mis-classified as a web article (ltype='w').
    if (_flickrPhotoId(link)) {
      if (_FLICKR_VIDEO_RE.test(link)) { row.ltype = 'v'; row.Mute = '0'; }   // (dev1508)
      else row.VidRange = 'i';
      return row;
    }
    // (dev1181) iNaturalist photo (page or image URL) � image row; linkpage is the
    // photo page. A pasted page is turned into the image URL by _fetchInatForNewRows.
    if (_inatPhotoId(link)) {
      row.VidRange = 'i';
      row.linkpage = 'https://www.inaturalist.org/photos/' + _inatPhotoId(link);
      return row;
    }
    // (dev0693) Pinterest pin → hand straight to the resolver below, which decides
    // photo vs video and rewrites link/linkpage/ltype accordingly. Checked before
    // _classifyUrl for the same reason as Flickr: the pin URL carries no extension,
    // so it would otherwise import as an ltype='w' article — the exact bug this
    // build fixes. linkpage is stamped now so the row is reviewable even if the
    // resolver never runs (proxy down / live site) and so the dup index can key on it.
    if (window.isPinterestLink && window.isPinterestLink(link)) {
      row.ltype = 'v';
      row.Mute = '0';
      if (!row.linkpage) row.linkpage = link;
      return row;
    }
    // (dev0911) Reddit post -> the resolver below rewrites link to the direct
    // v.redd.it MP4. Stamped before _classifyUrl for the same extensionless reason
    // as Flickr/Pinterest. linkpage is set NOW and matters more here than anywhere
    // else: once link becomes a v.redd.it URL the post it came from is otherwise
    // unrecoverable, because v.redd.it carries no back-reference to its post. That
    // makes linkpage the only path back for review, `g`, and dedup.
    if (window.isRedditLink && window.isRedditLink(link)) {
      row.ltype = 'v';
      row.Mute = '0';
      if (!row.linkpage) row.linkpage = link;
      return row;
    }
    // (dev1270) NYT video page -> _fetchNytForNewRows rewrites link to NYT's own mp4
    // (vp.nyt.com); the page is kept in linkpage, the only way back to it.
    if (window.isNytVideoLink && window.isNytVideoLink(link)) {
      row.ltype = 'v';
      row.Mute = '0';
      if (!row.linkpage) row.linkpage = link;
      return row;
    }
    // (dev1192) TIB AV-Portal video -> a video row the portal's player renders.
    // _fetchTibForNewRows (below) fills title / author / year / length / licence /
    // description / Mode from TIB's open API. opts.ba = it came from a TIB list.
    if (window.isTibLink && window.isTibLink(link)) {
      row.ltype = 'v';
      row.Mute = '0';
      if (opts.ba) row.BA = '1';
      return row;
    }
    // (dev1504) 3D model -> a row its player frame shows. _fetch3dForNewRows (below)
    // fills title / author / date / licence / description from Sketchfab's open API.
    if ((window.is3dLink && window.is3dLink(link)) || (window.isSketchfabShort && window.isSketchfabShort(link))) {
      row.ltype = 'v';
      row.Mute = '0';
      return row;
    }
    const cls = _classifyUrl(link);
    if (cls === 'video') {
      row.Mute = '0';
      // (dev1406) An unlisted Vimeo link (vimeo.com/<id>/<code>) is private from its
      // first save: the tag keeps it out of the public file (_mlIsPrivate).
      if (/vimeo\.com\/(?:video\/)?\d+(?:\/[0-9a-f]{6,}|[^#]*[?&]h=[0-9a-f]{6,})/i.test(link)) row.tags = ['vimeoprivate'];
      // (dev0600) Macaulay Library / Cornell mp4 asset → carry a reviewable
      // linkpage to the public asset page (macaulaylibrary.org/asset/<id>) so
      // the source — species, recordist, date, location, and the Birds of the
      // World link — can be reviewed (G `g` source-page). Parallels Flickr.
      if (window.macaulayAssetPage) {
        const mp = window.macaulayAssetPage(link);
        if (mp && !row.linkpage) row.linkpage = mp;
      }
      // (dev0506) Pasted as /shorts/ → portrait Short. Capture into Mode (source of
      // truth) since the stored URL is now canonical youtu.be/<id> (no /shorts/).
      if (shortLinks.has(link)) row[(typeof getModeCol === 'function') ? getModeCol() : 'Mode'] = 'P';
    } else if (cls === 'image') {
      row.VidRange = 'i';
    } else if (cls === 'web') {
      // (dev0581) Instagram links classify as 'web' (no media extension) but the
      // user only copies IG image posts — mark them ltype='i' (image), not 'w'.
      // This keeps them out of the NoText grid-skip and correctly labels them.
      // Enrichment is unaffected (the yt-dlp caption/@author path keys off
      // _ytdlpSupports(link), not ltype).
      if (window.isInstagramLink && window.isInstagramLink(link)) {
        row.ltype = 'i';
      } else if (window.isTikTokLink && window.isTikTokLink(link)) {
        // (dev0605) TikTok post URLs carry no media extension either, so they
        // classified as 'web' and imported as ltype='w' — wrong label, and the
        // NoText grid-skip then dropped them from autoassign. Mark ltype='v'
        // (matching the three hand-fixed TikTok rows already in ml.json).
        // ftext/@author are unaffected: they come from the _ytdlpSupports path.
        row.ltype = 'v';
      } else {
        // (zip0166) Web (article) URL — mark with ltype='w' so the row is
        // recognizable as a web-text row. ftext is fetched asynchronously
        // below (after the row is added) so the import doesn't block.
        row.ltype = 'w';
      }
    }
    return row;
  };

  const dupLinks = []; // links already present in data (pending user choice)

  for (const link of links) {
    // (dev0506) Duplicate if the exact link exists OR (for YouTube) the same video id
    // already exists in any URL form → "Already there".
    const yid = _extractYTVideoId(link) || (window.getYouTubeId && window.getYouTubeId(link));
    const fpid = _flickrPhotoId(link);
    const ppid = window.getPinterestId ? window.getPinterestId(link) : null;
    const ipid = _inatPhotoId(link);
    const tbid = window.getTibId ? window.getTibId(link) : null;   // (dev1192)
    const mdid = window.get3dId ? window.get3dId(link) : null;     // (dev1504)
    const dupDi = (mdid && m3dIdToDi.has(mdid)) ? m3dIdToDi.get(mdid)
                : (tbid && tibIdToDi.has(tbid)) ? tibIdToDi.get(tbid)
                : (ipid && inatIdToDi.has(ipid)) ? inatIdToDi.get(ipid)
                : linkToDi.has(link) ? linkToDi.get(link)
                : (yid && ytIdToDi.has(yid) ? ytIdToDi.get(yid)
                : (fpid && flickrIdToDi.has(fpid) ? flickrIdToDi.get(fpid)
                : (ppid && pinIdToDi.has(ppid) ? pinIdToDi.get(ppid) : undefined)));
    if (dupDi !== undefined) {
      const r = data[dupDi];
      dupRecords.push({
        UID: r ? r.UID : '',
        link: link,
        title: r ? (r.VidTitle || '') : ''
      });
      dupLinks.push(link);
      continue;
    }
    const row = makeRow(link);
    data.push(row);
    newRows.push(row);
    linkToDi.set(link, data.length - 1);
    if (yid) ytIdToDi.set(yid, data.length - 1);   // catch later dups within the same paste
    if (fpid) flickrIdToDi.set(fpid, data.length - 1);
    if (ipid) inatIdToDi.set(ipid, data.length - 1);
    if (ppid) pinIdToDi.set(ppid, data.length - 1);
    if (tbid) tibIdToDi.set(tbid, data.length - 1);
    if (mdid) m3dIdToDi.set(mdid, data.length - 1);
    added++;
  }

  // Duplicate handling: rather than silently rejecting links that already
  // exist, warn the user and let them choose. OK = add them as new rows
  // anyway; Cancel = send them to the duplicates pile (duplicateTries.txt)
  // and focus the first existing match — the previous always-reject behavior.
  let dupsAdded = 0;
  if (dupRecords.length) {
    const preview = dupRecords.slice(0, 12).map(dRec =>
      '• ' + dRec.link + (dRec.title ? '  (' + dRec.title + ')' : '')
    ).join('\n');
    const more = dupRecords.length > 12
      ? '\n…and ' + (dupRecords.length - 12) + ' more' : '';
    const addAnyway = !opts.quiet && confirm(
      'Already there — ' + dupRecords.length + ' link(s) already in your data'
      + ' (YouTube matched by video id, any URL form):\n\n'
      + preview + more
      + '\n\nOK = add them as new rows anyway'
      + '\nCancel = send to duplicates pile (duplicateTries.txt)'
    );
    if (addAnyway) {
      for (const link of dupLinks) {
        const row = makeRow(link);
        data.push(row);
        newRows.push(row);
        linkToDi.set(link, data.length - 1);
        added++;
        dupsAdded++;
      }
      dupRecords.length = 0; // resolved — these became real rows
    } else {
      await _writeDuplicateLinksReport(dupRecords, 'bare-links paste');
    }
  }

  if (!added) {
    toast('Already there — all ' + links.length + ' link(s) already in data; sent to duplicates pile (duplicateTries.txt)', 2500);
    return;
  }

  save();
  sortCol = 'DateAdded';
  sortDir = 'desc';
  buildSort();
  if (!opts.quiet) _checkImportedRows(newRows);
  render();

  // Kick off async metadata fetch for new rows (title/author/Mpix/P/S).
  // Also kick off web-text fetch for article rows.
  // (dev0599) Flickr rows are enriched by the dedicated resolver below (best-res +
  // author/date/caption via the API) — keep them out of the generic image probe so
  // it can't overwrite the authoritative values.
  // (dev0693) Pinterest, like Flickr, owns its whole enrichment (one resolver call
  // returns media + metadata + ftext), so keep pins out of BOTH generic passes: the
  // image probe would fight the resolver over link/MPix, and _fetchYtdlpMetaForNewRows
  // would write an IG-shaped ftext over the Pinterest one.
  const _isPin = r => !!(r && r.link && window.isPinterestLink && window.isPinterestLink(r.link));
  // (dev0911) Reddit owns its whole enrichment too, for the same reason: one
  // resolver call returns media + metadata + ftext, and both generic passes would
  // fight it - the image probe over link/MPix, _fetchYtdlpMetaForNewRows by
  // writing an IG-shaped ftext over the Reddit one.
  const _isReddit = r => !!(r && r.link && window.isRedditLink && window.isRedditLink(r.link));
  // (dev1270) NYT video rows own their enrichment the same way (one /nyt/resolve call).
  const _isNyt = r => !!(r && r.link && window.isNytVideoLink && window.isNytVideoLink(r.link));
  _fetchMetaForNewRows(newRows.filter(r => !_flickrPhotoId(r.link) && !_isPin(r) && !_isReddit(r) && !_isNyt(r) && !_inatIsPage(r.link)));
  const inatRows = newRows.filter(r => r && _inatIsPage(r.link));
  if (inatRows.length) _fetchInatForNewRows(inatRows);
  const flickrRows = newRows.filter(r => r && _flickrPhotoId(r.link));
  if (flickrRows.length) _fetchFlickrForNewRows(flickrRows);
  const pinRows = newRows.filter(_isPin);
  if (pinRows.length) _fetchPinterestForNewRows(pinRows);
  const redditRows = newRows.filter(_isReddit);
  if (redditRows.length) _fetchRedditForNewRows(redditRows);
  const nytRows = newRows.filter(_isNyt);
  if (nytRows.length) _fetchNytForNewRows(nytRows);
  // (dev1192) TIB AV-Portal rows: TIB's open API fills the lot (no proxy needed).
  const tibRows = newRows.filter(r => r && r.link && window.isTibLink && window.isTibLink(r.link));
  if (tibRows.length) _fetchTibForNewRows(tibRows);
  // (dev1504) 3D models: Sketchfab's open API, straight from the browser.
  const m3dRows = newRows.filter(r => r && r.link && ((window.is3dLink && window.is3dLink(r.link)) || (window.isSketchfabShort && window.isSketchfabShort(r.link))));
  if (m3dRows.length) _fetch3dForNewRows(m3dRows);
  // (dev0425) Route yt-dlp-supported providers (IG/YouTube/Vimeo/TikTok) through
  // the proxy yt-dlp bridge for caption (ftext) + @author; the rest still use the
  // r.jina.ai reader path. (Instagram now login-walls jina, so yt-dlp owns it.)
  // (dev1020) Both live in d_yt.js, which the public build does not load. Without
  // it nothing is routed to yt-dlp and EVERY 'w' row goes down the reader path —
  // which is what the old code already did for any link yt-dlp did not claim.
  const _ytOk = typeof _ytdlpSupports === 'function';
  const ytRows = _ytOk ? newRows.filter(r => r && r.link && _ytdlpSupports(r.link) && !_isPin(r) && !_isReddit(r)) : [];
  if (ytRows.length && typeof _fetchYtdlpMetaForNewRows === 'function') _fetchYtdlpMetaForNewRows(ytRows);
  const webRows = data.filter(r => r && r.ltype === 'w' && !r.ftext && r.DateAdded === now && !(_ytOk && _ytdlpSupports(r.link)));
  // (dev1188) The fetch's promise is handed back (below), so the Firefox web-page add
  // (d_yt.js _slamInboxAdd, m.xe) can open Xe once the text attempt has finished.
  const webText = webRows.length ? _fetchWebTextForRows(webRows) : null;

  const dupNote    = dupRecords.length ? '\n   ' + dupRecords.length + ' duplicate(s) → duplicateTries.txt' : '';
  const dupAddedNote = dupsAdded ? '\n   ' + dupsAdded + ' duplicate(s) added anyway' : '';
  const dupInPaste = links.length - added - dupRecords.length;
  const pasteDupNote = dupInPaste > 0 ? '\n   ' + dupInPaste + ' duplicates within paste removed' : '';
  const ytNote   = ytRows.length ? '\n   ' + ytRows.length + ' video link(s) — yt-dlp caption/author…' : '';
  const flickrNote = flickrRows.length ? '\n   ' + flickrRows.length + ' Flickr link(s) — resolving best-res + metadata…' : '';
  const pinNote  = pinRows.length ? '\n   ' + pinRows.length + ' Pinterest pin(s) — resolving direct media + metadata…' : '';
  const rdNote   = redditRows.length ? '\n   ' + redditRows.length + ' Reddit post(s): resolving direct MP4 + metadata...' : '';
  const nytNote  = nytRows.length ? '\n   ' + nytRows.length + ' NYT video(s): resolving direct MP4 + title...' : '';
  const tibNote  = tibRows.length ? '\n   ' + tibRows.length + ' TIB AV-Portal video(s): fetching title, author, licence...' : '';
  const m3dNote  = m3dRows.length ? '\n   ' + m3dRows.length + ' 3D model(s): fetching title, author, licence...' : '';
  const webNote  = webRows.length ? '\n   ' + webRows.length + ' web URL(s) — fetching text…' : '';
  const metaNote = newRows.some(r => (!r.ltype || /^(yt|vimeo|i|v|a)$/.test(String(r.ltype))) && !_flickrPhotoId(r.link)) ? '\n   fetching metadata…' : '';
  toast(
    '✓ Added ' + added + ' bare link' + (added === 1 ? '' : 's')
    + dupNote + dupAddedNote + pasteDupNote + ytNote + flickrNote + pinNote + rdNote + nytNote + tibNote + m3dNote + webNote + metaNote,
    3500
  );
  return { added: added, newRows: newRows, webText: webText };
}

// (dev0599) ── Flickr enrichment (best-res link + split metadata) ───────────────
// For each freshly-imported Flickr row, ask the proxy resolver (/flickr/resolve →
// flickr.photos.getSizes + getInfo) for the best-resolution direct URL and the
// author / date-taken / title / caption, then write them into the exact field
// split ml.json uses for image rows — identical to what imagefinder4 produces:
//   link=best-res · linkpage=photo page · VidTitle · VidAuthor · VidDate · comment
// Local-dev only (needs the 127.0.0.1:8081 proxy); on the live site the row simply
// stays as the pasted link. Fresh rows have empty title/comment so the guards just
// fill them; link/MPix/Mode are always taken from the API (authoritative).
// (dev1181) iNaturalist photo page � the largest image. Tries the open-data
// bucket first, then static.inaturalist.org, as .jpeg/.jpg/.png (iNat keeps the
// uploaded extension). An <img> load needs no CORS and no proxy, so this works on
// the live site too. Then the normal image probe fills MPix / orientation.
function _inatTryImg(url, ms) {
  return new Promise(res => {
    const img = new Image();
    const t = setTimeout(() => { img.src = ''; res(null); }, ms || 20000);
    img.onload = () => { clearTimeout(t); res(img.naturalWidth ? url : null); };
    img.onerror = () => { clearTimeout(t); res(null); };
    img.src = url;
  });
}
async function _inatImageUrl(id) {
  for (const host of ['https://inaturalist-open-data.s3.amazonaws.com', 'https://static.inaturalist.org'])
    for (const ext of ['jpeg', 'jpg', 'png']) {
      const u = await _inatTryImg(host + '/photos/' + id + '/original.' + ext);
      if (u) return u;
    }
  return null;
}
async function _fetchInatForNewRows(rows) {
  let done = 0; const failed = [];
  for (const row of rows) {
    const id = _inatPhotoId(row.link);
    const u = id ? await _inatImageUrl(id) : null;
    if (!u) { failed.push(id || row.link); continue; }
    row.link = u;
    row.linkpage = 'https://www.inaturalist.org/photos/' + id;
    row.VidRange = 'i';
    row.DateModified = isoNow();
    done++;
  }
  if (done) { save(); if (typeof render === 'function') render(); }
  toast(' iNaturalist: ' + done + ' photo link(s) found'
    + (failed.length ? ', ' + failed.length + ' not found (' + failed.join(', ') + ')' : ''), 3200);
  if (done) _fetchMetaForNewRows(rows.filter(r => !_inatIsPage(r.link)));
}

// (dev1192) -- TIB AV-Portal (av.tib.eu): list + enrich through TIB's own open API --
// The API answers ANY origin (Access-Control-Allow-Origin: *, checked 2026-11-08), so
// this runs in the browser, needs no proxy, and works on the live site as well.
//   /api/v0/videos/<id>?lang=en   title, abstracts, creators, publishers, licenses,
//                                 identifiers (DOI), productionYear; duration in ms
//   /api/v0/videos/<id>/files     the rendition ladder (width x height -> Mode)
//   /api/v0/series/<id>?max-videos=N             a whole series in one call
//   /api/v0/search?query=&filter=&sort=&order=&viewable=true&max-videos=&offset=
// The site's own search page is av.tib.eu/search?q=&f=&sort=&order= (f = comma list).
const _TIB_API = 'https://av.tib.eu/api/v0';
async function _tibJson(path, ms) {
  const r = await fetchWithTimeout(_TIB_API + path, ms || 20000);
  if (!r) throw new Error('no answer from av.tib.eu (' + path + ')');
  if (!r.ok) throw new Error('av.tib.eu HTTP ' + r.status + ' (' + path + ')');
  return r.json();
}
function _tibVal(x) {            // {value, lang} | [{value, lang}, ...] | string -> text
  const arr = [].concat(x || []);
  const en = arr.find(a => a && a.lang === 'en') || arr[0];
  const v = (en && typeof en === 'object') ? en.value : en;
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
}
function _tibPerson(name) {      // "Larink, Otto" -> "Otto Larink"
  const m = /^([^,]+),\s*(.+)$/.exec(String(name || '').trim());
  return m ? m[2] + ' ' + m[1] : String(name || '').trim();
}
function _tibLen(ms) {           // 23920 -> "0:24", 3723000 -> "1:02:03" (vidLength style)
  let t = Math.round((+ms || 0) / 1000);
  if (!(t > 0)) return '';
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const p2 = n => (n < 10 ? '0' : '') + n;
  return h ? h + ':' + p2(m) + ':' + p2(sec) : m + ':' + p2(sec);
}
// meta = /videos/<id> answer, files = /videos/<id>/files answer (may be null).
// Fills EMPTY fields only (curated values are never overwritten), always makes the
// row a video row on its canonical media-page link. Returns true if anything changed.
function _tibApplyMeta(row, meta, files) {
  const md = (meta && meta.metadata) || {};
  let ch = false;
  const set = (k, v) => { if (v && !String(row[k] == null ? '' : row[k]).trim()) { row[k] = v; ch = true; } };
  const canon = window.tibMediaUrl ? window.tibMediaUrl(row.link) : '';
  if (canon && row.link !== canon) { row.link = canon; ch = true; }
  if (row.ltype !== 'v') { row.ltype = 'v'; ch = true; }
  if (!row.Mute) { row.Mute = '0'; ch = true; }
  const creators = [].concat(md.creators || []).map(c => _tibPerson(c && c.name)).filter(Boolean);
  const author = creators.join(', ');
  const pub = [].concat(md.publishers || []).map(p => p && p.name).filter(Boolean)[0] || '';
  const lic = [].concat(md.licenses || []).map(l => l && l.shortName).filter(Boolean)[0] || '';
  const doi = ([].concat(md.identifiers || []).find(i => i && i.type === 'DOI') || {}).label || '';
  set('VidTitle', _tibVal(md.title));
  set('VidAuthor', author);
  set('VidDate', String(md.productionYear || md.publicationYear || '').trim());
  set('vidLength', _tibLen(meta && meta.duration));
  // (dev1246) The abstract goes into ftext: the comment field is retired.
  const abs = _tibVal(md.abstracts);
  if (abs) set('ftext', '<p>' + abs.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>');
  // A ready-made credit line: CC BY asks for author + licence + source.
  set('attribution', [author + (pub ? ' (' + pub + ')' : ''), lic, 'TIB AV-Portal' + (doi ? ' doi:' + doi : '')]
      .filter(s => s && s.trim()).join(', '));
  let w = 0, h = 0;
  Object.values((files && files.videoFiles) || {}).forEach(f => {
    if (f && +f.height > h) { h = +f.height; w = +f.width || 0; }
  });
  const modeCol = (typeof getModeCol === 'function') ? getModeCol() : 'Mode';
  if (w && h) set(modeCol, w > h ? 'L' : (w < h ? 'P' : 'S'));
  if (ch) row.DateModified = isoNow();
  return ch;
}
function _tibSaveSoon() {        // save() writes ml.json, so never while C has data swapped
  if (typeof inC === 'function' && inC()) { setTimeout(_tibSaveSoon, 2000); return; }
  save(); if (typeof render === 'function') render();
}
async function _fetchTibForNewRows(rows) {
  rows = (rows || []).filter(r => r && window.getTibId && window.getTibId(r.link));
  if (!rows.length) return;
  let i = 0, done = 0, sinceSave = 0;
  const failed = [];
  async function worker() {
    while (i < rows.length) {
      const row = rows[i++];
      const id = window.getTibId(row.link);
      try {
        const meta  = await _tibJson('/videos/' + id + '?lang=en');
        const files = await _tibJson('/videos/' + id + '/files').catch(() => null);
        if (_tibApplyMeta(row, meta, files)) { done++; sinceSave++; }
        if (sinceSave >= 40) { sinceSave = 0; _tibSaveSoon(); }
        if (rows.length > 3) toast('TIB AV-Portal: ' + i + ' / ' + rows.length + ' ...', 1500);
      } catch (e) { failed.push(id + ' (' + e.message + ')'); }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (done) _tibSaveSoon();
  toast('\u2713 TIB AV-Portal: ' + done + ' row' + (done === 1 ? '' : 's') + ' filled'
    + (failed.length ? '\n\u26a0 ' + failed.length + ' failed: ' + failed.slice(0, 3).join('; ') : ''),
    failed.length ? 7000 : 3500);
}
function tibRefreshRows(dis) {
  return _fetchTibForNewRows((dis || []).map(di => data[di]));
}
window.tibRefreshRows = tibRefreshRows;
// `w` with ONE av.tib.eu/series/<id> or av.tib.eu/search?q=... address: list it and
// hand the media pages to _importBareLinks (dedup, BA=1, then _fetchTibForNewRows).
async function _importTibList(url) {
  let u; try { u = new URL(url); } catch (_) { toast('Not a TIB address: ' + url, 3000); return; }
  let entries = [], total = 0, name = '';
  const CAP = 1000, PAGE = 100;
  toast('TIB AV-Portal: listing ' + url + ' ...', 4000);
  try {
    const sm = /\/series\/(\d+)/i.exec(u.pathname);
    if (sm) {
      const j = await _tibJson('/series/' + sm[1] + '?max-videos=' + CAP, 60000);
      entries = j.entries || [];
      total = +j.totalEntries || entries.length;
      name = 'series "' + (j.name || sm[1]) + '"';
    } else {
      const q = u.searchParams, term = q.get('q') || q.get('query') || '*';
      const base = '/search?query=' + encodeURIComponent(term)
        + (q.get('f') ? '&filter=' + encodeURIComponent(q.get('f')) : '')
        + (q.get('sort') ? '&sort=' + encodeURIComponent(q.get('sort')) : '')
        + (q.get('order') ? '&order=' + encodeURIComponent(q.get('order')) : '')
        + '&viewable=true';
      name = 'search "' + term + '"' + (q.get('f') ? ' (filtered)' : '');
      for (let off = 0; off < CAP; off += PAGE) {
        const j = await _tibJson(base + '&max-videos=' + PAGE + '&offset=' + off, 30000);
        const got = j.entries || [];
        total = +j.totalEntries || 0;
        entries = entries.concat(got);
        if (got.length < PAGE || entries.length >= total) break;
      }
    }
  } catch (e) { toast('\u26a0 TIB list failed: ' + e.message, 6000); return; }
  const seen = new Set();
  const ids = entries.filter(e => e && e.id && (!e.type || e.type === 'video' || e.type === 'audio'))
                     .map(e => String(e.id)).filter(id => !seen.has(id) && seen.add(id));
  if (!ids.length) { toast('TIB AV-Portal: no videos in ' + name, 3500); return; }
  const capNote = total > ids.length ? ' (the first ' + ids.length + ' of ' + total + ')' : '';
  if (ids.length > 1 && !confirm('TIB AV-Portal ' + name + ': ' + ids.length + ' video' + (ids.length === 1 ? '' : 's') + capNote
      + '.\n\nAdd them to ml.json (BA=1)? Videos already there are offered to you as duplicates.')) return;
  return _importBareLinks(ids.map(id => 'https://av.tib.eu/media/' + id), { ba: true });
}

// (dev1504) -- 3D models: fill a row from Sketchfab's open API ------------------------
// api.sketchfab.com/v3/models/<id> answers any origin and needs no key. EMPTY fields
// only, except link / ltype. attribution = author, licence, source: V shows it on the
// button under the model, because CC BY asks for the credit wherever the model is.
function _m3dApply(row, j) {
  let ch = false;
  const set = (k, v) => { v = String(v || '').trim(); if (v && !String(row[k] == null ? '' : row[k]).trim()) { row[k] = v; ch = true; } };
  if (window.isSketchfabLink(row.link) && window.isSketchfabLink(j.viewerUrl) && row.link !== j.viewerUrl) { row.link = j.viewerUrl; ch = true; }
  if (row.ltype !== 'v') { row.ltype = 'v'; ch = true; }
  if (!row.Mute) { row.Mute = '0'; ch = true; }
  const author = String((j.user && (j.user.displayName || j.user.username)) || '').trim();
  set('VidTitle', j.name);
  set('VidAuthor', author);
  set('VidDate', String(j.publishedAt || '').slice(0, 10));
  set('attribution', [author, String((j.license && j.license.label) || '').trim(), 'Sketchfab'].filter(Boolean).join(', '));
  // The description is Markdown: keep the words, drop the marks.
  const words = String(j.description || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*)(\S(?:.*?\S)?)\1/g, '$2').trim();
  if (words) set('ftext', words.split(/\n\s*\n/).map(p => '<p>' + p.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>') + '</p>').join(''));
  set((typeof getModeCol === 'function') ? getModeCol() : 'Mode', 'L');
  if (ch) row.DateModified = isoNow();
  return ch;
}
async function _fetch3dForNewRows(rows) {
  let done = 0; const failed = [];
  for (const row of rows || []) {
    try {
      if (window.isSketchfabShort(row.link)) {      // no id in a short link; a local helper follows it
        const full = window._m3dLongLink ? await window._m3dLongLink(row.link) : '';
        if (!window.isSketchfabLink(full)) throw new Error('short link not followed, paste the page address: ' + row.link);
        row.link = window.sketchfabPageUrl(full);
        done++;
      }
      const r = await fetchWithTimeout('https://api.sketchfab.com/v3/models/' + window.get3dId(row.link), 20000);
      if (!r) throw new Error('no answer from Sketchfab');
      if (!r.ok) throw new Error(r.status === 404 ? 'no such model' : 'Sketchfab HTTP ' + r.status);
      if (_m3dApply(row, await r.json())) done++;
    } catch (e) { failed.push(e.message); }
  }
  if (done) _tibSaveSoon();
  if (failed.length) toast('\u26a0 3D model: ' + failed.slice(0, 3).join('; '), 7000);
}
// T's row menu: a row holding a model's still PICTURE becomes the model itself.
function m3dUseModel(di) {
  const row = data[di], id = row && window.get3dThumbId(row.link);
  if (!id) return;
  row.link = 'https://sketchfab.com/models/' + id;
  row.VidRange = ''; row.MPix = '';
  _fetch3dForNewRows([row]);
  row.ltype = 'v'; row.DateModified = isoNow();
  save(); render();
}

// (dev1507) The resolver can refuse a whole run (halt, with the reason in error): stop at the first row and
// show the reason, instead of counting every row as failed.
function _flickrHaltNote(why, done, left) {
  return 'Flickr was not asked: ' + why + '.\n'
    + (done ? done + ' row' + (done === 1 ? '' : 's') + ' filled before that, ' : '')
    + left + ' row' + (left === 1 ? '' : 's') + ' not filled in.\n'
    + 'Afterwards: "Flickr: fill info" in the T row menu.';
}

// (dev1508) The media part of a resolver answer (link, MPix, and what kind of row it is), one rule for the three
// fillers below. A Flickr video's file address stops working within hours, so a video row gets the lasting play
// address. A row that holds a picture file stays a picture, also when it is the still of a video; a video row never
// gets a picture as its link (an older proxy answers with the still: then link and MPix are left alone).
const _FLICKR_VIDEO_RE = /staticflickr\.com\/video\/|flickr\.com\/photos\/[^/]+\/\d+\/play\//i;
function _flickrSetMedia(row, j) {
  const isPic = /\.(jpe?g|png|gif|webp)(\?|#|$)/i.test(String(row.link || ''));
  if (j.media === 'video' && !isPic) {
    if (j.link) row.link = j.link;
    row.MPix = 'V';
    if (row.VidRange === 'i') delete row.VidRange;
    if (!row.ltype || row.ltype === 'i') row.ltype = 'v';
    if (row.Mute === undefined) row.Mute = '0';
    return;
  }
  if (_FLICKR_VIDEO_RE.test(String(row.link || ''))) return;
  const link = j.media === 'video' ? j.stillLink : j.link, mp = j.media === 'video' ? j.stillMPix : j.MPix;
  if (link) row.link = link;      // upgrade to the best size
  if (mp)   row.MPix = mp;
}

async function _fetchFlickrForNewRows(rows) {
  let done = 0, failed = 0, halt = '';
  for (const row of rows) {
    const src = (row.linkpage && _flickrPhotoId(row.linkpage)) ? row.linkpage : row.link;
    try {
      const resp = await fetch(_YTDLP_PROXY + '/flickr/resolve?url=' + encodeURIComponent(src));
      if (!resp.ok) { failed++; continue; }
      const j = await resp.json();
      if (j && j.halt) { halt = j.error || 'refused'; break; }   // (dev1507)
      if (!j || !j.ok) { failed++; continue; }
      _flickrSetMedia(row, j);   // (dev1508) link, MPix, picture or video
      if (j.linkpage)                   row.linkpage = j.linkpage;
      if (j.VidTitle && !row.VidTitle)  row.VidTitle = j.VidTitle;
      if (j.VidAuthor)                  row.VidAuthor = j.VidAuthor;
      if (j.VidDate)                    row.VidDate = j.VidDate;
      _flickrSetFtext(row, j);   // (dev1252) description + the facts under the divider (dev1247: was row.comment)
      if (j.Mode)                       row.Mode = j.Mode;
      if (row.ltype !== 'v') row.VidRange = 'i';
      row.DateModified = isoNow();
      done++;
    } catch (e) { failed++; }
  }
  if (done) { save(); if (typeof render === 'function') render(); }
  if (halt) { toast(_flickrHaltNote(halt, done, rows.length - done - failed), 10000); return; }
  toast('✓ Flickr: ' + done + ' resolved'
    + (failed ? ', ' + failed + ' failed (is the proxy running?)' : ''), 3200);
}

// (dev0599) ── Manual Flickr housekeeping pass ────────────────────────────────
// Dev-triggered (window.flickrHousekeeping() from the console). Re-resolves every
// existing Flickr row: ALWAYS upgrades link → best resolution (Original when the
// owner allows it) and refreshes MPix, but only BACKFILLS empty VidAuthor/VidDate/
// ftext/VidTitle/Mode — your curated values and any custom (non-Flickr) linkpage
// are never overwritten. Periodic saves so a mid-run interruption keeps progress.
async function _flickrHousekeeping() {
  const rows = data.filter(r => r && (_flickrPhotoId(r.link) || _flickrPhotoId(r.linkpage)));
  if (!rows.length) { toast('No Flickr rows found.', 2000); return; }
  if (!confirm('Flickr housekeeping — re-resolve ' + rows.length + ' row(s):\n\n'
    + '• upgrade link → best resolution (Original when allowed) + refresh MPix\n'
    + '• backfill EMPTY VidAuthor / VidDate / VidTitle / Mode\n'
    + '• ftext (empty, or still the plain description): description + tags / album / place / licence under the divider\n\n'
    + 'Your existing non-empty fields and any custom linkpage are preserved.\n\nProceed?')) return;
  let done = 0, failed = 0, i = 0, halt = '';
  for (const row of rows) {
    const src = (row.linkpage && _flickrPhotoId(row.linkpage)) ? row.linkpage : row.link;
    try {
      const resp = await fetch(_YTDLP_PROXY + '/flickr/resolve?url=' + encodeURIComponent(src));
      const j = resp.ok ? await resp.json() : null;
      if (j && j.halt) { halt = j.error || 'refused'; break; }   // (dev1507)
      if (!j || !j.ok) { failed++; }
      else {
        _flickrSetMedia(row, j);   // (dev1508)
        if (j.linkpage && !row.linkpage)   row.linkpage = j.linkpage;
        if (j.VidTitle && !row.VidTitle)   row.VidTitle = j.VidTitle;
        if (j.VidAuthor && !row.VidAuthor) row.VidAuthor = j.VidAuthor;
        if (j.VidDate && !row.VidDate)     row.VidDate = j.VidDate;
        _flickrSetFtext(row, j);   // (dev1252) description + the facts under the divider (dev1247: was row.comment)
        if (j.Mode && !row.Mode)           row.Mode = j.Mode;
        row.DateModified = isoNow();
        done++;
      }
    } catch (e) { failed++; }
    if ((++i % 15) === 0) { save(); toast('Flickr housekeeping… ' + i + '/' + rows.length, 1200); }
  }
  save(); if (typeof render === 'function') render();
  if (halt) { toast(_flickrHaltNote(halt, done, rows.length - done - failed), 10000); return; }
  toast('✓ Flickr housekeeping done: ' + done + ' updated, ' + failed + ' failed', 4500);
}
window.flickrHousekeeping = _flickrHousekeeping;

// (dev1252) T row menu "Flickr: fill info": the housekeeping pass for the chosen rows
// only (dis = data indices). The link is upgraded to the best size; title / author /
// date / Mode are filled only when empty; the ftext goes through _flickrSetFtext.
async function flickrRefreshRows(dis) {
  const rows = (dis || []).map(i => data[i]).filter(r => r && (_flickrPhotoId(r.link) || _flickrPhotoId(r.linkpage)));
  if (!rows.length) return;
  toast('Flickr: filling ' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + '...', 3000);
  let done = 0, failed = 0, texts = 0, old = 0, halt = '';
  for (const row of rows) {
    const src = (row.linkpage && _flickrPhotoId(row.linkpage)) ? row.linkpage : row.link;
    try {
      const resp = await fetch(_YTDLP_PROXY + '/flickr/resolve?url=' + encodeURIComponent(src));
      const j = resp.ok ? await resp.json() : null;
      if (j && j.halt) { halt = j.error || 'refused'; break; }   // (dev1507)
      if (!j || !j.ok) { failed++; continue; }
      if (!Array.isArray(j.facts)) old++;
      _flickrSetMedia(row, j);   // (dev1508)
      if (j.linkpage && !row.linkpage)   row.linkpage = j.linkpage;
      if (j.VidTitle && !row.VidTitle)   row.VidTitle = j.VidTitle;
      if (j.VidAuthor && !row.VidAuthor) row.VidAuthor = j.VidAuthor;
      if (j.VidDate && !row.VidDate)     row.VidDate = j.VidDate;
      if (_flickrSetFtext(row, j)) texts++;
      if (j.Mode && !row.Mode)           row.Mode = j.Mode;
      row.DateModified = isoNow();
      done++;
    } catch (e) { failed++; }
  }
  if (done) { save(); if (typeof render === 'function') render(); }
  if (halt) { toast(_flickrHaltNote(halt, done, rows.length - done - failed), 10000); return; }
  toast('Flickr: ' + done + ' row' + (done === 1 ? '' : 's') + ' filled, ftext written on ' + texts
    + (done - texts > 0 ? ' (' + (done - texts) + ' left as they were: edited, or nothing to add)' : '')
    + (failed ? '\n' + failed + ' failed (is the proxy running?)' : '')
    + (old && old === done ? '\nThe proxy sent no facts: restart it (LButton & t)' : ''), 6000);
}

// (dev0693) ── Pinterest enrichment (direct media + metadata + ftext) ──────────
// A pin page carries no file extension, so before this build every pinterest.com
// link imported as an ltype='w' ARTICLE row: no picture, no player, nothing to
// play — which is what "not recognized as image" was.
//
// One proxy call (/pinterest/resolve → yt-dlp's Pinterest extractor + a cookieless
// OG-tag read) answers everything, and the row is rewritten into the SAME field
// split Flickr/imagefinder4 produce, so nothing downstream needs to know a pin is
// a pin:
//   photo pin            link = i.pinimg.com/originals/….jpg   VidRange='i' ltype='i'
//   video pin, mp4 found link = v1.pinimg.com/…/720p/….mp4     ltype='v'
//   video pin, HLS only  link = the pin page (embed fallback)  ltype='v'
// plus linkpage = the pin page, VidTitle / VidAuthor / VidDate / comment / MPix /
// Mode, and an ftext built by _pinterestBuildFtext.
//
// THE DIRECT-MP4 INDICATION the user asked for is deliberately not a new column —
// it's readable three ways, all of which stay true after a reload: the toast counts
// at the end of this pass, the badge line in ftext, and the link itself (a
// pinimg.com link IS a direct file; a pinterest.com/pin link IS the embed fallback).
//
// Local-dev only, like Flickr: needs the 127.0.0.1:8081 proxy. With the proxy down
// the row keeps the pasted pin URL and still renders — as the Pinterest iframe —
// so a failed resolve degrades to the embed rather than to nothing.
async function _fetchPinterestForNewRows(rows) {
  let direct = 0, hls = 0, images = 0, failed = 0;
  for (const row of rows) {
    const src = (row.linkpage && window.getPinterestId && window.getPinterestId(row.linkpage))
      ? row.linkpage : row.link;
    try {
      const resp = await fetch(_YTDLP_PROXY + '/pinterest/resolve?url=' + encodeURIComponent(src));
      if (!resp.ok) { failed++; continue; }
      const j = await resp.json();
      if (!j || !j.ok) { failed++; continue; }
      _pinterestApplyResolved(row, j);
      if (j.kind === 'image') images++;
      else if (j.hls) hls++;
      else direct++;
    } catch (e) { failed++; }
  }
  if (direct || hls || images) { save(); if (typeof render === 'function') render(); }
  const bits = [];
  if (direct) bits.push(direct + ' direct MP4');
  if (images) bits.push(images + ' image');
  if (hls)    bits.push(hls + ' embed-only (HLS)');
  toast('✓ Pinterest: ' + (direct + hls + images) + ' resolved'
    + (bits.length ? ' — ' + bits.join(', ') : '')
    + (failed ? ', ' + failed + ' failed (is the proxy running?)' : ''), 4200);
}

// Write one /pinterest/resolve answer onto a row. Shared by the import pass and the
// housekeeping re-run, so both produce byte-identical rows. `fresh` (import) fills
// blanks freely; housekeeping passes fresh=false to protect curated text.
function _pinterestApplyResolved(row, j, fresh) {
  if (fresh === undefined) fresh = true;
  if (j.link)     row.link = j.link;
  if (j.linkpage) row.linkpage = j.linkpage;
  if (j.VidTitle && (fresh || !row.VidTitle)) row.VidTitle = j.VidTitle;
  if (j.VidAuthor && (fresh || !row.VidAuthor)) row.VidAuthor = j.VidAuthor;
  if (j.VidDate && (fresh || !row.VidDate))   row.VidDate = j.VidDate;
  // (dev1247) j.comment (the description) goes into the ftext built below, not the retired comment field.
  if (j.MPix) row.MPix = j.MPix;
  if (j.Mode) row[(typeof getModeCol === 'function') ? getModeCol() : 'Mode'] = j.Mode;
  if (j.kind === 'image') {
    row.VidRange = 'i';
    row.ltype = 'i';
  } else {
    row.ltype = 'v';
    if (row.VidRange === 'i') row.VidRange = '';   // was mis-typed as an image
  }
  const ft = _pinterestBuildFtext(j);
  if (ft && (fresh || !row.ftext)) row.ftext = ft;
  row.DateModified = isoNow();
}

// ftext for a resolved pin. Same skeleton as _ytdlpBuildFtext (h2 title, body, grey
// meta line, source link) so a Pinterest row reads like every other enriched row in
// Xe/Xs, plus the two things Pinterest specifically gives that are worth keeping:
//   • the media badge — direct MP4 (with W×H) vs embed-only HLS vs image. This is
//     the at-a-glance "can I actually scrub this row" answer.
//   • Pinterest's own keyword cluster (og:title's right-hand side + yt-dlp
//     `categories`) as a tag-fodder line. It is the one genuinely useful extra the
//     platform exposes; everything else it offers is chrome.
// Kept deliberately COMPACT — see the ftext-bloat rule: this is a caption, not a
// scrape of the page.
function _pinterestBuildFtext(j) {
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g,
    c => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;' }[c]));
  let html = '';
  if (j.VidTitle) html += '<h2>' + esc(j.VidTitle) + '</h2>\n';
  const desc = String(j.comment || '').trim();
  if (desc) {
    html += desc.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
      .map(l => '<p>' + esc(l) + '</p>').join('\n') + '\n';
  }
  // Media badge — the direct-MP4 indication, surviving in the row itself.
  let badge;
  if (j.kind === 'image') {
    badge = '🖼 image' + (j.width && j.height ? ' · ' + j.width + '×' + j.height : '');
  } else if (j.hls) {
    badge = '⚠ HLS only — no direct MP4, plays via the Pinterest embed (no seek/segments)';
  } else {
    badge = '▶ direct MP4' + (j.width && j.height ? ' · ' + j.width + '×' + j.height : '')
          + (j.duration ? ' · ' + j.duration + 's' : '');
  }
  html += '<p style="color:#888;font-size:.9em;">' + esc(badge) + '</p>\n';

  const bits = [];
  if (j.VidAuthor) bits.push('By ' + esc(j.VidAuthor));
  if (j.VidDate)   bits.push(esc(j.VidDate));
  if (j.board)     bits.push('board: ' + esc(j.board));
  if (j.repins)    bits.push(Number(j.repins).toLocaleString() + ' saves');
  if (bits.length) html += '<p style="color:#888;font-size:.9em;">' + bits.join(' · ') + '</p>\n';

  if (j.categories && j.categories.length) {
    html += '<p style="color:#888;font-size:.85em;">Pinterest keywords: '
          + esc(j.categories.join(', ')) + '</p>\n';
  }
  // The pin's OUTBOUND link — where the pinner got it. Often the real origin of the
  // media and much more reviewable than the pin; absent for direct uploads.
  if (j.sourceLink) {
    html += '<p>Original source: <a href="' + esc(j.sourceLink) + '" target="_blank" rel="noopener" '
          + 'style="color:#5bf;word-break:break-all;">' + esc(j.sourceLink) + '</a></p>\n';
  }
  const page = j.linkpage || '';
  if (page) {
    html += '<p>Pin: <a href="' + esc(page) + '" target="_blank" rel="noopener" '
          + 'style="color:#5bf;word-break:break-all;">' + esc(page) + '</a></p>';
  }
  return html;
}

// (dev0693) ── Manual Pinterest housekeeping ───────────────────────────────────
// window.pinterestHousekeeping() from the console. Re-resolves every Pinterest row
// (matched on link OR linkpage, so already-resolved rows are found by their pin
// page): always refreshes link/MPix/Mode, but only BACKFILLS empty title/author/
// date/comment/ftext so curated text survives. Mirrors _flickrHousekeeping.
async function _pinterestHousekeeping() {
  const rows = data.filter(r => r && window.getPinterestId
    && (window.getPinterestId(r.link) || window.getPinterestId(r.linkpage)));
  if (!rows.length) { toast('No Pinterest rows found.', 2000); return; }
  if (!confirm('Pinterest housekeeping — re-resolve ' + rows.length + ' row(s):\n\n'
    + '• link → direct MP4 / best image (always)\n'
    + '• MPix + Mode (always)\n'
    + '• title / author / date / comment / ftext — only if EMPTY\n\nProceed?')) return;
  let done = 0, failed = 0, i = 0;
  for (const row of rows) {
    const src = (window.getPinterestId(row.linkpage) ? row.linkpage : row.link);
    try {
      const resp = await fetch(_YTDLP_PROXY + '/pinterest/resolve?url=' + encodeURIComponent(src));
      if (!resp.ok) { failed++; continue; }
      const j = await resp.json();
      if (!j || !j.ok) { failed++; continue; }
      _pinterestApplyResolved(row, j, false);
      done++;
    } catch (e) { failed++; }
    if ((++i % 15) === 0) { save(); toast('Pinterest housekeeping… ' + i + '/' + rows.length, 1200); }
  }
  save(); if (typeof render === 'function') render();
  toast('✓ Pinterest housekeeping done: ' + done + ' updated, ' + failed + ' failed', 4500);
}
window.pinterestHousekeeping = _pinterestHousekeeping;

// (dev0911) ── Reddit enrichment (post page → direct v.redd.it MP4) ──────────
// A reddit post page carries no file extension, so before this build every
// reddit.com link imported as an ltype='w' ARTICLE row: no picture, no player,
// nothing to play — the same bug Pinterest had in dev0693.
//
// One proxy call (/reddit/resolve → yt-dlp's Reddit extractor) answers everything,
// and the row is rewritten into the SAME field split Flickr / Pinterest /
// imagefinder4 produce, so nothing downstream needs to know a row is from Reddit:
//   link      = https://v.redd.it/<hash>/CMAF_<height>.mp4   (direct, seekable)
//   linkpage  = the reddit post page
//   plus VidTitle / VidAuthor (u/…) / VidDate / comment / MPix / Mode and an
//   ftext built by _redditBuildFtext.
//
// Reddit is the BEST case of the extensionless family and it is worth knowing why:
// v.redd.it serves progressive, Range-capable, CORS-open MP4s (verified 2026-09-03:
// 206 Partial Content, Accept-Ranges: bytes, Access-Control-Allow-Origin: *). So
// unlike an IG / TikTok / HLS-Pinterest row there is no embed and no view-only
// compromise — a resolved Reddit row seeks, takes VidRange segments, crops, grades
// and makes steps like any local file.
//
// The flip side: there is no embed FALLBACK either, and there cannot be one —
// reddit.com sends X-Frame-Options, so a post can never be iframed. With the proxy
// down the row keeps the pasted post URL and simply does not play, rather than
// degrading to an iframe the way a pin does. That is the one place Reddit is worse
// than Pinterest, and it is why the import stamps linkpage before this ever runs.
//
// Local-dev only (needs the 127.0.0.1:8081 proxy), like Flickr and Pinterest.
async function _fetchRedditForNewRows(rows) {
  let direct = 0, silent = 0, failed = 0, images = 0;
  const imgRows = [];   // (dev1186) measured below for MPix + P/L
  const errs = [];
  for (const row of rows) {
    const src = (row.linkpage && window.getRedditPostId && window.getRedditPostId(row.linkpage))
      ? row.linkpage : row.link;
    try {
      const resp = await fetch(_YTDLP_PROXY + '/reddit/resolve?url=' + encodeURIComponent(src));
      const j = await resp.json().catch(() => null);
      if (!resp.ok || !j || !j.ok) {
        failed++;
        if (j && j.error && errs.length < 2) errs.push(String(j.error));
        continue;
      }
      _redditApplyResolved(row, j);
      if (j.kind === 'image') { images++; imgRows.push(row); continue; }   // (dev1184) image / gallery post
      direct++;
      // A post whose audio is a SEPARATE stream plays silent from the direct MP4.
      // Counted separately because it is the one outcome with an action attached:
      // the T row menu's ⬇ Download muxes the two streams into reddit_media/.
      if (j.hasAudio) silent++;
    } catch (e) { failed++; }
  }
  if (direct || images) { save(); if (typeof render === 'function') render(); }
  // (dev1186) A Reddit IMAGE row gets MPix and P/L/S the way any image row does:
  // _fetchMetaForNewRows' image branch measures the (now i.redd.it) link itself.
  if (imgRows.length) _fetchMetaForNewRows(imgRows);
  let msg = '✓ Reddit: ' + direct + ' resolved to direct MP4';
  if (images) msg = '✓ Reddit: ' + (direct ? direct + ' resolved to direct MP4, ' : '') + images + ' image post(s) added as images';
  if (silent) msg += ' — ' + silent + ' has separate audio (plays silent; ⬇ Download for sound)';
  if (failed) {
    msg += (direct ? ', ' : '') + failed + ' failed';
    // Reddit fails for a REASON worth reading (image/gallery/text post, or the
    // proxy being down), so the first one is quoted rather than swallowed.
    msg += errs.length ? ' — ' + errs[0].slice(0, 160) : ' (is the proxy running?)';
  }
  toast(msg, failed ? 7000 : 4500);
}

// Write one /reddit/resolve answer onto a row. Shared by the import pass and the
// housekeeping re-run so both produce byte-identical rows. `fresh` (import) fills
// blanks freely; housekeeping passes fresh=false to protect curated text.
// Mirrors _pinterestApplyResolved exactly, minus the image branch — /reddit/resolve
// only ever answers about video posts.
function _redditApplyResolved(row, j, fresh) {
  if (fresh === undefined) fresh = true;
  if (j.link)     row.link = j.link;
  if (j.linkpage) row.linkpage = j.linkpage;
  if (j.VidTitle && (fresh || !row.VidTitle)) row.VidTitle = j.VidTitle;
  if (j.VidAuthor && (fresh || !row.VidAuthor)) row.VidAuthor = j.VidAuthor;
  if (j.VidDate && (fresh || !row.VidDate))   row.VidDate = j.VidDate;
  // (dev1247) j.comment (the description) goes into the ftext built below, not the retired comment field.
  if (j.MPix) row.MPix = j.MPix;
  if (j.Mode) row[(typeof getModeCol === 'function') ? getModeCol() : 'Mode'] = j.Mode;
  // (dev1184) An image or gallery post: link = the i.redd.it original (or its preview).
  if (j.kind === 'image') { row.VidRange = 'i'; row.ltype = 'i'; }
  else {
  row.ltype = 'v';
  if (row.VidRange === 'i') row.VidRange = '';   // was mis-typed as an image
  }
  // A post with no audio stream at all is genuinely silent — Mute stays as the
  // import set it. A post WITH a separate audio stream is silent only because the
  // direct MP4 is the video-only rung, which is not the same thing and must not be
  // recorded as if the row were deliberately muted.
  const ft = _redditBuildFtext(j);
  if (ft && (fresh || !row.ftext)) row.ftext = ft;
  row.DateModified = isoNow();
}

// ftext for a resolved Reddit post. Same skeleton as _pinterestBuildFtext (h2
// title, body, grey meta line, source link) so a Reddit row reads like every other
// enriched row in Xe/Xs, plus the one badge that matters here: whether the linked
// MP4 carries the post's sound.
// Kept deliberately COMPACT — see the ftext-bloat rule: this is a caption, not a
// scrape of the page, and emphatically not the comment thread.
function _redditBuildFtext(j) {
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g,
    c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  let html = '';
  if (j.VidTitle) html += '<h2>' + esc(j.VidTitle) + '</h2>\n';
  const desc = String(j.comment || '').trim();
  if (desc) {
    html += desc.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
      .map(l => '<p>' + esc(l) + '</p>').join('\n') + '\n';
  }
  // Media badge — the direct-MP4 / audio answer, surviving in the row itself so it
  // is still readable after a reload without re-running the resolver.
  const size = (j.width && j.height) ? ' · ' + j.width + '×' + j.height : '';
  const dur  = j.duration ? ' · ' + j.duration + 's' : '';
  const badge = j.kind === 'image'
    ? '🖼 image' + (j.gallery ? ' · first image of a gallery post' : '')
    : j.hasAudio
    ? '▶ direct MP4' + size + dur + ' · video only — Reddit serves this post’s audio as a '
      + 'separate stream, so it plays SILENT. Use the T row ⬇ Download for a muxed copy.'
    : '▶ direct MP4' + size + dur + ' · no audio track in this post (silent as posted)';
  html += '<p style="color:#888;font-size:.9em;">' + esc(badge) + '</p>\n';

  const bits = [];
  if (j.VidAuthor) bits.push('By ' + esc(j.VidAuthor));
  if (j.subreddit) bits.push(esc(j.subreddit));
  if (j.VidDate)   bits.push(esc(j.VidDate));
  if (j.score)     bits.push(Number(j.score).toLocaleString() + ' upvotes');
  if (j.comments)  bits.push(Number(j.comments).toLocaleString() + ' comments');
  if (bits.length) html += '<p style="color:#888;font-size:.9em;">' + bits.join(' · ') + '</p>\n';

  const page = j.linkpage || '';
  if (page) {
    html += '<p>Post: <a href="' + esc(page) + '" target="_blank" rel="noopener" '
          + 'style="color:#5bf;word-break:break-all;">' + esc(page) + '</a></p>';
  }
  return html;
}

// (dev1270) ── NYT video enrichment (video page → NYT's own mp4) ──────────────
// A nytimes.com/video/... page has no file extension, so it used to import as an
// ltype='w' article row with nothing to play. One proxy call (/nyt/resolve → yt-dlp's
// NYTimes extractor) answers the mp4 and the metadata, and the row is rewritten like a
// Reddit one:
//   link     = https://vp.nyt.com/video/<y>/<m>/<d>/<file>_1080p.mp4  (direct, seekable)
//   linkpage = the NYT video page
//   plus VidTitle / VidAuthor / VidDate / MPix / Mode and a short ftext.
// NYT's mp4s are plain https files with Access-Control-Allow-Origin * (checked
// 2026-12-01), so V/E/G treat the row like any direct video. An NYT ARTICLE link is
// not handled here: the article page is bot-walled, so the video id in it can't be
// read. Copy the video's own link (the player's share button) and add that instead.
// Local-dev only (needs the 127.0.0.1:8081 proxy), like Reddit.
async function _fetchNytForNewRows(rows) {
  let done = 0, failed = 0;
  const errs = [];
  for (const row of rows) {
    const src = (row.linkpage && window.isNytVideoLink(row.linkpage)) ? row.linkpage : row.link;
    try {
      const resp = await fetch(_YTDLP_PROXY + '/nyt/resolve?url=' + encodeURIComponent(src));
      const j = await resp.json().catch(() => null);
      if (!resp.ok || !j || !j.ok) {
        failed++;
        if (j && j.error && errs.length < 2) errs.push(String(j.error));
        continue;
      }
      _nytApplyResolved(row, j);
      done++;
    } catch (e) { failed++; }
  }
  if (done) { save(); if (typeof render === 'function') render(); }
  let msg = '✓ NYT: ' + done + ' resolved to direct MP4';
  if (failed) msg += ', ' + failed + ' failed' + (errs.length ? ' — ' + errs[0].slice(0, 160) : ' (is the proxy running?)');
  toast(msg, failed ? 7000 : 4500);
}
// Write one /nyt/resolve answer onto a row. Text already written by hand is kept: the
// ftext is only filled when empty or still the bare "<h2>site</h2>" a web import leaves.
function _nytApplyResolved(row, j) {
  if (j.link)     row.link = j.link;
  if (j.linkpage) row.linkpage = j.linkpage;
  if (j.VidTitle)  row.VidTitle = j.VidTitle;
  if (j.VidAuthor) row.VidAuthor = j.VidAuthor;
  if (j.VidDate)   row.VidDate = j.VidDate;
  // (dev1271) A direct-video row's MPix is the literal 'V' (as Add Watermarked Media and the
  // direct-video probe write it), not megapixels; the length goes in vidLength.
  row.MPix = 'V';
  if (j.duration && !row.vidLength) row.vidLength = _wmFmtDur(j.duration);
  if (j.Mode) row[(typeof getModeCol === 'function') ? getModeCol() : 'Mode'] = j.Mode;
  row.ltype = 'v';
  if (row.VidRange === 'i') row.VidRange = '';
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g,
    c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  let html = '';
  if (j.VidTitle) html += '<h2>' + esc(j.VidTitle) + '</h2>\n';
  if (j.comment) html += '<p>' + esc(j.comment) + '</p>\n';
  const bits = [];
  if (j.VidAuthor) bits.push('By ' + esc(j.VidAuthor));
  bits.push('The New York Times');
  if (j.VidDate) bits.push(esc(j.VidDate));
  if (j.duration) bits.push(j.duration + 's');
  html += '<p style="color:#888;font-size:.9em;">' + bits.join(' · ') + '</p>\n';
  if (j.linkpage) html += '<p>Video page: <a href="' + esc(j.linkpage) + '" target="_blank" rel="noopener" '
    + 'style="color:#5bf;word-break:break-all;">' + esc(j.linkpage) + '</a></p>';
  if (!row.ftext || /^\s*<h2>[^<]*<\/h2>\s*$/.test(row.ftext)) row.ftext = html;
  row.DateModified = isoNow();
}

// (dev0911) ── Manual Reddit housekeeping ────────────────────────────────────
// window.redditHousekeeping() from the console. Re-resolves every Reddit row
// (matched on link OR linkpage, so already-resolved rows are found by their post
// page): always refreshes link/MPix/Mode, but only BACKFILLS empty title/author/
// date/comment/ftext so curated text survives. Mirrors _pinterestHousekeeping.
//
// Worth running occasionally for a reason Pinterest does not have: v.redd.it URLs
// are plain and unsigned, but Reddit does re-encode and add rungs to popular posts,
// so a row resolved when only CMAF_480 existed can be upgraded in place later.
async function _redditHousekeeping() {
  const rows = data.filter(r => r && window.getRedditPostId
    && (window.getRedditPostId(r.link) || window.getRedditPostId(r.linkpage)));
  if (!rows.length) { toast('No Reddit rows found.', 2000); return; }
  if (!confirm('Reddit housekeeping — re-resolve ' + rows.length + ' row(s):\n\n'
    + '• link → best direct v.redd.it MP4 (always)\n'
    + '• MPix + Mode (always)\n'
    + '• title / author / date / comment / ftext — only if EMPTY\n\nProceed?')) return;
  let done = 0, failed = 0, i = 0;
  for (const row of rows) {
    const src = (window.getRedditPostId(row.linkpage) ? row.linkpage : row.link);
    try {
      const resp = await fetch(_YTDLP_PROXY + '/reddit/resolve?url=' + encodeURIComponent(src));
      if (!resp.ok) { failed++; continue; }
      const j = await resp.json();
      if (!j || !j.ok) { failed++; continue; }
      _redditApplyResolved(row, j, false);
      done++;
    } catch (e) { failed++; }
    if ((++i % 15) === 0) { save(); toast('Reddit housekeeping… ' + i + '/' + rows.length, 1200); }
  }
  save(); if (typeof render === 'function') render();
  toast('✓ Reddit housekeeping done: ' + done + ' updated, ' + failed + ' failed', 4500);
}
window.redditHousekeeping = _redditHousekeeping;


// (dev1020) The yt-dlp metadata bridge, the Pinterest download path and the IG
// title helpers moved to d_yt.js, a dev-only file that is not part of the
// published site and is not in this repo. Every call site left in core.js is
// guarded on `typeof <fn> === "function"`, so the public build runs without it.

// Kept here on purpose: the link RESOLVERS above (Flickr/Pinterest/Reddit) ask
// the same local proxy to turn a share URL into a direct media URL for display.
const _YTDLP_PROXY = 'http://127.0.0.1:8081';

// (dev1020) The Instagram saved-page import moved to d_ig.js, a dev-only file
// that is not part of the published site and is not in this repo. Its W-import
// call site is guarded on the function existing.

// (dev1233) A gallery page link ending #img-N (the Guardian's per-picture link,
// e.g. UID 2965) means "this picture", not the article. Pick picture N out of the
// fetched page (alt "Image N:" first, else the Nth <img>) and make the row an image
// row: link = the jpg, linkpage = the page, no ftext. Returns true if converted.
function _galleryImgToImageRow(row, html) {
  const m = /#img-(\d+)$/i.exec(row.link || '');
  if (!m || !html) return false;
  const n = +m[1];
  const imgs = [...String(html).matchAll(/<img\b[^>]*>/gi)].map(t => ({
    src: ((/\bsrc="([^"]+)"/i.exec(t[0]) || [])[1] || '').replace(/&amp;/g, '&'),
    alt: (/\balt="([^"]*)"/i.exec(t[0]) || [])[1] || ''
  })).filter(x => /^https?:/i.test(x.src));
  const re = new RegExp('^Image ' + n + '(?!\\d)', 'i');
  const hit = imgs.find(x => re.test(x.alt)) || imgs[n - 1];
  if (!hit) return false;
  let src = hit.src;
  // i.guim.co.uk resizes on request; 375/480 px is only the page's thumbnail size.
  if (/i\.guim\.co\.uk/i.test(src)) src = src.replace(/([?&]width=)\d+/i, (_, p) => p + '1900');
  row.linkpage = row.link;
  row.link = src;
  delete row.ltype;
  delete row.ftext;
  row.VidRange = 'i';
  row.DateModified = isoNow();
  return true;
}
window._galleryImgToImageRow = _galleryImgToImageRow;

async function _fetchWebTextForRows(rows) {
  for (const row of rows) {
    if (!row || row.ftext || !row.link) continue;
    try {
      const html = await _fetchAndExtractArticle(row.link);
      if (html && _galleryImgToImageRow(row, html)) {
        save();
        if (typeof render === 'function') render();
        toast('\u2713 Picture from gallery link', 1400);
        // (dev1234) It was a 'w' row when the add ran, so the image size/Mode lookup
        // skipped it. Run it now for MPix and Mode.
        _fetchMetaForNewRows([row]);
        continue;
      }
      if (html) {
        row.ftext = (window.DownloadRules ? window.DownloadRules.apply(html, row.link) : html);
        row.DateModified = isoNow();
        save();
        // If T table is the active screen, refresh so the cell appears
        if (typeof render === 'function') render();
        // (zip0166) Brief per-fetch toast so the user sees progress.
        // Avoid spamming when many fetches complete in quick succession by
        // only toasting every 2nd one if 3+ pending. Simpler: just toast.
        toast('✓ Fetched: ' + (row.link.length > 50 ? row.link.slice(0, 47) + '…' : row.link), 1200);
      } else {
        // (dev0639) Fetch returned nothing — leave ftext EMPTY (never write a
        // placeholder into ftext; the user pastes the text manually later and a
        // stub would just be junk to clear first). Brief toast only.
        toast('cannot fetch', 1200);
      }
    } catch (e) {
      // (dev0639) Same: on a fetch error leave ftext untouched (empty), no
      // stub, just a brief toast. Detail still goes to the console.
      console.warn('Fetch error for', row.link, e);
      toast('cannot fetch', 1200);
    }
  }
}

// Fetch one article. Returns HTML string or null.
async function _fetchAndExtractArticle(url) {
  // Strategy 1: r.jina.ai reader (server-side fetch + extraction).
  try {
    const readerUrl = 'https://r.jina.ai/' + url;
    const r = await fetchWithTimeout(readerUrl, 20000, { headers: { 'Accept': 'text/plain' } });
    if (r && r.ok) {
      const md = await r.text();
      if (md && md.length > 100) {
        return _markdownToHtml(_trimReaderArticle(md));
      }
    }
  } catch (e) { /* fall through to strategy 2 */ }

  // Strategy 2: direct fetch + heuristic extraction. Will fail on most
  // sites due to CORS, but works on CORS-friendly ones (e.g. some blogs,
  // Wikipedia via API, etc.).
  try {
    const r = await fetchWithTimeout(url, 10000);
    if (r && r.ok) {
      const html = await r.text();
      const extracted = _extractArticleFromHtml(html);
      if (extracted && extracted.length > 100) return extracted;
    }
  } catch (e) { /* CORS or network */ }

  return null;
}

// Trim reader output. r.jina.ai prepends a header block (Title: ..., URL: ...,
// Markdown:) and may include a "Related" / "More from" trailing block of
// links. We keep the Title as <h2>, drop the URL/header lines, and cut
// trailing link-dense sections.
function _trimReaderArticle(md) {
  if (!md) return '';
  const lines = md.split('\n');
  let title = '';
  let bodyStart = 0;

  // Detect and consume the header block (case-insensitive)
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const ln = lines[i].trim();
    if (/^title:/i.test(ln))      title = ln.replace(/^title:\s*/i, '').trim();
    else if (/^url source:/i.test(ln) || /^url:/i.test(ln) || /^published time:/i.test(ln)) { /* skip */ }
    else if (/^markdown content:?$/i.test(ln) || /^content:?$/i.test(ln)) { bodyStart = i + 1; break; }
    else if (ln === '' && title) { bodyStart = i + 1; /* keep going to find Markdown: marker */ }
    else if (ln && !title) break; // first non-header line
  }

  let body = lines.slice(bodyStart).join('\n').trim();

  // Cut at a "Related articles" / "More from" / "Read more" / "Sponsored" etc.
  // section if present. These are the trailing link-list patterns the user
  // mentioned. Match common headings (markdown ##, ###) and stop there.
  const cutPatterns = [
    /\n#{1,4}\s*(related|more from|read more|read next|recommended|sponsored|advertisement|ads by|you might( also)? like|popular|trending|sign up|subscribe|comments?|share this|follow us|newsletter|in this article)\b/i,
    /\n\*{3,}\s*\n/, // markdown horizontal rule (often separates article from footer)
    /\n_{3,}\s*\n/,
  ];
  for (const pat of cutPatterns) {
    const m = body.match(pat);
    if (m && m.index > 200) { body = body.slice(0, m.index).trim(); break; }
  }

  // Also: if the last 30% of lines are predominantly bare links, cut them.
  // Heuristic: scan from end backward; if 5+ consecutive lines are
  // markdown links with little surrounding prose, cut from there.
  const bodyLines = body.split('\n');
  let linkRunStart = -1;
  let linkRunCount = 0;
  for (let i = bodyLines.length - 1; i >= Math.floor(bodyLines.length * 0.5); i--) {
    const ln = bodyLines[i].trim();
    if (!ln) continue;
    // Bare markdown link or list item with link
    if (/^[-*]?\s*\[[^\]]+\]\(https?:\/\/[^)]+\)\s*$/i.test(ln)) {
      linkRunCount++;
      linkRunStart = i;
    } else if (linkRunCount >= 5) {
      break;
    } else {
      linkRunCount = 0;
      linkRunStart = -1;
    }
  }
  if (linkRunCount >= 5 && linkRunStart > 0) {
    body = bodyLines.slice(0, linkRunStart).join('\n').trim();
  }

  // Prepend title as h2 if we found one
  return (title ? '## ' + title + '\n\n' : '') + body;
}

// Minimal markdown → HTML. Handles headings, paragraphs, bold, italic,
// links, lists, blockquotes. Not a full markdown engine — just enough for
// what r.jina.ai produces. The rich-text editor (Xe) can edit the result.
function _markdownToHtml(md) {
  if (!md) return '';

  // ───────── Pre-extract image and link markdown into placeholders ─────────
  // Why: later regex passes (bold __x__, italic _x_) will otherwise scan
  // inside generated <img src="..."> / <a href="..."> tags and mangle URLs
  // that contain underscore-bounded segments — e.g.
  //   58425_Joanna_Steidle_The-Gateway-copy.jpg → 58425<em>Joanna</em>Steidle_...
  // (discoverwildlife.com / purpledshub CDN hit this).
  // The placeholder uses   sentinels which can never appear in real
  // text and which no other regex pass touches.
  const _attrEsc = s => String(s).replace(/[<>&"]/g, c =>
    ({ '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;' }[c]));
  // Inline-only markdown for link text: link <a>...</a> tags live inside
  // placeholders, so the document-level bold/italic passes never see their
  // contents. Apply bold/italic here on the visible text only, so labels
  // like **Breathtaking footage…** still render as <strong>.
  const _inlineMd = txt => {
    let t = String(txt).replace(/[<>&]/g, c => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;' }[c]));
    t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    t = t.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
    return t;
  };
  // <img> only renders raster/vector — a video URL in src produces a broken
  // icon. Convert those markdown "images" to active <a> links instead.
  const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|avi|mkv)(\?|#|$)/i;
  const placeholders = [];
  const stash = html => {
    placeholders.push(html);
    return ' PLACE' + (placeholders.length - 1) + ' ';
  };
  // Images ![alt](url) — must run before links since !\[ shares [.
  // Video URLs become active <a> links (rather than broken <img>s);
  // real image URLs become <img>.
  md = md.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
    if (VIDEO_EXT_RE.test(url)) {
      const linkText = (alt && alt.trim()) ? alt : url;
      return stash('<a href="' + _attrEsc(url) + '" target="_blank" rel="noopener">' +
            _inlineMd(linkText) + '</a>');
    }
    return stash('<img src="' + _attrEsc(url) + '" alt="' + _attrEsc(alt) +
          '" style="max-width:100%;height:auto;">');
  });
  // Links [text](url) — run inline markdown on the visible text so that
  // **bold** / _italic_ inside the label still convert (the placeholder
  // would otherwise shield them from the document-level passes).
  md = md.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, txt, url) =>
    stash('<a href="' + _attrEsc(url) + '" target="_blank" rel="noopener">' +
          _inlineMd(txt) + '</a>'));

  // Escape HTML in remaining text. Placeholders only contain  PLACE\d+ 
  // and are not touched by this step.
  let s = md.replace(/[<>&]/g, c => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;' }[c]));
  // Headings (## , ### , etc.) — process longest first
  s = s.replace(/^#{6}\s+(.+)$/gm, '<h6>$1</h6>');
  s = s.replace(/^#{5}\s+(.+)$/gm, '<h5>$1</h5>');
  s = s.replace(/^#{4}\s+(.+)$/gm, '<h4>$1</h4>');
  s = s.replace(/^#{3}\s+(.+)$/gm, '<h3>$1</h3>');
  s = s.replace(/^#{2}\s+(.+)$/gm, '<h2>$1</h2>');
  s = s.replace(/^#{1}\s+(.+)$/gm, '<h1>$1</h1>');
  // Bold **x** and __x__
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  // Italic *x* and _x_  (URLs are safe inside placeholders — see top of fn)
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
  // Blockquotes (single-line; multi-line gets concatenated)
  s = s.replace(/^>\s?(.+)$/gm, '<blockquote>$1</blockquote>');
  // Unordered list items
  s = s.replace(/^[-*]\s+(.+)$/gm, '<li>$1</li>');
  // Wrap consecutive <li> in <ul>
  s = s.replace(/(<li>.*?<\/li>(\s*<li>.*?<\/li>)*)/gs, '<ul>$1</ul>');
  // Restore image / link placeholders. Doing this BEFORE paragraph wrapping
  // means the block-element check below correctly sees <img> and leaves it
  // unwrapped (a bare image on its own line stays bare, not wrapped in <p>).
  s = s.replace(/ PLACE(\d+) /g, (_, n) => placeholders[+n]);
  // Paragraphs: split on blank lines, wrap non-block lines in <p>
  const blocks = s.split(/\n{2,}/);
  const wrapped = blocks.map(b => {
    const t = b.trim();
    if (!t) return '';
    // Already a block element? leave alone
    if (/^<(h[1-6]|ul|ol|li|blockquote|img|p|div|pre|table)/i.test(t)) return t;
    // Otherwise wrap as paragraph (collapse single newlines to spaces)
    return '<p>' + t.replace(/\n/g, ' ') + '</p>';
  });
  return wrapped.filter(Boolean).join('\n');
}

// Fallback: extract article from raw HTML using a simple "longest <p>
// concentration" heuristic. This is a poor man's Readability — only used
// when r.jina.ai is unreachable. Strips <script>/<style>/<nav>/<header>/
// <footer>/<aside>/<form> first.
function _extractArticleFromHtml(html) {
  if (!html) return '';
  // Quick strip of obvious non-article elements
  let s = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '')
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, '')
    .replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');

  // Try <article> first — it's semantic and usually right
  const artMatch = s.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (artMatch) return _sanitizeExtractedHtml(artMatch[1]);

  // Try <main>
  const mainMatch = s.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch) return _sanitizeExtractedHtml(mainMatch[1]);

  // Last resort: collect all <p> tags. If there are 3+, return them.
  const ps = s.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi);
  if (ps && ps.length >= 3) return _sanitizeExtractedHtml(ps.join('\n'));

  return '';
}

// Strip <img>/<figure> captions, classes, and inline styles from extracted
// HTML so it lands in ftext as clean editable content. Not a full sanitizer
// (the source is web HTML — could contain anything) but the rich-text
// editor uses contenteditable, which itself filters most dangerous markup.
function _sanitizeExtractedHtml(html) {
  if (!html) return '';
  let s = html;
  // Drop figure captions (the user wanted captions omitted)
  s = s.replace(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/gi, '');
  // Drop class= and id= attributes (they reference styles we don't have)
  s = s.replace(/\s(class|id|onclick|onload|onerror|style)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  // Convert <h1> to <h2> (the editor puts the page title at h2 and we
  // don't want competing top-level headings)
  s = s.replace(/<h1\b([^>]*)>/gi, '<h2$1>').replace(/<\/h1>/gi, '</h2>');
  // Trim leading/trailing whitespace
  return s.trim();
}

// Rule 2 implementation. `lines` is the split, trimmed, non-empty array.
// Line 0 is `@channelname`, lines 1+ are CSV rows.
//
// New rows get BA = '1' (BatchAdd marker — distinguishes channel-imported
// rows from manually-curated ones). Existing rows with matching links are
// updated in place (VidTitle, VidAuthor, vidLength); BA on existing rows is
// not changed since the row was already curated by hand.
//
// (zip0129) Existing-link matches are also written to a duplicate-links
// report so the user has a record of what was overwritten.
function _importChannelCSV(lines) {
  const author = lines[0]; // keep the @ — that's the identifier

  // (zip0129) O(1) lookup of existing rows by link.
  // (dev1022) Plus by YouTube id, as _importBareLinks does, so a row stored as
  // youtu.be/<id> is found when the CSV carries the /shorts/ or watch form.
  const linkIndex = new Map();
  const ytIdIndex = new Map();
  data.forEach((r, di) => {
    if (r && r.link) {
      linkIndex.set(String(r.link).trim(), di);
      const yid = _extractYTVideoId(r.link) || (window.getYouTubeId && window.getYouTubeId(r.link));
      if (yid) ytIdIndex.set(yid, di);
    }
  });
  const modeCol = (typeof getModeCol === 'function') ? getModeCol() : 'Mode';

  const now = isoNow();
  let added = 0, updated = 0, skipped = 0;
  const dupRecords = [];
  const addedRows = [];

  for (let li = 1; li < lines.length; li++) {
    const fields = _parseCsvRow(lines[li]);
    if (fields.length < 2) { skipped++; continue; }
    const rawLink  = (fields[0] || '').trim();
    const title    = (fields[1] || '').trim();
    // yt-dlp's flat listing gives Shorts no duration: the CSV says "NA".
    const duration = /^NA$/i.test((fields[2] || '').trim()) ? '' : (fields[2] || '').trim();
    if (!rawLink) { skipped++; continue; }
    // (dev1022) Same treatment as a bare-links paste (dev0506): a /shorts/ link is a
    // portrait Short, so capture Mode=P now, before normalising collapses the URL to
    // youtu.be/<id> and the /shorts/ hint is gone.
    const isShort = /\/shorts\//i.test(rawLink);
    const link    = _normalizeLink(rawLink);
    const yid     = _extractYTVideoId(link) || (window.getYouTubeId && window.getYouTubeId(link));
    if (!linkIndex.has(link) && yid && ytIdIndex.has(yid)) linkIndex.set(link, ytIdIndex.get(yid));
    // (dev1079) A Vimeo user list (Lib\YTChannelList -> linkfinders\vimeolist.py) has
    // "@Display Name" on line 1 only because this rule needs the @; Vimeo rows keep the
    // plain name ("Casey Dunn"), as the finders write it.
    const isVimeo = !yid && /vimeo\.com\/(?:video\/)?\d+/i.test(link);
    // (dev1192) A TIB list (Lib\YTChannelList -> linkfinders\tiblist.py) names the
    // SERIES or search on line 1, not a person: VidAuthor is left for
    // _fetchTibForNewRows to fill from the video's own creators.
    const isTib = !!(window.isTibLink && window.isTibLink(link));
    const rowAuthor = isTib ? '' : isVimeo ? author.replace(/^@/, '') : author;

    if (linkIndex.has(link)) {
      // Update existing row
      const di = linkIndex.get(link);
      const r = data[di];
      // Capture existing title BEFORE update, for the dup report
      dupRecords.push({
        UID: r ? r.UID : '',
        link: link,
        title: r ? (r.VidTitle || '') : ''
      });
      let touched = false;
      if (title    && r.VidTitle  !== title)    { r.VidTitle  = title;    touched = true; }
      if (rowAuthor && r.VidAuthor !== rowAuthor) { r.VidAuthor = rowAuthor; touched = true; }
      if (duration && r.vidLength !== duration) { r.vidLength = duration; touched = true; }
      if (isShort && !r[modeCol])               { r[modeCol]    = 'P';      touched = true; }
      if (touched) { r.DateModified = now; updated++; }
    } else {
      // Add new row — mark as batch-added (BA = '1')
      const row = {
        UID: nextUID(),
        link: link,
        VidTitle: title,
        VidAuthor: rowAuthor,
        vidLength: duration,  // may be '' for Shorts
        BA: '1',
        show: '1',
        DateAdded: now,
        DateModified: now,
        tags: []
      };
      if (yid || isVimeo || isTib) row.Mute = '0';   // a video row, as _importBareLinks sets it
      if (isTib) row.ltype = 'v';                     // (dev1192)
      if (isShort) row[modeCol] = 'P';
      data.push(row);
      addedRows.push(row);
      linkIndex.set(link, data.length - 1);
      added++;
    }
  }

  if (!added && !updated) {
    toast('No valid CSV rows found.\n(' + skipped + ' lines could not be parsed.)', 3000);
    return;
  }

  if (dupRecords.length) {
    _writeDuplicateLinksReport(dupRecords, author ? 'channel CSV: ' + author : 'channel list (tilde)'); // async, fire-and-forget
  }

  save();
  if (added) {
    sortCol = 'DateAdded';
    sortDir = 'desc';
    buildSort();
  }
  _checkImportedRows(addedRows);
  render();
  // (dev1192) TIB rows from the list get title / author / licence / ... from TIB's API.
  const _tibAdded = addedRows.filter(r => r && window.isTibLink && window.isTibLink(r.link));
  if (_tibAdded.length) _fetchTibForNewRows(_tibAdded);

  toast(
    '✓ Channel: ' + (author || '(list without @name — author left blank)') + '\n'
    + '   added ' + added + ' new (BA=1' + (added ? ', now checked' : '') + '), updated ' + updated + ' existing'
    + (skipped ? ', skipped ' + skipped : '')
    + (dupRecords.length ? '\n   ' + dupRecords.length + ' duplicate(s) → duplicateTries.txt' : ''),
    3500
  );
}


// (zip0129) Both buttons used to call wantLinks. The redundant L button was
// removed; W is the sole entry point. The L hotkey still works as an alias.

document.getElementById('wantLinkBtn')?.addEventListener('click', wantLinks);
document.getElementById('brClose').addEventListener('click', brClose);
document.getElementById('dictModeBtn').addEventListener('click', () => { _dictMatchMode=_dictMatchMode==='anywhere'?'start':'anywhere'; updateDictBtn(); });
document.getElementById('brPrev').addEventListener('click', () => { brSave(); if (_brIdx > 0) brShow(_brIdx - 1); });
document.getElementById('brNext').addEventListener('click', () => { brSave(); if (_brIdx < _brRows.length-1) brShow(_brIdx + 1); });

document.getElementById('brSave').addEventListener('click', () => {
  brSave();
  if (_brIdx < _brRows.length - 1) brShow(_brIdx + 1); // auto-advance
});

// ── Open VideoEditor with Browse fields injected into its right panel ────
function brOpenVideoEditorWithFields(di) {
  if (!window.openVideoEditor) {
    toast('video.js not loaded — place video.js in the same folder.'); return;
  }
  const row = data[di];

  // Hide Browse overlay while VideoEditor is open (VideoEditor is on top)
  document.getElementById('browseOverlay').style.display = 'none';
  document.getElementById('wrap').style.marginRight = '';

  // Open VideoEditor — the wrapper installed at the bottom of this file
  // routes through runVEPostOpenSetup automatically.
  window.openVideoEditor(row);
}

// Runs after E is mounted regardless of entry path (E hotkey from T, grid
// double-click, Annotate→E, etc.). Registers the keyboard handler that owns
// E's own letter shortcuts (T, G, A, N, J, S, M, C, ←, →, Esc).
//
// IMPORTANT: this function is called from the openVideoEditor wrapper AFTER
// origOpen(). The keydown registration inside happens inside a setTimeout(80)
// because the post-open setup also injects fields into the right panel and
// needs the DOM settled. To make sure my handler sees keys BEFORE video.js's
// handleKey (which registers synchronously inside origOpen and would otherwise
// win the capture phase race), the wrapper itself pre-installs a "claim"
// handler that runs first; that claim simply forwards to veKeyHandler once
// it's ready.
function runVEPostOpenSetup(di) {
  setTimeout(() => {
    try {
    const overlay = document.getElementById('video-editor-overlay');
    if (!overlay) return;

    // (zip0119 fix) `row` was referenced throughout this function but never
    // defined here — it was only defined in the old brOpenVideoEditorWithFields
    // wrapper. When the body was lifted into runVEPostOpenSetup, the binding
    // got lost. Result: ReferenceError on line 2930 / 2959, which silently
    // aborted the function BEFORE the keydown handler at the end was
    // registered. That's why T worked (video.js handles it independently)
    // but A/N/J/S/M/C/← /→ didn't (their handler never installed).
    const row = data[di];
    if (!row) return;

    // (zip0185) Layout = video+segments on the left, A panel on the right 340px.
    // Don't blow this away with width:100%; leave room for browseOverlay.
    overlay.style.left         = '0';
    overlay.style.top          = '0';
    overlay.style.right        = '340px';
    overlay.style.bottom       = '0';
    overlay.style.width        = 'auto';
    overlay.style.height       = 'auto';
    overlay.style.borderRadius = '0';
    overlay.style.border       = 'none';

    // (zip0118: removed obsolete title-bar manipulation — there's no title
    // bar in E since zip0116. The first child of the overlay is now <style>,
    // followed by the hidden mute <input>, then the main flex container.
    // Trying to manipulate `overlay.children[1]` as a title bar was a bug
    // that broke the post-open code path silently — including the keydown
    // handler registration, which is why A/N/J/S/M/C didn't work.)

    // Compact right panel — reduce padding/gaps
    const rightPanel = overlay.querySelector('div[style*="width:270px"]');
    if (rightPanel) {
      rightPanel.style.padding    = '7px 10px';
      rightPanel.style.gap        = '5px';
      rightPanel.style.overflowY  = 'auto';
      // Shrink all v2btn buttons
      overlay.querySelectorAll('.v2btn').forEach(b => {
        b.style.minWidth = '30px'; b.style.height = '27px'; b.style.fontSize = '11px';
      });
      // Shrink number inputs
      overlay.querySelectorAll('.v2num').forEach(inp => {
        inp.style.fontSize = '13px'; inp.style.padding = '3px';
      });
      // Shrink segment op buttons
      ['v2-ls','v2addseg','v2delseg'].forEach(id => {
        const b = overlay.querySelector('#'+id); if (b) b.style.padding = '5px';
      });
    }

    // (zip0126) The CLASSIFICATION block (Tags chip input, legacy
    // t1/t2/n1/n2/n3, Comment, Val) was removed from E. E is now strictly
    // a video-editing screen — segment selection and labeling only. Tag
    // and metadata work happens in A (Annotate); pressing A from E
    // navigates there with the current row preserved.
    //
    // Note: row.tags, row.comment, row.Val etc. are NOT cleared by this
    // change — they remain on the row and continue to be edited via A.
    // The timeline-area Seg N: <label> buttons in the bottom toolbar
    // (defined in video.js) are the only text entry remaining in E.
    //
    // The right panel (defined in video.js) still hosts Segment tabs and
    // Fine Adjustments controls — those are the actual video-editing UI
    // and remain in place.

    // saveVEFields is a no-op now (kept so video.js's Ctrl+S handler still
    // finds it). All metadata edits happen in A and save themselves there.
    function saveVEFields() { /* no-op */ }

    // (zip0126) E hotkey handler. Owns: T/G/A (navigation), N/J (row step),
    // S/M/C (Sel/Mute/CC toggles), arrows (speed), Space (play/pause), Esc.
    let _veCloseToTable    = false; // Escape → return to table
    let _veTargetAfterClose = null; // Alt+N/J override target row
    // (zip0127) When true, after E closes the next-row handling reopens E
    // (not Annotate) on the row at _veTargetAfterClose. Used by N/J so the
    // user can step through video rows while staying in the editor.
    let _veGoToNextE       = false;
    // (zip0130) When true, the close-handler reopens Annotate on _brIdx.
    // Set ONLY by the A hotkey — every other close path (T, G, Esc, swipe,
    // N/J that hops to next E, video.js's ArrowUp/Down internal hop, swipe
    // gesture) leaves this false and routes to the no-op "stay where the
    // close took us" branch. This replaces the old default-to-Annotate
    // behavior that made unrelated close paths surprise the user with an
    // Annotate panel popping up.
    let _veOpenAnnotateAfterClose = false;
    function veKeyHandler(e) {
      const tag = document.activeElement && document.activeElement.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.ctrlKey && e.key.toLowerCase() === 's') { saveVEFields(); }

      // (zip0186) Esc no longer closes Ev — use T (return to table), G (go to
      // grid), the swipe gesture, or navigate with ArrowUp/Down.
      // Small modal popups (v2comment-popup) still close on Esc since they're
      // transient and have no other dismiss mechanism.
      if (e.key === 'Escape' && !e.ctrlKey) {
        const commentPop = document.getElementById('v2comment-popup');
        if (commentPop) { e.preventDefault(); e.stopImmediatePropagation(); commentPop.remove(); return; }
        // (dev0356→0357) The "Esc closes just the Annotate dock" case is now
        // handled universally for every editor by the load-time capture handler
        // (_dockEscDismiss, search "dev0357") — it fires before this one. So by
        // the time we get here the dock is already gone and Esc closes Ev → Table.
        // (dev0344) Esc closes Ev → Table (re-enabled; was a no-op since zip0186).
        // Mirrors the T key's path exactly (set close-to-table intent, click the
        // ✕ so all the existing teardown/save-on-close logic runs).
        e.preventDefault(); e.stopImmediatePropagation();
        _veCloseToTable = true;
        _veTargetAfterClose = _brIdx;
        const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
        return;
      }

      // Alt+N/J = legacy bindings, equivalent to plain N/J — stay in E.
      if (e.altKey && !e.ctrlKey) {
        if (e.key==='n'||e.key==='N') {
          e.preventDefault();
          let t = _brIdx + 1;
          while (t < _brRows.length) { const r = data[_brRows[t]]; if (r && isVideoRow(r)) break; t++; }
          if (t >= _brRows.length) { toast('No more video rows below.', 1500); return; }
          _veGoToNextE = true; _veTargetAfterClose = t;
          const cb=overlay.querySelector('#v2close'); if(cb) cb.click();
          return;
        }
        if (e.key==='j'||e.key==='J') {
          e.preventDefault();
          let t = _brIdx - 1;
          while (t >= 0) { const r = data[_brRows[t]]; if (r && isVideoRow(r)) break; t--; }
          if (t < 0) { toast('No more video rows above.', 1500); return; }
          _veGoToNextE = true; _veTargetAfterClose = t;
          const cb=overlay.querySelector('#v2close'); if(cb) cb.click();
          return;
        }
      }

      // (zip0132) Space = play/pause toggle.
      // Sets BOTH _salPaused (the runtime pause flag video.js loops check)
      // AND _salUserPaused (a sticky flag that video.js's timeline-scrub
      // code respects so a click-to-scrub doesn't override the user's
      // explicit pause). See video.js timeline pointerup logic.
      if ((e.key === ' ' || e.key === 'Spacebar') && !inInput
          && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault(); e.stopImmediatePropagation();
        const p = window.seeLearnVideoPlayers && window.seeLearnVideoPlayers['v2host'];
        if (p) {
          if (p._salPaused) {
            p._salPaused = false;
            p._salUserPaused = false;
            if (typeof p.playVideo === 'function') { try { p.playVideo(); } catch(_) {} }
            else if (p.play) p.play().catch(()=>{});
          } else {
            p._salPaused = true;
            p._salUserPaused = true;
            if (typeof p.pauseVideo === 'function') { try { p.pauseVideo(); } catch(_) {} }
            else if (p.pause) p.pause().catch(()=>{});
          }
        }
        return;
      }

      if (inInput) return;

      // Plain letter shortcuts (no modifiers, not in a text field)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        // T = close E, return to Table
        if (e.key === 't' || e.key === 'T') {
          e.preventDefault(); e.stopPropagation();
          _veCloseToTable = true;
          _veTargetAfterClose = _brIdx;
          const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
          return;
        }
        // G = close E, return to Grid (handled by post-close logic via _cameFromGrid)
        if (e.key === 'g' || e.key === 'G') {
          e.preventDefault(); e.stopPropagation();
          // After E closes, we want Grid. Mark intent and close.
          _veCloseToTable = true;     // tell onVEClose to close Browse too
          _veTargetAfterClose = _brIdx;
          window._veGoToGridAfterClose = true;
          const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
          return;
        }
        // N or ArrowDown = advance to next visible row, stay in E.
        // (zip0185) Walk ALL filtered rows, not just video. The close handler
        // uses openEditorForRow to open the right E for whatever row type is
        // landed on (video → Ev, text → Xe, image → Ie). Always reseed _brRows
        // from current filter so a freshly-applied filter doesn't get walked
        // against a stale snapshot.
        if (e.key === 'n' || e.key === 'N' || e.key === 'ArrowDown') {
          e.preventDefault(); e.stopPropagation();
          // Identify current row by data-index, then reseed _brRows from
          // current filter and re-find the row's position before stepping.
          const _curDi = (_brRows && _brIdx >= 0 && _brIdx < _brRows.length) ? _brRows[_brIdx] : -1;
          _brRows = brGetVisibleRows();
          let _curFi = _curDi >= 0 ? _brRows.indexOf(_curDi) : -1;
          if (_curFi < 0) _curFi = _brIdx;
          let target = _curFi + 1;
          if (target >= _brRows.length) { toast('No more rows below.', 1500); return; }
          _veGoToNextE = true;
          _veTargetAfterClose = target;
          const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
          return;
        }
        // J or ArrowUp = previous row, stay in E
        if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowUp') {
          e.preventDefault(); e.stopPropagation();
          const _curDi = (_brRows && _brIdx >= 0 && _brIdx < _brRows.length) ? _brRows[_brIdx] : -1;
          _brRows = brGetVisibleRows();
          let _curFi = _curDi >= 0 ? _brRows.indexOf(_curDi) : -1;
          if (_curFi < 0) _curFi = _brIdx;
          let target = _curFi - 1;
          if (target < 0) { toast('No more rows above.', 1500); return; }
          _veGoToNextE = true;
          _veTargetAfterClose = target;
          const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
          return;
        }
        // (dev0355) A = toggle the Annotate dock BESIDE E — it no longer closes
        // E. The E overlay already reserves right:340px for exactly this panel
        // (video.js: video-editor-overlay has right:340px), so the dock slides
        // in alongside the editor. Press A again to save + hide the dock.
        // (dev0358) Do NOT focus the dock on open — focus stays on E so the video
        // keeps responding to Space/arrows; press Tab (video.js handleKey) to move
        // into the A fields, matching the row-hop behavior the user expects.
        if (e.key === 'a' || e.key === 'A') {
          e.preventDefault(); e.stopPropagation();
          const ov = document.getElementById('browseOverlay');
          if (ov && ov.style.display === 'flex') {
            if (typeof brSave === 'function') brSave();
            ov.style.display = 'none';
          } else if (ov) {
            ov.style.display = 'flex';
            brShow(_brIdx);
          }
          return;
        }
        // (zip0130) Delete = remove current row, advance to next video row in E.
        // Confirmation dialog so an accidental Delete keystroke can be aborted.
        // After delete: the row at the same _brIdx is now the next row (since
        // the deleted entry was removed from _brRows). If no next row exists,
        // step back; if nothing remains, return to T.
        if (e.key === 'Delete' && !e.ctrlKey && !e.altKey && !e.metaKey) {
          e.preventDefault(); e.stopPropagation();
          const di = _brRows[_brIdx];
          const r  = data[di];
          if (!r) return;
          const label = (r.VidTitle || r.link || '(no title)').slice(0, 80);
          if (!confirm('Delete this row?\n\n' + label + '\n\nThis cannot be undone.')) return;

          // Remove from data
          data.splice(di, 1);
          // Adjust checkedRows
          const nc = new Set();
          checkedRows.forEach(i => { if (i < di) nc.add(i); else if (i > di) nc.add(i - 1); });
          checkedRows = nc;
          if (typeof save === 'function') save();
          if (typeof buildSort === 'function') buildSort();

          // Rebuild _brRows so it reflects current visible rows minus the deleted one
          _brRows = brGetVisibleRows();

          // Find next video row at-or-after current _brIdx (which now points
          // at what was the row AFTER the deleted one, if any).
          let target = Math.min(_brIdx, _brRows.length - 1);
          // Walk forward to find a video row
          while (target < _brRows.length) {
            const rr = data[_brRows[target]];
            if (rr && isVideoRow(rr)) break;
            target++;
          }
          // If nothing forward, walk backward
          if (target >= _brRows.length) {
            target = _brRows.length - 1;
            while (target >= 0) {
              const rr = data[_brRows[target]];
              if (rr && isVideoRow(rr)) break;
              target--;
            }
          }

          if (target < 0 || target >= _brRows.length) {
            // Nothing left to edit — return to T.
            _veCloseToTable = true;
            const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
            toast('Row deleted. No more video rows.', 2000);
            return;
          }
          // Otherwise: hop to target via the same goToNextE path used by N/J.
          _veGoToNextE = true;
          _veTargetAfterClose = target;
          const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
          toast('✓ Deleted row\n   ' + label, 2000);
          return;
        }
        // S = (dev0507) mark THIS YouTube row portrait (P/S=1). YouTube is excluded
        // from Fill P/S (oEmbed is always 16:9, yt-dlp is bot-walled), so Shorts saved
        // as watch/youtu.be links must have P/S set by hand. Non-YouTube rows keep the
        // legacy behavior: S = toggle Selected/Full playback (#v2toggle).
        // NOTE: E's keys are owned here (veKeyHandler), reached via
        // _veEarlyClaimKeyHandler which stopImmediatePropagation()s 's' — so the
        // matching block in video.js handleKey never runs. THIS is the live path.
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault(); e.stopPropagation();
          const _di  = (_brRows && _brIdx >= 0 && _brIdx < _brRows.length) ? _brRows[_brIdx] : -1;
          const _row = _di >= 0 ? data[_di] : null;
          const _lk  = (_row && _row.link) || '';
          const _isYT = /youtu\.be|youtube\.com/i.test(_lk)
            || (window.getYouTubeId && window.getYouTubeId(_lk));
          if (_isYT && _row) {
            const _psCol = (typeof getModeCol === 'function') ? getModeCol() : 'Mode';
            _row[_psCol] = 'P';
            _row.DateModified = (typeof isoNow === 'function') ? isoNow() : new Date().toISOString();
            if (typeof save === 'function') save();
            if (typeof toast === 'function') toast('✓ Marked portrait (Mode=P): ' + (_row.VidTitle || _lk.slice(0, 40)), 1600);
          } else {
            const tog = document.getElementById('v2toggle');
            if (tog) tog.click();
          }
          return;
        }
        // M = toggle Mute
        if (e.key === 'm' || e.key === 'M') {
          e.preventDefault(); e.stopPropagation();
          const mb = document.getElementById('v2b-mute');
          if (mb) mb.click();
          return;
        }
        // C = toggle Closed Captions
        if (e.key === 'c' || e.key === 'C') {
          e.preventDefault(); e.stopPropagation();
          const cc = document.getElementById('v2b-cc');
          if (cc) cc.click();
          return;
        }
        // ← / → = step one frame back/forward and pause.
        // (zip0132) Was speed adjust; user wanted these freed up for the more
        // valuable frame-step action. Speed is now slider-only.
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault(); e.stopPropagation();
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          const FRAME_SEC = 0.1; // matches video.js convention
          const p = window.seeLearnVideoPlayers && window.seeLearnVideoPlayers['v2host'];
          if (!p) return;
          // Read current time (YT is sync, Vimeo returns a Promise)
          const handleT = (t) => {
            const newT = Math.max(0, t + dir * FRAME_SEC);
            // Pause + seek (one-frame step semantics)
            try {
              p._salPaused = true;
              p._salUserPaused = true;  // sticky so timeline scrub doesn't unpause
              if (typeof p.pauseVideo === 'function') p.pauseVideo();
              else if (p.pause) p.pause().catch(()=>{});
              if (typeof p.seekTo === 'function') p.seekTo(newT, true);
              else if (typeof p.setCurrentTime === 'function') p.setCurrentTime(newT);
            } catch(_) {}
          };
          try {
            const t = (typeof p.getCurrentTime === 'function') ? p.getCurrentTime() : 0;
            if (t && typeof t.then === 'function') t.then(handleT);
            else handleT(typeof t === 'number' ? t : 0);
          } catch(_) { handleT(0); }
          return;
        }
      }

      // (zip0126) Legacy H/L/O → t1 setter removed. The ve-t1 element was
      // deleted along with the rest of the CLASSIFICATION block, so this
      // handler became dead. Tag-related work now happens via A → Annotate.
    }
    document.addEventListener('keydown', veKeyHandler, true);
    _veActiveKeyHandler = veKeyHandler;
    // (dev1326) The mouse wheel steps rows the way N / J do (vp.js _salRowWheel).
    overlay._veStep = function (dir) {
      const _curDi = (_brRows && _brIdx >= 0 && _brIdx < _brRows.length) ? _brRows[_brIdx] : -1;
      _brRows = brGetVisibleRows();
      let _curFi = _curDi >= 0 ? _brRows.indexOf(_curDi) : -1;
      if (_curFi < 0) _curFi = _brIdx;
      const target = _curFi + dir;
      if (target < 0 || target >= _brRows.length) { toast(dir > 0 ? 'No more rows below.' : 'No more rows above.', 1500); return; }
      _veGoToNextE = true;
      _veTargetAfterClose = target;
      const cb = overlay.querySelector('#v2close'); if (cb) cb.click();
    };

    // (zip0133) Hide the brief T-flash during N/J row-hop.
    // Between closeEditor() removing the current overlay and the new
    // openVideoEditor() building the next one, T peeks through for ~100ms.
    // Drop a solid cover at the same z-index as the editor overlay just
    // before the close, remove it after the new overlay is mounted (or
    // after a safety timeout in case mount fails).
    if (!document.getElementById('ve-hop-cover-style')) {
      const st = document.createElement('style');
      st.id = 've-hop-cover-style';
      st.textContent = '#ve-hop-cover{position:fixed;inset:0;z-index:99998;'
        + 'background:#1a1a1a;pointer-events:none;}';
      document.head.appendChild(st);
    }
    window._veShowHopCover = function() {
      let c = document.getElementById('ve-hop-cover');
      if (!c) {
        c = document.createElement('div');
        c.id = 've-hop-cover';
        document.body.appendChild(c);
      }
      // Safety: auto-remove after 600ms even if next E never mounts.
      clearTimeout(window._veHopCoverTimer);
      window._veHopCoverTimer = setTimeout(() => {
        const el = document.getElementById('ve-hop-cover');
        if (el) el.remove();
      }, 600);
    };
    // Remove the cover once *this* E overlay is in place. We're already
    // inside runVEPostOpenSetup, so the new E exists.
    const existingCover = document.getElementById('ve-hop-cover');
    if (existingCover) {
      // Give the iframe a tick to start painting before lifting the cover
      setTimeout(() => existingCover.remove(), 60);
      clearTimeout(window._veHopCoverTimer);
    }

    // (zip0123) Right-to-left swipe gesture to close E (mirrors V).
    //
    // PREVIOUS BUG (zip0122): catcher was a child of v2host, but video.js
    // calls `host.innerHTML = ''` every time the player re-mounts (segment
    // switch, start/dur change, etc.). That wiped the catcher.
    //
    // FIX: catcher is a child of the overlay, position:absolute, with
    // geometry tracked from v2host via ResizeObserver. This way it survives
    // any v2host content rebuild.
    const v2host = overlay.querySelector('#v2host');
    if (v2host && !overlay.querySelector('#ve-swipe-catcher')) {
      const catcher = document.createElement('div');
      catcher.id = 've-swipe-catcher';
      catcher.style.cssText =
        'position:absolute;z-index:50;background:transparent;'
        + 'pointer-events:auto;touch-action:pan-y;';
      overlay.appendChild(catcher);

      function syncCatcherGeometry() {
        if (!document.body.contains(v2host)) return;
        const r = v2host.getBoundingClientRect();
        // overlay is position:fixed inset:0, so position:absolute inside it
        // uses overlay top-left (= viewport 0,0) as origin.
        catcher.style.left   = r.left + 'px';
        catcher.style.top    = r.top + 'px';
        catcher.style.width  = r.width + 'px';
        catcher.style.height = r.height + 'px';
      }
      syncCatcherGeometry();
      const ro = new ResizeObserver(syncCatcherGeometry);
      ro.observe(v2host);
      window.addEventListener('resize', syncCatcherGeometry);
      overlay._veSwipeCleanup = () => {
        try { ro.disconnect(); } catch(_) {}
        window.removeEventListener('resize', syncCatcherGeometry);
      };

      let sStart = null;
      catcher.addEventListener('pointerdown', e => {
        sStart = { x: e.clientX, y: e.clientY, t: Date.now() };
      }, true);
      catcher.addEventListener('pointerup', e => {
        if (!sStart) return;
        const dx = e.clientX - sStart.x;
        const dy = e.clientY - sStart.y;
        const ms = Date.now() - sStart.t;
        sStart = null;
        // Right→left swipe: close E and return to G or T (existing close
        // path via v2close → onVEClose handles destination via _cameFromGrid).
        if (dx < -40 && Math.abs(dy) < Math.abs(dx) && ms < 800) {
          _veCloseToTable = !_cameFromGrid;
          window._veGoToGridAfterClose = _cameFromGrid;
          _veTargetAfterClose = _brIdx;
          const cb = overlay.querySelector('#v2close');
          if (cb) cb.click();
          return;
        }
        // Plain tap / non-swipe: re-issue click on v2host so existing
        // Ctrl+click-to-add-segment still works (the catcher is a sibling
        // of v2host now, not a child, so events don't bubble through).
        if (e.ctrlKey && Math.abs(dx) < 10 && Math.abs(dy) < 10 && ms < 400) {
          // Compute click coords inside v2host
          const r = v2host.getBoundingClientRect();
          const inX = e.clientX - r.left;
          const inY = e.clientY - r.top;
          // Find element at that point inside v2host (the iframe usually)
          // and dispatch a synthetic Ctrl+click on v2host so video.js's
          // host.click handler fires.
          const evt = new MouseEvent('click', {
            bubbles: true, cancelable: true, view: window,
            clientX: e.clientX, clientY: e.clientY,
            ctrlKey: true, button: 0
          });
          v2host.dispatchEvent(evt);
        }
      }, true);
      catcher.addEventListener('pointercancel', () => { sStart = null; }, true);

      // (zip0131) Forward dblclick from catcher to v2host so the new
      // double-click-to-mark-segment workflow works. Without this, the
      // catcher swallows dblclick events because it sits on top of v2host.
      catcher.addEventListener('dblclick', e => {
        e.preventDefault(); e.stopPropagation();
        const evt = new MouseEvent('dblclick', {
          bubbles: true, cancelable: true, view: window,
          clientX: e.clientX, clientY: e.clientY,
          ctrlKey: e.ctrlKey, button: 0
        });
        v2host.dispatchEvent(evt);
      }, true);
    }

    // Get VideoEditor's own save/close buttons
    const v2save  = overlay.querySelector('#v2save');
    const v2close = overlay.querySelector('#v2close');

    // When VideoEditor closes (save or close), save VE fields then reopen Browse
    function onVEClose() {
      saveVEFields();
      save();
      document.removeEventListener('keydown', veKeyHandler, true);
      document.removeEventListener('keydown', _veEarlyClaimKeyHandler, true);
      _veActiveKeyHandler = null;
      // (zip0123) Clean up swipe-catcher's resize observer + window listener
      if (overlay && typeof overlay._veSwipeCleanup === 'function') {
        try { overlay._veSwipeCleanup(); } catch(_) {}
        overlay._veSwipeCleanup = null;
      }
      const closeToTable = _veCloseToTable;
      const goToGrid = window._veGoToGridAfterClose;
      const goToNextE = _veGoToNextE;
      const openAnnotate = _veOpenAnnotateAfterClose;
      window._veGoToGridAfterClose = false;
      _veCloseToTable = false;
      _veGoToNextE = false;
      _veOpenAnnotateAfterClose = false;
      // (dev0355) If the Annotate dock is open beside E (opened via A), persist
      // its edits before E tears down or hops — Esc/T/G claim the key before the
      // Annotate handler can save, so do it here for every close path.
      const _dockOpen = document.getElementById('browseOverlay').style.display === 'flex';
      if (_dockOpen && typeof brSave === 'function') brSave();
      setTimeout(() => {
        // (zip0127) N/J in E: stay in E, hop to the next/prev row.
        // (zip0185) Now routes via openEditorForRow so non-video rows land
        // in Xe (text) or Ie (image) instead of being skipped.
        if (goToNextE && _veTargetAfterClose !== null) {
          const target = _veTargetAfterClose;
          _veTargetAfterClose = null;
          if (target >= 0 && target < _brRows.length) {
            _brIdx = target;
            // (dev0355) Keep the Annotate dock pinned to the hopped-to row.
            if (_dockOpen) brShow(target);
            const di = _brRows[target];
            const row = data[di];
            if (row) {
              // (zip0133) Cover the screen so T doesn't flash through.
              if (typeof window._veShowHopCover === 'function') window._veShowHopCover();
              if (typeof window.openEditorForRow === 'function') {
                window.openEditorForRow(row);
                return;
              }
              if (window.openVideoEditor && isVideoRow(row)) {
                window.openVideoEditor(row);
                return;
              }
            }
          }
          // Fallthrough: row missing/invalid, return to T as a safe default.
        }
        if (goToGrid) {
          // G pressed in E — return to Grid (same as how G hotkey works at top level)
          document.getElementById('browseOverlay').style.display = 'none';
          document.getElementById('wrap').style.marginRight = '';
          brClearMedia();
          if (typeof gridShow === 'function') gridShow();
          return;
        }
        if (closeToTable) {
          // Esc or T pressed — close E and Annotate, return to T view with row focused.
          document.getElementById('browseOverlay').style.display = 'none';
          document.getElementById('wrap').style.marginRight = '';
          brClearMedia();
          // Restore table focus at the same row.
          if (_brRows.length > 0) {
            const di = _brRows[_brIdx];
            const vi = sortedIdx ? sortedIdx.indexOf(di) : di;
            if (vi >= 0) {
              focus = { r: vi, c: 0 };
              pending = null;
            }
          }
          render();
          // Scroll the focused row into view (otherwise focus is set in DOM
          // but invisible if the row was previously off-screen).
          // (dev0329) Windowed table: scroll the focus row into the window.
          if (focus !== null && typeof _tScrollRowIntoView === 'function') {
            _tScrollRowIntoView(focus.r);
          }
        } else if (openAnnotate) {
          // A was pressed in E — explicit request to open Annotate on _brIdx.
          // (zip0130) This branch now requires the explicit flag. Other close
          // paths (video.js's ArrowUp/Down hop, swipe, X button click without
          // intent, save button) fall to the safe-default T-return below.
          const target = _veTargetAfterClose !== null ? _veTargetAfterClose : _brIdx;
          _veTargetAfterClose = null;
          _brIdx = target;
          document.getElementById('browseOverlay').style.display = 'flex';
          brShow(_brIdx);
          setTimeout(() => {
            const chipInput = document.querySelector('#brTagChips input');
            if (chipInput) chipInput.focus();
            else { const el = document.getElementById('brt1'); if (el) el.focus(); }
          }, 60);
        } else {
          // (zip0130) Default: close Annotate (if open) and return to T.
          // Reached when video.js internally closes E via ArrowUp/ArrowDown,
          // when E's own X button is clicked, or any other close that didn't
          // explicitly opt in to Annotate or Grid. Treats this as a clean
          // "return to source" — no surprise overlays.
          document.getElementById('browseOverlay').style.display = 'none';
          document.getElementById('wrap').style.marginRight = '';
          brClearMedia();
          if (_brRows.length > 0) {
            const idx = _veTargetAfterClose !== null && _veTargetAfterClose >= 0
              ? Math.min(_veTargetAfterClose, _brRows.length - 1) : _brIdx;
            const di = _brRows[idx];
            const vi = sortedIdx ? sortedIdx.indexOf(di) : di;
            if (vi >= 0) { focus = { r: vi, c: 0 }; pending = null; }
          }
          _veTargetAfterClose = null;
          render();
          // (dev0329) Windowed table: scroll the focus row into the window.
          if (focus !== null && typeof _tScrollRowIntoView === 'function') {
            _tScrollRowIntoView(focus.r);
          }
        }
      }, 80);
    }

    // Watch for VideoEditor overlay being removed (handles Escape key path)
    let _veCloseFired = false;
    function fireOnVEClose() {
      if (_veCloseFired) return; _veCloseFired = true;
      onVEClose();
    }
    if (v2save)  v2save.addEventListener('click',  () => setTimeout(fireOnVEClose, 120));
    if (v2close) v2close.addEventListener('click', () => setTimeout(fireOnVEClose, 120));

    const observer = new MutationObserver(() => {
      if (!document.getElementById('video-editor-overlay')) {
        observer.disconnect();
        setTimeout(fireOnVEClose, 30);
      }
    });
    observer.observe(document.body, { childList: true });
    } catch (err) {
      // (zip0119) Surface failures instead of silently aborting. If the post-
      // open setup throws, the keydown handler never installs and hotkeys
      // appear broken. Show the error so it's noticed and fixed.
      console.error('[runVEPostOpenSetup] failed:', err);
      if (typeof toast === 'function') toast('E setup error: ' + err.message, 3000);
    }
  }, 80);
}

// ── Ensure brOpenVideoEditorWithFields runs whenever E is opened, regardless
//    of entry path (E hotkey from T, double-click in grid, dblclick in T tags
//    cell, etc.). Without this, my veKeyHandler isn't registered and ANJSMC
//    don't work. T worked previously only because video.js has its own T
//    handler in handleKey().
//
//    We monkey-patch window.openVideoEditor: the original is called as before,
//    then we run the post-open setup that brOpenVideoEditorWithFields used to
//    duplicate. Cleanest centralization without changing every call site.
//
//    KEY ORDERING: video.js's handleKey is registered synchronously inside
//    origOpen(), so it would naturally win the capture-phase race. To make
//    OUR handler win for the keys we care about (Esc, A, N, J, S, M, C, ←/→
//    arrows for speed), we install an "early claim" handler BEFORE calling
//    origOpen(). The claim handler runs first; for keys we own, it
//    stopImmediatePropagation()s so video.js's handler never sees them.
//    For keys we don't own (Tab/Ctrl+S), it returns without interfering,
//    and video.js's handler continues working.

// Module-level "active veKeyHandler" pointer — the early claim handler
// forwards to whatever the latest veKeyHandler is (assigned after the
// post-open setup runs).
// (zip0131) Exposed on window so video.js can detect that index.html will
// handle ArrowUp/ArrowDown and bow out of its own legacy handler.
let _veActiveKeyHandler = null;
Object.defineProperty(window, '_veActiveKeyHandler', { get: () => _veActiveKeyHandler });

function _veEarlyClaimKeyHandler(e) {
  if (!_veActiveKeyHandler) return;
  // Only intercept keys that veKeyHandler genuinely owns. video.js's
  // handleKey owns Tab/Ctrl+S — leave those alone.
  // (zip0123: added Space; zip0130: added Delete; zip0131: added ArrowUp/Down
  //  for filter-aware row navigation as N/J aliases.)
  const k = e.key;
  const isOurEsc   = k === 'Escape' && !e.ctrlKey;
  const isOurArrow = (k === 'ArrowLeft' || k === 'ArrowRight'
                   || k === 'ArrowUp'   || k === 'ArrowDown');
  const isOurSpace = (k === ' ' || k === 'Spacebar') && !e.ctrlKey && !e.altKey && !e.metaKey;
  const isOurDel   = (k === 'Delete') && !e.ctrlKey && !e.altKey && !e.metaKey;
  const isOurLetter = !e.ctrlKey && !e.metaKey && !e.altKey
    && (k === 't' || k === 'T' || k === 'g' || k === 'G' ||
        k === 'a' || k === 'A' || k === 'n' || k === 'N' ||
        k === 'j' || k === 'J' || k === 's' || k === 'S' ||
        k === 'm' || k === 'M' || k === 'c' || k === 'C');
  if (!isOurEsc && !isOurArrow && !isOurSpace && !isOurDel && !isOurLetter) return;

  // Don't claim when focus is in an input — let normal text-edit keys work,
  // including Esc inside a comment popup (which video.js handles separately).
  const ae = document.activeElement;
  const inInput = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT');
  // Esc still goes through veKeyHandler regardless — it explicitly checks for
  // the comment popup itself.
  if (inInput && !isOurEsc) return;

  // Hand off to veKeyHandler and block other capture-phase listeners.
  e.stopImmediatePropagation();
  _veActiveKeyHandler(e);
}

(function wrapOpenVideoEditor() {
  function tryWrap() {
    if (typeof window.openVideoEditor !== 'function') {
      setTimeout(tryWrap, 50);
      return;
    }
    if (window._openVEWrapped) return;
    window._openVEWrapped = true;
    const origOpen = window.openVideoEditor;
    window.openVideoEditor = function (row) {
      // (zip0122) Update last-record memory
      if (row && row.UID && typeof window.setLastUID === 'function') {
        window.setLastUID(row.UID);
      }
      // Install the early claim BEFORE origOpen so it captures keys ahead
      // of video.js's handleKey registration.
      document.addEventListener('keydown', _veEarlyClaimKeyHandler, true);
      origOpen(row);
      // Find the row's data-index so the post-open setup can populate _brIdx etc.
      const di = data.indexOf(row);
      if (di < 0) return;
      // If _brRows is empty (entered E directly from T without going through
      // Annotate first), seed it with the visible-rows window so N/J navigation
      // works against the current sort/filter.
      if (!_brRows.length || _brRows.indexOf(di) < 0) {
        _brRows = brGetVisibleRows();
        const fi = _brRows.indexOf(di);
        _brIdx = fi >= 0 ? fi : 0;
      } else {
        _brIdx = _brRows.indexOf(di);
      }
      // Now run the standard E post-open setup (registers veKeyHandler,
      // injects classification fields, attaches close handlers, etc.).
      runVEPostOpenSetup(di);
    };
  }
  tryWrap();
})();

// (zip0122) Wrap closeDictionary so returning from D restores focus to the
// row whose UID is in _lastUID. The wrapping is deferred until tags.js has
// installed window.closeDictionary.
(function wrapCloseDictionary() {
  function tryWrap() {
    if (typeof window.closeDictionary !== 'function') {
      setTimeout(tryWrap, 80);
      return;
    }
    if (window._closeDictWrapped) return;
    window._closeDictWrapped = true;
    const origClose = window.closeDictionary;
    window.closeDictionary = function () {
      origClose.apply(this, arguments);
      // After dict is gone, restore focus to last UID
      setTimeout(() => {
        if (typeof window._restoreFocusToLastUID === 'function') {
          window._restoreFocusToLastUID();
        }
      }, 30);
    };
  }
  tryWrap();
})();

// Browse field order for Tab cycling
const BR_FIELDS = ['brt1','brt2','brn1','brn2','brn3','brComment','brVal','brSave','brPrev','brNext','brClose'];

function brFocusField(id) {
  const el = document.getElementById(id);
  if (el && !el.disabled && el.style.display !== 'none') { el.focus(); return true; }
  return false;
}

// (dev0357) Universal "Esc dismisses just the Annotate dock" — for EVERY editor
// (Ev video, Xe text/weblink, Ie image). When the Annotate dock is open beside
// an editor, the first Esc saves + hides ONLY the dock and leaves the editor
// open (a second Esc then closes the editor). Registered at load (capture) so it
// runs before the editors' own open-time Esc handlers and before the Annotate-
// mode handler below. When NO editor is open (plain Annotate panel reached from
// T), it bails so that screen keeps its own Esc=close behavior.
function _dockEscDismiss(e) {
  if (e.key !== 'Escape' || e.ctrlKey || e.altKey || e.metaKey) return;
  const dock = document.getElementById('browseOverlay');
  if (!dock || dock.style.display !== 'flex') return;
  const editorOpen = !!document.getElementById('video-editor-overlay')
    || !!document.getElementById('textEditorOverlay')
    || document.getElementById('gridFullscreen')?.style.display === 'flex';
  if (!editorOpen) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (typeof brSave === 'function') brSave();
  dock.style.display = 'none';
  const wrap = document.getElementById('wrap');
  if (wrap) wrap.style.marginRight = '';   // dock gone → table can use full width on return
}
document.addEventListener('keydown', _dockEscDismiss, true);

// Keyboard in Annotate mode
document.addEventListener('keydown', e => {
  if (document.getElementById('browseOverlay').style.display !== 'flex') return;

  const tag = document.activeElement && document.activeElement.tagName;
  const inField = (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');

  // Alt+L = toggle dict match mode
  if (e.altKey && !e.ctrlKey && (e.key==='l'||e.key==='L')) {
    e.preventDefault();
    _dictMatchMode = _dictMatchMode==='anywhere' ? 'start' : 'anywhere';
    updateDictBtn();
    toast('Lookup: '+_dictMatchMode, 1000);
    return;
  }
  
  // Alt+N = next row, Alt+J = previous row
  if (e.altKey && !e.ctrlKey) {
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); brSave(); if (_brIdx < _brRows.length-1) brShow(_brIdx+1); return; }
    if (e.key === 'j' || e.key === 'J') { e.preventDefault(); brSave(); if (_brIdx > 0) brShow(_brIdx-1); return; }
  }

  // Ctrl+S always saves
  if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); brSave(); return; }

  // Escape — save and close
  if (e.key === 'Escape') {
    brSave(); brClose(); return;
  }

  if (inField) {
    // Tab / Shift+Tab cycles through fields
    if (e.key === 'Tab') {
      e.preventDefault();
      const ids = BR_FIELDS.filter(id => {
        const el = document.getElementById(id);
        return el && el.offsetParent !== null;
      });
      const cur = document.activeElement && document.activeElement.id;
      const ci = ids.indexOf(cur);
      const next = e.shiftKey
        ? ids[(ci - 1 + ids.length) % ids.length]
        : ids[(ci + 1) % ids.length];
      brFocusField(next);
    }
    return;
  }

  // When NOT in a field:
  if (!e.ctrlKey && !e.altKey) {
    const k = e.key.toUpperCase();
    // H A L O → set t1 quickly (A won't conflict — inField=false means no input focused)
    if (k === 'H' || k === 'L' || k === 'O') {
      e.preventDefault();
      document.getElementById('brt1').value = k;
      document.getElementById('brt1').dispatchEvent(new Event('change'));
      document.getElementById('brt2').dispatchEvent(new Event('input'));
      toast('t1 = '+k, 700);
      setTimeout(() => brFocusField('brt2'), 30);
      return;
    }
    // T → focus t1
    if (k === 'T') { e.preventDefault(); brFocusField('brt1'); return; }
    // C → focus comment
    if (k === 'C') { e.preventDefault(); brFocusField('brComment'); return; }
    // Space or Enter → save + advance
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault(); brSave();
      if (_brIdx < _brRows.length - 1) brShow(_brIdx + 1);
      return;
    }
    // Arrow keys ← → also navigate (Up/Down handled by table-level handler which syncs annotate)
    if (e.key === 'ArrowLeft')  { e.preventDefault(); brSave(); if (_brIdx > 0) brShow(_brIdx-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); brSave(); if (_brIdx < _brRows.length-1) brShow(_brIdx+1); return; }
    // Tab when no field focused → jump to t1
    if (e.key === 'Tab') { e.preventDefault(); brFocusField('brt1'); return; }
  }
});
function toast(msg, ms, opts) {
  const t=document.getElementById('toast'); if(!t) return;
  // (dev1294) #toast lives in #rotateWrap, a fixed box = its own stacking layer, so the
  // body-level overlays (Xe 35000, Xs 36000) covered every toast. While one is up the
  // toast moves to body (top of everything); otherwise it goes home so it rotates with G.
  try {
    const _rw = document.getElementById('rotateWrap');
    const _ov = [...document.body.children].some(c => c !== _rw && c !== t
      && getComputedStyle(c).display !== 'none' && (parseInt(getComputedStyle(c).zIndex, 10) || 0) > 1000);
    if (_ov && t.parentNode !== document.body) document.body.appendChild(t);
    else if (!_ov && _rw && t.parentNode !== _rw) _rw.appendChild(t);
  } catch (_) {}
  t.textContent=msg;
  // (dev0351) Optional positioning. Default = the screen-centered CSS. With
  // opts.aboveEl, sit ~30px above that element's TOP edge, horizontally centered
  // on it (the G size/zoom toasts use this so they don't cover the grid middle).
  t.style.right = '';
  if (opts && opts.corner) {
    // (dev1455) A short note at the lower right, clear of the version and UID badges.
    t.style.left = 'auto'; t.style.right = '14px'; t.style.top = 'auto'; t.style.bottom = '44px';
    t.style.transform = 'none';
  } else if (opts && opts.atXY) {
    // (dev0373) Position the toast at a specific point (e.g. under the mouse / on the
    // grid cell just clicked), centered just above it and clamped into the viewport.
    t.style.left = Math.max(70, Math.min(window.innerWidth - 70, opts.atXY.x)) + 'px';
    t.style.top  = Math.max(8, opts.atXY.y - 38) + 'px';
    t.style.bottom = 'auto';
    t.style.transform = 'translate(-50%,0)';
  } else if (opts && opts.aboveEl) {
    const r = opts.aboveEl.getBoundingClientRect();
    t.style.left = (r.left + r.width/2) + 'px';
    t.style.top  = Math.max(8, r.top - 30) + 'px';
    t.style.bottom = 'auto';
    t.style.transform = 'translate(-50%,0)';
  } else {
    t.style.left=''; t.style.top=''; t.style.bottom=''; t.style.transform='';
  }
  t.style.display='block'; clearTimeout(t._tid); t._tid=setTimeout(()=>{t.style.display='none';},ms||3000);
}
function escH(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

// Help modal — two-page system
const PHYLA_DATA = [
  // [phylum, meaning, common, features, count, extinct?]
  ['Agmata','Fragmented','—','Calcareous conical shells','5 species',true],
  ['Annelida','Little ring','Segmented worms','Multiple circular segments','22,000+',false],
  ['Arthropoda','Jointed foot','Arthropods','Segmented bodies, jointed limbs, chitin exoskeleton','1,250,000+',false],
  ['Brachiopoda','Arm foot','Lampshells','Lophophore and pedicle','300–500 extant; 12,000+ extinct',false],
  ['Bryozoa','Moss animals','Moss animals, sea mats','Lophophore, no pedicle, ciliated tentacles','6,000',false],
  ['Chaetognatha','Longhair jaw','Arrow worms','Chitinous spines either side of head, fins','~100',false],
  ['Chordata','With a cord','Chordates','Hollow dorsal nerve cord, notochord, pharyngeal slits','~55,000+',false],
  ['Cnidaria','Stinging nettle','Cnidarians','Nematocysts (stinging cells)','~16,000',false],
  ['Ctenophora','Comb bearer','Comb jellies','Eight comb rows of fused cilia','~100–150',false],
  ['Cycliophora','Wheel carrying','—','Circular mouth surrounded by small cilia, sac-like bodies','3+',false],
  ['Dicyemida','Lozenge animal','—','Single axial celled endoparasites, surrounded by ciliated cells','100+',false],
  ['Echinodermata','Spiny skin','Echinoderms','Fivefold radial symmetry, mesodermal calcified spines','~7,500',false],
  ['Entoprocta','Inside anus','Goblet worms','Anus inside ring of cilia','~150',false],
  ['Gastrotricha','Hairy stomach','Hairybellies','Two terminal adhesive tubes','~690',false],
  ['Gnathostomulida','Jaw orifice','Jaw worms','Tiny worms related to rotifers, no body cavity','~100',false],
  ['Hemichordata','Half cord','Acorn worms','Stomochord in collar, pharyngeal slits','~130',false],
  ['Kinorhyncha','Motion snout','Mud dragons','Eleven segments, each with a dorsal plate','~150',false],
  ['Loricifera','Armour bearer','Brush heads','Umbrella-like scales at each end','~122',false],
  ['Micrognathozoa','Tiny jaw animals','—','Accordion-like extensible thorax','2',false],
  ['Mollusca','Soft','Mollusks','Muscular foot and mantle round shell','85,000+',false],
  ['Monoblastozoa','One sprout animals','—','Dense ciliated, distinct anterior/posterior','1',false],
  ['Nematoda','Thread like','Roundworms','Round cross section, keratin cuticle','25,000',false],
  ['Nematomorpha','Thread form','Horsehair worms','Long, thin parasitic worms related to nematodes','~320',false],
  ['Nemertea','A sea nymph','Ribbon worms','Unsegmented worms with proboscis in rhynchocoel','~1,200',false],
  ['Onychophora','Claw bearer','Velvet worms','Worm-like with legs tipped by chitinous claws','~200',false],
  ['Orthonectida','Straight swimmer','—','Parasitic, microscopic, simple, wormlike','20',false],
  ['Petalonamae','Shaped like leaves','—','Extinct Ediacaran frondomorphs','3 classes',true],
  ['Phoronida','Zeus\'s mistress','Horseshoe worms','U-shaped gut','11',false],
  ['Placozoa','Plate animals','Trichoplaxes','Two ciliated cell layers, amoeboid fiber cells between','4+',false],
  ['Platyhelminthes','Flat worm','Flatworms','Flattened worms, no body cavity, many parasitic','~29,500',false],
  ['Porifera','Pore bearer','Sponges','Perforated interior wall, simplest known animals','10,800',false],
  ['Priapulida','Little Priapus','Penis worms','Penis-shaped worms','~20',false],
  ['Proarticulata','Before articulates','—','Extinct Ediacaran, display glide symmetry','3 classes',true],
  ['Rotifera','Wheel bearer','Rotifers','Anterior crown of cilia','~3,500',false],
  ['Saccorhytida','Pocket + wrinkle','—','Spherical body, prominent mouth, 8 openings around body','2 species',true],
  ['Tardigrada','Slow step','Water bears, moss piglets','Microscopic arthropod relatives, four segmented body','1,000',false],
  ['Trilobozoa','Three-lobed animal','Trilobozoans','Tricentric symmetry, all Ediacaran','18 genera',true],
  ['Vetulicolia','Ancient dweller','Vetulicolians','Two-part body, possible chordate subphylum','15 species',true],
  ['Xenacoelomorpha','Strange hollow form','Xenacoelomorphs','Small simple bilateral animals, lacking gut cavity or anus','400+',false],
];

let _helpPage = 0;
// HELP_PAGES is declared further down (zip0154 rewrite) along with HELP_DATA.

function buildPhylaTable() {
  const tbody = document.getElementById('phylaTableBody');
  if (!tbody || tbody.children.length > 0) return; // already built
  PHYLA_DATA.forEach((row, i) => {
    const [phylum, meaning, common, features, count, extinct] = row;
    const tr = document.createElement('tr');
    tr.style.cssText = 'border-bottom:1px solid #1a1a2e;'+(extinct?'font-style:italic;opacity:0.75;':'');
    tr.innerHTML =
      '<td style="padding:4px 10px;color:'+(extinct?'#888':'#8ef')+';white-space:nowrap;font-weight:bold;">'+escH(phylum)+(extinct?' †':'')+'</td>'
      +'<td style="padding:4px 10px;color:#aaa;">'+escH(meaning)+'</td>'
      +'<td style="padding:4px 10px;color:#ccc;white-space:nowrap;">'+escH(common)+'</td>'
      +'<td style="padding:4px 10px;color:#999;max-width:300px;">'+escH(features)+'</td>'
      +'<td style="padding:4px 10px;color:#8a8;text-align:right;white-space:nowrap;">'+escH(count)+'</td>';
    tbody.appendChild(tr);
    tr.style.background = i % 2 === 0 ? '#0a0a1a' : '#0d0d1e';
  });
}

// ── (zip0154) Help system rewrite ────────────────────────────────────────────
// Two help screens — Hd (developer, page 0 + taxonomy on page 1) and Hu
// (user, page 2). Both render from the same HELP_DATA structure, which is
// also the source for the "⬇ Download" button (rich-text export with
// dev-only commands bolded). User mode opens directly to Hu and hides the
// other pages from navigation.
// Version string is set in index.html (single source of truth — see zip0217).
// Fallback 'dev0000' only fires if index.html's version script failed to run,
// which would itself be a bug worth surfacing in the badge/filename.
var HELP_VERSION_STR = (typeof window !== 'undefined' && window.HELP_VERSION_STR) ? window.HELP_VERSION_STR : 'dev0000';

const HELP_DATA = [
  // ─── MOBILE BASICS (Hum only) ───────────────────────────────────────
  // (dev0264) Mobile-only orientation. Hidden from Hd and Hu via
  // mobileOnly:true. Shown at the top of Hum so a phone user can find
  // their way around without ever needing a keyboard.
  { id: 'MOBILE', title: 'Getting started on your phone', devOnly: false, mobileOnly: true,
    desc: 'SeeAndLearn on a phone is touch-first. You will mostly use the Grid (G) plus the fullscreen viewers (V / Xs / Q). Everything below is reachable without a keyboard.',
    sections: [
      { name: 'Top-of-screen controls', items: [
        { key: 'Tap ☰ (top-left)',     desc: 'Opens the menu — Help, Settings, Slideshow.',          dev: false },
        { key: 'Tap C button',         desc: 'Switch to a different saved grid layout (Collection).', dev: false },
        { key: 'Tap ? Help button',    desc: 'Reopen this help at any time.',                        dev: false },
      ]},
      { name: 'Inside the Grid', items: [
        { key: 'Tap a cell',           desc: 'Play / pause the video in that cell.',                 dev: false },
        { key: 'Swipe → on a cell',    desc: 'Open that cell fullscreen (video, image, text, quiz).', dev: false },
        { key: 'Swipe ← on a cell',    desc: 'Toggle the video in that cell play/pause.',            dev: false },
      ]},
      { name: 'Inside fullscreen view', items: [
        { key: 'Swipe ← (from edge)',  desc: 'Close the viewer and return to the Grid.',             dev: false },
        { key: 'Tap ✕ button',         desc: 'Close the viewer and return to the Grid.',             dev: false },
        { key: 'Pinch / pan (images)', desc: 'Zoom and pan around an image.',                        dev: false },
        { key: 'Tap bottom-bar icons', desc: 'Play, pause, set loop points in the video player (V).', dev: false },
        { key: 'Tap an answer (quiz)', desc: 'Submit your answer in a quiz cell (Q).',               dev: false },
      ]}
    ]
  },

  // ─── GLOBAL ─────────────────────────────────────────────────────────
  { id: 'GLOBAL', title: 'Global — works from any screen', devOnly: false,
    desc: 'Single-letter hotkeys fire when no input/editable has focus. Esc universally defocuses (blurs text fields; deselects focused row in T) — it no longer closes any screen.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: 'H',       desc: 'Toggle Help (works everywhere)',               dev: false },
        { key: 'G',       desc: 'Open Grid (G)',                                dev: false },
        { key: 'C',       desc: 'Open Collection picker (C)',                   dev: false },
        { key: 'V',       desc: 'View focused row fullscreen — video/image/quiz/text', dev: false },
        { key: 'T',       desc: 'Return to Table (saves open E screen first)', dev: true  },
        { key: 'E',       desc: 'Open Editor (Ev/Xe/Ie) for focused T row; selects row 1 if none focused', dev: true },
        { key: 'Ctrl+E',  desc: 'Edit the saved transcript of the focused YouTube row, wherever the mouse is (plain e with the mouse over ftext opens its ftext)', dev: true },
        { key: 'A',       desc: 'Open Annotate panel (A)',                     dev: true  },
        { key: 'D',       desc: 'Open Dictionary on focused row\'s first tag', dev: true  },
        { key: 'm / ⇧M',  desc: 'T: open Mark4Grid chooser (digits pick size: 3/4/9 direct, 1 cycles 12/16/17/19, 2 cycles 25/27) · Shift+M fills from focused row, landscape or portrait', dev: true },
        { key: 'F',       desc: 'Toggle row filter (T view)',                  dev: true  },
        { key: 'W / L',   desc: 'Smart clipboard import — add rows from pasted URLs', dev: true },
        { key: 'Esc',     desc: 'Defocus text / deselect row. Does NOT close any screen.', dev: false },
      ]}
    ]
  },

  // ─── T — TABLE ──────────────────────────────────────────────────────
  { id: 'T', title: 'T — Table (Master Data Editor)', devOnly: true,
    desc: 'Every row = one content item (video, image, text slide, or quiz). Tags drive the Annotate (A) lookup. Open Ev, Xe, or Ie from here with the E key.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: 'E',                desc: 'Open Editor for focused row (Ev/Xe/Ie by type); row 1 if none focused', dev: true },
        { key: 'A',                desc: 'Open Annotate panel',              dev: true },
        { key: 'G',                desc: 'Open Grid',                        dev: true },
        { key: 'V',                desc: 'View focused row fullscreen',       dev: true },
        { key: 'F',                desc: 'Toggle filter',                    dev: true },
        { key: '↑ ↓',              desc: 'Move focus between rows',          dev: true },
        { key: 'Enter',            desc: 'Commit cell edit, move down',       dev: true },
        { key: 'Tab / Shift+Tab',  desc: 'Commit and move right / left',      dev: true },
        { key: 'Del / Backspace',  desc: 'Clear focused cell',               dev: true },
        { key: 'A  or  Ctrl+I',    desc: 'Preview focused row (video/image/slide) — Space=play/pause, Esc=close', dev: true },
        { key: 'Esc',              desc: 'Deselect focused row',             dev: true },
      ]},
      { name: 'Mouse', items: [
        { key: 'Click cell',            desc: 'Focus cell',                             dev: true },
        { key: 'Double-click cell',     desc: 'Edit cell (text, link, etc.)',           dev: true },
        { key: 'Shift+click (col)',     desc: 'Range select → bulk-set value',          dev: true },
        { key: 'R-click tag chip',      desc: 'Copy this tag (flashes) for a subsequent R-click paste', dev: true },
        { key: 'Ctrl+R-click tag chip', desc: 'Delete this tag from the row',           dev: true },
        { key: 'R-click tag cell',      desc: 'Paste copied tag to this row (if one copied)', dev: true },
        { key: 'Double-click tag cell', desc: 'Open Annotate panel on this row',       dev: true },
      ]}
    ]
  },

  // ─── G / Gu — GRID ──────────────────────────────────────────────────
  { id: 'G', title: 'G / Gu — Grid', devOnly: false,
    desc: 'N×N grid (N = 2–5). Cell slots come from row.cell (dev) or the active Collection config (user). Videos play muted in G; row Mute flag applies in fullscreen V.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: '2 / 3 / 4 / 5', desc: 'Resize grid to 2×2 / 3×3 / 4×4 / 5×5', dev: false },
        { key: 'G',             desc: 'Open hovered cell\'s video link in a new tab', dev: false },
        // (dev0702) Bare C has opened the Collection/Config screen since dev0376
        // — captions moved to Shift+C. The old row said the opposite, which the
        // context panel showed right next to the registry's correct Shift+C row.
        // (dev0704) The pair is SWAPPED in user mode — captions are what a viewer
        // reaches for, so they get the unshifted key there.
        { key: 'C',             desc: 'Dev: open the Collection / Config screen (Shift+C toggles captions). User mode: c shows/hides captions, Shift+C picks another grid.', dev: false },
        { key: 'V',             desc: 'View cell fullscreen',                    dev: false },
        { key: 'E',             desc: 'Open Editor for current cell (dev)',       dev: true  },
        { key: 'T',             desc: 'Return to Table',                         dev: true  },
        { key: 'Ctrl+Alt+G',    desc: 'Save current layout to c.json',           dev: true  },
      ]},
      { name: 'Mouse / Touch', items: [
        { key: 'Click cell',          desc: 'Play / pause video',                       dev: false },
        { key: 'Swipe → on cell',     desc: 'Open fullscreen viewer (V / Ie / Xs / Q)', dev: false },
        { key: 'Swipe ← on cell',     desc: 'Toggle play/pause video',                  dev: false },
        { key: 'Hold cell',           desc: 'Cut cell for swap (dev)',                   dev: true  },
        { key: 'Click another cell',  desc: 'Swap with cut cell (dev)',                  dev: true  },
        { key: 'Ctrl+click cell',     desc: 'Open Editor (Ev / Ie) (dev)',               dev: true  },
        { key: 'R-click cell',        desc: 'Context menu: T / V / E / D (dev)',         dev: true  },
        { key: 'Double-click text',   desc: 'Edit text slide (Xe) (dev)',                dev: true  },
        // (dev0703) The two on-screen buttons a Gu viewer actually has — the rest
        // of the grid chrome is hidden in user mode, so these plus Esc and the
        // cross-a-border swipe are the whole way out.
        { key: '⚙ Configs button',    desc: 'User mode: back to the Main Page (pick another grid, a saved view or a search). Dev/mobile-dev: the friendly grid picker.', dev: false },
        { key: '☰ button (top-left)', desc: 'User mode: the menu — Slideshow and Help',  dev: false },
      ]}
    ]
  },

  // ─── C / Cu — COLLECTION ────────────────────────────────────────────
  // (dev0703) Corrected against boot.js's actual C-screen handlers. The old rows
  // claimed double-click LOADED a config and that a swipe deleted one; neither
  // was true. C reuses the Table engine, so double-click is the Table's inline
  // CELL EDIT, and it is right-click (or Ctrl+click) that makes a config active
  // and jumps to G. There is no swipe handler on the C table at all.
  { id: 'C', title: 'C — Collection / Config (c.json)', devOnly: true,
    desc: 'Saved grid layouts, edited in the Table engine — every row is one config, every column one of its fields. Making one active is what decides which content fills each grid slot.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: 'Enter  or  M', desc: 'Make the selected config ACTIVE and jump to the Grid', dev: true },
        { key: 'G',      desc: 'Close C and go to the Grid',   dev: true },
        { key: 'T',      desc: 'Close C and return to the Table', dev: true },
        { key: 'Delete', desc: 'Delete the selected config',   dev: true },
        { key: 'E',      desc: 'With the ctxt / ss / pres column focused, edit THAT field in the HTML editor', dev: true },
        { key: 'Esc',    desc: 'Defocus — Esc does NOT close C; use T or G', dev: true },
      ]},
      { name: 'Mouse / Touch', items: [
        { key: 'Click a cell',        desc: 'Focus that cell',                     dev: true },
        { key: 'Double-click a cell', desc: 'Edit that cell inline (this is the config table — it edits the FIELD, it does not load the config)', dev: true },
        { key: 'R-click a row',       desc: 'Make THAT config active and go straight to the Grid — no need to focus it first', dev: true },
        { key: 'Ctrl+click a row',    desc: 'Same as right-click: make active and go to the Grid', dev: true },
      ]}
    ]
  },

  // ─── Cu — USER CONFIG PICKER ────────────────────────────────────────
  // (dev0703) The public-site 'c'. NOT the C table above: user mode opens a
  // friendly full-screen list (boot.js _showMobileCPicker) that floats over the
  // grid. Rendering the dev table there gave viewers a black screen (dev0571).
  { id: 'Cu', title: 'Cu — Choose a grid', devOnly: false,
    desc: 'The list of saved grids. Pick one and it fills the Grid behind this list.',
    sections: [
      { name: 'Mouse / Touch', items: [
        { key: 'Tap a grid',   desc: 'Load that grid and return to the Grid view', dev: false },
        { key: 'Swipe ←',      desc: 'Cancel — back to the Grid, nothing changed',  dev: false },
        { key: '✕ button',     desc: 'Cancel — back to the Grid, nothing changed',  dev: false },
      ]},
      { name: 'Hotkeys', items: [
        { key: 'C',   desc: 'Close this list again (C is a toggle)', dev: false },
        { key: 'Esc', desc: 'Cancel — back to the Grid, nothing changed',    dev: false },
      ]}
    ]
  },

  // ─── A — ANNOTATE ───────────────────────────────────────────────────
  { id: 'A', title: 'A — Annotate Panel', devOnly: true,
    desc: 'Right-side panel (340px) that shows and edits the metadata of the current T row. Auto-opens alongside Xe, Ev, and Ie. Navigation follows E screen arrow keys.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: '↑ ↓ (in E screen)', desc: 'Navigate rows — A follows automatically', dev: true },
        { key: 'Tab (in Ev)',        desc: 'Jump focus to A\'s first field; Tab again cycles A fields', dev: true },
        { key: 'Ctrl+S (in A field)', desc: 'Save Annotate row',                     dev: true },
      ]},
      { name: 'Mouse', items: [
        { key: 'Type in tag field',       desc: 'Add tags by name or species',      dev: true },
        { key: 'R-click tag chip (in A)', desc: 'Menu: Copy tag / Dictionary / Filter / Remove from row', dev: true },
        { key: '✕ close button',          desc: 'Close A panel',                    dev: true },
        { key: '← / → buttons',           desc: 'Previous / Next row in A',         dev: true },
      ]}
    ]
  },

  // ─── Ev — VIDEO EDITOR ──────────────────────────────────────────────
  { id: 'Ev', title: 'Ev — Video Editor', devOnly: true,
    desc: 'Trim videos into start+duration segments with optional labels. Layout: video + timeline on left, Segment Selection panel in middle, Annotate (A) on the right. Saves to row.VidRange + VidComment.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: 'Space',    desc: 'Play / Pause video',                      dev: true },
        { key: '← →',      desc: 'Step start time ±0.1s',                   dev: true },
        { key: '↑ ↓',      desc: 'Navigate to previous / next T row',       dev: true },
        { key: 'Tab',      desc: 'Focus first A field (or cycle in A)',      dev: true },
        { key: 'N / J',    desc: 'Next / Previous row (alias for ↑ ↓)',     dev: true },
        { key: 'M',        desc: 'Toggle mute (live session)',               dev: true },
        { key: 'S',        desc: 'Toggle Selected / Full playback',         dev: true },
        { key: 'C',        desc: 'Toggle closed captions',                  dev: true },
        { key: 'T',        desc: 'Save + return to Table',                  dev: true },
        { key: 'G',        desc: 'Save + go to Grid',                       dev: true },
        { key: 'Ctrl+S',   desc: 'Save current row',                        dev: true },
      ]},
      { name: 'Mouse', items: [
        { key: 'Click timeline',          desc: 'Scrub to position',                       dev: true },
        { key: 'Ctrl+click video',        desc: 'Add segment at current time',             dev: true },
        { key: 'Ctrl+click timeline band', desc: 'Delete segment',                         dev: true },
        { key: 'R-click segment tab',     desc: 'Rename / label segment',                 dev: true },
        { key: 'Swipe ← (Ev area)',       desc: 'Save + return to Table',                 dev: true },
      ]}
    ]
  },

  // ─── Xe — TEXT EDITOR ───────────────────────────────────────────────
  { id: 'Xe', title: 'Xe — HTML Text Editor', devOnly: true,
    desc: 'Rich-text editor for row.ftext. Auto-opens Annotate (A) on the right (340px). Arrows navigate rows. Autosaves ~1s after you stop typing (see the ✓ stamp in the header). Close: X button, Esc, or a FAST swipe-left anywhere.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: '↑ ↓',           desc: 'Navigate to previous / next T row (saves current first)', dev: true },
        { key: 'S',              desc: 'Slide preview (auto-saves first) — only when text not focused', dev: true },
        { key: 'Ctrl+B / I / U', desc: 'Bold / Italic / Underline',              dev: true },
        { key: 'Ctrl+S',         desc: 'Save + close',                           dev: true },
        { key: 'Shift+Enter',    desc: 'Insert collapsible section (▶…). Inside summary: line-break. Enter alone in summary: jump to body.', dev: true },
        { key: 'Esc',            desc: 'Defocus text editor (arrows then navigate rows)', dev: true },
      ]},
      { name: 'Mouse / Touch', items: [
        { key: 'Swipe → title bar',  desc: 'Auto-save + preview slide (Xs)',     dev: true },
        { key: 'FAST swipe ← anywhere', desc: 'Auto-save + close Xe (back to Grid/T). Must be quick — a slow ← drag still selects text.', dev: true },
        { key: '▶ Slide button',     desc: 'Auto-save + preview as Xs',          dev: true },
        { key: '✓ Save button',      desc: 'Save + close editor',                dev: true },
        { key: '✕ Close button',     desc: 'Close editor (unsaved changes lost)', dev: true },
        { key: 'Toolbar ▶… button',  desc: 'Insert empty collapsible section',   dev: true },
        { key: 'Toolbar 🖼 button',   desc: 'Insert image (UID or URL, size, alignment)', dev: true },
        { key: 'Dbl-click image',    desc: 'Edit image: size, alignment, source', dev: true },
      ]}
    ]
  },

  // ─── Ie — IMAGE EDITOR ──────────────────────────────────────────────
  { id: 'Ie', title: 'Ie — Image Editor (Ie)', devOnly: true,
    desc: 'Full-screen image view + Annotate panel. Reached via E key on an image row, or via arrow navigation in another E screen. Swipe-left to return to T.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: '↑ ↓',  desc: 'Navigate to previous / next T row',        dev: true },
        { key: 'T',    desc: 'Return to Table (closes image + A)',        dev: true },
      ]},
      { name: 'Mouse / Touch', items: [
        { key: 'Swipe ← on image', desc: 'Return to T (closes A too)',   dev: true },
        { key: 'Pinch / pan',      desc: 'Zoom and pan image',           dev: false },
        { key: '✕ Close button',   desc: 'Return to T',                  dev: true },
      ]}
    ]
  },

  // ─── V — VIDEO PLAYER (FULLSCREEN) ──────────────────────────────────
  { id: 'V', title: 'V — Video Player (Fullscreen)', devOnly: false,
    desc: 'Full-screen playback of row.VidRange segments in sequence. Mute controlled by row Mute flag; M toggles live for this session.',
    sections: [
      { name: 'Hotkeys', items: [
        { key: 'Space', desc: 'Play / Pause',                  dev: false },
        { key: '← →',   desc: 'Frame-step ±0.1s',              dev: false },
        { key: 'M',     desc: 'Mute toggle (live)',            dev: false },
        { key: 'A / B', desc: 'Set loop points',               dev: false },
        // (dev0667) User loops — saved in YOUR browser, listed on the menu's
        // "My Loops" tab. Nothing is written to the shared data file.
        { key: 'L',     desc: 'Save the current A→B as a named loop in "My Loops" (needs both points set)', dev: false },
        { key: 'V',     desc: 'Close (toggle with same key that opened)', dev: false },
        { key: 'T',     desc: 'Return to Table (dev)',         dev: true  },
      ]},
      { name: 'Mouse / Touch', items: [
        { key: 'Swipe ← on image', desc: 'Close → back to grid', dev: false },
        { key: 'Bottom bar buttons', desc: 'Play / Pause / loop controls', dev: false },
        { key: 'AB💾 button', desc: 'Save the current A→B as a loop in "My Loops" (same as L)', dev: false },
      ]}
    ]
  },

  // ─── Xs — TEXT SLIDE VIEWER ─────────────────────────────────────────
  { id: 'Xs', title: 'Xs — Text Slide (Fullscreen View)', devOnly: false,
    desc: 'Read-only fullscreen view of an HTML/text slide. Reached by swipe-right on a text cell in G/Gu, or by the Slide button / swipe in Xe.',
    sections: [
      { name: 'Navigation', items: [
        { key: 'Swipe ← (top bar)', desc: 'Close Xs → back to Xe (if from editor)', dev: false },
        { key: '✕ Close button',    desc: 'Close Xs',                                dev: false },
      ]}
    ]
  },

  // ─── Q — QUIZ (FULLSCREEN) ──────────────────────────────────────────
  { id: 'Q', title: 'Q — Quiz (Fullscreen)', devOnly: false,
    desc: 'Interactive quiz cell. Reached by swipe-right or tap on a quiz cell in G/Gu.',
    sections: [
      { name: 'Mouse / Touch', items: [
        { key: 'Tap answer',  desc: 'Submit answer',         dev: false },
        { key: 'Swipe ←',     desc: 'Close → back to grid',  dev: false },
        { key: '✕ button',    desc: 'Close → back to grid',  dev: false },
      ]}
    ]
  },

  // ─── D — DICTIONARY ─────────────────────────────────────────────────
  { id: 'D', title: 'D — Dictionary', devOnly: true,
    desc: 'Tag hierarchy editor. Reach by pressing D (opens on focused row\'s first tag), or from a chip right-click menu.',
    sections: [
      { name: 'Hotkeys (in Dictionary)', items: [
        { key: 'T / G',    desc: 'Return to Table / Grid (closes Dictionary)', dev: true },
        { key: '↑ ↓',      desc: 'Move selection in tree',                     dev: true },
        { key: 'Enter',    desc: 'Expand / collapse selected node',             dev: true },
        { key: 'C / A',    desc: 'Cut / Paste node (C=cut, A=paste-as-child)', dev: true },
        { key: 'S',        desc: 'Paste as sibling',                           dev: true },
        { key: 'Delete',   desc: 'Delete selected node (with confirmation)',    dev: true },
      ]},
      { name: 'Mouse', items: [
        { key: 'Click node',    desc: 'Select',             dev: true },
        { key: 'Dbl-click',     desc: 'Rename node',        dev: true },
        { key: 'R-click node',  desc: 'Context menu (Cut / Paste / Delete / GBIF)', dev: true },
      ]}
    ]
  },
];

// HELP_PAGES order: 0=Hd, 1=Taxonomy, 2=Hu (desktop user), 3=Hum (mobile
// user). _isUserMode() + _isMobileDevice() pick which one opens by default.
// In dev mode all four pages are reachable via ◀ ▶ so the developer can
// audit what each audience actually sees.
const HELP_PAGES = [
  'Hd — Developer Reference',
  'Taxonomy (HALO + Phyla)',
  'Hu — Desktop User Reference',
  'Hum — Mobile User Reference'
];

// (dev0264) Heuristic: does this hotkey/gesture row apply on a phone?
// Hum drops keyboard-only items so the phone reader is not confused by
// shortcuts they have no way to trigger. The classification is structural,
// not per-item, so new HELP_DATA rows inherit the right behavior for free.
function _itemMobileOk(it, sectionName) {
  // Every item in a "Hotkeys" section is keyboard-only by definition.
  if (/hotkey/i.test(sectionName || '')) return false;
  const k = String(it.key || '').toLowerCase();
  // Touch idioms — always keep.
  if (/swipe|pinch|pan|tap|hold/.test(k)) return true;
  // Button presses translate one-to-one to taps on touch.
  if (/button/.test(k)) return true;
  // Right-click has no touch equivalent.
  if (/r-click|right.click/.test(k)) return false;
  // Modifier+click is a desktop pattern (no Ctrl/Shift on a phone).
  if (/ctrl|shift|alt|meta/.test(k)) return false;
  // Plain click / double-click → tap / double-tap.
  if (/click/.test(k)) return true;
  // Typing into a field works (mobile keyboard pops up).
  if (/^type /.test(k)) return true;
  // Anything else (Space, Tab, ↑↓, letter keys) — keyboard, skip.
  return false;
}

// (dev0542) HELP_DATA with the static GLOBAL section swapped for the one
// generated live from the hotkey registry (hotkeys.js). All four help
// renderers + the ⬇ Download export go through this, so the Global panel
// always shows what the dispatcher actually does.
function _helpData() {
  return HELP_DATA.map(s =>
    (s.id === 'GLOBAL' && typeof window._hotkeysHelpSection === 'function')
      ? window._hotkeysHelpSection() : s);
}

// Render Hd page 0 from HELP_DATA. Two-column responsive layout; each
// section gets a panel with its hotkeys and mouse rows.
function _renderHd() {
  const root = document.getElementById('helpPage0');
  if (!root) return;
  const escH = (s) => String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const panel = (s) => {
    let html = '<div style="background:#0d0d1e;border:1px solid #2a2a4a;border-radius:8px;padding:11px 13px;margin-bottom:10px;">';
    html += '<h3 style="color:#fa8;font-size:12px;margin:0 0 4px;letter-spacing:0.05em;">' + escH(s.title) + '</h3>';
    if (s.desc) html += '<p style="color:#778;font-size:10px;margin:0 0 8px;line-height:1.45;">' + escH(s.desc) + '</p>';
    s.sections.forEach(sec => {
      html += '<div style="margin-top:6px;color:#556;font-size:10px;letter-spacing:0.05em;">' + escH(sec.name.toUpperCase()) + '</div>';
      html += '<table style="border-collapse:collapse;width:100%;font-size:11px;margin-bottom:4px;">';
      sec.items.forEach(it => {
        html += '<tr><td style="padding:2px 8px 2px 0;color:#8ef;overflow-wrap:break-word;word-break:break-word;vertical-align:top;width:26%;">' + escH(it.key) + '</td>'
              + '<td style="padding:2px 0;color:#ccc;overflow-wrap:break-word;word-break:break-word;">' + escH(it.desc) + '</td></tr>';
      });
      html += '</table>';
    });
    html += '</div>';
    return html;
  };
  let html = '<p style="color:#667;font-size:11px;margin-bottom:14px;line-height:1.55;">'
           + '<strong style="color:#8ef;">' + escH(HELP_VERSION_STR) + '</strong> · '
           + 'Developer reference: every screen, every shortcut. '
           + 'Use ◀ ▶ to switch to taxonomy or to preview the user help (Hu). '
           + 'Click <strong style="color:#5fa;">⬇ Download</strong> above to save a merged Hd+Hu reference as an HTML file (dev-only commands shown <strong>bold</strong>).</p>';
  html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:10px;">';
  // (dev0264) Hd skips mobileOnly intro screens — devs work from desktop.
  _helpData().forEach(s => { if (!s.mobileOnly) html += panel(s); });
  html += '</div>';
  root.innerHTML = html;
}

// Render Hu page 2: user-relevant items only (skip devOnly screens entirely;
// inside the rest, drop items where dev:true).
function _renderHu() {
  const root = document.getElementById('helpPage2');
  if (!root) return;
  const escH = (s) => String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const panel = (s) => {
    // Filter sections to user-only items
    const filteredSections = s.sections.map(sec => ({
      name: sec.name,
      items: sec.items.filter(it => it.dev === false)
    })).filter(sec => sec.items.length > 0);
    if (filteredSections.length === 0) return ''; // nothing left for the user
    let html = '<div style="background:#0d0d1e;border:1px solid #2a2a4a;border-radius:8px;padding:11px 13px;margin-bottom:10px;">';
    html += '<h3 style="color:#fa8;font-size:12px;margin:0 0 4px;letter-spacing:0.05em;">' + escH(s.title) + '</h3>';
    if (s.desc) html += '<p style="color:#778;font-size:10px;margin:0 0 8px;line-height:1.45;">' + escH(s.desc) + '</p>';
    filteredSections.forEach(sec => {
      html += '<div style="margin-top:6px;color:#556;font-size:10px;letter-spacing:0.05em;">' + escH(sec.name.toUpperCase()) + '</div>';
      html += '<table style="border-collapse:collapse;width:100%;font-size:11px;margin-bottom:4px;">';
      sec.items.forEach(it => {
        html += '<tr><td style="padding:2px 8px 2px 0;color:#8ef;overflow-wrap:break-word;word-break:break-word;vertical-align:top;width:26%;">' + escH(it.key) + '</td>'
              + '<td style="padding:2px 0;color:#ccc;overflow-wrap:break-word;word-break:break-word;">' + escH(it.desc) + '</td></tr>';
      });
      html += '</table>';
    });
    html += '</div>';
    return html;
  };
  let html = '<p style="color:#667;font-size:11px;margin-bottom:14px;line-height:1.55;">'
           + '<strong style="color:#8ef;">' + escH(HELP_VERSION_STR.replace('dev','user')) + '</strong> · '
           + 'Quick reference for using SeeAndLearn. '
           + 'Tap a cell to play/pause, swipe right to view full-screen, swipe left to return.</p>';
  html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:10px;">';
  _helpData().forEach(s => {
    if (s.devOnly) return;     // skip dev-only screens entirely in user help
    if (s.mobileOnly) return;  // (dev0264) skip phone-only intro on desktop
    const block = panel(s);
    if (block) html += block;
  });
  html += '</div>';
  root.innerHTML = html;
}

// (dev0264) Render Hum page 3: phone-user view. Same shape as Hu but also
// strips items where _itemMobileOk() says it doesn't apply on touch — so
// keyboard hotkeys and right-click rows disappear, leaving only taps,
// swipes, pinches, and buttons.
function _renderHum() {
  const root = document.getElementById('helpPage3');
  if (!root) return;
  const escH = (s) => String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const panel = (s) => {
    const filteredSections = s.sections.map(sec => ({
      name: sec.name,
      items: sec.items.filter(it => it.dev === false && _itemMobileOk(it, sec.name))
    })).filter(sec => sec.items.length > 0);
    if (filteredSections.length === 0) return '';
    let html = '<div style="background:#0d0d1e;border:1px solid #2a2a4a;border-radius:8px;padding:11px 13px;margin-bottom:10px;">';
    html += '<h3 style="color:#fa8;font-size:13px;margin:0 0 4px;letter-spacing:0.05em;">' + escH(s.title) + '</h3>';
    if (s.desc) html += '<p style="color:#778;font-size:11px;margin:0 0 8px;line-height:1.5;">' + escH(s.desc) + '</p>';
    filteredSections.forEach(sec => {
      html += '<div style="margin-top:6px;color:#556;font-size:11px;letter-spacing:0.05em;">' + escH(sec.name.toUpperCase()) + '</div>';
      html += '<table style="border-collapse:collapse;width:100%;font-size:12px;margin-bottom:4px;">';
      sec.items.forEach(it => {
        html += '<tr><td style="padding:4px 8px 4px 0;color:#8ef;overflow-wrap:break-word;word-break:break-word;vertical-align:top;width:26%;">' + escH(it.key) + '</td>'
              + '<td style="padding:4px 0;color:#ddd;line-height:1.4;overflow-wrap:break-word;word-break:break-word;">' + escH(it.desc) + '</td></tr>';
      });
      html += '</table>';
    });
    html += '</div>';
    return html;
  };
  let html = '<p style="color:#667;font-size:12px;margin-bottom:14px;line-height:1.55;">'
           + '<strong style="color:#8ef;">' + escH(HELP_VERSION_STR.replace('dev','user')) + '</strong> · '
           + 'Phone quick reference. Everything here works with taps and swipes — no keyboard required.</p>';
  // Single column on phones; auto-fit will widen on tablets.
  html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;">';
  _helpData().forEach(s => {
    if (s.devOnly) return;
    const block = panel(s);
    if (block) html += block;
  });
  html += '</div>';
  root.innerHTML = html;
}

// Build a standalone HTML file (Hd + Hu merged, dev rows bolded) and trigger
// a browser download. No external CSS — everything inline so it prints
// cleanly anywhere. Filename embeds the version (HELP_VERSION_STR).
function _downloadHelp() {
  const escH = (s) => String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  let body = '';
  body += '<h1 style="color:#234;border-bottom:2px solid #69c;padding-bottom:6px;">SeeAndLearn — Help Reference</h1>';
  body += '<p style="color:#666;font-style:italic;">Version ' + escH(HELP_VERSION_STR)
        + ' · merged developer + user reference.<br>'
        + '<strong>Developer-only commands shown in bold</strong>; commands available to everyone are in normal type.</p>';
  _helpData().forEach(s => {
    body += '<h2 style="color:#345;margin-top:22px;border-bottom:1px solid #ccd;padding-bottom:3px;">'
          + escH(s.title)
          + (s.devOnly ? ' <span style="font-size:11px;color:#a44;font-weight:normal;">[developer-only screen]</span>' : '')
          + '</h2>';
    if (s.desc) body += '<p style="color:#555;">' + escH(s.desc) + '</p>';
    s.sections.forEach(sec => {
      body += '<h3 style="color:#456;margin-top:10px;">' + escH(sec.name) + '</h3>';
      body += '<table style="border-collapse:collapse;width:100%;margin-bottom:6px;">';
      sec.items.forEach(it => {
        const style = it.dev
          ? 'font-weight:bold;color:#234;'
          : 'color:#345;';
        body += '<tr>'
              + '<td style="padding:3px 12px 3px 0;white-space:nowrap;vertical-align:top;width:170px;border-bottom:1px solid #eef;' + style + '">'
              + escH(it.key) + (s.devOnly || it.dev ? '' : '') + '</td>'
              + '<td style="padding:3px 0;border-bottom:1px solid #eef;' + style + '">'
              + escH(it.desc) + '</td>'
              + '</tr>';
      });
      body += '</table>';
    });
  });
  const html = '<!DOCTYPE html><html><head><meta charset="UTF-8">'
             + '<title>SeeAndLearn Help — ' + escH(HELP_VERSION_STR) + '</title>'
             + '</head><body style="font-family:Georgia,serif;max-width:900px;margin:24px auto;padding:0 20px;color:#222;background:#fff;">'
             + body
             + '<hr style="margin-top:32px;border:none;border-top:1px solid #ccd;">'
             + '<p style="color:#888;font-size:11px;text-align:center;">Generated from in-app help · ' + new Date().toLocaleString() + '</p>'
             + '</body></html>';
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'SeeAndLearn_Help_' + HELP_VERSION_STR + '.html';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  if (typeof toast === 'function') toast('⬇ Help downloaded as HTML', 1500);
}

function showHelpPage(p) {
  // (zip0154/dev0264) User mode → pin to Hu (page 2) on desktop or Hum
  // (page 3) on phones. Dev mode walks all four pages freely.
  const userMode = (typeof _isUserMode === 'function') ? _isUserMode() : false;
  const onPhone  = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  if (userMode) {
    p = onPhone ? 3 : 2;
  } else {
    p = Math.max(0, Math.min(HELP_PAGES.length - 1, p));
  }
  _helpPage = p;
  document.getElementById('helpTitle').textContent = HELP_PAGES[_helpPage];
  document.getElementById('helpPageIndicator').textContent =
    userMode
      ? (onPhone ? 'Mobile user reference' : 'Desktop user reference')
      : 'Page '+(_helpPage+1)+' of '+HELP_PAGES.length+' — use ◀ ▶ or ← → to navigate';
  document.getElementById('helpPage0').style.display = _helpPage === 0 ? 'block' : 'none';
  document.getElementById('helpPage1').style.display = _helpPage === 1 ? 'block' : 'none';
  document.getElementById('helpPage2').style.display = _helpPage === 2 ? 'block' : 'none';
  const p3 = document.getElementById('helpPage3');
  if (p3) p3.style.display = _helpPage === 3 ? 'block' : 'none';
  // Nav arrows: hide entirely in user mode (no navigation), dim at edges in dev.
  const prev = document.getElementById('helpPrev');
  const next = document.getElementById('helpNext');
  if (userMode) {
    prev.style.display = 'none'; next.style.display = 'none';
  } else {
    prev.style.display = ''; next.style.display = '';
    prev.style.opacity = _helpPage === 0 ? '0.3' : '1';
    next.style.opacity = _helpPage === HELP_PAGES.length - 1 ? '0.3' : '1';
  }
  // Download button: visible only on Hd (page 0). Hidden on taxonomy + Hu + Hum.
  document.getElementById('helpDownload').style.display = (!userMode && _helpPage === 0) ? '' : 'none';
  // Lazy-render panels on first show (and on every show — cheap).
  if (_helpPage === 0) _renderHd();
  if (_helpPage === 1) buildPhylaTable();
  if (_helpPage === 2) _renderHu();
  if (_helpPage === 3) _renderHum();
}

function closeHelp() { document.getElementById('helpModal').style.display = 'none'; }
function openHelp()  {
  // (zip0154/dev0264) User mode opens directly to Hu on desktop or Hum
  // on a phone. Dev mode opens to whatever page was last viewed (default 0 = Hd).
  const userMode = (typeof _isUserMode === 'function') ? _isUserMode() : false;
  const onPhone  = (typeof _isMobileDevice === 'function') ? _isMobileDevice() : false;
  if (userMode) _helpPage = onPhone ? 3 : 2;
  document.getElementById('helpModal').style.display = 'flex';
  showHelpPage(_helpPage);
}
function isHelpOpen(){ return document.getElementById('helpModal').style.display === 'flex'; }

// ══════════════════════════════════════════════════════════════════════════════
// (dev0353) T HOTKEY HELP — the Table toolbar's ? Help button now opens a
// dedicated reference of every hotkey active while the Table screen is up,
// instead of the species/HALO taxonomy pages (still reachable via the H key).
// ══════════════════════════════════════════════════════════════════════════════
const T_HOTKEY_HELP = [
  { group: 'Switch screen', keys: [
    ['G', 'Grid'],
    ['E', 'Edit the focused row (video / text / image editor)'],
    ['V', 'View the focused row fullscreen'],
    ['C', 'Collections — c.json grid configs'],
    ['D', 'Dictionary — tag tree (jumps to the focused row’s first tag)'],
    ['m', 'Mark4Grid chooser (⇧M toggles htMl reserve — upper-left cell → HTML slide)'],
    ['H', 'Help — species / HALO taxonomy pages'],
    ['Q', 'Local-media table (q.html, opens in a new tab)'],
    ['r', 'I screen'],
    ['⇧R', 'Slideshow — Review mode'],
  ]},
  { group: 'Rows & cells', keys: [
    ['↑ / ↓', 'Move the row focus (respects the active filter + sort)'],
    ['Double-click', 'Edit a cell inline (the tags column opens Annotate instead)'],
    ['Shift+click', 'Select a range down one column, then type to bulk-set'],
    ['Delete  or  Ctrl+Alt+Wheel down', 'Delete the checked rows, or the focused row if none is checked → archived to deleted.json (also the ✕ Delete chip; Ctrl+Z undoes)'],
    ['Ctrl+D', 'Duplicate the focused row'],
    ['Alt+G', 'Go to the source page of the focused row\u2019s picture or video; none known: a box says so and offers Google Lens'],
    ['Alt+R', 'Re-sort by DateModified — newest rows to the top'],
    ['A  or  Ctrl+I', 'Toggle a floating preview of the focused row (Space = play/pause)'],
    ['Esc', 'Nothing open: a filtered table loses its filters (as Shift+F, the row kept); an unfiltered one goes to its newest row (highest UID). Inside a field: just unfocus it'],
  ]},
  { group: 'Filter & import', keys: [
    ['F', 'Filter modal — tags ∧ text search (VidAuthor / VidTitle / link / ftext)'],
    ['Shift+F', 'Clear all filters instantly'],
    ['W  or  L', 'Smart clipboard import — bare media links, or @channel + CSV'],
  ]},
];

function closeTHelp() {
  const el = document.getElementById('tHelpOverlay');
  if (el) el.remove();
  document.removeEventListener('keydown', _tHelpKey, true);
}
function _tHelpKey(e) {
  // (dev0355) Any keystroke dismisses the T-hotkey help. Ignore bare modifier
  // taps (Shift/Ctrl/Alt/Meta) so holding a modifier to read doesn't close it;
  // the actual key that follows will. Swallow the dismissing key so it doesn't
  // also trigger its T-screen action.
  if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
  e.preventDefault(); e.stopPropagation();
  closeTHelp();
}
function openTHelp() {
  closeTHelp(); // never stack two
  const ov = document.createElement('div');
  ov.id = 'tHelpOverlay';
  ov.style.cssText = 'position:fixed;inset:0;z-index:19999;background:rgba(0,0,0,0.82);'
    + 'display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:16px;';
  let inner = '<div style="background:#12121e;border:2px solid #4af;border-radius:10px;'
    + 'width:min(98vw,760px);padding:20px 24px;font-family:monospace;position:relative;">'
    + '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">'
    + '<h2 style="color:#8ef;font-size:15px;flex:1;margin:0;letter-spacing:0.04em;">Table (T) — Hotkeys</h2>'
    + '<button id="tHelpClose" style="background:none;border:1px solid #f66;color:#f66;'
    + 'border-radius:4px;cursor:pointer;font-size:13px;padding:2px 10px;">✕ Esc</button></div>';
  T_HOTKEY_HELP.forEach(sec => {
    inner += '<div style="color:#fc9;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;'
      + 'margin:14px 0 6px;opacity:0.85;">' + escH(sec.group) + '</div>'
      + '<table style="border-collapse:collapse;width:100%;">';
    sec.keys.forEach(([k, d]) => {
      inner += '<tr>'
        + '<td style="padding:3px 14px 3px 0;white-space:nowrap;vertical-align:top;width:140px;">'
        + '<span style="display:inline-block;background:#1d2740;border:1px solid #3a4a6a;'
        + 'border-radius:4px;color:#8ef;padding:1px 8px;font-weight:bold;">' + escH(k) + '</span></td>'
        + '<td style="padding:3px 0;color:#cdd;line-height:1.4;">' + escH(d) + '</td></tr>';
    });
    inner += '</table>';
  });
  inner += '</div>';
  ov.innerHTML = inner;
  ov.addEventListener('click', e => { if (e.target === ov) closeTHelp(); });
  document.body.appendChild(ov);
  document.getElementById('tHelpClose').addEventListener('click', closeTHelp);
  document.addEventListener('keydown', _tHelpKey, true);
}
function isTHelpOpen() { return !!document.getElementById('tHelpOverlay'); }

document.getElementById('helpBtn').addEventListener('click', () => { isTHelpOpen() ? closeTHelp() : openTHelp(); });
document.getElementById('helpClose').addEventListener('click', closeHelp);
document.getElementById('helpPrev').addEventListener('click', () => showHelpPage(_helpPage - 1));
document.getElementById('helpNext').addEventListener('click', () => showHelpPage(_helpPage + 1));
// (zip0154) Download button — exports merged Hd+Hu reference as HTML
document.getElementById('helpDownload').addEventListener('click', _downloadHelp);
document.getElementById('helpModal').addEventListener('click', e => {
  if (e.target === document.getElementById('helpModal')) closeHelp();
});
document.getElementById('helpModal').addEventListener('dblclick', e => {
  if (!e.target.closest('#helpBox')) closeHelp();
});
document.getElementById('helpModal').addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft')  { e.stopPropagation(); showHelpPage(_helpPage - 1); }
  if (e.key === 'ArrowRight') { e.stopPropagation(); showHelpPage(_helpPage + 1); }
  if (e.key === 'Escape')     { e.stopPropagation(); closeHelp(); }
});
// tabindex so helpModal can receive key events
document.getElementById('helpModal').setAttribute('tabindex', '-1');
// Focus helpModal on open so arrow keys work
const _origOpenHelp = openHelp;
// already defined above, patch to focus after open
document.getElementById('helpBtn').addEventListener('click', () => {
  setTimeout(() => { if (isHelpOpen()) document.getElementById('helpModal').focus(); }, 30);
}, true);

// Double-click on VE overlay closes it (video.js adds it dynamically so use delegation)
// (zip0131) Removed: double-click anywhere in E used to close it. That was
// surprising and conflicted with the new dblclick-to-mark-segment workflow.
// E now closes only via T/G/A/Esc hotkeys, the X button, or right-to-left
// swipe (added in zip0123).
document.body.addEventListener('dblclick', e => {
  // Double-click on Browse overlay background closes it
  const br = document.getElementById('browseOverlay');
  if (br && e.target === br) { brSave(); brClose(); }
});

// Table-level shortcut keys: b=browse, h=help
// (fires only when table is visible and no modal is open)
document.addEventListener('keydown', e => {
  const tableVisible = !isHelpOpen()
    && !document.getElementById('video-editor-overlay')
    && !document.getElementById('textEditorOverlay')   // (zip0134) gate H when text editor open
    && !document.getElementById('teSlideOverlay')      // (zip0134) gate when slide preview open
    && document.getElementById('gridOverlay')?.style.display !== 'flex';
  const tag = document.activeElement && document.activeElement.tagName;
  const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || (document.activeElement && document.activeElement.isContentEditable);  // (zip0134)

  // (zip0186) Global Escape: defocus only — no window close from Esc anywhere.
  // The per-editable blur is handled earlier (line ~124). Nothing extra needed.

  if (!tableVisible || inField || e.ctrlKey || e.metaKey || e.altKey) return;

  // h → toggle Help
  if (e.key === 'h' || e.key === 'H') {
    e.preventDefault(); isHelpOpen() ? closeHelp() : openHelp();
    return;
  }
  // (dev1165) r → the I screen, same as bare i. Only on the bare Table: this
  // listener also runs under V and the staging screens, which shouldn't jump.
  if (e.key === 'r') {
    if (!_tScreenActive()) return;
    e.preventDefault();
    if (typeof window._hkStagingToggle === 'function') window._hkStagingToggle('i');
    return;
  }
  // (dev1187) p → the desktop media finder, searching for the focused row
  // (videos for a video row, else images). Bare Table only, dev only.
  if (e.key === 'p') {
    if (!_tScreenActive()) return;
    if (typeof focus === 'undefined' || focus === null) { toast('Focus a row first', 1500); return; }
    e.preventDefault();
    tOpenMediaFinder(vr(focus.r));
    return;
  }
  // (dev1165) R (capital only) → open ssmenu in Review mode (local-media triage; see localmedia-design.md)
  if (e.key === 'R') {
    e.preventDefault();
    if (typeof slideshowOpenSourceFolder === 'function') {
      slideshowOpenSourceFolder(true, 'review');
    } else if (typeof toast === 'function') {
      toast('Slideshow not loaded yet', 1500);
    }
    return;
  }
  // (dev0305/0306) q → open Q-screen (local-media table; see
  // localmedia-design.md). Opens in a new tab so T state isn't lost.
  // Left-hand mnemonic mirror of T (far-right).
  if (e.key === 'q' || e.key === 'Q') {
    e.preventDefault();
    // (dev0315) q.html is the dev local-media table — never expose it on
    // the public site.
    if (typeof _isUserMode === 'function' && _isUserMode()) return;
    window.open('q.html', '_blank', 'noopener');
    return;
  }
}, true); // capture phase so it runs before other handlers


// (dev1197) ── 📊 Usage card (T toolbar) ─────────────────────────────────────
// Who uses the public site: page visits (Cloudflare Web Analytics beacon, public
// site only), media traffic through Cloudflare (media.sealifeandmore.com = R2)
// and sign-ins (sal-api D1). Read through proxy /cf/usage, which holds the
// read-only token (M:\wm\Watermark R2.bat, CF_API_TOKEN). Dev-only: needs proxy.
let _usageDays = 7;
function _usageEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function _usageWhen(ms) {
  if (!ms) return '—';
  const d = new Date(+ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toTimeString().slice(0, 5);
}
function _usageBars(rows, valKey, labelKey) {
  const max = Math.max(1, ...rows.map(r => +r[valKey] || 0));
  return '<div class="ucBars">' + rows.map(r => {
    const v = +r[valKey] || 0;
    return '<div class="ucBar" title="' + _usageEsc(r[labelKey]) + ': ' + v + '"><i style="height:' + Math.max(2, Math.round(v / max * 46)) + 'px"></i></div>';
  }).join('') + '</div>';
}
function _usageList(rows, nameKey, valKey, max) {
  if (!rows || !rows.length) return '<div class="ucDim">none yet</div>';
  const top = Math.max(1, ...rows.map(r => +r[valKey] || 0));
  return rows.slice(0, max || 10).map(r => '<div class="ucRow"><span>' + _usageEsc(r[nameKey]) + '</span><b>' + (+r[valKey] || 0)
    + '</b><em style="width:' + Math.round((+r[valKey] || 0) / top * 100) + '%"></em></div>').join('');
}
function _usageClose() {
  const ov = document.getElementById('usageOverlay');
  if (ov) ov.remove();
  window.removeEventListener('keydown', _usageKey, true);
}
function _usageKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); _usageClose(); }
}
async function openUsageCard() {
  let ov = document.getElementById('usageOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'usageOverlay';
    ov.innerHTML = '<style>'
      + '#usageOverlay{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding:40px 12px;overflow:auto;font-family:monospace}'
      + '#usageOverlay .ucBox{background:#10161c;border:1px solid #6ad;border-radius:8px;color:#cde;width:min(980px,100%);padding:14px 18px;box-shadow:0 8px 30px rgba(0,0,0,.8)}'
      + '#usageOverlay .ucHead{display:flex;gap:8px;align-items:center;margin-bottom:10px}'
      + '#usageOverlay .ucHead h2{font-size:15px;margin:0 auto 0 0;color:#9df}'
      + '#usageOverlay button{background:#1a2630;color:#cde;border:1px solid #468;border-radius:5px;padding:3px 9px;font-family:monospace;cursor:pointer}'
      + '#usageOverlay button.on{background:#2a5070;color:#fff;border-color:#9df}'
      + '#usageOverlay .ucGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}'
      + '#usageOverlay .ucSec{background:#0b1015;border:1px solid #234;border-radius:6px;padding:10px}'
      + '#usageOverlay .ucSec h3{font-size:12px;margin:0 0 6px;color:#fc8;letter-spacing:.5px}'
      + '#usageOverlay .ucBig{font-size:22px;color:#fff}#usageOverlay .ucBig small{font-size:11px;color:#89a;margin-left:4px}'
      + '#usageOverlay .ucBars{display:flex;align-items:flex-end;gap:2px;height:50px;margin:6px 0 8px}'
      + '#usageOverlay .ucBar{flex:1;display:flex;align-items:flex-end;height:100%}#usageOverlay .ucBar i{display:block;width:100%;background:#4a9fd8;border-radius:2px 2px 0 0}'
      + '#usageOverlay .ucRow{position:relative;display:flex;justify-content:space-between;gap:8px;font-size:11px;padding:2px 4px;margin:1px 0}'
      + '#usageOverlay .ucRow span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;z-index:1}#usageOverlay .ucRow b{z-index:1;color:#fff}'
      + '#usageOverlay .ucRow em{position:absolute;left:0;top:0;bottom:0;background:rgba(74,159,216,.18);border-radius:3px}'
      + '#usageOverlay .ucSub{font-size:11px;color:#9ab;margin:8px 0 3px}#usageOverlay .ucDim{font-size:11px;color:#678}'
      + '#usageOverlay .ucErr{background:rgba(120,90,0,.35);border:1px solid #a83;color:#fd9;border-radius:5px;padding:6px 9px;font-size:11px;margin-bottom:10px;white-space:pre-wrap}'
      + '</style><div class="ucBox"><div class="ucHead"><h2>📊 Site usage</h2>'
      + [1, 7, 30].map(d => '<button data-days="' + d + '">' + (d === 1 ? '24 h' : d + ' days') + '</button>').join('')
      + '<button data-close="1" title="Close (Esc)">✕</button></div><div class="ucBody">Loading…</div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov || e.target.dataset.close) { _usageClose(); return; }
      if (e.target.dataset.days) { _usageDays = +e.target.dataset.days; openUsageCard(); }
    });
    window.addEventListener('keydown', _usageKey, true);
  }
  ov.querySelectorAll('[data-days]').forEach(b => b.classList.toggle('on', +b.dataset.days === _usageDays));
  const body = ov.querySelector('.ucBody');
  body.innerHTML = '<div class="ucDim">Asking Cloudflare…</div>';
  let j;
  try {
    j = await (await fetch('http://127.0.0.1:8081/cf/usage?days=' + _usageDays)).json();
  } catch (_) {
    body.innerHTML = '<div class="ucErr">proxy.js not reachable on 8081 — start it (and restart it if it is older than dev1197).</div>';
    return;
  }
  if (!j || !j.ok) {
    body.innerHTML = '<div class="ucErr">' + _usageEsc((j && j.error) || 'no answer') + '</div>'
      + (j && j.needToken ? '<div class="ucDim">See the setup steps in Claude\'s dev1197 message (a read-only Cloudflare API token).</div>' : '');
    return;
  }
  let h = j.errors && j.errors.length ? '<div class="ucErr">' + _usageEsc(j.errors.join('\n')) + '</div>' : '';
  h += '<div class="ucGrid">';
  const w = j.web;
  h += '<div class="ucSec"><h3>PAGE VISITS · sealifeandmore.com</h3>' + (w
    ? '<div class="ucBig">' + w.visits + '<small>visits</small> ' + w.views + '<small>page views</small></div>'
      + _usageBars(w.daily, 'visits', 'date')
      + '<div class="ucSub">Countries (visits)</div>' + _usageList(w.countries, 'name', 'visits')
      + '<div class="ucSub">Came from</div>' + _usageList(w.refs, 'host', 'visits')
      + '<div class="ucSub">Pages (views)</div>' + _usageList(w.pages, 'path', 'views', 8)
    : '<div class="ucDim">no data</div>') + '</div>';
  const m = j.media;
  h += '<div class="ucSec"><h3>VIDEOS + PICTURES · media.sealifeandmore.com</h3>' + (m
    ? '<div class="ucBig">' + m.requests + '<small>requests</small> ' + (m.bytes / 1e9).toFixed(2) + '<small>GB served</small></div>'
      + _usageBars(m.daily, 'requests', 'date')
      + '<div class="ucDim">visitors per day: ' + m.daily.map(d => d.uniques).join(' · ') + '</div>'
      + '<div class="ucSub">Countries (requests)</div>' + _usageList(m.countries, 'name', 'requests')
    : '<div class="ucDim">no data</div>') + '</div>';
  const L = j.logins;
  h += '<div class="ucSec"><h3>SIGN-INS · sal-api</h3>' + (L
    ? '<div class="ucBig">' + L.signins.length + '<small>sign-ins</small> ' + L.users.length + '<small>accounts</small></div>'
      + '<div class="ucDim">' + L.linksSent + ' login link(s) requested in this range</div>'
      + '<div class="ucSub">Sign-ins in range</div>'
      + (L.signins.length ? L.signins.slice(0, 15).map(s => '<div class="ucRow"><span>' + _usageEsc(s.email) + '</span><b>' + _usageWhen(s.created) + '</b></div>').join('') : '<div class="ucDim">none</div>')
      + '<div class="ucSub">All accounts (last sign-in)</div>'
      + L.users.slice(0, 25).map(u => '<div class="ucRow"><span>' + _usageEsc(u.email) + (u.role !== 'user' ? ' · ' + _usageEsc(u.role) : '') + '</span><b>' + _usageWhen(u.last_login) + '</b></div>').join('')
    : '<div class="ucDim">no data</div>') + '</div>';
  h += '</div>';
  body.innerHTML = h;
}
(function _usageWire() {
  const go = () => { const b = document.getElementById('usageBtn'); if (b && !b._wired) { b._wired = true; b.addEventListener('click', openUsageCard); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
