// ══════════════════════════════════════════════════════════════════════════════
// hotkeys.js — GLOBAL HOTKEY REGISTRY + DISPATCHER (dev0542)
//
// Single source of truth for the global (screen-switching) hotkeys that used to
// live as a 500-line if-chain in vp.js `window._executeHotkey`. Each registry
// entry carries its own help text, so the H screen's "Global" panel is rendered
// LIVE from this table (see _hotkeysHelpSection at the bottom + _helpData() in
// core.js) — the help can no longer drift from what the keys actually do.
//
// Two kinds of entries:
//   • fn entries  — dispatched by _executeHotkey below. core.js's window-capture
//     listener forwards bare letters here (see core.js ~line 401).
//   • doc entries (no fn) — interactions handled elsewhere, listed here ONLY so
//     H shows the complete picture; `impl` says where the real handler lives.
//     Three flavours: (a) window-capture keys owned by core.js (Ctrl+D / Alt+R /
//     Shift+F, screen-gated grid keys); (b) GESTURES — swipe/mouse idioms; and
//     (c) MENUS — the hamburger + right-click context menus. Gestures and menus
//     stay screen-local by design; they are documented, not dispatched, from
//     here. When migrating a screen's KEY into the registry, replace its doc
//     entry with a fn entry (gestures/menus have no fn form).
//
// Entry fields:
//   key    lowercase key as delivered by core.js's dispatcher (fn entries only)
//   label  how the binding is displayed in Help ('T', 'Ctrl+D', 'Swipe → cell')
//   group  Help grouping line
//   desc   what the key/gesture does — THIS IS WHAT H RENDERS
//   scope  where it fires: 'global' or a screen code (doc entries)
//   impl   doc entries: file/handler that actually owns the interaction
//   helpSection  doc entries: which Help sub-section it renders under —
//                default 'Screen-gated hotkeys'; also 'Gestures' and 'Menus'
//   dev    doc entries: true = dev-only (hidden from the Hu/Hum user help)
//   fn(ctx) executable handler; ctx = open-overlay snapshot (see _hkCtx)
//
// Keys blocked in user mode (public site) are listed in HK_USER_BLOCKED — the
// help's dev/user marking is derived from that same list, so it can't drift
// either.
// ══════════════════════════════════════════════════════════════════════════════

// (zip0141/dev0315) User mode (Gu/Cu only): these keys lead to dev-only screens
// and must never fire on the public site. G/C/H stay accessible — those are the
// user's home/config/help surfaces.
// (dev0708) 'v' JOINS THE LIST, and for a different reason than the rest — it
// does not lead to a dev-only screen, it leads to the WRONG ITEM. From the grid
// the handler below takes _lastGridRow, and in Gu a viewer who has not yet
// touched a cell has no such row; it then falls through to window._lastUID, a
// leftover from some earlier grid or session. So v in Gu played a video with no
// relation to what was on screen (user report). V the SCREEN is unaffected and
// still reachable the way a viewer actually reaches it — the swipe, or tapping a
// cell — this only makes the bare KEY inert there. Because the help derives its
// dev/user marking from this list, the V row also leaves the Gu panel.
// (dev0711) 'l' left this list with its registry entry: nothing dispatches the
// letter any more (core.js claims it on the grid and forwards it nowhere else),
// so blocking it here would be guarding a door that no longer exists.
// (dev0961) 'z' joins the list: the summaries live in ytsummaries/, which is
// gitignored and served only by the local proxy on 8081, so on the public site the
// key could never do anything but fail to reach a proxy that isn't there.
const HK_USER_BLOCKED = ['t', 'e', 'a', 'd', 'm', 'w', 'f', 'i', 's', 'o', 'x', 'v', 'z'];
// (dev0702) helpfloat.js's floating panel marks its "global" rows dev/user from
// this same list, so its marking can't drift from the dispatcher's either.
window.HK_USER_BLOCKED = HK_USER_BLOCKED;

// Snapshot of which overlays are open — computed once per dispatch and passed
// to every handler (same flags the old vp.js if-chain computed up front).
function _hkCtx() {
  return {
    veOpen:   !!document.getElementById('video-editor-overlay'),
    ebOpen:   document.getElementById('browseOverlay')?.style.display === 'flex',
    gridOpen: document.getElementById('gridOverlay')?.style.display === 'flex',
    vpOpen:   document.getElementById('gridFullscreen')?.style.display === 'flex',
    teOpen:   !!document.getElementById('textEditorOverlay'),
    tgOpen:   _cMode,
  };
}

// Shared teardown used by the covering staging screens (I/St/O/X): close
// whatever screen is showing so no grid/V videos keep playing behind the
// covering overlay. Verbatim from the four identical blocks in the old chain.
function _hkTeardownForStaging(ctx) {
  if (ctx.vpOpen) vpClose();
  if (ctx.veOpen) { const cb = document.getElementById('v2close'); if (cb) cb.click(); }
  if (ctx.ebOpen) {
    brSave();
    document.getElementById('browseOverlay').style.display = 'none';
    document.getElementById('wrap').style.marginRight = '';
    brClearMedia();
  }
  if (ctx.gridOpen) {
    gridCleanupPlayers();
    gridHideContextMenu();
    document.getElementById('gridOverlay').style.display = 'none';
  }
  if (ctx.tgOpen) closeCScreen();
}

// The covering staging screens (dev0429 I, dev0447 St, dev0466 O, dev0521 X).
// Each toggles itself on its own key; any OTHER nav key closes it first, then
// falls through to open the requested screen. Order here mirrors the old
// if-chain order (i → s → o → x) so cross-screen presses behave identically.
const HK_STAGING = [
  { key: 'i', isOpen: () => (typeof window.isIgScreenOpen === 'function') && window.isIgScreenOpen(),
    open: () => { if (window.openIgScreen) window.openIgScreen(); },
    close: () => { if (window.closeIgScreen) window.closeIgScreen(); } },
  // (dev0837) St moved to SHIFT+S. `shift: true` keeps it out of the bare-letter
  // toggle below — the dispatcher only ever sees a lowercased key, so a bare s can
  // no longer open it — while leaving it in this list so every OTHER nav key still
  // closes it on the way past. ⇧S reaches it through window._hkStagingToggle,
  // claimed in core.js's window-capture handler (bare s stays the grid slideshow).
  { key: 's', shift: true, isOpen: () => (typeof window.isStScreenOpen === 'function') && window.isStScreenOpen(),
    open: () => { if (window.openStScreen) window.openStScreen(); },
    close: () => { if (window.closeStScreen) window.closeStScreen(); } },
  { key: 'o', isOpen: () => (typeof window.isOScreenOpen === 'function') && window.isOScreenOpen(),
    open: () => { if (window.openOScreen) window.openOScreen(); },
    close: () => { if (window.closeOScreen) window.closeOScreen(); } },
  { key: 'x', isOpen: () => (typeof window.isXScreenOpen === 'function') && window.isXScreenOpen(),
    open: () => { if (window.openXScreen) window.openXScreen(); },
    close: () => { if (window.closeXScreen) window.closeXScreen(); } },
];

// ── THE REGISTRY ─────────────────────────────────────────────────────────────
window.HOTKEYS = [

  // ── Registry-dispatched screen keys (fn entries) ───────────────────────────
  // (dev1020) dev: true was missing, so this was the one staging-screen entry that
  // could surface in USER-mode help. The flag is display-only (helpfloat filters on
  // it); the screen itself has always refused to open in user mode.
  { key: 'i', label: 'I', group: 'Screens', scope: 'global', dev: true,
    desc: 'Toggle the I (Instagram staging) screen',
    fn(ctx) { /* handled via HK_STAGING in the dispatcher */ } },

  { label: 'Alt+A', group: 'Screens', scope: 'global', dev: true,
    impl: 'core.js window-capture (dev0996) → _hkStagingToggle(i)',
    desc: 'Toggle between the I (Instagram) screen and T' },

  { key: 's', label: 'Shift+S', group: 'Screens', scope: 'global',
    desc: '(dev0837) Toggle the St (bulk staging) screen — the s.json link catalogue. Moved off bare s, which now means only the slideshow (on the Grid) and nothing at all elsewhere.',
    fn(ctx) { /* handled via window._hkStagingToggle, claimed in core.js */ } },

  { key: 'o', label: 'O', group: 'Screens', scope: 'global',
    desc: 'Toggle the O (org-review) screen — Orgzly notes in o.json',
    fn(ctx) { /* handled via HK_STAGING in the dispatcher */ } },

  { key: 'x', label: 'X', group: 'Screens', scope: 'global',
    desc: 'Open the X (search-results) screen — finder hits in x.json. (dev1285) Inside X, x deletes the focused row instead; leave X with Esc or t.',
    fn(ctx) { /* handled via HK_STAGING in the dispatcher */ } },

  { key: 't', label: 'T', group: 'Screens', scope: 'global',
    desc: 'Return to the Table (saves an open E screen first). On the grid this is the constantly-used way back; only while the MODES menu has the keyboard does t mean Turn instead (dev0837/0844).',
    fn(ctx) {
      if (ctx.tgOpen) { closeGridList(); return; }
      if (ctx.vpOpen) vpClose();
      if (ctx.veOpen) {
        const cb = document.getElementById('v2close');
        if (cb) cb.click();
        window._cameFromGrid = false;
        setTimeout(() => buildTable(), 50);
        return;
      }
      if (ctx.ebOpen) {
        brSave();
        document.getElementById('browseOverlay').style.display = 'none';
        document.getElementById('wrap').style.marginRight = '';
        brClearMedia();
      }
      if (ctx.gridOpen) {
        gridCleanupPlayers();
        gridClearCut();
        gridHideContextMenu();
        document.getElementById('gridOverlay').style.display = 'none';
      }
      _cameFromGrid = false;
      buildTable();
    } },

  { key: 'g', label: 'G', group: 'Screens', scope: 'global',
    desc: 'Open the Grid — from a fullscreen page (V/Ie/Xs/Q) it closes that page and drops you back on the Grid. In the Grid itself G opens the hovered cell’s SOURCE PAGE instead (its linkpage, or the link itself for YouTube/Vimeo/IG/articles, or the page worked out from a Flickr, Wikimedia or iNaturalist picture address; for a raw image with no source page, either mode opens a Google Lens reverse-image search; a raw video gets a toast).',
    fn(ctx) {
      if (ctx.tgOpen) { closeGridList(); gridShow(); return; }
      // If in VP (Video/Image View), close it and stay in grid
      if (ctx.vpOpen) { vpClose(); return; } // Grid is already showing behind VP
      // If already in grid (and not in VP), open the hovered cell's link in a new tab
      if (ctx.gridOpen) {
        if (window._gridOpenLink) window._gridOpenLink();
        return;
      }
      // Close VE and go to grid
      if (ctx.veOpen) {
        const cb = document.getElementById('v2close');
        if (cb) cb.click();
        setTimeout(() => { buildTable(); gridShow(); }, 50);
        return;
      }
      // Close EB and go to grid
      if (ctx.ebOpen) {
        brSave();
        document.getElementById('browseOverlay').style.display = 'none';
        document.getElementById('wrap').style.marginRight = '';
        brClearMedia();
      }
      buildTable();
      gridShow();
    } },

  { key: 'e', label: 'E', group: 'Screens', scope: 'global',
    desc: 'Open the Editor for the focused row — video → Ev, ftext → Xe, image → Ie; ttxt/ctxt/ss/pres column focus edits THAT field. (dev1368) Mouse over ftext: e opens the ftext. (dev1438) Ctrl+E, mouse anywhere, on a YouTube row that has a transcript on disk → edit the transcript (saves to ytsummaries/)',
    fn(ctx) {
      // E = Editor — Video Editor for video rows, Text/HTML editor for ftext rows
      // (zip0133) Routing is row-content based:
      //   - isVideoRow(row)  → openVideoEditor (the existing E screen)
      //   - row.ftext or VidRange='text' → gridOpenTextEditor
      //   - otherwise → "no editor for this row type" toast.
      if (ctx.teOpen) return;
      if (ctx.veOpen) return; // already in VE
      window._salXeRun = null;   // (dev1352) a new run of the row wheel (vp.js _salRowWheel)

      // (dev0378) Column-targeted editing. When the focused column is T's `ttxt`
      // or C's `ctxt`, E opens THAT field in the HTML editor (a details block),
      // instead of the row's default media/ftext editor. The C-screen reuses the
      // same table engine, so `focus`/visCols() resolve against _cData in _cMode
      // and the editor's save() routes to c.json via the boot.js patch.
      // (dev0383) C's `ss` field edits in the SAME editor.
      // (dev0644) C's `pres` (instructional presentation deck) too.
      if (!ctx.transcript && !ctx.gridOpen && focus !== null && typeof visCols === 'function') {
        const _fcol = visCols()[focus.c];
        if (_fcol === 'ttxt' || _fcol === 'ctxt' || _fcol === 'ss' || _fcol === 'pres') {
          if (ctx.vpOpen) vpClose();
          const _tdi = vr(focus.r);
          const _trow = (_tdi >= 0 && _tdi < data.length) ? data[_tdi] : null;
          if (!_trow) { toast('No row focused', 1500); return; }
          // (dev0931) The `Lock` column. ANY value in it means this row's ctxt
          // is not editable — non-empty is the whole test, so 1 / x / "No Edit"
          // all lock it. It guards the tab rows whose body is code rather than
          // prose: their ctxt is empty on purpose and an accidental edit (or an
          // autosave of an empty editor) would be a silent write to c.json.
          // Order and label stay editable; only the text is frozen.
          if (_fcol === 'ctxt' && String(_trow.Lock || '').trim()) {
            toast('🔒 Locked row — clear the Lock column to edit its ctxt', 2200);
            return;
          }
          if (typeof gridOpenTextEditor === 'function') {
            gridOpenTextEditor(_trow.cell || '', _trow, { field: _fcol });
          } else {
            toast('Text editor not available', 1800);
          }
          return;
        }
      }
      if (ctx.vpOpen) vpClose();

      let rowToEdit = null;
      if (!ctx.gridOpen && focus !== null) {
        const di = vr(focus.r);
        if (di >= 0 && di < data.length) rowToEdit = data[di];
      }
      if (!rowToEdit && _lastGridRow) rowToEdit = _lastGridRow;

      if (!rowToEdit) {
        // (zip0184) No focused row — select the first visible filtered row
        // (same set that arrow-key navigation uses) and open its editor.
        const _visList = (typeof brGetVisibleRows === 'function')
          ? brGetVisibleRows()
          : (typeof data !== 'undefined' ? data.map((_, i) => i) : []);
        if (!_visList.length) { toast('No rows available', 1500); return; }
        const _firstDi = _visList[0];
        rowToEdit = (typeof data !== 'undefined') ? data[_firstDi] : null;
        if (!rowToEdit) { toast('No rows available', 1500); return; }
        // Also update T's focused row so it's highlighted when returning to T
        if (typeof window._setFocusToRow === 'function') window._setFocusToRow(rowToEdit);
      }

      // (zip0178) Seed _brRows / _brIdx so arrow-key navigation in Xe / Ie
      // knows where to start without reinitialising the filter context.
      _ensureBrRows();
      {
        const _di = (typeof data !== 'undefined') ? data.indexOf(rowToEdit) : -1;
        if (_di >= 0) {
          const _fi = window._brRows.indexOf(_di);
          if (_fi >= 0) window._brIdx = _fi;
        }
      }

      // (dev0462) Mouse-column-gated ftext routing. For a row that is ALSO a
      // video, ftext only wins when the mouse is over the `ftext` column
      // (x-span only). Pure text rows (VidRange==='text' or ltype==='w') always
      // open Xe. Skip the gate when the grid overlay is up.
      const _overFtextCol = !ctx.gridOpen
        && (typeof _colUnderMouse === 'function') && _colUnderMouse() === 'ftext';
      const _isVidRow = isVideoRow(rowToEdit);
      // (dev1438) Ctrl+E on T = the transcript of a transcribed YouTube row, whichever
      // column the mouse is over. None on disk (or no proxy): as plain e.
      if (ctx.transcript && !ctx.gridOpen && typeof window.yttEditTranscript === 'function'
          && typeof yttVideoId === 'function' && yttVideoId(rowToEdit.link)) {
        const _xe = () => { if (typeof gridOpenTextEditor === 'function') gridOpenTextEditor(rowToEdit.cell || '', rowToEdit); };
        window.yttEditTranscript(rowToEdit, _xe).then(opened => {
          if (opened) return;
          toast('No transcript on disk for UID ' + rowToEdit.UID, 2000);
          window._executeHotkey('e');
        });
        return;
      }
      const isText = _overFtextCol
        || rowToEdit.VidRange === 'text'
        || rowToEdit.ltype === 'w'
        || (typeof rowToEdit.ftext === 'string' && rowToEdit.ftext.length > 0 && !_isVidRow);

      if (isText) {
        // Route to the HTML/text editor (handles both rich-text slides and
        // JSON quiz definitions — the editor itself detects which).
        const _openXe = () => {
          if (typeof gridOpenTextEditor === 'function') {
            gridOpenTextEditor(rowToEdit.cell || '', rowToEdit);
          } else {
            toast('Text editor not available', 1800);
          }
        };
        _openXe();
        return;
      }

      // (zip0178) Image rows → Ie: image fullscreen + Annotate panel side by side.
      if (rowToEdit.link && !isVideoRow(rowToEdit)) {
        _cameFromGrid = ctx.gridOpen;
        if (ctx.gridOpen) {
          gridCleanupPlayers();
          gridHideContextMenu();
          document.getElementById('gridOverlay').style.display = 'none';
        }
        openIe(rowToEdit);
        return;
      }

      if (!isVideoRow(rowToEdit)) {
        toast('E = Editor (videos, ftext, or image rows)\nUse A to annotate', 1800);
        return;
      }

      _cameFromGrid = ctx.gridOpen;
      if (ctx.gridOpen) {
        gridCleanupPlayers();
        gridHideContextMenu();
        document.getElementById('gridOverlay').style.display = 'none';
      }
      // Close Annotate if open
      if (ctx.ebOpen) {
        brSave();
        document.getElementById('browseOverlay').style.display = 'none';
        document.getElementById('wrap').style.marginRight = '';
        brClearThumb();
      }
      if (window.openVideoEditor) window.openVideoEditor(rowToEdit);
    } },

  { key: 'a', label: 'A', group: 'Screens', scope: 'global',
    desc: 'Annotate panel from V; on the Grid, A toggles STEP-FRAME mode (cells with saved steps loop their local step clip, grabbed on demand); in the Table, bare A toggles the row preview — see below',
    fn(ctx) {
      // A = Annotate panel (images and videos), from V. (dev0538) From the
      // bare Table screen, core.js intercepts 'a' as the row-preview toggle
      // before it ever reaches this handler.
      if (ctx.veOpen) return; // VE takes priority

      // (dev0564) On the bare grid (no V/C/annotate overlay on top), A toggles
      // step-frame mode instead of Annotate — cells with saved steps swap to
      // their pre-grabbed local frame jpgs (grid.js gridToggleStepFrames).
      if (ctx.gridOpen && !ctx.vpOpen && !ctx.ebOpen && !ctx.tgOpen) {
        if (window.gridToggleStepFrames) window.gridToggleStepFrames();
        return;
      }

      if (ctx.tgOpen) closeCScreen(); // close C-screen before opening annotate
      if (ctx.vpOpen) vpClose();

      // Toggle: if already open, close it
      if (ctx.ebOpen) { brSave(); brClose(); return; }

      let startDi = undefined;
      if (!ctx.gridOpen && focus !== null) {
        startDi = vr(focus.r);
      } else if (_lastGridRow) {
        startDi = data.indexOf(_lastGridRow);
      }

      _cameFromGrid = ctx.gridOpen;
      brOpen(startDi);
    } },

  { key: 'h', label: 'H  /  ⇧H', group: 'Screens', scope: 'global',
    desc: 'Toggle the floating CONTEXT help — the keys and gestures of THIS window only, with the context-sensitive ones (◆) marked live. ⇧H opens this full reference instead.',
    fn(ctx) {
      // (dev0702) helpfloat.js owns `h` outright: its window-capture listener is
      // registered first (helpfloat.js leads the script list in index.html) and
      // stopImmediatePropagation()s, so core.js never reaches this dispatcher for
      // h. That is what lets H work on Ev / Xe / D / Slideshow, which core.js
      // bails out of before dispatching. This fn is the FALLBACK for a load where
      // helpfloat.js is missing — it keeps the old full-reference behaviour.
      if (typeof window.hpToggle === 'function') { window.hpToggle(); return; }
      // (zip0155) Works from any screen and in any mode.
      if (ctx.teOpen || ctx.veOpen) return; // text/video editors own their own keys
      if (typeof isHelpOpen === 'function' && typeof openHelp === 'function') {
        isHelpOpen() ? closeHelp() : openHelp();
      }
    } },

  { key: 'v', label: 'V', group: 'Screens', scope: 'global',
    desc: 'View the focused T row / the grid cell under the mouse (else the last grid row) fullscreen (V/I/Q/Xs); toggles closed if already open — except on a video, where v switches the slim timeline and the full toolbar',
    fn(ctx) {
      // (zip0159) Mirrors swipe-right behaviour.
      if (ctx.teOpen) return;
      if (ctx.veOpen) return;
      // Toggle: if fullscreen viewer is already open, close it.
      if (ctx.vpOpen) { vpClose(); return; }

      let row = null;
      // From T: use focused row
      if (!ctx.gridOpen && focus !== null) {
        const di = vr(focus.r);
        if (di >= 0 && di < data.length) row = data[di];
      }
      // (dev1073) From G: the cell under the mouse — probed afresh, so it is the
      // right cell even after 2/3/4/5 re-laid the grid under a still mouse.
      if (!row && ctx.gridOpen && typeof window._gridRowUnderMouse === 'function') {
        row = window._gridRowUnderMouse();
        if (row && typeof _lastGridRow !== 'undefined') _lastGridRow = row;
      }
      // From G: use last interacted grid row
      if (!row && typeof _lastGridRow !== 'undefined' && _lastGridRow) row = _lastGridRow;
      // Fallback: last UID
      if (!row && window._lastUID) {
        row = data.find(r => String(r.UID) === String(window._lastUID));
      }
      if (!row) { toast('Select a row first', 1500); return; }
      // Ensure grid overlay is visible if it isn't (V sits on top of it
      // visually but needs its DOM siblings to be present). Track when V
      // forced it open from T so vpClose can hide it again.
      const gOvl = document.getElementById('gridOverlay');
      if (gOvl && gOvl.style.display !== 'flex') {
        gOvl.style.display = 'flex';
        window._vpForcedGridFromT = true;
      }
      gridOpenFullscreen(row);
    } },

  { key: 'c', label: 'C', group: 'Screens', scope: 'global',
    desc: 'Toggle the Collection/Config screen (c.json grid configs)',
    fn(ctx) {
      // (dev0376) Caption toggle moved to Shift+C, handled in core.js before
      // the key is lowercased.
      if (ctx.teOpen) return;
      // (dev0571) User/mobile mode: 'c' opens the FRIENDLY config picker overlay
      // (_showMobileCPicker), NOT the dev C-table. openCScreen() renders the raw
      // Table engine, which is hidden in user mode — so on the public site 'c' hid
      // the grid and showed a blank table = BLACK SCREEN (user report). The picker
      // floats above the grid (z 999991); leave the grid mounted behind it, toggle.
      const userC = (typeof _isUserMode === 'function' && _isUserMode())
                 || (typeof _isMobileDevice === 'function' && _isMobileDevice());
      if (userC) {
        const open = document.getElementById('mobileCPicker');
        if (open) { open.remove(); return; }                       // toggle off
        if (typeof _showMobileCPicker === 'function') _showMobileCPicker();
        return;
      }
      if (ctx.tgOpen) { closeCScreen(); return; } // toggle off
      // Close any open overlays first
      if (ctx.vpOpen) vpClose();
      // (dev0376) Close the grid overlay too — openCScreen() doesn't hide it.
      if (ctx.gridOpen) {
        const gOvl = document.getElementById('gridOverlay');
        if (gOvl) gOvl.style.display = 'none';
      }
      if (ctx.veOpen) {
        const cb = document.getElementById('v2close');
        if (cb) cb.click();
      }
      if (ctx.ebOpen) {
        brSave();
        document.getElementById('browseOverlay').style.display = 'none';
        document.getElementById('wrap').style.marginRight = '';
        brClearMedia();
      }
      openCScreen();
    } },

  { key: 'd', label: 'D', group: 'Screens', scope: 'global',
    desc: 'Open the Dictionary — in the Table on the tag under the mouse (else the focused row’s first tag), and checks it as a taxon name',
    fn(ctx) {
      // (zip0158) If T is the active screen and the focused row has any tag,
      // open the dictionary FOR that tag (tree view, ancestors expanded, tag
      // selected). Otherwise open the dictionary to its last state.
      if (ctx.veOpen) return;
      let opened = false;
      if (!ctx.gridOpen && !ctx.vpOpen && !ctx.ebOpen && !ctx.tgOpen
          && typeof focus !== 'undefined' && focus !== null
          && typeof vr === 'function'
          && Array.isArray(data)) {
        const di = vr(focus.r);
        const row = data[di];
        const ids = row && Array.isArray(row.tags) ? row.tags : [];
        // (dev1445) The tag under the mouse wins (any row's chip on T); with the
        // mouse on no tag, the focused row's first tag as before. D then checks
        // the tag as a taxon name by itself (openDictCheckTag in tags.js).
        const hov = document.querySelector('#wrap .tag-chip:hover') || document.querySelector('.tag-chip:hover');
        const tid = (hov && hov.getAttribute('data-tag-id')) || ids[0];
        const open = window.openDictCheckTag || window.openDictForTag;
        if (tid && typeof open === 'function') {
          // (dev1447) Remember which row the tag came from: a click on a CHILDREN
          // chip in D then changes this row's tag to that child (tags.js).
          const htr = hov && hov.closest('tr[data-vrow]');
          const hrow = htr ? data[vr(+htr.getAttribute('data-vrow'))] : row;
          window._dictFromRow = hrow ? { row: hrow, tagId: tid } : null;
          open(tid);
          opened = true;
        }
      }
      if (!opened && window.openDictionary) window.openDictionary();
    } },

  // (dev0711) The old bare-`l` clipboard-import entry is GONE. It called exactly
  // the same wantLinks() behind exactly the same guards as `w` — a duplicate
  // alias, not a second feature — and it was standing on the letter `l` (cLean)
  // wanted for the grid. `w` is the import key everywhere now; `l` is the grid's
  // clean-view toggle (core.js window-capture → _gridToggleClean) and nothing at
  // all on T or any other screen.
  { key: 'w', label: 'W', group: 'Import & filter', scope: 'global',
    desc: 'Smart clipboard import — bare media links, or @channel + CSV. The Table and the Ig screen only, since those are where there is a row to import into. (dev0838/0844) On the GRID the letter never even reaches here: core.js swallows a bare w there, and gives it to WANDER while the Modes menu has the keyboard.',
    fn(ctx) {
      // W = smart clipboard import (Rule 1 bare links or Rule 2 channel CSV)
      if (ctx.teOpen || ctx.veOpen || ctx.ebOpen || ctx.gridOpen || ctx.vpOpen || ctx.tgOpen) return;
      if (document.getElementById('dictOverlay'))    return;
      if (document.getElementById('mergeModal'))     return;
      if (typeof wantLinks === 'function') wantLinks();
    } },

  { key: 'f', label: 'F', group: 'Import & filter', scope: 'global',
    desc: 'Toggle the filter modal — tags ∧ text search (T only; in the Grid, F toggles FallCells)',
    fn(ctx) {
      // F = open filter modal (T-view only). Modal is composite: tags ∧
      // text-field substring matches across VidAuthor / VidTitle / link /
      // ftext. Pressing F again toggles it closed.
      if (ctx.teOpen || ctx.veOpen || ctx.ebOpen || ctx.gridOpen || ctx.vpOpen || ctx.tgOpen) return;
      if (document.getElementById('dictOverlay'))    return;
      if (document.getElementById('mergeModal'))     return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      if (typeof window.openFilterModal === 'function') window.openFilterModal();
    } },

  // (dev0961) z = read the focused row's saved YouTube summary. The engines are the
  // desktop YTT tool's two python steps, driven by the proxy (/ytt/*); this key only
  // READS what is already on disk in ytsummaries/. Making one is a T row right-click
  // ▸ "Transcribe & summarise", because it runs for minutes and should be deliberate.
  { key: 'z', label: 'Z', group: 'Import & filter', scope: 'global',
    desc: 'Read the focused row‘s saved transcript summary in a scrollable window (z again, or Esc, closes it). Switch Brief/Summary/Transcript in its title bar. Nothing saved yet? Right-click the row in T ▸ “Brief summary (fast)” (main point + 1-3 bullets, ~1 min; check several rows to brief them all) or ▸ “Transcribe & summarise” — that fetches YouTube’s caption track and runs a local Ollama summary, which takes minutes and reports progress. To do a batch, tag rows “To transcribe” and use the same menu’s “Transcribe all N queued…” — they run one at a time (the 8B model owns the iGPU), Esc stops after the row in flight, and reloading the page abandons the queue. Every run is logged to ytsummaries/_runs.log whether it succeeds or fails.',
    fn(ctx) {
      if (ctx.teOpen || ctx.veOpen || ctx.ebOpen) return;
      if (document.getElementById('dictOverlay')) return;
      if (document.getElementById('mergeModal'))  return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      if (typeof window.yttHotkeyZ === 'function') window.yttHotkeyZ();
    } },

  // ── Doc entries — keys owned elsewhere, listed so Help shows the full map ──
  // (Replace with fn entries as their handlers migrate into the registry.)

  { label: 'A  or  Ctrl+I', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture (dev0538) + rowPreviewOpen',
    desc: 'Toggle the floating preview of the focused row (Space = play/pause)' },

  { label: 'Ctrl+D', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture (dev0352)',
    desc: 'Duplicate the focused row' },

  { label: 'Alt+R', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture (dev0352)',
    desc: 'Re-sort by DateModified — newest rows to the top' },

  { label: 'Alt+G', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture + _tGoSource, collection.js _salSourceOf (dev1505)',
    desc: 'Go to the source page of the focused row’s picture or video: its linkpage, else the link itself when that is a page (YouTube, Vimeo, Instagram, Sketchfab, an article), else the page worked out from a Flickr, Wikimedia or iNaturalist picture address. None known: a box says so and offers Google Lens for a picture (L, Enter or Alt+G again) and the links in the row’s text (1 to 4). Esc or any other key closes it.' },

  { label: 'Alt+N', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture + tNewRowXe (dev1307)',
    desc: 'New row: an empty row with a new UID, opened in Xe to write its ftext. Also the ➕ New row card on the T toolbar (dev1311) and the top choice of the MakeCard window (N there).' },

  { label: 'Alt+V', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture + vp.js _vpOpenCoFromT (dev1323)',
    desc: 'The focused row opens in V with the ControlOverlay (CO) panel beside it, on the first command of its numbered list (dev1324: the opening popup when it has one, the video at the start); with no command the panel waits on its list. Video FILE rows only.' },

  { label: 'Alt+V', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture + vp.js _vpOpenCoFromT → _vpQuizOpen (dev1463)',
    desc: 'On a QUESTION row (ltype q): its QUIZ PAGE, on black. Left half = the row’s text in the editor (Xe itself: it saves as always; Alt+V in the text puts in a new question). Right half = its questions as cards, redrawn as you type: the right answer green, what is said under each answer, hint and explanatory text; a question that would NOT be asked is marked red with the reason. The card of the question the cursor is in is lit; a click on a card puts the cursor on that question. (dev1464) The first card stands level with the first line of the text. A double click on the card of a question whose first line names another row (a click question’s picture, c [3308] f3126) opens that row in V with the ControlOverlay panel on the line that asks the question, its zone drawn, to look at or change; Esc there comes straight back to the quiz page, the cursor on that question. Alt+T = text on / off. Alt+A = All at once: the whole quiz on one page to take (pick an answer per question, Show all hints, Check answers, time, score, Try again, Print); Esc or Alt+A comes back. (dev1464) On that page Check answers is also Alt+G, and it needs an answer to every question first: the ones still open get a red edge. Alt+G on the page with the text = Play one by one, as a viewer meets it, then back here. 🖨 Print = the questions with their answers (in All at once: the empty quiz, or the result after Check answers). Esc closes it, back to T. In V on a question row Alt+V opens the same page.' },

  { label: '☰ All at once button (a quiz being played)', group: 'Menus', scope: 'V', dev: false, helpSection: 'Menus',
    impl: 'vp.js _vpQqStage → _vpQuizOpen (dev1463)',
    desc: 'A quiz (question row) being played one question at a time has a ☰ All at once button at the top right: the whole quiz on one page, with Check answers, the score, the time and Print. After the last question a card shows how many were right on the first try, with Again, All at once and Close.' },

  { label: 'Delete  or  Ctrl+Alt+Wheel down', group: 'Table', scope: 'T', dev: true,
    impl: 'core.js _tDeleteAction / _tDeleteWheel (dev1436); AutoHotkey passes Ctrl+Alt+Wheel through in the SLAM tab',
    desc: 'Delete the checked rows, or the focused row when none is checked; the Delete chip on the toolbar does the same. They go to deleted.json and Ctrl+Z on T brings them back. One turn of the wheel = one delete. In V opened from T: deletes the row on the screen and shows the next one (a video FILE keeps Ctrl+Alt+Wheel for its frames: use Delete there).' },

  { label: 'Wheel', group: 'Table', scope: 'T', dev: false,
    impl: 'core.js _tRowWheel → _tStepFocus (dev1331)',
    desc: 'Over the table: mouse wheel down / up = the focused row moves one row down / up, as the arrow keys do (the annotate panel goes along), not a scroll of the screen. No focused row yet: the first notch takes the top row on the screen. To travel further: the scrollbar, PageUp / PageDown, Home / End. Shift+wheel and Ctrl+wheel are left to the browser.' },

  { label: 'Ctrl+V', group: 'Table', scope: 'T', dev: true,
    impl: 'core.js keydown → vp.js _vpPlayQqFromT (dev1357)',
    desc: 'On a QUESTION row (ltype q), whichever cell is highlighted: play its questions, one after the other, on a page of their own. A question about a picture row or a frame of a video file has that picture behind it. Space skips one. The last one, No more quizzes, ✕, Esc or Ctrl+V again comes back to T. In V, where such a row shows as its text, the same key plays it and comes back to the text.' },

  { label: 'Ctrl+V', group: 'Table', scope: 'T', dev: true,
    impl: 'core.js document paste listener (dev1243)',
    desc: '(Not on a question row that has questions: there the key plays them.) On a highlighted (single-clicked) ftext cell: paste the clipboard straight into that row’s ftext — no double-click, no editor opens. Copied web text keeps its paragraphs and links (cleaned the same way as a paste inside Xe); plain text becomes one paragraph per line. An empty ftext is filled; a filled one gets the paste added at the end, so nothing already there is lost. A cell open for typing keeps its normal paste.' },

  { label: 'x', group: 'X screen', scope: 'X', dev: true,
    impl: 'x.js window-capture + core.js X bail (dev1285)',
    desc: 'Delete the focused row (archived to xdeleted.json, Ctrl+Z undoes), same as d. Leave X with Esc or t.' },

  { label: 'r', group: 'X screen', scope: 'X', dev: true,
    impl: 'x.js showLatestQueryBySize (dev1285)',
    desc: 'Show only the newest search (the Query of the rows that arrived last), highest resolution at the top. Clears the Source filter and the search box.' },

  { label: 'Enter', group: 'X screen', scope: 'X', dev: true,
    impl: 'x.js editFtext (dev1285)',
    desc: 'Edit the focused row’s ftext in Xe (double-clicking the ftext cell does the same). Saved to x.json; promote carries it into ml.json.' },

  { label: 'Alt+V', group: 'Xe editor', scope: 'Xe', dev: true,
    impl: 'xe2.js _onKeydown → grid.js COMMAND BUILDER, salCb.openXe (dev1308)',
    desc: '(dev1347) On a QUESTION row (ltype q): 1 = multiple choice, 2 = click, and an empty question is put in at the end of the text with its letters (q h a e, or bc ac) and a guide beside each. (dev1350) The video asks it with a line in its own ftext, "f3126 quiz 3307.5". On any other row: ControlOverlay (CO) commands for a video row’s ftext, same as the 🎬 toolbar button: a list (overlay during the video, overlay at the end, choices at the end, opening popup), a number picks one, a small form asks for its parts, Enter writes the line under the line the cursor is on. With the cursor on a command line it opens that line to change it. Options: S sound off, X once, Z size, E transparency, R whole picture (overlay at the end) (hold Alt with the letter while typing in a box). (dev1350) The line it writes is one line: when, type, referent, like "f321-602 overlay 3272 x0 y0 muted" or "f258 quiz 3307.4"; times are frames. (dev1316) No cells any more: an overlay goes where Location puts it (x y); a double-click on the small screen = that fifth of the screen at 100%. (dev1310) The Row box also takes the name of a picture kept in the text ([p, a pasted picture, ]); Location = hold the mouse on the small screen to put the corner anywhere; the mouse wheel over the Size and Transparency cards changes them 10% and 5% a notch. (dev1311) Fade card: seconds an overlay takes to fade in and out (0.1 unless said; wheel = 0.1 s a notch, F steps). Number 8 = TextArrow (dev1316, was Pause): arrows and text boxes; the video waits at Start for Wait seconds (4 unless said), or W = it plays on and they show from Start to End (they are put in place in V). In a named text a line that is just [3267] reads in that row’s text; [3267|3268] = 3267 on a desktop, 3268 on a phone. (dev1317) Named texts are now called variables; in the popup and end forms V opens that variable. Esc cancels. (dev1325) In an overlay form, C (Alt+C in the Row box) = the last 20 video and picture rows opened in V or P as thumbnails with their descriptions; a click puts its UID in the Row box. (dev1328) Text rows too; on the sheet A = all, S = text only, D = video only, F = picture only. (dev1329) A text row as an overlay shows its words: the whole text fitted into the box (white, or the slide’s own colours); size, transparency, fade and travel work on it as on a picture. A new overlay starts at the frame on the screen (From rounded down), so it shows at once; the time in the panel keeps one width, so the list no longer jumps, and the list keeps its scroll place.' },

  { label: 'Alt+V', group: 'Viewer', scope: 'V', dev: true,
    impl: 'vp.js vpKeyHandler → _vpCmdPanel → grid.js COMMAND BUILDER, salCb.openV (dev1308)',
    desc: 'ControlOverlay (CO) commands panel, on a video FILE row: beside the video, the row’s ftext commands in time order (opening popup, overlays, overlay at the end, choices at the end; a line that was not understood is marked). A = add one (dev1347: the card stays at the top of the panel, over the forms too; Shift+A in the TextArrow form, whose own A adds an arrow), a number = change one, U = undo, Esc = close. In an overlay form: type the row number, put it in place on the Location screen (double-click = that fifth of the screen at 100%; dev1316, no cells any more), Q = from is now, W = to is now, S sound off, X once, Z size, Enter writes it into the ftext and the picture shows it at once; T switches a command off or on (a ; in front), Delete removes it. (dev1350) Every command is ONE LINE of the ftext: when (a frame), type, referent: "start popup %a%", "f321-602 overlay 3272 x0 y0 muted", "f258 quiz 3307.4", "f3135 textarrow pause4 | …", "end-99 overlay %x%", "end choices Repeat, End". The forms count in frames (From, To, Start, End; the second beside them); the mouse wheel over such a row = 1 frame a notch, with Shift 10. A command goes into the text in time order. A question is asked by its line in the VIDEO’s ftext; the words stay in the question row (ltype q), also when DeleteCommand takes the line out. In the list, a question its row keeps for this video that no line asks yet is shown at the bottom: a click puts its line in. Space and the arrows still work the video. (dev1310) G = the video goes to From and waits there. The Row box also takes the name of a picture kept in the text ([p, a pasted picture, ]). Location: hold the mouse down on the small screen and the overlay’s top-left corner follows (R = whole picture, overlay at the end only; arrows in the x / y boxes move it half a per cent). Mouse wheel over the Size card = 10% a notch, over the Transparency card = 5% a notch (E steps 0, 25, 50, 75). (dev1311) Fade card: seconds the overlay takes to fade in and out, 0.1 unless said; mouse wheel = 0.1 s a notch, F steps 0, 0.1, 0.5, 1. New command 8 = TextArrow (dev1316, was Pause): the video stops at Start (it opens at where the video is; Q = is now, G = go there) and waits Wait seconds (4 unless said), then goes on; or W = the video plays on and they show from Start to End (E = End is now). After G, Space plays from Start without stopping. Mouse wheel over the Start / End rows = 1 frame a notch, with Shift 10 (the picture follows), over the Wait row = 0.5 s. What is being built also shows while the video plays. A = add an arrow, B = add a text box; drag them on the picture, drag the two round ends of the picked arrow; K kind (block, line, curved, ring), C colour, Z or mouse wheel = size, X bows a curved arrow the other way, D removes the picked one, N or its number picks the next. (dev1317) In the list, X / C / V (or Ctrl+X / C / V) = cut / copy the command the mouse is on (yellow edge), paste the copy after it; the copy can go into another row. Named texts are now called variables. Opening popup form: G = the video to its start with the popup up as the form has it; V = open its variable to change it (Alt+V while typing in the box). An overlay shown with G is up at once (a standing video skips the fade). (dev1319) A command opened from the list goes to its place at once (as G). TextArrow Message: words to the left; drag the box on the picture to put it anywhere, R = back to the bottom. (dev1320) The form heading starts with the command’s number in the list; G also in the Variable-shown-at-the-end form (to where it comes up) and the Choices-at-the-end form (to the end); a TextArrow being built shows on the picture only at its own moment (a wait: that one frame). (dev1321) No G any more: a command opened goes to its place by itself, and so does a change of its time; mouse wheel over From / To = 1 frame a notch, with Shift 10 (the video follows). Every change is written by itself (0.45 s after the last one; Enter = Done, back to the list); Ctrl+Z = back one change, Ctrl+Shift+Z = back to how it was when it was opened. (dev1322) The Location screen is gone: drag the overlay itself on the picture (a yellow frame lies over it while the video stands still); double-click it = that fifth of the screen at 100%; mouse wheel over it = its size. Wheel over To = the video on the last frame the overlay still shows. An overlay can travel: D switches whether dragging and sizing set where it STARTS (video at From) or ENDS (video at To’s last frame); R = no travel; the line gets "to x60 y20 size150". (dev1323) Start and End rows, each with its own Size and Transparency card (wheel over a card; Z / E step the side D picks); the end’s transparency is written after "to" too. Alt+V opens the panel on the row’s first overlay. While the video plays, the panel shows the form of the overlay that is up (the latest one when two are up) and the numbered list when none is. (dev1352) G = Go, the card at the top of the list and of every form: the picture at once as a viewer sees it (the question is up and can be answered, the handles are gone); G again or Esc = back to the developer’s view. In the list it is the command the mouse is on, else the next one. Hold the mouse on a command in the list = its frame and what it shows, until you let go; a single click opens it. Questions on one frame are numbered in the order they are asked, f3126.1, f3126.2: hold one and drag it over the other to change the order; Alt+V opens on the first command of the list. The lit Size / Transparency cards are the side D picks (what the video shows). A TextArrow wait now holds every time it is played into (it almost never did since dev1316); started right at its moment, the video still plays on. (dev1325) In an overlay form, C (Alt+C while typing in the Row box) or the "recent rows" card beside the Row box = a sheet of the last 20 video and picture rows opened in V or P (newest first, this row left out), each a thumbnail with its description beside it; a click or its number key (0 = the 10th) puts its UID in the Row box. C or Esc closes the sheet. (dev1328) The sheet keeps text rows too (opened in V or Xe); on the sheet A = all, S = text only, D = video only, F = picture only. (dev1329) A text row as an overlay shows its words: the whole text fitted into the box (white, or the slide’s own colours); size, transparency, fade and travel work on it as on a picture. A new overlay starts at the frame on the screen (From rounded down), so it shows at once; the time in the panel keeps one width, so the list no longer jumps, and the list keeps its scroll place. (dev1348) Tabs at the top: All, Overlay (everything but the questions), Quiz (the questions); the Tab key goes to the next one, and the list, the numbers, the wheel and the playing video keep to the tab. Lock (a click, or L in the list), pressed on the Overlay or the Quiz tab: viewers of this row, on 8080 and on slam.com, see only that kind (a line "start lock overlay" in the ftext); pressed again on that tab, or on All = everything; on the other tab it locks to the other kind. DeleteCommand beside AddCommand: in a form it deletes the open command; in the list Del deletes the one the mouse is on, the card asks which. Ctrl+Z in the list (or U) takes the last change back, a deleted command or question too. All directions are out of sight: the small ? button beside the ✕ (or the ? key) shows and hides them. A multiple choice question takes as many tries as the viewer wants; a click question three wrong ones.' },
  { label: 'Alt+C', group: 'Viewer', scope: 'V', dev: true,
    impl: 'vp.js vpKeyHandler → _vectToCutter → llc.js llcOpenLocalFile (dev1474)',
    desc: 'On a video opened from disk into VECT: the same file in the lossless cutter (LLC), with A, B and the playhead. In the cutter, v comes back to VECT, Shift+V opens the clip just saved in VECT, and r / Shift+R is a lossless quarter turn.' },
  { label: 'Ctrl+V', group: 'Viewer', scope: 'V', dev: true,
    impl: 'vp.js vpKeyHandler → _vpStillPanel → grid.js COMMAND BUILDER, salCb.openV (dev1354)',
    desc: 'On a PICTURE or a TEXT PAGE (Alt+V too): the ControlOverlay (CO) panel beside it, for overlays (1), TextArrows (8) and questions (9). There are no frames: every command starts with f0000, and the questions are f0000.01, f0000.02 … (99 at most), like "f0000.01 quiz 3307.5" and "f0000 overlay 3272 x0 y0 size150". (dev1355) G or S after the m, "m G [3312] f0000": G = general, any row can ask it; S = specific to the picture or video it names. In the list Q shows the general questions of every question row, a click asks one here; in a question’s form S switches G / S. The questions come up as soon as the page is opened, one after the other; Space skips one. (dev1356) Once a question is answered, here and on a video, any key goes on, or the countdown square beside Next question / Continue does (5 s; click or tap it to pick 1 to 20, kept on that device). Overlays stay as long as the page is open; TextArrows are out of the way while a question waits. X / C / V in the list also carry a command between a video and a picture or text page. A text of several pages shows them on its first page. The lines are not shown as words of the page. On a video Ctrl+V stays the toolbar’s switch.' },
  { label: 'Wheel', group: 'Viewer', scope: 'V', dev: true,
    impl: 'vp.js _salRowWheel (dev1326, dev1327)',
    desc: 'With T underneath (V opened from T, or the editors E, Ie and Xe): mouse wheel down / up = the next / previous row of T (its filter and order). V stays V (any kind of row) and T\u2019s focus follows; Ie, Xe and E open the next row in the editor for its kind, as N / J do in E. A wheel over something that scrolls (a list, the CO panel when its list is long) or over a box with its own wheel stays theirs. Not from G, not in a slideshow. (dev1327) With the CO panel open in V, the wheel = the CO commands (as Alt+wheel), not the rows: down = the earlier one, up = the later one (dev1353); Esc closes the panel and the wheel goes back to rows. In Xe a long text scrolls with the wheel only after a click in the text; until then (and after a click on the title bar) the wheel over the text = the next / previous row. (dev1352) A run of the wheel that begins in Xe stays in Xe: every row that has ftext opens there, a video too, also on the way back; a row without ftext opens in its own editor. E pressed on T starts afresh.' },
  { label: 'Alt+Wheel', group: 'Viewer', scope: 'V', dev: true,
    impl: 'vp.js _vpAltWheel → grid.js salCb.step (dev1319)',
    desc: 'On a video FILE row: wheel down / up = the earlier / later ControlOverlay command of this row (time order; dev1353), opened in the CO panel (it opens if shut), the video at its place.' },
  { label: 'Ctrl+Alt+Wheel', group: 'Viewer', scope: 'V', dev: false,
    impl: 'vp.js _vpAltWheel (dev1319); AutoHotkey passes Ctrl+Alt+Wheel through in the SLAM tab',
    desc: 'On a video FILE: wheel down = one frame on, up = one frame back (the video pauses).' },

  { label: 'Alt+-', group: 'Xe editor', scope: 'Xe', dev: true,
    impl: 'xe2.js _onKeydown (dev1244)',
    desc: 'Insert the ══ divider line at the cursor, same as the toolbar button. For image rows: subject line first, then the divider, then the other facts. Xs shows each side of a divider as its own page.' },

  { label: 'Shift+F', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture',
    desc: 'Clear all filters instantly; (dev1312) the focused row stays in view, centred' },

  { label: 'Esc', group: 'Table', scope: 'T', dev: true,
    impl: 'core.js _tEscHome (dev1464)',
    desc: 'With nothing open over or beside the table: a filtered T loses its filters, the focused row kept and centred (the same as Shift+F); an unfiltered T goes to its newest row (the highest UID number). A run of picked cells is let go first. With something open (the F box, a panel, a menu, a card, a text field) Esc closes or leaves that, as before. Esc no longer takes the focus off the row.' },

  { label: 'Shift+T', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js window-capture (dev0580) + tInsertTextRowAboveCellA',
    desc: 'Insert a new empty text row (ltype t, UID <1a-row>_t) at grid cell 1a — bumps every assigned cell one slot (5e falls off) and switches to the 5×5/25 grid' },

  { label: 'r', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js table-level handler (dev1165) → _hkStagingToggle(i)',
    desc: 'Open the I screen' },

  { label: 'p', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js table-level handler (dev1187) → tOpenMediaFinder → proxy /x/finder',
    desc: 'Open the desktop media finder (linkfinders/mediafinder.py — Images | Videos | History tabs) already searching for the focused row: its species tag, else its title. Video rows search videos, everything else images; the row right-click menu offers both. Needs proxy.js running.' },

  { label: 'Shift+R', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js table-level handler',
    desc: 'Slideshow — Review mode (local-media triage)' },

  { label: 'Q', group: 'Table (window-capture)', scope: 'T', dev: true,
    impl: 'core.js table-level handler (dev0305)',
    desc: 'Open the Q local-media table (q.html, new tab)' },

  { label: 'Shift+D', group: 'Names', scope: 'T / D', dev: true,
    impl: 'helpfloat.js → d_names.js _salNamesKey (dev1360)',
    desc: 'Open Names: how a name is said, what it means, its word parts and why it was chosen, with separate entries for scientific and common names. From T it opens on the focused row’s first taxon, from D on the open tag. In Names: f = find, F = clear, n = new, ↑ ↓ = next name, Ctrl+Enter = save, Esc = back, t = T' },

  { label: '2 / 3 / 4 / 5', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (zip0153)',
    desc: 'Resize grid to 2×2 / 3×3 / 4×4 / 5×5 (locked while a C-source 17/19/portrait layout is active)' },

  { label: '1–9', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0387)',
    desc: 'While a moving-cells mode is active: pick the variant' },

  { label: 'Shift+C', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0376/0704)',
    desc: 'Toggle closed captions on all YT/Vimeo grid cells. (dev0704) USER MODE SWAPS THE PAIR on the grid: there bare c toggles the captions (zoom level 1 to see them) and Shift+C opens the grid picker. Dev is unchanged.' },

  { label: 'L', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0710) → grid.js _gridToggleClean',
    desc: 'cLean view — hides every piece of chrome the app paints over the pictures: the per-cell labels (1a, 1b …), the top-left info line, the floating ← back arrow and (dev0721) the bottom-right button strip (grid name / T / C / TM) plus the UID and version badges. Nothing stops working; L again restores them. Persisted in localStorage (slam-grid-clean). Grid overlay only — (dev0711) bare l means NOTHING on any other screen now (its old clipboard-import alias of w was retired), and in a full-screen cell V keeps it (save loop).' },

  { label: 'Ctrl+C', group: 'Grid', scope: 'G', dev: false,
    impl: 'collection.js / slideshow.js → grid.js _salToggleCtext (dev0978)',
    desc: 'Toggle ctext — hide / show the captions of a “+” (or “1”) Label collection or a grid loaded from T, in G and in the slideshow (Vss). Also “Toggle ctext” on the G right-click / long-press menu. (dev1050) For this viewing only — every collection opens with captions shown. Ignored while text is selected, so a real copy still copies.' },

  { label: 'Ctrl+Z', group: 'Slideshow (Vss)', scope: 'Vss', dev: false,
    impl: 'slideshow.js _ssOverviewToggle (dev0988)',
    desc: 'OVERVIEW — the map of the show you are watching. Every picture of the run as a numbered tile, the one on screen ringed; click any tile to jump straight to it. The number on a tile is its PAGE number: where it falls when the grid is read left to right and then down the next row, which is also the number a link carries (?c=NAME&p=5 opens that grid and plays it from page 5; ?ss=ID&p=5 does the same through a slideshow id). So on a shuffled show the numbers come out of sequence on purpose — they say which cell you are looking at, while the counter in the header says how far along you are. The show holds while the map is up and carries on where you leave it. Esc or Ctrl+Z closes it, and Esc closes the map before it closes the show. In dev mode each tile carries a 🔗 that copies that page’s sealifeandmore.com link to the clipboard.' },

  { label: 'Ctrl+V', group: 'Grid', scope: 'G', dev: true,
    impl: 'collection.js _gridPasteSource (dev0548)',
    desc: 'Over a hovered cell: paste the clipboard URL into the row’s linkpage (the source page found via g’s reverse-image search), clearing its “noLinkpageYet” marker. The bottom-left pill counts how many rows still need a source.' },

  { label: 'M', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0844) → collection.js _gmModesKey',
    desc: 'MODES — raises the window listing everything the grid can be doing, one letter each: R = Regular (the plain grid), T = Turn, F = Fall, W = Wander, D = Fold. (dev0937) Q is no longer among them: it was a named stub standing in front of the real flash-card quiz (quizcells.js, dev0901), which now answers bare q on the grid in every state. It also says what a CLICK on a cell means in whatever is running, which was documented nowhere before dev0705. M is a MENU key and nothing else — it toggles the list and never stops anything; R is the off switch. That split is the dev0844 correction to dev0837, where f was the door in AND the way out, so "close this window" and "stop what I started" could not be done separately. (dev0937) The card gets out of the way the moment ANY choice is made — you asked for the waterfall to watch it, not to read about it, and a chooser that answers a choice by staying up has to be dismissed twice; M brings it back to switch. It used to reappear whenever a letter left nothing running, which kept the choice letters claimed for a second press at the cost of the menu turning up under your hand every time you turned something off. Esc hides it too, and leaves what is running alone. A floating ✕ under cell 5c does R’s job for anyone without a keyboard. Was F from dev0705 to dev0843 — bare f on the grid is now inert.' },

  { label: 'R  /  T  /  F  /  W  /  D  (in Modes)', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0844) → collection.js _gmChoiceKey',
    desc: 'The modes, one letter each, claimed ONLY while the Modes menu has the keyboard — M has raised the card, or something is already running. Outside it, t still goes back to the Table, d still opens the Dictionary and f / w are inert; those are the keys used constantly here, which is exactly why the choice letters borrow them rather than take them. R is the exception: it works cold, because "put this grid back to normal" must not require finding a menu first. — R REGULAR: stops every engine, unfolds a fold, drops the card; a no-op when the grid is already plain. T TURN: click any cell and it turns over on its LONG midline (a landscape cell about its horizontal one, a portrait cell about its vertical one) to show the back — the row’s tag chips in the top half, one per line, all at one medium size, shrunk only as far as a long chip needs to fit, and the first five lines of its ftext below. Click again and it turns back, a video resuming from exactly the frame it stopped on. (dev0841) The picture turns at full brightness — nothing is ever painted over it — against a black-grey backdrop laid over the cell’s slot for the duration. BOTH HALVES run the same easing on their own progress, committing to the turn at once and easing into the end; making them time-reverses of each other was the whole of the long-running "it fades before it turns" bug, since reversing a decisive-then-settling motion gives a dormant-then-vanishing one. The two halves hand over on the Web Animations API, so there is no hole at the midpoint. (dev0842) And the return turns the SAME WAY ROUND as the outward trip rather than unwinding: on a landscape cell the top goes away from you in both directions, on a portrait cell the right edge does — one card being turned over and back over, not a film run backwards. A box floats under cell 5c with the spin number (1-20, default 8): a turn lasts 2/n seconds — the default 8 gives 0.25s, 1 is the slowest at two full seconds — and the value is remembered for next time. F FALL: the cells come off the cliff, bounce and re-enter (this was w from dev0837 to dev0843). W WANDER: the cells travel round the grid (this was r); its variants are listed UNDER it on the card because each is a different answer to "what happens when I click a travelling cell" — plain wander plays/pauses it, 1 = cascade flies it to a free slot, 2 = swap glides it into another’s place; pressing the running variant’s own number returns to plain wander. D FOLD: see its own row.' },

  { label: 'D  (in Modes) — Fold', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0844) → fold16.js _fold16ModeToggle',
    desc: 'FOLD MODE — the fold, which used to be a saved LAYOUT of its own (16F), lent instead to any ordinary grid. (dev0846) The layout is retired: T’s Mark-Grid chooser has lost its “13 ⧉” chip and C can no longer resolve a `cells: ‘16F’` token, which now reads as the plain square the config actually is — the two that carried it, HermitCrabAndPix_d and BoxerCrabsVideos25_d, are full 5×5s and fold on D like anything else. c.json was not rewritten. (dev0937) On ANY grid of sixteen cells or more — it was plain squares only, on the reasoning that 17 / 19 merge their middle and the portrait grids are rectangles, so 2b-4d were not there to be folded. That confused the grid’s cells with the fold’s: the fold has always drawn its own 4×4 footprint and its own thirteen slots, and gridShow’s `src` hop already lets a slot take its media from a differently-named cell. So the only real question is whether the grid has enough pictures, and the answer is sixteen. D re-lays the cells already on screen into the fold’s ten-cell staircase and they fold exactly as the old 16F did, 10 → 7 → 4 → 1 — and (dev0937) IT DOES IT ITSELF, on a loop, from the moment the mode starts: fold the lower-right block, then the upper-left, then the centre, then open them again in reverse, half a second between folds. That order is the geometry, not a preference — the centre block contains 2b and 3c, so it can only close once the two corners are inside it. (dev0938) THE CIRCLES AND THE DOUBLE-CLICK ARE GONE with it — the three dots at the interior corners, their near-miss catcher, and the _fold16ClaimDoubleTap hook grid.js tested ahead of its own editor routes. Nothing operates the fold now, so a double-click on a folding grid means what it means on any other grid. The dev-only ⏱ pill still tunes the speed; the pause stays half a second whatever the folds are doing. D again (or R, or the ✕) puts the grid back the way it was — and (dev0938) really does: a fold in flight is now called off by a generation counter (_f16Gen), where before its rAF loop ran on to a finish that re-applied the fold’s centred SQUARE template over the plain grid R had just rebuilt. Manually that was a fraction of a second you had to hit on purpose; with the fold always in flight it was almost every time, and it read as “the cells stay square after leaving Fold”. Two things differ from the old saved layout. The FOOTPRINT is borrowed — the fold only ever occupies 1a-4d, so a 5×5 simply uses its top-left 4×4 and leaves row 5 and column e out. And the BACK FACES have no 1aB / 3cB / 4dB keys to read, because an ordinary config has never heard of them; they come instead from three of the cells the staircase does not use, in reading order — 1c is block A’s back (the corner fold onto 2b), 1d is block B’s (the centre fold), 2d is block C’s (the corner fold onto 3c). Which is why the mode wants THIRTEEN cells: ten for the paper and three for what is written on the other side. 3a, 4a and 4b sit it out. It refuses only on a grid too small to fill it, and says so with the count. Where the thirteen slots get their pictures is _fold16ModeBuildSrc: a square grid keeps the arrangement it had (1a-4d are really there) and only the backs borrow, with an empty spare handing on to the next filled cell anywhere on the grid; any other layout borrows all thirteen, walking its own cell list in its own reading order, filled cells first. Nothing is written — _gridCurrentLayout keeps reporting the grid’s real layout, so a Ctrl+Alt+G save during a fold saves the grid, not the fold.' },

  { label: 'S', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0516)',
    desc: 'Play the grid as a slideshow' },

  { label: 'B', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0638/0673/0674) → grid.js gridBufferScopeCycle',
    desc: 'First press raises the sticky CLEAN PLAYBACK panel (bottom-left; Esc closes it) showing mode, scope, pre-roll, adaptive and the measured spin-up. While it is up, b cycles how far buffered playback reaches: NORMAL (desktop squares ≤4×4) → WIDE (plus the 17/19 layouts — the default since dev0673) → ALL (every size & device; 2 players per cell, so 27 cells = 54) → NONE (hard off). Anything outside the scope falls back to the single-iframe mount and shows YT’s center play/pause chrome. Ctrl+B still cycles the buffer MODE (off/cut/fade); ?buf=normal|wide|all|0 sets the scope for one load.' },

  { label: 'Shift+B', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0673) → grid.js gridBufferAdapt',
    desc: 'Raises the same CLEAN PLAYBACK panel; while it is up, toggles adaptive per-segment pre-roll (default ON). Each segment warms its hidden layer for min(global pre-roll, its own duration ÷ 2.5) rather than one flat value, floored at 0.8s and never more than half a segment. (dev0674) It also measures each cell’s real seek→playing latency and uses that as the floor, climbing 25% after any reveal it had to show dirty and relaxing on clean laps — so a slow cell tunes itself up without you pressing anything.' },

  { label: '[  /  ]', group: 'Grid', scope: 'G', dev: true,
    impl: 'collection.js (dev0346/0674)',
    desc: 'Whole-grid zoom ±0.1 — EXCEPT while the CLEAN PLAYBACK panel is open (b), where they become buffer pre-roll ∓0.5s with the panel as the live readout. − / + always adjust the pre-roll regardless of the panel. Ctrl+[ / Ctrl+] zoom just the hovered cell either way.' },

  { label: 'Ctrl+V', group: 'Viewer', scope: 'V', dev: false,
    impl: 'vp.js vpKeyHandler (dev0981) → vpToggleSlimChrome',
    desc: 'On a video in V or Vss: switch between the thin timeline strip over the picture and the full toolbar (speed, A-B, frame steps) — the same as the small ▴ / ▾ just above the right end of the bar. V and Vss open thin; V opened from T opens full. Bare v does the same on a video. A focused text field keeps its paste.' },

  { label: 'Shift+C', group: 'Viewer', scope: 'V', dev: false,
    impl: 'vp.js vpKeyHandler (dev0982) → vpToggleCC',
    desc: 'On a YouTube / Vimeo video in V or Vss: captions on / off, same as the CC button. Sticky — remembered for every later V / Vss video (localStorage slam-v-cc). No toast. On a disk video ⇧C stays the crop toggle.' },

  { label: 'Z', group: 'Viewer', scope: 'V', dev: false,
    impl: 'vp.js vpKeyHandler (dev0672) → _vpEmbedZoomArm',
    desc: 'On an IG/TikTok post in V: arm/disarm the ⤢ zoom (same as the toolbar button). Armed = hold to enlarge, drag to pan, double-click for usual size; disarm to hand the picture back to the player. Inert on any other kind of row, where Z still rotates a visible crop frame.' },

  { label: 'Q  /  Shift+Q', group: 'Grid (window-capture)', scope: 'G', dev: false,
    impl: 'core.js window-capture (dev0669/0671) → grid.js gridNewEmbed',
    desc: '(dev0937) On the grid in every state — the Modes menu no longer shadows it; and on a grid holding flash cards bare q is the QUIZ (quizcells.js), which answers first. Otherwise: new embed — reload the hovered IG/TikTok cell (Shift+Q: every embed on the grid) so it can play in the cell again. Those embeds allow ONE inline play each; after it the caret only offers to open the post on their site. Mostly a manual override now: since dev0671 a played cell re-primes itself once its clip has run. Also on the cell’s right-click menu and the ↻ chip on an armed cell.' },

  { label: 'Esc', group: 'Everywhere', scope: 'global', dev: false,
    impl: 'core.js window-capture + per-screen handlers',
    desc: 'Defocus text / deselect row; steps back Xs→Xe→T and closes V/Ie/Ev (never closes T)' },

  { label: '0', group: 'Everywhere', scope: 'global', dev: false,
    impl: 'core.js window-capture (dev0570) → boot.js _toggleFullscreen',
    // (dev0703) Don't call it "the F11 key": F11 is the WINDOWS browser
    // shortcut. On a Mac the browser's own fullscreen is Ctrl+⌘+F (and ⌘+Ctrl+F
    // in Safari), so `0` is the one binding that means the same thing on both.
    desc: 'Toggle browser fullscreen from any screen — the app’s own key for it (the browser’s equivalent is F11 on Windows, Ctrl+⌘+F on a Mac)' },

  { label: 'Ctrl+K', group: 'Everywhere', scope: 'global', dev: false,
    impl: 'helpfloat.js window-capture (dev1199) → cpOpen',
    desc: 'WHAT CAN I DO, AND HOW, in two lists. First press: SKILLS, what can be done on this screen, what on the left and how on the right (the key, the mouse action or the button), in groups by purpose: Navigation (T, I, G, C first), Moving around, Display, Modes, Video and image skills, Filtering, Finding resources, Dictionary, Editing and so on, then the step-by-step “How do I …” list and what is new. Second press: HOTKEYS, every key and mouse action that works on this screen, the key on the left, in groups by the kind of key (letters, Shift, Ctrl, Alt, arrows and signs, mouse, touch) and in key order. Third press closes; so does Esc, which puts the caret back. (dev1517) The box opens WITHOUT the cursor in its text box, and the top line names five letters: a) hotkey list, s) skills list, d) dev only, f) user only, g) user + dev (the start; dev-only rows then have their own colour). The chips can be clicked too. Click in the text box to type a word or two (“crop”, “watermark”, “caption”): the group with the best match comes first, the other screens included, and what was typed stays when the list is changed; a click anywhere else in the box gives the letters back. In VECT (the crop and trim tool) its own keys come first, under the headings of its H sheet, then the chips of its bar. With the ControlOverlay panel open, or a grid mode running, its own rows come first. A key that is described in several places has one row: pick it and the rest shows under it. Tab goes to the next group, ↑ ↓ choose. Enter on a row marked ⏎ does it (presses the key or clicks the button); on any other row Enter opens its full text. The same box is the 🔎 Search button on the H strip.' },

  { label: 'Ctrl+.', group: 'Everywhere', scope: 'global', dev: true,
    impl: 'screenrec.js window-capture (dev0723) → /rec/start · getDisplayMedia',
    desc: 'SCREEN RECORDER — press once to go full-window (if it isn’t already) and start recording the whole screen, mouse pointer and all, with no sound; press again to stop. Saves Downloads/ScreenRecording_<date-time>.mp4 at a modest 1280-wide / 20fps, so a few minutes of demo is a few MB. A small red dot in the top-right corner says it is running (clicking it stops too). It records through proxy.js — ffmpeg gdigrab, no dialog — and only if that is not running does it fall back to the browser’s own capture, which asks you to pick a screen first. Dev mode only.' },

  // ── Gestures — swipe / mouse idioms (no fn; documented, not dispatched) ────
  // helpSection:'Gestures' renders these as their own Help sub-section. Because
  // that name has no "hotkey" in it, the Hum mobile filter keeps the swipe/tap
  // rows and drops the Shift/Ctrl/Alt/R-click rows on its own.
  { label: 'Swipe → on a cell', group: 'Gestures', scope: 'G', dev: false, helpSection: 'Gestures',
    impl: 'grid.js pointer swipe',
    desc: 'Open that cell fullscreen — V (video) / Ie (image) / Xs (slide) / Q (quiz). (dev1488) A flash card opens on its picture, truly full screen: whose picture it is in small letters along the bottom, and buttons 1 2 3 at the right, above the ›, for its other pictures. A swipe right on that picture goes back to the grid. Swipe up on a card opens its text instead (the page after the picture).' },

  { label: 'Swipe ← within a cell', group: 'Gestures', scope: 'G', dev: false, helpSection: 'Gestures',
    impl: 'grid.js pointer swipe',
    desc: 'Toggle that cell’s video play/pause — the swipe has to start and end inside the SAME cell. On the sectioned 1a lesson cell it advances a section instead.' },

  // (dev1485) A flash card that keeps other pictures of its animal.
  { label: 'Tap the green chip on a card', group: 'Gestures', scope: 'G', dev: false, helpSection: 'Gestures',
    impl: 'grid.js _gridCardAltNext (dev1485, dev1487, dev1488)',
    desc: 'Another view. A flash card that keeps other pictures of the same animal has a plain green chip at the top right of its picture. A tap or click on it shows the next picture and after the last one the card’s own picture again. Whose picture it is stands in small letters along the bottom of the card. The same from the cell menu, first choice “Another view” (right-click, or a long press on a phone; key o), and on a desktop a right-click with Caps Lock on goes straight to the next picture with no menu. The card must be showing its picture, not its text. Nothing is saved: a grid opened again starts on the card’s own picture.' },

  // (dev1487) The letter size of the full screen reader, on a phone.
  { label: 'Tap + / − on a text page', group: 'Gestures', scope: 'V', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _rdFont + _salSlideFit (dev1487)',
    desc: 'On a phone, a text page shown full screen has + over − at its right edge, above the › arrow. + makes the letters larger, − smaller, and below the smallest size the page goes back to its automatic size. The size is kept on that phone for every text page until it is changed. A page that no longer fits scrolls; pictures keep their size.' },

  { label: 'Drag a long text page', group: 'Gestures', scope: 'V', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _dg (dev1488)',
    desc: 'A text page shown full screen that is longer than the screen moves with a finger or with the mouse held down: drag up and the page moves on, drag down and it comes back. A sideways swipe still turns the page.' },

  // (dev1489) Anki mode: the green A (it was the dev1488 double circle).
  // (dev1519) The flashcard format: a green F, check boxes "Add to my SRS", the S key. (dev1521) It reads "Add to MyDeck".
  { label: 'S on a text page', group: 'Viewer', scope: 'V', dev: false,
    impl: 'hotkeys.js _executeHotkey + the reader frame key listener in vp.js, both to window._vpSrsKey (dev1519, dev1521)',
    desc: 'Ticks or unticks the check box "Add to MyDeck". In the flashcard format, and on the cards of a quiz: of the card that is up, whichever side shows. On the ordinary page: of the line the mouse is over, or else the line last clicked (its box has a blue ring). A ticked card is listed under MyDeck on the main screen.' },
  // (dev1520) F, A and E on a flashcard
  { label: 'F / A / E on a flashcard', group: 'Viewer', scope: 'V', dev: false,
    impl: 'hotkeys.js _executeHotkey + the reader frame key listener in vp.js, both to window._vpSrsKey (dev1520, dev1521)',
    desc: 'F = the following card, A = the card before (after a page\'s last card, the next page, as \u203A and \u2192 do). E = leave the cards: the reader closes and the flash card is back on its grid. Space turns the card, S ticks its check box. The same keys on the cards of a quiz. On the ordinary page these three keys are not taken. In a review of MyDeck the letters mean something else: see A S D F / R / E in a MyDeck review.' },
  // (dev1521) A review of MyDeck: the four answers, Remove and Edit
  { label: 'A S D F / R / E in a MyDeck review', group: 'Viewer', scope: 'V', dev: false,
    impl: 'vp.js salSrs mount key(); letters through hotkeys.js _executeHotkey or the reader frame key listener, R and Space through vpKeyHandler (dev1521)',
    desc: 'In a review of MyDeck, once the card is turned (Space, or a tap): A = Again, S = Hard, D = Good, F = Easy. The keys 1 2 3 4 do the same. R = Remove: the card is out of MyDeck and the review goes on; go back to the card (\u2039 or \u2190) and R, or Put back, brings it back. E = Edit: the two sides of the card as text that can be changed. On the Edit screen Save (Ctrl+S) keeps the words for that card on the device, Cancel (Esc) leaves it as it was, and Submit is greyed out until a signed-in viewer can send a changed card to the developer. Remove and Edit are also two chips at the right of the card.' },
  { label: 'A quiz as flashcards (green F)', group: 'Gestures', scope: 'V', dev: false, helpSection: 'Gestures',
    impl: 'vp.js gridOpenFullscreen (top) + salSrs.quizRow / quizCards; the F of a played quiz in _vpQqStage (dev1521)',
    desc: 'A quiz opened from a grid cell, a link or the menu shows as flashcards: the question on one side; tap the card for the right answer and what is said about it. Under the question, Hint and Answers to choose from open when tapped. At the right the check box "Add to MyDeck" (key S, on either side). The green F at the top left goes to the quiz as it is played, with answers to choose, and the F there comes back to the cards; the choice is kept on that device. A question answered by a click on a picture, or about a frame of a video, is not among the cards. Ctrl+V on T still plays a quiz with its answers to choose.' },
  { label: 'Tap the green F on a text page', group: 'Gestures', scope: 'V', dev: false, helpSection: 'Gestures',
    impl: 'vp.js window.salSrs + the sectioned text branch of gridOpenFullscreen (dev1489, dev1519, dev1521)',
    desc: 'Changes between the flashcard format and the ordinary page, for every page, and the choice is kept on that device. A flash card opens its pages 3 and on as flashcards. In the flashcard format each line of the page that opens is a card: the heading on one side; tap the card for the other side. \u2039 \u203A, a sideways swipe or \u2190 \u2192 go to the next card, then to the next page. At the right of a card, and at the right of an opened line on the ordinary page, the check box "Add to MyDeck" puts the card into MyDeck (key S). Under a card the buttons 0 to 10 and the three answers are still there; they are kept with the card and schedule nothing. Space or Enter turns the card. MyDeck on the main screen lists the ticked cards by the card they came from and reviews those that are due: turn the card, then Again, Hard, Good or Easy (keys A S D F, or 1 to 4); each button shows the day the card comes back. MyDeck is kept in the browser on that device.' },

  // (dev0703) The user-mode escape hatch, undocumented until now — and the one
  // gesture a Gu viewer cannot do without, since Gu hides the ☰ / Configs chrome.
  { label: 'Swipe ← across a border', group: 'Gestures', scope: 'G', dev: false, helpSection: 'Gestures',
    impl: 'grid.js gridShow overlay pointer handler (dev0369/0699) → _returnToMenuFromGrid',
    desc: 'Gu only — leave the Grid for the Main Page you came from. The swipe must START in one cell and END in a different one (or off the grid); one that stays inside a cell just pauses that cell. Esc does the same. In DEV mode this is deliberately off — there the same drag is how you pause a cell, and a swipe that drifted a few px past the edge used to throw the whole grid away.' },

  // (dev0703) THE app-wide swipe rule. Stated once here; helpfloat.js renders it
  // per screen with the live branch marked. Implemented by vp.js _vpHorizSwipe
  // and slideshow.js _slideshowHorizSwipe, which are twins on purpose.
  // Scope stops at the fullscreen pages: on G the back gesture is the
  // cross-a-border swipe above, and Cu states its own. helpfloat.js's per-screen
  // ◆ row supersedes this one in the floating panel; it stays here so the FULL
  // reference carries the rule in one sentence.
  { label: 'Swipe ←  (the back gesture)', group: 'Gestures', scope: 'V/Ie/Xs/Q/SS', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _vpHorizSwipe + slideshow.js _slideshowHorizSwipe (dev0703)',
    desc: 'PREVIOUS VIEW, everywhere: closes the viewer / the slideshow / the grid-choice list and hands you back the screen you came from. The one exception is a zoomed picture, where a drag pans instead — double-click to reset the zoom and the gesture comes back.' },

  // (dev0711) The visible twin of the rule above. Same destination, drawn rather
  // than hidden — a phone has no Esc key and a swipe is invisible until someone
  // tells you it exists.
  { label: '← button (left edge)', group: 'Gestures', scope: 'G/V/Ie/Xs/Q/SS/Cu/T/C/A', dev: false, helpSection: 'Gestures',
    impl: 'backarrow.js #salBackArrow (dev0711)',
    desc: 'PREVIOUS VIEW — the round ← at the middle of the left edge does exactly what Esc and the back swipe do. User mode only, and not on the home menu (nothing is behind it) or in a presentation (PM draws its own ‹ › and ✕). On the grid, L hides it with the rest of the chrome.' },

  { label: '⇧ Swipe ←  /  ⇧ Swipe →', group: 'Gestures', scope: 'SS/V/Xs', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _vpHorizSwipe + slideshow.js _slideshowHorizSwipe (dev0703)',
    desc: 'PREVIOUS / NEXT slide, inside a slideshow (SS) or a presentation deck (PM). Holding Shift is what says “move within this show” rather than “leave it”. Plain swipe → is the same as ⇧ swipe → (next slide), so a phone — which has no Shift key — can still page forward.' },

  // (dev1088) V's three hold-zooms — one engine, vp.js _vpHoldZoom, which the
  // slideshow's stills share (its own help row says the same).
  { label: 'Hold LMB', group: 'Gestures', scope: 'V/Ie', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _vpHoldZoom (dev1087)',
    desc: 'Zoom in, growing from the spot under the mouse: that spot stays under the mouse. Drag to pan; double-click resets. A playing video pauses.' },

  { label: 'Ctrl+hold LMB', group: 'Gestures', scope: 'V/Ie/SS', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _vpHoldZoom mode ctrl (dev1088)',
    desc: 'Zoom in AND glide the spot under the mouse to the middle of the screen over 1.5 seconds. Letting go stops the zoom; the glide still finishes.' },

  { label: '⇧+hold LMB', group: 'Gestures', scope: 'V/Ie/SS', dev: false, helpSection: 'Gestures',
    impl: 'vp.js _vpHoldZoom mode shift (dev1088)',
    desc: 'The same glide to the middle, then keeps zooming all the way to the maximum (8×) by itself, even after you let go. Click to stop it; double-click resets.' },

  { label: 'Shift-hold LMB / RMB', group: 'Gestures', scope: 'G', dev: true, helpSection: 'Gestures',
    impl: 'grid.js wireMouseV (dev0364)',
    desc: 'Zoom the hovered cell in (left) / out (right); Ctrl+Shift+LMB also zooms out (Firefox-safe)' },

  { label: 'Shift+drag on a cell', group: 'Gestures', scope: 'G', dev: true, helpSection: 'Gestures',
    impl: 'grid.js _gridCellPan (dev0364)',
    desc: 'Pan the zoomed cell content to look around. Always transient (dev0948) — to KEEP a framing, Alt-click the subject instead' },

  { label: 'Alt+click a cell', group: 'Gestures', scope: 'G', dev: true, helpSection: 'Gestures',
    impl: 'grid.js gridSetCOI (dev0948)',
    desc: 'Centre of interest: the point you click is stored on the ROW and centred in the cell at any zoom, together with the cell zoom it was set at — which the cell then loads at, wherever it is placed (dev0948)' },

  { label: 'Ctrl+click a cell', group: 'Gestures', scope: 'G', dev: true, helpSection: 'Gestures',
    impl: 'grid.js',
    desc: 'Open the Editor (Ev / Ie) for that cell' },

  { label: 'Hold a cell, click another', group: 'Gestures', scope: 'G', dev: true, helpSection: 'Gestures',
    impl: 'grid.js cut/swap',
    desc: 'Cut a cell, then swap it with the next cell you click' },

  { label: 'Ctrl+R-click in V', group: 'Gestures', scope: 'V', dev: true, helpSection: 'Gestures',
    impl: 'vp.js floating step button (dev0410)',
    desc: 'Open the floating step-button panel (frame nudge, free-run wheel, ping-pong/loop, Set AB); any right-click closes it. (dev1345) Needs Ctrl now, a plain right-click opens nothing; on a phone, long-press. '
      + 'Wheel the rate box down to 0 = freeze frame; wheel the frames box down to 0 = hold the start frame (dev0555). '
      + 'Wheeling s or d stops play and shows the first / last frame (s keeps the end frame fixed: d changes to match); Set AB puts A/B on that window, Save AB saves it to My Loops (dev1070). While it is open the green/red pair on the timeline shows its window (dev1071)' },

  // (dev1269) Xe's swipes (→ title bar to Xs, fast ← back to T/G) were removed.

  { label: 'Shift+click down a column', group: 'Gestures', scope: 'T', dev: true, helpSection: 'Gestures',
    impl: 'core.js range select',
    desc: 'Range-select rows in that column, then bulk-set one value across all of them' },

  { label: 'Click an Ig cell', group: 'Gestures', scope: 'T', dev: true, helpSection: 'Gestures',
    impl: 'core.js cell render → local helper (dev1245)',
    desc: 'Ig holds a photographer’s Instagram name and is never published. Click: the I screen on that author with every other filter at all, or, when the I screen has none of their rows, their Instagram page in Firefox. Double-click edits the name (@name or a profile address both work).' },

  { label: 'Click a linkpage cell', group: 'Gestures', scope: 'T', dev: true, helpSection: 'Gestures',
    impl: 'core.js cell render (dev1250) → proxy /open/url (dev1251)',
    desc: 'Opens the row’s source page (the linkpage address) in Firefox, brought to the front (on this PC, with the proxy running; elsewhere a new tab). Double-click edits it; a click with Ctrl, Shift or Alt does what it always did.' },

  // ── Menus — hamburger + right-click context menus (no fn) ──────────────────
  { label: '☰ button (top-left)', group: 'Menus', scope: 'global', dev: false, helpSection: 'Menus',
    impl: 'boot.js _showShareableMenu',
    desc: 'Open the home menu — greeting, Search, saved views & Collections (the shareable landing page; this replaced the old M key)' },

  { label: 'R-click a grid cell', group: 'Menus', scope: 'G', dev: true, helpSection: 'Menus',
    impl: 'grid.js context menu',
    desc: 'Cell context menu — T / V / E / D actions for that row' },

  { label: 'R-click a table row', group: 'Menus', scope: 'T', dev: true, helpSection: 'Menus',
    impl: 'core.js showCtx + _ctxMenuKey (dev1394)',
    desc: 'Row menu. Each entry shows its key: a = Delete this row (Ctrl+Z puts it back), then s d f g, q w e r t, x c v b down the menu. Esc closes it.' },

  { label: 'R-click a tag chip', group: 'Menus', scope: 'T/A', dev: true, helpSection: 'Menus',
    impl: 'tags.js chip menu',
    desc: 'Tag menu — Copy tag / open Dictionary / Filter by tag / Remove from row' },

  { label: 'R-click a tag cell', group: 'Menus', scope: 'T', dev: true, helpSection: 'Menus',
    impl: 'core.js',
    desc: 'Paste the copied tag onto this row (when one is on the clipboard)' },

  { label: 'f  /  Shift+F', group: 'Dictionary', scope: 'D', dev: true,
    impl: 'tags.js D _navHandler (dev1152)',
    desc: 'Outside a text box: f jumps to the search (filter) box — the list and tree filter live as you type; Shift+F clears the filter' },

  { label: 'Space  /  Enter', group: 'Dictionary', scope: 'D', dev: true,
    impl: 'tags.js D _navHandler (dev1456)',
    desc: 'After a taxonomy check, outside a text box: presses Apply All (the chain of parents, rank, the common name, older names under Formerly). The check runs by itself whenever D is opened on a tag from another screen. Enter still opens another tag when the tree’s keyboard focus is on it.' },

  { label: 'R-click a Dictionary node', group: 'Menus', scope: 'D', dev: true, helpSection: 'Menus',
    impl: 'dictionary context menu',
    desc: 'Node menu — Cut / Paste / Delete / GBIF lookup' },

  { label: 'R-click a segment tab', group: 'Menus', scope: 'Ev', dev: true, helpSection: 'Menus',
    impl: 'video.js',
    desc: 'Rename / relabel that video segment' },

  // (dev1477) SingleFrame had no line in Help: it is a button, not a key.
  { label: '▣ SingleFrame button', group: 'Menus', scope: 'Ev', dev: true, helpSection: 'Menus',
    impl: 'video.js setSingleFrame',
    desc: 'SingleFrame: show a video row as one still frame. Stop on the frame, then click this button (under the VidRange value). The selected segment becomes that frame, with duration 0, and is saved. G, V and the slideshow then hold the video on that frame, with no play button. Start ◀ ▶ move it one frame; Duration +1 makes it a range again.' },

  // (dev1490) The frame on screen as a picture row. A line for Help only: the key is handled where the work is done.
  { label: 'Ctrl+Alt+S', group: 'Viewer', scope: 'V', dev: true,
    impl: 'local',
    desc: 'On 8080 only: the frame on screen becomes a picture row (ltype j). Stop on the frame, or press it while the video plays. From then on that frame shows as the picture, at once, in G, V and the slideshow. Shift added makes the picture again. The ▣ SingleFrame button in the video editor does the same for its frame.' },
];

// ── DISPATCHER ────────────────────────────────────────────────────────────────
// Called by core.js's window-capture listener for bare-letter keys. Preamble
// order is verbatim from the old vp.js chain: preview/tag-editor teardown →
// Xe auto-save → user-mode block → staging-screen toggles → registry lookup.
window._executeHotkey = function(key, transcript) {
  // (dev1519) S on a reader text page = the check box "Add to my SRS": of the
  // card that is up, or of the line the mouse is over or that was last clicked
  // (vp.js window._vpSrsKey; true = it took the key). First of all, because it
  // is a viewer's key: s is among the letters user mode blocks below. With the
  // focus inside the page the reader's own key listener does the same.
  // (dev1520) On a flashcard also F = the following card, A = the card before,
  // E = leave the cards (vp.js). The page says which of the four it takes: the
  // ordinary page takes S alone, so there F, A and E do what they did.
  // (dev1521) In a review of MyDeck the letters are A S D F = Again, Hard,
  // Good, Easy and E = Edit (R = Remove and Space come through vp.js
  // vpKeyHandler: core.js does not hand them on). So D is asked too. While
  // the Edit screen of a card is up the page swallows every letter.
  if ((key === 's' || key === 'f' || key === 'a' || key === 'e' || key === 'd') && typeof window._vpSrsKey === 'function'
      && document.getElementById('gridFullscreen')?.style.display === 'flex'
      && window._vpSrsKey(key)) return;
  if (typeof window._vpSrsEditing === 'function' && window._vpSrsEditing()) return;
  // (dev0330/0332) Leaving T for any screen → hide the focused-row preview pane
  // (rowPreviewHide REMEMBERS the pane; returning to T re-shows it).
  if (window.rowPreviewHide) window.rowPreviewHide();
  // (dev0540) Leaving T also dismisses the inline tag-editor popup.
  if (window._tCloseTagEditor) window._tCloseTagEditor();

  const ctx = _hkCtx();
  ctx.transcript = transcript === true;   // (dev1438) Ctrl+E (core.js); only the e entry reads it

  // (zip0183) TGAD hotkeys work from Xe (text editor) even when the overlay is
  // focused (editor blurred). Auto-save and close Xe first, then dispatch. Keys
  // Xe owns exclusively (S, ArrowUp/Down, Esc) never reach here — xe.js's
  // capture-phase listener intercepts them first.
  if (ctx.teOpen && (key === 't' || key === 'g' || key === 'a' || key === 'd' || key === 'm')) {
    if (typeof _textEditorDoSave === 'function') _textEditorDoSave();
    if (typeof textEditorClose === 'function') textEditorClose();
    ctx.teOpen = false;
  }

  // (zip0141/dev0315) User mode: block keys that lead to dev-only screens.
  const userMode = (typeof _isUserMode === 'function') ? _isUserMode() : false;
  if (userMode && HK_USER_BLOCKED.includes(key)) return;

  // Staging screens (I/St/O/X): own key toggles; any other key closes them
  // first, then falls through. Same order + semantics as the old chain.
  for (const s of HK_STAGING) {
    if (key === s.key && !s.shift) {
      if (s.isOpen()) { s.close(); return; }
      _hkTeardownForStaging(ctx);
      s.open();
      return;
    }
    if (s.isOpen()) s.close();
  }

  // Registry lookup for everything else.
  const entry = window.HOTKEYS.find(h => h.key === key && typeof h.fn === 'function');
  if (entry) entry.fn(ctx);
};

// (dev0837) Toggle a SHIFT-keyed staging screen. Same three steps the bare-letter
// branch above runs — user-mode gate, tear down whatever is showing, open — so ⇧S
// behaves exactly as bare s did, rather than a second half-copy of the logic.
window._hkStagingToggle = function(key) {
  const userMode = (typeof _isUserMode === 'function') ? _isUserMode() : false;
  if (userMode && HK_USER_BLOCKED.includes(key)) return;
  const item = HK_STAGING.find(s => s.key === key);
  if (!item) return;
  if (item.isOpen()) { item.close(); return; }
  const ctx = _hkCtx();
  _hkTeardownForStaging(ctx);
  item.open();
};

// ── HELP INTEGRATION ─────────────────────────────────────────────────────────
// Builds the HELP_DATA-shaped "Global" section rendered by Hd/Hu/Hum and the
// ⬇ Download export (core.js swaps it in for the static GLOBAL entry via
// _helpData()). Because the rows come straight from the registry — and the
// dev/user marking from HK_USER_BLOCKED — this panel cannot drift from the
// dispatcher's actual behavior.
window._hotkeysHelpSection = function() {
  const fnItems = [];
  window.HOTKEYS.forEach(h => {
    if (typeof h.fn !== 'function' || !h.label || !h.desc) return; // 'w' rides the 'W or L' row
    fnItems.push({ key: h.label, desc: h.desc, dev: HK_USER_BLOCKED.includes(h.key) });
  });
  // Doc entries (no fn) are bucketed into named Help sub-sections via their
  // `helpSection` field — default 'Screen-gated hotkeys' for the window-capture
  // keys, plus 'Gestures' and 'Menus'. Order follows first appearance in the
  // registry. Splitting them out means the Hum mobile filter (which keys off the
  // section name) keeps the swipe/tap/button rows and drops the modifier/r-click
  // rows without any per-entry flag.
  const docSections = [];
  window.HOTKEYS.forEach(h => {
    if (typeof h.fn === 'function' || !h.label || !h.desc) return;
    const name = h.helpSection || 'Screen-gated hotkeys';
    let sec = docSections.find(s => s.name === name);
    if (!sec) { sec = { name: name, items: [] }; docSections.push(sec); }
    sec.items.push({
      key: h.label + (h.scope && h.scope !== 'global' ? '  (' + h.scope + ')' : ''),
      desc: h.desc,
      dev: !!h.dev,
    });
  });
  return {
    id: 'GLOBAL', title: 'Global — works from any screen', devOnly: false,
    desc: 'Rendered live from the hotkey registry (hotkeys.js) — this list cannot drift from the code. '
        + 'Single-letter hotkeys fire when no input/editable has focus. '
        + 'The gestures + menus below are documented here too, but each stays owned by its own screen.',
    sections: [
      { name: 'Hotkeys', items: fnItems },
      ...docSections,
    ],
  };
};
