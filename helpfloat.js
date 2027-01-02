// ══════════════════════════════════════════════════════════════════════════════
// helpfloat.js — H = FLOATING CONTEXT HELP + BALLOON TOOLTIPS (dev0702/0703)
//
// Two features, one file, both live on slam.com (sealifeandmore.com) AND on
// localhost — there is no host gate: the panel reads the SCREEN, not the URL.
//
//  1. Hf — the floating help strip (`H`, or ✕ / Esc / H to close).
//     (dev0703) A full-width band across the TOP of the screen, split into three
//     columns so nothing has to scroll:
//       1  ⌨ HOTKEYS — this screen
//       2  👆 MOUSE / SWIPE — this screen
//       3  🌐 GLOBAL KEYS that actually reach the dispatcher FROM this screen
//     Column 3 is filtered, not a dump: core.js's window-capture listener bails
//     out entirely for Ev / Xe / D / Slideshow / Menu, and several global keys
//     no-op while the grid or a viewer is up. Promising a key that is swallowed
//     before it arrives is exactly the kind of drift this panel exists to kill.
//
//     Rows whose meaning CHANGES with live state carry a ◆ badge and list their
//     variants underneath, with the one that is active RIGHT NOW marked "now ▸"
//     in green — the answer to "← / → are different while V is playing" and
//     "swipe is different when you're zoomed in". Re-checked every 700 ms.
//     Shift+H opens the FULL reference (the old Hd/Hu modal) instead.
//
//     NO SCROLL BARS: hpFit() steps the base font down from 17px until the tall
//     est column fits the band. Only if it still overflows at the 9px floor does
//     the body get a scrollbar — clipping the text silently would be worse.
//
//  2. Balloons — hover (or touch-and-hold) any icon button and a styled balloon
//     names its function. Sources the text from the `title` the control already
//     carries (moved to data-tip on first hover so the slow native tooltip stops
//     competing), so every button that was already documented gets a balloon for
//     free and can't drift. Table cells / inputs are excluded — `td.title` is
//     full-cell-text, not a function name.
//
// ── WHERE THE CONTENT COMES FROM ─────────────────────────────────────────────
// Nothing here re-types a hotkey list. Three live sources, merged per screen:
//   • window.HOTKEYS      (hotkeys.js registry) — entries whose `scope` names
//                          this screen, plus the global fn entries.
//   • window._helpData()  (core.js HELP_DATA)  — the per-screen section whose
//                          `id` matches this screen code.
//   • HP_EXTRA (below)    — only the screens neither source covers (I/St/O/X,
//                          Slideshow, Menu). Everything else stays derived.
// So the panel inherits every future edit to those two tables automatically.
//
// ── KEY OWNERSHIP ────────────────────────────────────────────────────────────
// This file is loaded FIRST (see the files[] list in index.html) so its
// window-capture keydown listener registers before core.js's and therefore runs
// first. It claims `h` with stopImmediatePropagation() — which also stops
// core.js's listener on the same node, so the old `h` → openHelp() path can no
// longer double-fire. That is what lets H work on Ev / Xe / D / Slideshow, all
// of which core.js deliberately bails out of before reaching its dispatcher.
// The hamburger panel keeps its own `h` (bail below) and hotkeys.js keeps a
// fallback fn entry for the case where this file failed to load.
// ══════════════════════════════════════════════════════════════════════════════

(function () {
'use strict';

var PANEL_ID = 'hpPanel';
var TIP_ID   = 'hpTip';
var LS_GLOB  = 'slam-hp-global';

function $id(id) { return document.getElementById(id); }
function flexOpen(id) { var e = $id(id); return !!e && e.style.display === 'flex'; }
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// Every cross-file probe below reads a binding owned by another script (some are
// top-level `let`, which lives in the shared global lexical scope and is NOT on
// window). Bare references are correct; try/catch keeps a renamed or not-yet-
// loaded binding from taking the whole panel down.
function probe(fn, dflt) { try { var v = fn(); return v === undefined ? dflt : v; } catch (_) { return dflt; } }

// ─────────────────────────────────────────────────────────────────────────────
// SCREEN DETECTION
// Topmost overlay wins. Order mirrors the real stacking order, so the panel
// names the window that currently owns the keyboard.
// ─────────────────────────────────────────────────────────────────────────────
var HP_TITLES = {
  T:  'T — Table',                 G:  'G — Grid',
  C:  'C — Collection / Config',   Cu: 'Cu — Choose a grid',
  A:  'A — Annotate panel',        Ev: 'Ev — Video editor',
  Xe: 'Xe — Text editor (HTML)',   Xs: 'Xs — Slide, fullscreen',
  V:  'V — Video viewer',          Ie: 'Ie — Image viewer',
  Q:  'Q — Quiz',                  D:  'D — Dictionary',
  I:  'I — Instagram staging',     St: 'St — Bulk staging',
  O:  'O — Org review',            X:  'X — Search results',
  SS: 'SS — Slideshow',            Menu: 'Menu — home / greeting',
  H:  'H — Full reference'
};

function hpScreen() {
  if (flexOpen('helpModal'))            return 'H';
  if ($id('dictOverlay'))               return 'D';
  if ($id('teSlideOverlay'))            return 'Xs';
  if ($id('textEditorOverlay'))         return 'Xe';
  if ($id('video-editor-overlay'))      return 'Ev';
  // (dev0703) The user-mode 'c' is a floating picker over the grid, NOT the dev
  // C table — different screen, different gestures (boot.js _showMobileCPicker).
  if ($id('mobileCPicker'))             return 'Cu';
  // The fullscreen viewer is checked BEFORE the slideshow overlay on purpose: a
  // slideshow playing a video hands the keyboard to V, and V's arrows are what
  // the reader needs listed. The slideshow-ness survives as a context chip.
  if (flexOpen('gridFullscreen')) {
    if ($id('grid-fs-video')) return 'V';               // vp.js video branch
    if ($id('vp-html-topbar')) {                        // quiz / text share it
      var r = window._vpCurrentRow || null;
      var ft = r ? String(r.ftext || '').trim() : '';
      if (r && (r.qfile || ft.charAt(0) === '[' || ft.charAt(0) === '{')) return 'Q';
      return 'Xs';
    }
    return 'Ie';
  }
  if ($id('slideshowOverlay'))          return 'SS';
  if (probe(function () { return window.isIgScreenOpen && window.isIgScreenOpen(); })) return 'I';
  if (probe(function () { return window.isStScreenOpen && window.isStScreenOpen(); })) return 'St';
  if (probe(function () { return window.isOScreenOpen  && window.isOScreenOpen();  })) return 'O';
  if (probe(function () { return window.isXScreenOpen  && window.isXScreenOpen();  })) return 'X';
  if ($id('shareableMenu'))             return 'Menu';
  if (probe(function () { return _cMode; }, false)) return 'C';
  if (flexOpen('gridOverlay'))          return 'G';
  if (flexOpen('browseOverlay'))        return 'A';
  return 'T';
}

// ─────────────────────────────────────────────────────────────────────────────
// LIVE STATE PROBE — everything the context rules and the chips need.
// Read-only: nothing here may act (that is why the grid section probe reads the
// 1a cell's _salSect directly instead of calling _gridSectionKey, which PAGES).
// ─────────────────────────────────────────────────────────────────────────────
function hpZoom() {
  // The V host and the Ie image are magnified with a CSS transform whose scale
  // lives in a vp.js closure. Read it back off the computed matrix instead of
  // reaching into that closure — 1.0 means "not zoomed, swipe still closes".
  var fs = $id('gridFullscreen');
  if (!fs || fs.style.display !== 'flex') return 1;
  var els = [$id('grid-fs-video'), fs.querySelector('img')];
  var best = 1;
  for (var i = 0; i < els.length; i++) {
    if (!els[i]) continue;
    var t = '';
    try { t = getComputedStyle(els[i]).transform; } catch (_) {}
    if (!t || t === 'none') continue;
    var m = /matrix\(([^)]+)\)/.exec(t);
    if (!m) continue;
    var p = m[1].split(',').map(Number);
    var sc = Math.hypot(p[0], p[1]);
    if (isFinite(sc) && sc > best) best = sc;
  }
  return best;
}

function hpState() {
  var code = hpScreen();
  var s = {
    code: code,
    userMode: probe(function () { return !!(_isUserMode && _isUserMode()); }, false),
    // ── V / Ie ──
    video:      !!$id('grid-fs-video'),
    playing:    probe(function () { return !!(window._vpIsPlaying && window._vpIsPlaying()); }, false),
    paused:     probe(function () { return !!(window._vpIsPausedNow && window._vpIsPausedNow()); }, false),
    sectNav:    typeof window._vpSectNav === 'function',
    textReader: !!window._vpTextReader,
    slideshow:  !!$id('slideshowOverlay'),
    zoom:       hpZoom(),
    // ── SS ── (its zoom lives in a slideshow.js closure; the helper is global)
    ssZoom:  probe(function () { return !!(window._slideshowIsZoomed && window._slideshowIsZoomed()); }, false),
    ssPaused: probe(function () { return !!(_slideshowState && _slideshowState.paused); }, false),
    ssReview: probe(function () { return !!(_slideshowState && _slideshowState.mode === 'review'); }, false),
    // ── G ──
    gSect: probe(function () {
      var c = document.querySelector('#gridContainer .grid-cell[data-cell="1a"]');
      return !!(c && c._salSect && c._salSect.inner && c._salSect.inner.isConnected);
    }, false),
    // (dev0705) IS CELL 1a A TEXT SLIDE? The presentation-mode pair (↑ ↓ and
    // ← →) exists only when it is, so the panel senses it rather than printing
    // both keys and an "inert" caveat under them. Broader than gSect on purpose:
    // gSect needs the slide to be SECTIONED (split at a top-level <hr>), and a
    // one-section deck is still a presentation the arrows belong to.
    gText: probe(function () {
      var c = document.querySelector('#gridContainer .grid-cell[data-cell="1a"]');
      return !!(c && c._rowData && _gridIsTextRow(c._rowData));
    }, false),
    // (dev0704) Q / ⇧Q only mean anything on a grid that HAS an IG / TikTok /
    // Pinterest embed in it — those are the cells that spend their one inline
    // play. On any other grid the key is inert, so the row is not offered.
    hasEmbed:  probe(function () { return !!document.querySelector('#gridContainer .grid-embed-wrap'); }, false),
    // (dev0704) The modes each get their own tiny help screen, so the panel has to
    // tell them apart rather than just knowing something is moving.
    fall:      probe(function () { return !!(window.FallCells && window.FallCells.active); }, false),
    // (dev0705 → dev0844) M raises the MODES card, which answers the mode questions
    // itself — H over it is a reader asking about the card, not about the grid.
    funPanel:  probe(function () { return !!(window._gmModesOpen && window._gmModesOpen()); }, false),
    // (dev0844) Fold mode — a plain square grid wearing the fold.
    fold:      probe(function () { return !!(window._gmFoldOn && window._gmFoldOn()); }, false),
    conveyor:  probe(function () {
      return !!((window.MovingCells && window.MovingCells.running)
             || (window.FlyCells  && window.FlyCells.active)
             || (window.FlyCells2 && window.FlyCells2.active));
    }, false),
    // (dev0836) Turnaround — its own card, like fall and conveyor, because the
    // question it raises ("what is on the back, and how do I get out?") is its own.
    turn:      probe(function () { return !!(window.TurnCells && window.TurnCells.active); }, false),
    bufPanel:  probe(function () { return !!(window._gridBufPanelOpen && window._gridBufPanelOpen()); }, false),
    gCut:      probe(function () { return !!_gridCutCell; }, false),
    fromMenu:  probe(function () { return window._smReturnPage >= 2 && window._smReturnPage <= 6; }, false),
    moving:    probe(function () { return !!(window._gmAnyMoving && window._gmAnyMoving()); }, false),
    gridSrc:   probe(function () { return _gridSource; }, 'T'),
    layout:    probe(function () { return _gridCurrentLayout ? _gridCurrentLayout() : 'square'; }, 'square'),
    cfgName:   probe(function () { return (_gridActiveConfig && _gridActiveConfig.gname) || ''; }, '')
  };
  s.layoutLocked = (s.layout !== 'square' && s.gridSrc === 'C');
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// CONTEXT RULES — the ◆ rows.
// Each rule replaces the flat rows it shadows (`hide` lists their labels
// VERBATIM as HELP_DATA / the registry writes them — they go through the same
// normKey, so this can't drift from the normaliser) and renders its `variants`
// instead. Variants are evaluated TOP-DOWN and the first `on(s)` that is true
// becomes "now ▸", so the order must mirror the real handler's if-chain — that
// is the whole point: if the code re-orders its branches, this list moves too.
//
// (dev0704) USER MODE IS A DIFFERENT DOCUMENT, not a filtered dev one. A rule or
// a single variant marked `dev:true` is dropped in Gu, and `noteU` replaces the
// note there. When the filtering leaves ONE variant, the row collapses to a flat
// line — a ◆ badge over a branch that can no longer branch is just noise, and a
// Gu viewer has no Table, no cut cell and no dev mode to be told about. A dropped
// RULE still claims its `hide` labels, so the flat rows it was shadowing don't
// crawl back out of HELP_DATA / the registry in their place.
// ─────────────────────────────────────────────────────────────────────────────
var HP_CTX = [
  // ── V: the arrows. Mirrors vp.js vpKeyHandler (dev0286 / dev0644 / dev0701).
  { screens: ['V'], k: '←  /  →', kind: 'key',
    hide: ['← →'],
    d: 'Depends on what the page is doing right now:',
    variants: [
      { d: 'Page the lesson slide back / forward (deck page, video not paused)',
        on: function (s) { return s.sectNav && !s.paused; } },
      { d: 'Previous / next slideshow slide — closes V on the way',
        on: function (s) { return s.slideshow && s.playing; } },
      { d: 'Frame-step ±1/30 s (a playing video is paused first so the step shows)',
        on: function (s) { return s.video; } },
      { d: 'Nothing to step here (no video on this page)', on: function () { return true; } }
    ],
    note: 'Shift+← / → always frame-steps, even on a deck page that would otherwise page.' },

  // ── The app-wide back gesture (dev0703). Same rule in V/Ie/Q/Xs and in SS.
  { screens: ['V', 'Ie', 'Q', 'Xs'], k: 'Swipe ←', kind: 'gesture',
    hide: ['Swipe ← on image', 'Swipe ← in a viewer', 'Swipe ← (top bar)',
           'Swipe ← (from edge)', 'Swipe ←', 'Swipe ←  (the back gesture)'],
    d: 'The back gesture — depends on the zoom:',
    variants: [
      { d: 'PANS the zoomed picture — it cannot close while zoomed',
        on: function (s) { return s.zoom > 1.05; } },
      { d: 'Leaves the SLIDESHOW entirely, back to the screen it was launched from',
        on: function (s) { return s.slideshow; } },
      { d: 'Closes this page and returns to the Grid', on: function () { return true; } }
    ],
    note: 'Double-click (double-tap) resets the zoom to 1× and gives the gesture back. Esc and ✕ always close, zoomed or not.' },

  { screens: ['V', 'Xs', 'Q'], k: 'Swipe →   ⇧Swipe ← →', kind: 'gesture',
    hide: ['⇧ Swipe ←  /  ⇧ Swipe →'],
    d: 'Paging INSIDE a deck or a show:',
    variants: [
      { d: 'Deck (PM): → and ⇧→ = next section · ⇧← = previous section',
        on: function (s) { return s.sectNav; } },
      { d: 'Slideshow: → and ⇧→ = next slide · ⇧← = previous slide',
        on: function (s) { return s.slideshow; } },
      { d: 'Nothing to page on this one — it is a single item', on: function () { return true; } }
    ],
    note: 'Plain → does what ⇧→ does so a phone, which has no Shift key, can still move forward.' },

  { screens: ['SS'], k: 'Swipe ←', kind: 'gesture',
    hide: ['Swipe ←', 'Swipe ← / →', 'Swipe ←  (the back gesture)'],
    d: 'The back gesture — depends on the zoom:',
    variants: [
      { d: 'PANS the zoomed slide — it cannot leave while zoomed',
        on: function (s) { return s.ssZoom; } },
      { d: 'LEAVES the slideshow for the screen it was launched from',
        on: function () { return true; } }
    ],
    note: 'Double-click resets the zoom. Ctrl+swipe ← exits too.' },

  { screens: ['SS'], k: 'Swipe →   ⇧Swipe ← →', kind: 'gesture',
    hide: ['⇧ Swipe ←  /  ⇧ Swipe →'],
    d: '→ and ⇧→ = next slide · ⇧← = previous slide.',
    variants: [
      { d: 'Zoomed — a drag pans instead; double-click to reset',
        on: function (s) { return s.ssZoom; } },
      { d: 'Live: paging the show', on: function () { return true; } }
    ],
    note: 'Plain → doubles for ⇧→ so a phone, which has no Shift key, can still move forward.' },

  // ── G: Esc steps back one thing at a time (collection.js). The global Esc row
  //    ("defocus / steps back Xs→Xe→T") is true elsewhere but says nothing about
  //    leaving the grid, which is the thing a Gu viewer most needs to know.
  { screens: ['G'], k: 'Esc', kind: 'key',
    hide: ['Esc'],
    d: 'Steps back one thing at a time:',
    variants: [
      { d: 'Dismiss the floating window, stay on the grid', on: function (s) { return s.bufPanel; } },
      { d: 'Cancel the cut cell', dev: true, on: function (s) { return s.gCut; } },
      { d: 'Leave the grid and go to the Main Page',
        on: function (s) { return s.userMode || s.fromMenu; } },
      { d: 'Close the Grid and return to the Table', dev: true, on: function () { return true; } }
    ],
    note: 'In Gu this is the same result as swiping ← across a cell border.',
    noteU: 'Swiping ← across a cell border does the same.' },

  // ── G: the back gesture is mode-dependent, and Gu viewers depend on it —
  //    it and Esc are their only way off the grid (dev0369/0699).
  { screens: ['G'], k: 'Swipe ← across a border', kind: 'gesture',
    hide: ['Swipe ← across a border'],
    d: 'A swipe that STARTS in one cell and ENDS in another (or off the grid):',
    variants: [
      { d: 'Leaves the grid for the Main Page — same as Esc',
        on: function (s) { return s.userMode; } },
      { d: 'Nothing — in DEV the drag stays reserved for pausing a cell, so a swipe that drifts past the edge can’t throw the grid away. Use Esc.',
        dev: true, on: function () { return true; } }
    ],
    note: 'A swipe that stays INSIDE one cell keeps its own meaning: pause/play that cell.',
    noteU: '' },

  // (dev0704) ↑ / ↓ used to ride along as a footnote on the ← / → row, where it
  // read as a variant of paging. It is a different action — the presentation
  // window growing and shrinking — so it gets its own line (see HP_ADD).
  // (dev0705) ← / → left the ◆ rules entirely for the same reason. It had two
  // variants and one of them was "Inert", which is not a behaviour — it is the
  // key not being there. The panel now SENSES cell 1a (state.gText): a text slide
  // gets one flat line right under ↑ / ↓, and any other grid gets no row at all.
  // See HP_ADD; the pre-claim in hpRows keeps the shadowed labels down either way.

  // ── G: the bracket keys are shared between zoom and buffer pre-roll (dev0674).
  // (dev0704) DEV ONLY. In Gu the CLEAN PLAYBACK panel gets its own little help
  // screen (HP_MODES), so [ ] there is simply zoom — see HP_ADD.
  { screens: ['G'], k: '[  /  ]', kind: 'key', dev: true,
    hide: ['[  /  ]'],
    d: 'Shared — the CLEAN PLAYBACK panel takes them while it is up:',
    variants: [
      { d: 'Buffer pre-roll ∓0.5 s — the panel is the live readout',
        on: function (s) { return s.bufPanel; } },
      { d: 'Whole-grid zoom ±0.1 (Ctrl+[ / Ctrl+] zoom just the hovered cell)',
        on: function () { return true; } }
    ],
    note: '− / + always adjust the pre-roll, panel or no panel. b raises the panel; Esc drops it.' },

  // ── G: digits. (dev0704) DEV ONLY — in Gu resizing is locked (dev0571) and the
  // one thing the digits DO reach, the moving-cells variant, is documented on the
  // mode screen that is up while they work.
  { screens: ['G'], k: '1 – 9', kind: 'key', dev: true,
    hide: ['2 / 3 / 4 / 5', '1–9'],
    d: 'Depends on what the grid is running:',
    variants: [
      { d: 'Pick the moving-cells variant (a moving mode is running)',
        on: function (s) { return s.moving; } },
      { d: 'LOCKED — a C-source 17 / 19 / portrait layout is active; resize it on C',
        on: function (s) { return s.layoutLocked; } },
      { d: 'Resize: 2 → 2×2, 3 → 3×3, 4 → 4×4, 5 → 5×5 (1 and 6–9 do nothing)',
        on: function () { return true; } }
    ] },

  // ── Letters whose meaning flips between T and G. Listed on BOTH screens so
  //    neither reader has to guess which one they are holding. (dev0704) The
  //    Table half is dev-only, so in Gu each of these collapses to its one true
  //    grid meaning — a viewer has no Table to be told about.
  { screens: ['T', 'G'], k: 'A', kind: 'key',
    hide: ['A', 'A  or  Ctrl+I'],
    d: 'Same key, two jobs:',
    variants: [
      { d: 'Grid: toggle STEP-FRAME mode — cells with saved steps loop their clip',
        on: function (s) { return s.code === 'G'; } },
      { d: 'Table: toggle the floating preview of the focused row (= Ctrl+I)',
        dev: true, on: function (s) { return s.code === 'T'; } }
    ] },

  { screens: ['T', 'G'], k: 'S', kind: 'key',
    hide: ['S'],
    d: 'Same key, two jobs:',
    variants: [
      { d: 'Grid: play the grid as a slideshow', on: function (s) { return s.code === 'G'; } },
      { d: 'Table: open the St bulk-staging screen (s.json)',
        dev: true, on: function (s) { return s.code === 'T'; } }
    ] },

  { screens: ['T', 'G'], k: 'F', kind: 'key',
    hide: ['F'],
    d: 'Same key, two jobs:',
    variants: [
      { d: 'Grid: FALL — the cells come off the cliff, bounce and re-enter. It is one of the MODES, so it only answers f while the MODES window has the keyboard: press M first (M raises the window: R regular · T turn · F fall · W wander · D fold). R is what stops things.',
        on: function (s) { return s.code === 'G'; } },
      { d: 'Table: toggle the filter — tags ∧ text (⇧F clears every filter)',
        dev: true, on: function (s) { return s.code === 'T'; } }
    ] },

  { screens: ['T', 'G'], k: 'G', kind: 'key',
    hide: ['G'],
    d: 'Same key, two jobs:',
    variants: [
      { d: 'Grid: open the hovered cell’s SOURCE PAGE in a new tab (its linkpage, or the link itself for YouTube / Vimeo / IG / articles)',
        on: function (s) { return s.code === 'G'; } },
      { d: 'Table: open the Grid', dev: true, on: function (s) { return s.code === 'T'; } }
    ] }
];

// ─────────────────────────────────────────────────────────────────────────────
// HP_ADD — extra flat rows for a screen that IS covered by HELP_DATA / the
// registry, added BEFORE anything else so they win the de-duplication and
// replace the wording those tables carry.
//   user:true → Gu only     dev:true → Gd only     neither → both
// This is where Gu's plain-language grid rows live (dev0704).
// ─────────────────────────────────────────────────────────────────────────────
var HP_ADD = {
  G: [
    // (dev0705) FIRST ROW IN Gu, deliberately. A viewer's most common question on
    // a grid is "where is this from / how do I see the rest of it", and G is the
    // only answer — it is how you reach YouTube, Vimeo or the Instagram post
    // itself. It was the LAST row (a ◆ T-vs-G rule collapsed to one line), which
    // is the wrong end of the column for the one key that leaves the app.
    // Dev keeps the ◆ version further down — a developer needs the T meaning too.
    { k: 'G', user: true,
      d: 'Go to cell’s page. For cell under mouse.' },
    // (dev0708) FULL SCREEN IS THE BROWSER'S, NOT OURS — see the long note above
    // _toggleFullscreen in boot.js. The site used to request it on "Choose a
    // view", but API fullscreen is defined to exit on Esc and cannot block that,
    // and Esc is this app's navigation key. F11 fullscreen ignores Esc, which is
    // the behaviour a viewer actually wants; script cannot press it, so the help
    // says the key instead.
    // (dev0709) ONE LINE, no reasoning. The paragraph explained WHY the browser's
    // own full screen is the one to use — true, and of no interest to a reader
    // scanning a key column. The key and the Mac equivalent are the whole answer.
    { k: 'F11', user: true,
      d: 'Full screen — use ⌃⌘F on a Mac' },
    // The presentation-mode pair. Shown only when cell 1a really is a text slide,
    // because that is the only time either key does anything (state.gText).
    { k: '↑  /  ↓', when: function (s) { return s.gText; },
      d: 'Expand / shrink the presentation-mode window — ↑ opens the lesson slide in cell 1a to the whole window, ↓ puts it back in its cell' },
    { k: '←  /  →', when: function (s) { return s.gText; },
      d: 'Presentation mode back / forward' },
    // Not "toggles to the previous level": z is a RESET, and ⇧Z is the one that
    // brings a level back (the one saved with the grid). Said plainly, because
    // the pair is what makes zooming safe to play with.
    { k: 'Z',
      d: 'Zoom OFF — the whole grid back to 1×; press Z again to flatten every cell’s own zoom too. ⇧Z puts back the zoom levels saved with this grid.' },
    { k: '[  /  ]', user: true,
      d: 'Zoom the whole grid out / in (Ctrl+[ and Ctrl+] zoom just the cell under the pointer)' },
    { k: 'B', user: true,
      d: 'Adjust playback — raises the CLEAN PLAYBACK window. Press H while it is up and this help explains its keys.' },
    { k: 'C', user: true,
      d: 'Show / hide the captions on the videos — zoom level 1 to see them' },
    // (dev0710) ⇧C (choose a different grid) is DELIBERATELY NOT LISTED in Gu —
    // the key still works, it is just not advertised to a viewer. See
    // HP_DROP_USER.G, which also keeps the registry's own row out of Gu.
    // (dev0711) BOTH modes — the same key, the same job. `l` no longer means
    // anything anywhere else (its old clipboard-import alias of `w` is gone), so
    // there is nothing for a developer to confuse it with.
    { k: 'L',
      d: 'Clean view — hides the ← back arrow, the cell letters (1a, 1b …) and the line of text along the top. Press L again to bring them back.' },
    // (dev0705 → dev0844) M raises the MODES card. It is the only mode key listed
    // at this level, because it is the only one that works from a plain grid: the
    // rest are claimed while the card has the keyboard, and outside it they mean
    // what they mean everywhere else (t → Table, d → Dictionary).
    { k: 'M',
      d: 'MODES — raises the window listing what this grid can do: R regular · T turn · F fall · W wander · D fold. It also says what a click on a cell does in each one. M toggles the window: press it again and it goes away, and so does choosing anything from it. R is what puts the grid back to normal — or tap the ✕ under the middle of the bottom row.' },
    // (dev0844) R stays listed: it is the one mode letter that works cold, and it
    // is the one a reader most needs to find — the way back to a plain grid.
    { k: 'R',
      d: 'REGULAR — the plain grid: stops whatever mode is running and unfolds a folded grid. Does nothing if the grid is already normal.' }
    // (dev0836 → dev0844) THE OTHER MODES ARE NOT LISTED HERE. Each is a CHOICE on
    // the Modes card, reached only once M has opened it — and on the plain grid
    // those same letters mean something else, which is the meaning a top-level row
    // would have to contradict. The MODES card and the ◆ cards below carry them.
  ]
};

// ─────────────────────────────────────────────────────────────────────────────
// HP_MODES — while one of these is running, Gu's H is a SMALL dedicated card
// rather than the three-column strip: the reader raised it to answer one
// question ("what do these keys do, and how do I get out?"). Gd keeps the full
// strip (dev0704). First match wins.
// ─────────────────────────────────────────────────────────────────────────────
var HP_MODES = [
  { screens: ['G'], on: function (s) { return s.bufPanel; },
    title: '⚙ CLEAN PLAYBACK window',
    desc: 'The panel in the corner is the live readout — these keys change it:',
    rows: [
      { k: 'B',        d: 'How far clean playback reaches: normal → wide → all → off' },
      { k: 'Shift+B',  d: 'Adaptive warm-up on / off (each clip warms for its own length)' },
      { k: '[  /  ]',  d: 'Less / more warm-up (∓0.5 s) — the panel shows the new value' },
      { k: 'Esc',      d: 'Close this window. [ and ] go back to zooming the grid.' }
    ] },
  // (dev0705) The MODES card is itself the answer, so H over it just says how
  // to work the card. Listed FIRST: it can be up while a mode runs, and then it,
  // not the mode, is what the reader is looking at.
  { screens: ['G'], on: function (s) { return s.funPanel; },
    title: '✨ MODES window',
    desc: 'The window in the middle lists what this grid can be doing. Choose one and the window goes away:',
    rows: [
      { k: 'R',       d: 'REGULAR — the plain grid. Stops whatever is running, and unfolds a folded grid.' },
      { k: 'T',       d: 'TURN — click a cell to turn it over and read its tags and text. T again stops it.' },
      { k: 'F',       d: 'FALL — the cells come off the cliff, bounce and re-enter. F again stops it.' },
      { k: 'W',       d: 'WANDER — the cells travel round the grid. W again stops it.' },
      { k: '1  /  2', d: 'While they wander: 1 = cascade · 2 = swap (the same number again gives plain wander)' },
      { k: 'D',       d: 'FOLD — the grid folds and unfolds itself like paper. Any grid of 16 cells or more.' },
      { k: 'Click a cell', d: 'Does something different in each mode — the window says which' },
      { k: '{  /  }', d: 'Slower / faster' },
      { k: 'M',       d: 'Toggles this window — press it again and the window goes away. It stops nothing.' },
      { k: 'Esc',     d: 'Also just hides the window. Anything running keeps running — R is the off switch.' }
    ] },
  { screens: ['G'], on: function (s) { return s.fall; },
    title: '🌊 FALL mode',
    desc: 'The cells come off the cliff at the edge of the grid.',
    rows: [
      { k: '1  /  2', d: '1 = cascade · 2 = swap (press the same number again for plain wander)' },
      { k: 'Click a cell', d: 'Features that cell BIG for about 10 seconds, then it fades back into the flow' },
      { k: '{  /  }', d: 'Slower / faster' },
      { k: 'F',       d: 'STOP the fall — the chooser comes back' },
      { k: 'R',       d: 'REGULAR — back to the plain grid, or tap the ✕ under the middle of the bottom row' },
      { k: 'M',       d: 'The list of modes, to switch to another one' }
    ] },
  // (dev0836) Turn. Listed before wander only for tidiness — the two can never be
  // on together (_gmStopAll clears one when the other starts).
  { screens: ['G'], on: function (s) { return s.turn; },
    title: '🔄 TURN mode',
    desc: 'The cells turn over to show what they are about.',
    rows: [
      { k: 'Click a cell', d: 'Turns it over: its tags across the top half, the first few lines of its text below. Click it again and it turns back — a video carries on from where it stopped.' },
      { k: 'The spin box', d: 'Under the middle of the bottom row: 1 to 20. A turn takes 2 ÷ that many seconds — 8 (the default) gives a quarter of a second, 1 is the slowest at two. It is remembered for next time.' },
      { k: 'T',       d: 'STOP turning — every cell goes face-up and the chooser comes back' },
      { k: 'R',       d: 'REGULAR — back to the plain grid, or tap the ✕ just below the spin box' },
      { k: 'M',       d: 'The list of modes, to switch to another one' }
    ] },
  // (dev0844) Fold mode — before wander for the same tidiness reason, one at a time.
  { screens: ['G'], on: function (s) { return s.fold; },
    title: '⧉ FOLD mode',
    desc: 'The grid is folded like a paper fortune teller — ten cells in a staircase down the diagonal. It folds and unfolds itself; there is nothing to press.',
    rows: [
      { k: 'What it does',    d: 'Four cells at a time collapse into one and the back of the corner cell comes up: the lower-right corner first, then the upper-left, then the middle — 10 cells → 7 → 4 → 1. Then it opens back out in the same order reversed, and starts again. Half a second between folds.' },
      { k: 'Click a cell',    d: 'Plays it, as on any grid' },
      { k: 'Which cells',     d: 'Any grid of 16 cells or more can fold. Thirteen of them are used — ten for the paper, three for what is written on the backs — taken in reading order from the grid you were looking at.' },
      { k: 'D',       d: 'STOP folding — the grid goes back to the way it was' },
      { k: 'R',       d: 'REGULAR — the same thing, or tap the ✕ under the middle of the bottom row' },
      { k: 'M',       d: 'The list of modes, to switch to another one' }
    ] },
  { screens: ['G'], on: function (s) { return s.conveyor; },
    title: '↻ WANDER mode',
    desc: 'The cells travel round the grid.',
    rows: [
      { k: '1  /  2', d: '1 = cascade · 2 = swap (press the same number again for plain wander)' },
      { k: 'Click a cell', d: 'Plain wander: play / pause it · cascade: flies it to a free slot · swap: glides it into another cell’s place' },
      { k: '{  /  }', d: 'Slower / faster' },
      { k: 'W',       d: 'STOP them wandering — the chooser comes back' },
      { k: 'R',       d: 'REGULAR — back to the plain grid, or tap the ✕ under the middle of the bottom row' },
      { k: 'M',       d: 'The list of modes, to switch to another one' }
    ] }
];

function hpMode(s) {
  for (var i = 0; i < HP_MODES.length; i++) {
    var m = HP_MODES[i];
    if (m.screens.indexOf(s.code) < 0) continue;
    if (probe(function () { return m.on(s); }, false)) return m;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// HP_EXTRA — ONLY the screens HELP_DATA and the registry don't cover. Anything
// that exists in either of those two tables must NOT be duplicated here.
// ─────────────────────────────────────────────────────────────────────────────
var HP_EXTRA = {
  // (dev0733) C is the T table over c.json, so ↑/↓ navigate exactly as they do
  // in T. Alt+↑/↓ is the one key pair that is C's own — it reorders the FILE,
  // which is the order the menu and the config pickers list grids in.
  C: { desc: 'The grid configurations in c.json — one row per Collection.',
    rows: [
      { k: 'Alt+↑ / Alt+↓', d: 'Move the focused collection up / down one place in c.json — saved straight away. Clear any column sort first (the sorted view is not the file order); with a filter on, it steps past the neighbour you can see.' },
      { k: '↑ / ↓',         d: 'Move the focused row (navigate) — as in T' },
      { k: 'Esc / t',       d: 'Leave — back to the Table' }
    ] },
  // (dev1020) The I screen's help moved to d_ig.js with the screen itself — it
  // enumerated a workflow that has no business in a public repo. It registers as
  // window.HP_EXTRA_DEV.I; see the lookup in the builder below.
  St: { desc: 'Bulk staging over s.json — import links, fill metadata, promote the good ones into ml.json.',
    rows: [
      { k: '↑ / ↓',      d: 'Move the focused row' },
      { k: 'w',          d: 'Import links from the clipboard' },
      { k: 'a',          d: 'Add the focused row to ml.json (promote)' },
      { k: 'd / Delete', d: 'Delete the focused row (archived to sdeleted.json)' },
      { k: 'e',          d: 'Fill Res / Size / Len metadata' },
      { k: 'c',          d: 'Open the L1 / L2 bulk-category dialog' },
      { k: 'f',          d: 'Focus the search box  ·  ⇧F clears the filters' },
      { k: 'Ctrl+Z',     d: 'Undo the last Delete / Add' },
      { k: 'Ctrl+I',     d: 'Toggle the floating preview window' },
      { k: 'Esc / t',    d: 'Leave — back to the Table' }
    ] },
  O: { desc: 'Org-review over o.json — Orgzly notes imported by orgToO.js.',
    rows: [
      { k: '↑ / ↓',   d: 'Move the focused row' },
      { k: 'r',       d: 'Toggle the reading pane' },
      { k: 'f',       d: 'Focus the search box  ·  ⇧F clears EVERY filter, column boxes included' },
      { k: 'Delete',  d: 'Delete the focused record (archived)' },
      { k: 'Esc / t', d: 'Leave — back to the Table' }
    ] },
  X: { desc: 'Search-results review over x.json — hits from the linkfinders tools.',
    rows: [
      { k: '↑ / ↓',      d: 'Move the focused row' },
      { k: '← / →',      d: 'Seek the preview back / forward' },
      { k: 'w',          d: 'Import results from the clipboard' },
      { k: 'a',          d: 'Add the focused row to ml.json (promote). Its source page’s text goes into ftext, under a DRAFT line' },
      { k: 'd / x / Delete', d: 'Delete the focused row (archived to xdeleted.json)' },
      { k: 'r',          d: 'Newest search only, highest resolution at the top' },
      { k: 'Enter',      d: 'Edit the focused row’s ftext in Xe (or double-click the ftext cell)' },
      { k: 'e',          d: 'Fill Res / Size / Len metadata' },
      { k: 'c',          d: 'Open the Source / Query bulk dialog' },
      { k: 'f',          d: 'Focus the search box  ·  ⇧F clears the filters' },
      { k: 'Ctrl+↓',     d: 'PERMANENT delete → xdeleted.json (it will not come back on a re-run)' },
      { k: 'Ctrl+Z',     d: 'Undo the last Delete / Add' },
      { k: 'Esc / t',    d: 'Leave — back to the Table (x no longer closes X)' }
    ] },
  // (dev0703) Space became pause/resume and the swipes now follow the app-wide
  // back rule — see _slideshowHorizSwipe. The ◆ swipe rows above cover gestures.
  SS: { desc: 'Slideshow / Review. Owns the keyboard outright — global hotkeys stand down while it is up.',
    rows: [
      { k: 'Space',   d: 'PAUSE / RESUME the show — while a VIDEO slide is up, V owns Space and it plays/pauses that video instead' },
      { k: '→ / ←',   d: 'Next / previous slide' },
      { k: '↑ / ↓',   d: 'Mark / un-mark this slide for deletion (Review triage)' },
      { k: 'a s d f', d: 'Review mode only: rate best / good / fair / poor, then move on' },
      { k: 'Esc',     d: 'Close the slideshow' },
      { k: 'Tap a slide',  d: 'Resume a paused show (otherwise aims the Ken Burns pan)', kind: 'gesture' },
      { k: 'Double-tap',   d: 'Close the slideshow', kind: 'gesture' },
      { k: 'Hold LMB',     d: 'Zoom in from the spot under the mouse (pauses the show); drag to pan; double-click resets', kind: 'gesture' },
      { k: 'Swipe ↑ / ↓',  d: 'On a PAUSED unzoomed slide: switch between the original set and the row’s ftext images', kind: 'gesture' }
    ] },
  // (dev0767) "greeting" was the tab-less splash page 1 used to be. It is the
  // Intro TAB now, first in the bar and where the site opens.
  Menu: { desc: 'The shareable landing page — Intro, Search, saved views, Collections, My Loops.',
    rows: [
      { k: 'Tab',   d: 'Cycle the tabs' },
      { k: 'f',     d: 'Filter the list' },
      { k: 'Esc',   d: 'Close the menu' },
      { k: 'Tap a card', d: 'Load that Collection / saved view into the Grid', kind: 'gesture' }
    ] },
  H: { desc: 'The full reference (Hd / Hu / Hum). ◀ ▶ page between the developer, taxonomy, desktop-user and mobile-user versions.',
    rows: [
      { k: 'H / Esc', d: 'Close the reference' },
      { k: '◀ / ▶',   d: 'Previous / next help page' },
      { k: '⬇ Download', d: 'Export the whole reference as rich text', kind: 'gesture' }
    ] }
};

// ─────────────────────────────────────────────────────────────────────────────
// COLUMN 3 — which global keys actually REACH the dispatcher from this screen.
//
// core.js's window-capture listener returns early (no dispatch at all) while the
// dictionary, slideshow, video editor or shareable menu is open, and hotkeys.js
// fn entries bail on their own for several overlays. Listing a key that is
// swallowed before it arrives is worse than listing nothing.
// ─────────────────────────────────────────────────────────────────────────────
// Screens where core.js bails wholesale: an explicit ALLOW list.
var HP_GLOBAL_ONLY = {
  Ev:   ['H  /  ⇧H', 'Esc', '0'],
  // (zip0183) Xe is the exception — hotkeys.js auto-saves and closes it first,
  // so these four still work from the editor.
  Xe:   ['T', 'G', 'A', 'D', 'H  /  ⇧H', 'Esc', '0'],
  D:    ['T', 'G', 'H  /  ⇧H', 'Esc', '0'],
  SS:   ['H  /  ⇧H', 'Esc', '0'],
  Menu: ['H  /  ⇧H', 'Esc', '0'],
  H:    ['H  /  ⇧H', 'Esc', '0'],
  Cu:   ['C', 'H  /  ⇧H', 'Esc', '0']
};
// Everywhere else: a DENY list of keys that dispatch but then no-op.
var HP_GLOBAL_OFF = {
  G:  ['W'],                         // bails while the grid is up
  // The ☰ / ⚙ chrome is HIDDEN behind a fullscreen page (_wireMobileToCBtn
  // hides both whenever #gridFullscreen is up) — verified in the browser, not
  // assumed. Offering a button the viewer cannot see is the same lie as
  // offering a key that never arrives.
  V:  ['W', 'F', '☰ button (top-left)'],
  Ie: ['W', 'F', '☰ button (top-left)'],
  Q:  ['W', 'F', '☰ button (top-left)'],
  Xs: ['W', 'F', '☰ button (top-left)'],
  C:  ['W', 'F'], A:  ['W', 'F'],
  // The staging screens own these letters themselves (core.js bails per-letter).
  I:  ['W', 'F', 'A', 'D', 'E', 'C'],
  St: ['W', 'F', 'A', 'D', 'E', 'C'],
  X:  ['W', 'F', 'A', 'D', 'E', 'C'],
  O:  ['W', 'F']
};

// ─────────────────────────────────────────────────────────────────────────────
// ROW COLLECTION
// ─────────────────────────────────────────────────────────────────────────────
// Key normaliser used for de-duplication. HELP_DATA and the registry word the
// SAME gesture differently ("Swipe → on cell" vs "Swipe → on a cell",
// "Ctrl+click cell" vs "Ctrl+click a cell"), so articles/prepositions are
// dropped before comparing. Single-token keys keep their word — otherwise the
// 'A' hotkey would normalise to the empty string.
var HP_STOP = { a: 1, an: 1, the: 1, on: 1, 'in': 1, onto: 1 };
function normKey(k) {
  var s = String(k || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[,·]/g, ' ');
  var toks = s.split(/\s+/).filter(Boolean);
  if (toks.length > 1) {
    var f = toks.filter(function (t) { return !HP_STOP[t]; });
    if (f.length) toks = f;
  }
  return toks.join('');
}

// The leftovers that no normaliser should be asked to catch: registry labels a
// HELP_DATA row on that screen already covers, worded structurally differently.
// Explicit on purpose — fuzzy subset-matching collapsed rows that are genuinely
// different ("Click cell" = play/pause vs "Click another cell" = swap the cut
// cell), which is worse than a little duplication.
// (dev0704) Rows a Gu reader is better off not seeing at all. ⇧B is the adaptive
// pre-roll knob: a paragraph about warm-up heuristics, and its one plain-language
// line already lives on the clean-playback card that is up whenever it works.
// (dev0709) V dropped from Gu too. The registry's V is a global ("view the
// focused T row / last grid row fullscreen"), and it is worded for a developer
// standing in T — from a grid a viewer reaches the same view by clicking or
// swiping a cell, which the grid's own rows already say. One route, one row.
var HP_DROP_USER = {
  // (dev0710) 'Shift+C' — the grid picker still WORKS in Gu, it is just not
  // advertised there (owner's request); dropping it here keeps the registry row
  // out too, not only the HP_ADD one.
  G: ['Shift+B', 'V', 'Shift+C']
};

var HP_DROP = {
  // 'Swipe ← on cell' is HELP_DATA's thinner wording of the registry's
  // 'Swipe ← within a cell' — the registry row says WHY it has to stay inside.
  G: ['Hold a cell, click another', 'R-click a grid cell', 'Swipe ← on cell'],
  T: ['Shift+click down a column']
};

// A row is a GESTURE (not a keystroke) when its binding names a pointer idiom or
// an on-screen control. Structural, like core.js's _itemMobileOk — new rows in
// HELP_DATA get classified for free.
function isGesture(k) {
  return /swipe|pinch|pan|tap|hold|click|drag|wheel|button|menu|☰|r-click/i.test(String(k || ''));
}

function scopeHas(scope, code) {
  if (!scope) return false;
  var parts = String(scope).split('/');
  for (var i = 0; i < parts.length; i++) if (parts[i].trim() === code) return true;
  return false;
}

// Everything the panel shows for one screen, already split into the three
// columns the renderer draws.
function hpRows(s) {
  var code = s.code;
  var keys = [], gests = [], globals = [];
  var seen = {};
  (HP_DROP[code] || []).forEach(function (lbl) { seen[normKey(lbl)] = true; });
  if (s.userMode) (HP_DROP_USER[code] || []).forEach(function (lbl) { seen[normKey(lbl)] = true; });
  // (dev0704) Q / ⇧Q re-prime an IG / TikTok embed. On a grid with no embed on
  // it there is nothing to re-prime, so the row is dropped rather than explained.
  if (code === 'G' && !s.hasEmbed) seen[normKey('Q  /  Shift+Q')] = true;
  // (dev0705) HELP_DATA / the registry may carry a bare '← →' row for the grid.
  // The presentation-mode line in HP_ADD is the wording we want when 1a IS a text
  // slide, and when it is not, ← / → do nothing there — so claim it either way.
  if (code === 'G') seen[normKey('← →')] = true;

  function push(list, k, d, dev) {
    if (!k || !d) return;
    var n = normKey(k);
    if (seen[n]) return;
    seen[n] = true;
    list.push({ k: k, d: d, dev: !!dev });
  }

  // 0 — HP_ADD: mode-specific wording, first so it beats every other source.
  // (dev0705) `when` is the live-state gate — a row whose key does nothing on THIS
  // grid is left out entirely rather than printed with an "inert" caveat.
  (HP_ADD[code] || []).forEach(function (r) {
    if (r.user && !s.userMode) return;
    if (r.dev  && s.userMode)  return;
    if (r.when && !probe(function () { return r.when(s); }, false)) return;
    push(r.kind === 'gesture' ? gests : keys, r.k, r.d, r.dev && !r.user);
  });

  // 1 — context rules: they own their key and suppress the flat rows they
  //     shadow, whether or not the rule itself survives the mode filter.
  HP_CTX.forEach(function (r) {
    if (r.screens.indexOf(code) < 0) return;
    // (dev0705) Read `claimed` BEFORE applying the hide list, not after. Most of
    // these rules hide their OWN label (the flat 'G' / 'Esc' / 'F' rows they are
    // replacing are worded identically), so applying hides first made every such
    // rule claim itself and return — and because the hides had already landed,
    // the flat rows were suppressed too. Seven of the ten rules, G's Esc / G / A /
    // S / F / [ ] / 1-9 among them, rendered nothing at all. `claimed` only ever
    // meant "an HP_ADD row already said this better".
    var claimed = seen[normKey(r.k)];
    (r.hide || []).forEach(function (lbl) { seen[normKey(lbl)] = true; });
    seen[normKey(r.k)] = true;
    if (claimed) return;
    if (s.userMode && r.dev) return;
    var vars = s.userMode
      ? r.variants.filter(function (v) { return !v.dev; })
      : r.variants;
    if (!vars.length) return;
    var note = (s.userMode && r.noteU !== undefined) ? r.noteU : r.note;
    var row;
    if (vars.length === 1) {
      // One branch left = not a branch. Flat row, no ◆.
      row = { k: r.k, d: vars[0].d, note: note, dev: false };
    } else {
      var live = -1;
      for (var i = 0; i < vars.length; i++) {
        if (probe(function () { return vars[i].on(s); }, false)) { live = i; break; }
      }
      row = { k: r.k, d: r.d, ctx: vars, live: live, note: note, dev: false };
    }
    (r.kind === 'gesture' ? gests : keys).push(row);
  });

  // 2 — the HELP_DATA panel whose id is this screen.
  var hd = probe(function () { return window._helpData ? window._helpData() : []; }, []) || [];
  hd.forEach(function (sec) {
    if (sec.id !== code || sec.mobileOnly) return;
    (sec.sections || []).forEach(function (sub) {
      (sub.items || []).forEach(function (it) {
        push(isGesture(it.key) ? gests : keys, it.key, it.desc, it.dev);
      });
    });
  });

  // 3 — registry entries scoped to this screen (doc entries: window-capture
  //     keys, gestures, menus that stay owned by their own screen).
  var reg = window.HOTKEYS || [];
  reg.forEach(function (h) {
    if (!h.label || !h.desc) return;
    if (typeof h.fn === 'function') return;         // globals handled below
    if (!scopeHas(h.scope, code)) return;
    push(isGesture(h.label) || h.helpSection === 'Gestures' || h.helpSection === 'Menus'
      ? gests : keys, h.label, h.desc, h.dev);
  });

  // 4 — HP_EXTRA for the screens neither table covers.
  // (dev1020) A dev-only screen whose whole implementation is outside this repo
  // keeps its help with it, and registers here as window.HP_EXTRA_DEV[code]. The
  // public build loads no such file, so the lookup simply finds nothing.
  var ex = HP_EXTRA[code] || (window.HP_EXTRA_DEV && window.HP_EXTRA_DEV[code]);
  if (ex) ex.rows.forEach(function (r) {
    push(r.kind === 'gesture' ? gests : keys, r.k, r.d, r.dev);
  });

  // 5 — column 3: the global keys that actually work FROM here.
  var only = HP_GLOBAL_ONLY[code] || null;
  var off  = HP_GLOBAL_OFF[code] || [];
  var offSet = {}; off.forEach(function (l) { offSet[normKey(l)] = true; });
  var onlySet = null;
  if (only) { onlySet = {}; only.forEach(function (l) { onlySet[normKey(l)] = true; }); }
  var blocked = window.HK_USER_BLOCKED || [];
  function pushGlobal(label, desc, dev) {
    var n = normKey(label);
    if (seen[n]) return;                       // the screen-specific meaning wins
    if (onlySet ? !onlySet[n] : offSet[n]) return;
    globals.push({ k: label, d: desc, dev: dev });
  }
  reg.forEach(function (h) {
    if (typeof h.fn !== 'function' || !h.label || !h.desc) return;
    pushGlobal(h.label, h.desc, blocked.indexOf(h.key) >= 0);
  });
  reg.forEach(function (h) {
    if (typeof h.fn === 'function' || !h.label || !h.desc) return;
    if (h.scope !== 'global') return;
    pushGlobal(h.label, h.desc, !!h.dev);
  });

  if (s.userMode) {
    var keep = function (r) { return !r.dev; };
    keys = keys.filter(keep); gests = gests.filter(keep); globals = globals.filter(keep);
  }
  return { keys: keys, gests: gests, globals: globals, desc: (ex && ex.desc) || hpDescFor(code, hd) };
}

function hpDescFor(code, hd) {
  for (var i = 0; i < hd.length; i++) if (hd[i].id === code) return hd[i].desc || '';
  return '';
}

// Live context chips for the header — the one-glance "where am I / what is it
// doing" line that the ◆ rows then explain in detail.
function hpChips(s) {
  var c = [];
  if (s.code === 'V' || s.code === 'Ie' || s.code === 'Q' || s.code === 'Xs') {
    if (s.video) c.push({ t: s.playing ? '▶ playing' : (s.paused ? '⏸ paused' : '• video idle'), on: true });
    if (s.zoom > 1.05) c.push({ t: '⤢ zoomed ' + s.zoom.toFixed(1) + '×', on: true });
    else if (!s.textReader) c.push({ t: '⤢ 1× — swipe ← leaves', on: false });
    if (s.sectNav) c.push({ t: '▤ deck page', on: true });
    if (s.slideshow) c.push({ t: '🖼 in slideshow', on: true });
    if (s.textReader) c.push({ t: '📖 text reader', on: true });
  } else if (s.code === 'SS') {
    c.push({ t: s.ssPaused ? '⏸ paused' : '▶ running', on: true });
    if (s.ssReview) c.push({ t: 'review mode', on: true });
    c.push({ t: s.ssZoom ? '⤢ zoomed' : '⤢ 1× — swipe ← leaves', on: !!s.ssZoom });
  } else if (s.code === 'G') {
    c.push({ t: s.gridSrc === 'C' ? 'source: C' + (s.cfgName ? ' · ' + s.cfgName : '') : 'source: T', on: s.gridSrc === 'C' });
    c.push({ t: 'layout: ' + s.layout + (s.layoutLocked ? ' (locked)' : ''), on: s.layoutLocked });
    if (s.gSect)    c.push({ t: '▤ 1a is a deck page', on: true });
    if (s.bufPanel) c.push({ t: '⚙ clean-playback panel up', on: true });
    if (s.moving)   c.push({ t: '↻ moving cells', on: true });
  }
  c.push({ t: s.userMode ? 'user mode' : 'dev mode', on: false });
  return c;
}

// ─────────────────────────────────────────────────────────────────────────────
// STYLES
// One <style> injected once. Written with plain string concatenation on
// purpose — a stray backtick inside a template literal here would break the
// parse and silently kill the H key (see the save-stale/backtick note).
//
// (dev0703) Every size is in em off --hp-fs so hpFit() can shrink the whole
// strip with one property write until the tallest column fits without a bar.
// ─────────────────────────────────────────────────────────────────────────────
function injectCss() {
  if ($id('hpCss')) return;
  var st = document.createElement('style');
  st.id = 'hpCss';
  st.textContent = [
    '#hpPanel{position:fixed;top:0;left:0;right:0;z-index:10000050;',
      '--hp-fs:15px;font-size:var(--hp-fs);font-family:monospace;color:#cde;',
      'background:rgba(10,10,26,0.975);border-bottom:2px solid #4af;',
      'box-shadow:0 6px 30px rgba(0,0,0,0.85);display:flex;flex-direction:column;}',
    '#hpPanel.hp-hidden{display:none;}',
    '#hpHead{display:flex;align-items:center;gap:0.6em;flex-wrap:wrap;',
      'padding:0.35em 0.7em;background:#16213e;border-bottom:1px solid #2a2a4a;}',
    '#hpTitle{font-size:1.05em;font-weight:bold;color:#8cf;white-space:nowrap;}',
    '#hpChips{display:flex;flex-wrap:wrap;gap:0.35em;flex:1;}',
    '#hpChips span{font-size:0.78em;padding:0.1em 0.6em;border-radius:1em;',
      'border:1px solid #2a3a5a;background:#111a2e;color:#8a9;white-space:nowrap;}',
    '#hpChips span.on{border-color:#3d8;background:#0d2a1e;color:#7ec;}',
    '#hpPanel button{background:#1a1a2e;border:1px solid #46c;color:#bde;border-radius:4px;',
      'font-family:monospace;font-size:0.82em;padding:0.2em 0.7em;cursor:pointer;white-space:nowrap;}',
    '#hpPanel button:hover{background:#24406e;border-color:#8cf;}',
    // The band: three equal columns, capped so it only ever covers the TOP of
    // the screen. overflow:hidden is the no-scrollbar promise; hpFit shrinks the
    // type until the content honours it, and only adds .hp-of as a last resort.
    '#hpBody{display:grid;grid-template-columns:1fr 1fr 1fr;',
      'max-height:calc(80vh - 3em);overflow:hidden;}',
    '#hpBody.hp-of{overflow-y:auto;}',
    '.hp-col{padding:0.35em 0.8em 0.6em;border-left:1px solid #1e2440;min-width:0;}',
    '.hp-col:first-child{border-left:none;}',
    '.hp-colhead{color:#79a;font-size:0.82em;letter-spacing:0.05em;',
      'border-bottom:1px solid #1e2440;padding-bottom:0.2em;margin-bottom:0.25em;}',
    '.hp-cdesc{color:#667;font-size:0.75em;line-height:1.4;margin-bottom:0.3em;}',
    '.hp-row{display:flex;gap:0.6em;padding:0.12em 0;align-items:baseline;}',
    '.hp-k{flex:0 0 6.4em;color:#fd8;font-weight:bold;word-break:break-word;line-height:1.3;}',
    '.hp-d{flex:1;color:#cde;font-size:0.95em;line-height:1.35;min-width:0;}',
    '.hp-dev{color:#647;font-size:0.75em;margin-left:0.4em;}',
    '.hp-badge{display:inline-block;background:#3a2a52;border:1px solid #96f;color:#c9f;',
      'border-radius:3px;font-size:0.75em;padding:0 0.3em;margin-right:0.3em;vertical-align:0.1em;}',
    '.hp-var{display:flex;gap:0.4em;font-size:0.88em;line-height:1.35;padding:0.05em 0 0.05em 0.5em;color:#89a;}',
    '.hp-var .hp-mark{flex:0 0 2.9em;color:#445;font-size:0.85em;}',
    '.hp-var.live{color:#8f9;}',
    '.hp-var.live .hp-mark{color:#3d8;font-weight:bold;}',
    '.hp-note{font-size:0.8em;color:#667;padding:0.05em 0 0.15em 0.5em;line-height:1.35;font-style:italic;}',
    '#hpFoot{padding:0.25em 0.7em;border-top:1px solid #2a2a4a;background:#0c1020;',
      'font-size:0.76em;color:#667;}',
    '#hpTip{position:fixed;z-index:10000060;pointer-events:none;max-width:280px;',
      'background:#101a30;color:#dfe;border:1px solid #6af;border-radius:6px;padding:5px 9px;',
      'font-family:monospace;font-size:12px;line-height:1.4;box-shadow:0 4px 18px rgba(0,0,0,0.8);',
      'opacity:0;transition:opacity .09s;white-space:pre-wrap;}',
    '#hpTip.on{opacity:1;}',
    '#hpTip .hp-arrow{position:absolute;width:8px;height:8px;background:#101a30;',
      'border-right:1px solid #6af;border-bottom:1px solid #6af;transform:rotate(45deg);}'
  ].join('');
  document.head.appendChild(st);
}

// ─────────────────────────────────────────────────────────────────────────────
// THE PANEL
// ─────────────────────────────────────────────────────────────────────────────
var _hpTimer = null, _hpScreenAt = null, _hpModeAt = null;

function hpIsOpen() { var p = $id(PANEL_ID); return !!p && !p.classList.contains('hp-hidden'); }

function hpBuild() {
  injectCss();
  var p = document.createElement('div');
  p.id = PANEL_ID;
  p.innerHTML =
      '<div id="hpHead">'
    +   '<span id="hpTitle">Help</span>'
    +   '<span id="hpChips"></span>'
    +   '<button id="hpFind" title="What can I do, and how: every key, gesture, button and recipe on every screen (Ctrl+K)">🔎 Search</button>'
    +   '<button id="hpFull" title="Open the FULL reference — every screen, every key (Shift+H)">Full ref</button>'
    +   '<button id="hpClose" title="Close this panel (H or Esc)">✕</button>'
    + '</div>'
    + '<div id="hpBody"></div>'
    + '<div id="hpFoot">'
    +   '<span class="hp-badge">◆</span>behaviour changes with context — the green <b>now ▸</b> is what it does at this moment. '
    +   'Long entries are trimmed with “…” · H closes · ⇧H = the full untrimmed reference.'
    + '</div>';
  // Appended to <body>, i.e. OUTSIDE #rotateWrap — same as the shareable menu.
  document.body.appendChild(p);

  $id('hpClose').addEventListener('click', hpClose);
  $id('hpFind').addEventListener('click', function () { cpOpen(); });   // (dev1199)
  $id('hpFull').addEventListener('click', function () {
    if (typeof openHelp === 'function') openHelp();
  });
  return p;
}

// Several registry entries are paragraphs (B, ⇧B, Ctrl+V, Q/⇧Q all explain a
// whole subsystem). At a third of the window wide, one of those swallows the
// column. Trim to the first ~170 characters on a word boundary — the untrimmed
// text is one ⇧H away, and the footer says so.
function clip(s, n) {
  s = String(s == null ? '' : s);
  if (s.length <= n) return s;
  var cut = s.slice(0, n);
  var sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[ ,;.—-]+$/, '') + ' …';
}

function rowHtml(r) {
  var h = '<div class="hp-row"><div class="hp-k">'
        + (r.ctx ? '<span class="hp-badge">◆</span>' : '')
        + esc(r.k) + '</div><div class="hp-d">' + esc(clip(r.d, r.ctx ? 240 : 170))
        + (r.dev ? '<span class="hp-dev">dev</span>' : '');
  if (r.ctx) {
    for (var i = 0; i < r.ctx.length; i++) {
      var live = (i === r.live);
      h += '<div class="hp-var' + (live ? ' live' : '') + '" data-var="' + i + '">'
         + '<span class="hp-mark">' + (live ? 'now ▸' : '▹') + '</span>'
         + '<span>' + esc(clip(r.ctx[i].d, 190)) + '</span></div>';
    }
  }
  // (dev0704) A collapsed single-variant row keeps its note too — it is the
  // caveat, not decoration for the ◆ list.
  if (r.note) h += '<div class="hp-note">' + esc(clip(r.note, 190)) + '</div>';
  return h + '</div></div>';
}

function colHtml(head, desc, rows, empty) {
  var h = '<div class="hp-col"><div class="hp-colhead">' + head + '</div>';
  if (desc) h += '<div class="hp-cdesc">' + esc(desc) + '</div>';
  if (!rows.length) h += '<div class="hp-cdesc">' + esc(empty) + '</div>';
  rows.forEach(function (r) { h += rowHtml(r); });
  return h + '</div>';
}

// Shrink the type until the tallest column fits the band. Stops at the first
// size that fits, so a sparse screen gets large text and a dense one gets as
// much as it can without a scrollbar.
//
// The STARTING size tracks the viewport WIDTH, not just the height: each column
// is a third of the window, and at 17px on a 900px-wide window every second word
// wrapped. Width sets the ceiling, then the height loop takes it from there.
// The band is as tall as its TALLEST column, so equal thirds waste the space:
// column 1 (this screen's hotkeys) routinely carries three times the text of
// column 3 (the handful of globals that reach it), overflowed, and dragged a
// scrollbar in while two thirds of the strip sat empty. Weight the widths by how
// much text each column actually holds — clamped so no column collapses — and
// the tall one gets the room it needs to be short.
function hpBalance() {
  var body = $id('hpBody');
  if (!body) return;
  var cols = body.querySelectorAll('.hp-col');
  if (cols.length !== 3) return;
  var w = [], tot = 0;
  for (var i = 0; i < 3; i++) {
    var n = Math.max(60, (cols[i].textContent || '').length);
    w.push(n); tot += n;
  }
  body.style.gridTemplateColumns = w.map(function (n) {
    return Math.max(0.65, Math.min(1.7, (n / tot) * 3)).toFixed(2) + 'fr';
  }).join(' ');
}

function hpFit() {
  var p = $id(PANEL_ID), body = $id('hpBody');
  if (!p || !body) return;
  body.classList.remove('hp-of');
  hpBalance();
  var top = Math.max(11, Math.min(17, Math.round(window.innerWidth / 95)));
  for (var n = top; n >= 11; n--) {
    p.style.setProperty('--hp-fs', n + 'px');
    if (body.scrollHeight <= body.clientHeight + 1) return;   // reading forces layout
  }
  // Still too tall at the 11px floor — scroll rather than shrink into
  // illegibility or clip. Losing rows silently would be worse than the bar we
  // were trying to avoid, and so would type nobody can read.
  body.classList.add('hp-of');
}

function hpRender() {
  var p = $id(PANEL_ID) || hpBuild();
  var s = hpState();
  _hpScreenAt = s.code;
  var name = HP_TITLES[s.code] || s.code;

  $id('hpTitle').textContent = '⌨ ' + name;
  $id('hpChips').innerHTML = hpChips(s).map(function (c) {
    return '<span class="' + (c.on ? 'on' : '') + '">' + esc(c.t) + '</span>';
  }).join('');

  // (dev0704) Gu + a mode running (clean playback / fall / conveyor) = one small
  // card answering "what do these keys do, how do I get out". Gd keeps the strip.
  var M = s.userMode ? hpMode(s) : null;
  _hpModeAt = M ? M.title : null;
  if (M) {
    var body = $id('hpBody');
    body.style.gridTemplateColumns = '1fr';
    body.innerHTML = colHtml('⌨ ' + esc(M.title), M.desc, M.rows, '');
    hpFit();
    return;
  }

  var R = hpRows(s);
  $id('hpBody').style.gridTemplateColumns = '';
  $id('hpBody').innerHTML =
      colHtml('⌨ HOTKEYS — ' + esc(s.code), R.desc, R.keys,
              'No keys of its own here.')
    + colHtml('👆 MOUSE / SWIPE — ' + esc(s.code), '', R.gests,
              'No pointer gestures of its own here.')
    + colHtml('🌐 GLOBAL KEYS THAT WORK HERE', '', R.globals,
              'This screen owns the keyboard — no global keys reach it.');

  hpFit();
}

// Cheap re-check while the panel is up: if the screen changed, redraw; otherwise
// just re-point the "now ▸" markers and refresh the chips. A full re-render on
// every tick would re-run the font fit and make the strip twitch.
function hpTick() {
  if (!hpIsOpen()) return;
  var s = hpState();
  if (s.code !== _hpScreenAt) { hpRender(); return; }
  // (dev0704) Raising / dropping the clean-playback panel or a mode swaps the
  // whole card in Gu — that is a redraw, not a marker move.
  var mNow = s.userMode ? hpMode(s) : null;
  if ((mNow ? mNow.title : null) !== _hpModeAt) { hpRender(); return; }
  if (mNow) return;

  $id('hpChips').innerHTML = hpChips(s).map(function (c) {
    return '<span class="' + (c.on ? 'on' : '') + '">' + esc(c.t) + '</span>';
  }).join('');

  var R = hpRows(s);
  var ctxRows = R.keys.concat(R.gests).filter(function (r) { return !!r.ctx; });
  var domRows = [].slice.call(document.querySelectorAll('#hpBody .hp-row'))
    .filter(function (el) { return el.querySelector('.hp-var'); });
  ctxRows.forEach(function (r, n) {
    var el = domRows[n];
    if (!el) return;
    var vs = el.querySelectorAll('.hp-var');
    for (var i = 0; i < vs.length; i++) {
      var live = (i === r.live);
      vs[i].classList.toggle('live', live);
      var mk = vs[i].querySelector('.hp-mark');
      if (mk) mk.textContent = live ? 'now ▸' : '▹';
    }
  });
}

function hpOpen() {
  var p = $id(PANEL_ID) || hpBuild();
  p.classList.remove('hp-hidden');
  hpRender();
  if (_hpTimer) clearInterval(_hpTimer);
  _hpTimer = setInterval(hpTick, 700);
}

function hpClose() {
  var p = $id(PANEL_ID);
  if (p) p.classList.add('hp-hidden');
  if (_hpTimer) { clearInterval(_hpTimer); _hpTimer = null; }
}

function hpToggle() { hpIsOpen() ? hpClose() : hpOpen(); }

window.addEventListener('resize', function () { if (hpIsOpen()) hpFit(); });

window.hpOpen = hpOpen;
window.hpClose = hpClose;
window.hpToggle = hpToggle;
window.hpIsOpen = hpIsOpen;
window.hpScreen = hpScreen;
// Exposed for console debugging ("what does the panel think it is looking at,
// and which rows did it resolve?") and for the offline row-merge check.
window._hpState = hpState;
window._hpRows  = hpRows;

// ─────────────────────────────────────────────────────────────────────────────
// BALLOONS
// Delegated hover tips over icon-ish controls. The text is whatever `title` the
// control already carries; the first hover moves it to data-tip and drops the
// attribute so the OS tooltip stops racing the balloon.
// ─────────────────────────────────────────────────────────────────────────────
// Opt IN: real controls, plus everything inside the fullscreen viewer's chrome
// (vp.js builds some of its readouts as <div title="…">, not buttons).
var TIP_IN  = 'button[title],a[title],[role="button"][title],[data-tip],'
            + '#gridFullscreen [title],#hpPanel [title],#ver-badge,#uid-badge,#userHmBtn,#mobileToCBtn';
// Opt OUT: `td.title` in T is the cell's full text, not a function name; form
// controls keep the native tooltip.
var TIP_OUT = 'td,th,tr,input,textarea,select,option,[data-notip]';

var _tipEl = null, _tipTimer = null, _tipFor = null, _tipPend = null;

function tipNode() {
  if (_tipEl && _tipEl.isConnected) return _tipEl;
  injectCss();
  _tipEl = document.createElement('div');
  _tipEl.id = TIP_ID;
  _tipEl.innerHTML = '<span class="hp-arrow"></span><span id="hpTipTxt"></span>';
  document.body.appendChild(_tipEl);
  return _tipEl;
}

function tipTarget(node) {
  if (!node || !node.closest) return null;
  var el = node.closest(TIP_IN);
  if (!el) return null;
  if (el.matches(TIP_OUT)) return null;
  // Re-read `title` on EVERY hover, not just the first: several controls rewrite
  // their own title as they toggle (vp.js's step/loop buttons, the crop knob).
  // A freshly written title always wins over the cached data-tip.
  var live = el.getAttribute('title');
  if (live != null && live.trim()) {
    el.setAttribute('data-tip', live.trim());
    el.removeAttribute('title');            // kill the competing native tooltip
    return el;
  }
  var txt = el.getAttribute('data-tip');
  return (txt && txt.trim()) ? el : null;
}

function tipShow(el) {
  var t = tipNode();
  $id('hpTipTxt').textContent = el.getAttribute('data-tip') || '';
  t.style.left = '0px'; t.style.top = '0px';
  t.classList.add('on');
  _tipFor = el;

  var r = el.getBoundingClientRect();
  var b = t.getBoundingClientRect();
  var above = r.top > b.height + 14;
  var top = above ? (r.top - b.height - 9) : (r.bottom + 9);
  var left = r.left + r.width / 2 - b.width / 2;
  left = Math.max(6, Math.min(window.innerWidth - b.width - 6, left));
  t.style.left = Math.round(left) + 'px';
  t.style.top  = Math.round(top) + 'px';

  var arrow = t.querySelector('.hp-arrow');
  var ax = Math.max(8, Math.min(b.width - 16, r.left + r.width / 2 - left - 4));
  arrow.style.left = Math.round(ax) + 'px';
  if (above) { arrow.style.top = (b.height - 5) + 'px'; arrow.style.transform = 'rotate(45deg)'; }
  else       { arrow.style.top = '-5px';                arrow.style.transform = 'rotate(225deg)'; }
}

function tipHide() {
  if (_tipTimer) { clearTimeout(_tipTimer); _tipTimer = null; }
  _tipFor = null; _tipPend = null;
  if (_tipEl) _tipEl.classList.remove('on');
}

document.addEventListener('pointerover', function (e) {
  if (e.pointerType === 'touch') return;              // touch uses the hold path
  var el = tipTarget(e.target);
  if (!el) {
    // Left every tippable control — drop both the shown balloon AND a hover that
    // is still counting down, or it would pop up after the pointer had gone.
    if (_tipFor || _tipPend) tipHide();
    return;
  }
  if (el === _tipFor || el === _tipPend) return;
  tipHide();
  _tipPend = el;
  _tipTimer = setTimeout(function () { _tipPend = null; tipShow(el); }, 260);
}, true);

document.addEventListener('pointerout', function (e) {
  var cur = _tipFor || _tipPend;
  if (!cur) return;
  if (e.relatedTarget && cur.contains(e.relatedTarget)) return;
  tipHide();
}, true);

// Touch: press-and-hold ~480 ms on a real control. Deliberately NOT wired for
// grid cells — a hold there is the cut/swap gesture, and this must never look
// like it stole it. The balloon is pointer-events:none and never preventDefaults,
// so the underlying gesture still runs.
document.addEventListener('pointerdown', function (e) {
  if (e.pointerType !== 'touch') { tipHide(); return; }
  var el = tipTarget(e.target);
  if (!el || !el.matches('button,a,[role="button"],[data-tip]')) return;
  _tipPend = el;
  _tipTimer = setTimeout(function () { _tipPend = null; tipShow(el); }, 480);
}, true);
['pointerup', 'pointercancel', 'wheel', 'keydown'].forEach(function (ev) {
  document.addEventListener(ev, function () { tipHide(); }, true);
});
window.addEventListener('scroll', tipHide, true);
window.addEventListener('blur', tipHide);

// ─────────────────────────────────────────────────────────────────────────────
// (dev1199) Ctrl+K — SEARCH EVERYTHING
// The H strip answers "what can I do on THIS screen". This answers the opposite
// question: "I know it exists — where is it?". One box, any screen, even while
// typing in an editor (the key is modified, so it never collides with text).
//
// Nothing is typed in twice. The index is rebuilt on every open from:
//   • window.HOTKEYS           every key, gesture and menu in the registry
//   • window._helpData()       every per-screen row of the full reference
//   • HP_ADD / HP_CTX / HP_MODES / HP_EXTRA (+ HP_EXTRA_DEV)   this file's rows
//   • the buttons on screen    their `title` is the description (as balloons do),
//                              plus T's Housekeeping items, which sit in the DOM
//                              hidden until that menu is opened
//   • window.SAL_RECIPES       multi-step "how do I…" chains. They live in a
//                              local-only file; the public site has none.
// Enter on a "⏎" row does the thing (dispatches the key / clicks the button);
// on any other row it opens the full untrimmed text.
// ─────────────────────────────────────────────────────────────────────────────
var CP_ID = 'cpPanel';
var _cpItems = [], _cpHits = [], _cpSel = 0, _cpFull = -1, _cpPrevFocus = null, _cpState = null;

function cpIsOpen() { return !!$id(CP_ID); }

// Can a registry fn key be dispatched from the screen the reader is on? Same
// allow / deny tables column 3 of the H strip uses, so the two cannot disagree.
function cpKeyRun(h, s) {
  var code = s.code, n = normKey(h.label), ok = true;
  if (h.key === 'h') return function () { hpOpen(); };
  // Bare a on T is the row preview (core.js takes it before the dispatcher), so
  // dispatching it from here would open Annotate instead of what the key does.
  if (code === 'T' && h.key === 'a') return null;
  if (code === 'Xe') ok = (h.key === 't' || h.key === 'g' || h.key === 'a' || h.key === 'd');
  else if (HP_GLOBAL_ONLY[code]) ok = false;
  else (HP_GLOBAL_OFF[code] || []).forEach(function (l) { if (normKey(l) === n) ok = false; });
  if (!ok) return null;
  if (h.key === 's') return function () { if (window._hkStagingToggle) window._hkStagingToggle('s'); };
  return function () { if (window._executeHotkey) window._executeHotkey(h.key); };
}

// (dev1514) Does a key that works "everywhere" reach THIS screen? The same allow
// and deny tables as column 3 of the H strip, so the two cannot disagree.
// Ctrl+K always does: its listener is this file's own.
function cpGlobalHere(label, code) {
  var n = normKey(label), only = HP_GLOBAL_ONLY[code], off = HP_GLOBAL_OFF[code] || [], i;
  if (n === 'ctrl+k') return true;
  if (only) {
    for (i = 0; i < only.length; i++) if (normKey(only[i]) === n) return true;
    return false;
  }
  for (i = 0; i < off.length; i++) if (normKey(off[i]) === n) return false;
  return true;
}

// (dev1526) THIS ROW. Phil, on a question row of T: "all I remember is alt-V and
// V. Nothing gives quiz. Should there be a (default) tab ForThisRow? In general,
// the help and ^K menus are overwhelming." The lists are sorted by screen, but
// on T what can be done depends on the KIND of the focused row, which they did
// not look at. So on T, with a row focused, Ctrl+K opens on a short list of its
// own: only what that row can do, each line run by Enter.
//
// (dev1527) THE SAME ON EVERY SCREEN. Phil: "add the same list in V opened from
// T, yes, I'd like screen specific context menus _everywhere_: V, G, C, VECT, E,
// Xe, Xs. Also, the menu would be different for G showing flashcards than G
// showing other things." cpHereItems looks at what is up RIGHT NOW (a video, a
// picture, a text page, a quiz being played, flashcards, a MyDeck review, the
// crop tool, a grid of flash cards or of anything else, the cell under the
// mouse, a collection, the two editors, the quiz page) and gives its short
// list, under one or two headings. _cpRow = { chip, titles } of that list, null
// when there is none (the box then opens on the skills list, as before).
// A line is { what, how, run }. run is a direct call, or cpPress: the key
// itself, sent to the page as if it had been pressed, so a line can never do
// something other than its key does. A line without run only says how.
// A new screen or a new kind of thing = one more branch in cpHereItems.
var _cpRow = null;

function cpPress(key, m) {
  m = m || {};
  var code = m.code || (/^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : (key === ' ' ? 'Space' : key));
  var fn = function () {
    var t = document.activeElement || document.body;
    try {
      t.dispatchEvent(new KeyboardEvent('keydown', { key: key, code: code, ctrlKey: !!m.ctrl,
        altKey: !!m.alt, shiftKey: !!m.shift, bubbles: true, cancelable: true }));
    } catch (_) {}
  };
  fn.refocus = true;      // the cursor goes back where it was first (cpEnter), as for a real key
  return fn;
}

// what kind of row it is, in the words the headings use
function cpKind(row) {
  var k = {};
  k.lt = String(row.ltype == null ? '' : row.ltype).trim().toLowerCase();
  k.link = String(row.link || '').trim();
  k.hasText = !!(row.ftext && String(row.ftext).trim());
  k.q = k.lt === 'q';
  k.vid = !k.q && !!probe(function () { return isVideoRow(row); }, false);
  k.flash = !k.q && !k.vid && (window.FLASH_LTYPE_RE || /^f\d*$/).test(k.lt);
  k.pic = !k.q && !k.vid && !k.flash
    && (k.lt === 'i' || /\.(jpe?g|png|gif|webp|svg|bmp|tiff?|avif)(\?|#|$)/i.test(k.link));
  k.onSite = /youtu\.be|youtube\.com|vimeo\.com|instagram\.com|tiktok\.com|pinterest\./i.test(k.link);
  k.word = k.q ? 'a quiz' : (k.vid ? 'a video' : (k.flash ? 'a flash card' : (k.pic ? 'a picture' : 'a text')));
  return k;
}

function cpHereItems(s) {
  var out = [], titles = [], gi = -1, um = !!s.userMode, chip = 'right here';
  function group(t) { titles.push(t); gi = titles.length - 1; }
  // isDev = a line a visitor does not have
  function put(d, k, run, isDev) {
    if (isDev && um) return;
    if (gi < 0) group('Right here');
    out.push({ kind: 'key', rowit: true, rowg: gi, here: true, keep: true, dev: !!isDev, src: 0,
               codes: [s.code], dk: ['Here' + out.length], k: k, d: d, tags: 'this here now', run: run || null });
  }
  function hk(key) { return function () { if (window._executeHotkey) window._executeHotkey(key); }; }
  function uidOf(r) { return (r && r.UID !== undefined && r.UID !== null && r.UID !== '') ? String(r.UID) : ''; }
  function named(what, r) { var u = uidOf(r); return what + (u ? ': ' + u : ''); }
  function fromT() {            // as V opened from T does: vpClose puts T back
    var g = $id('gridOverlay');
    if (g && g.style.display !== 'flex') { g.style.display = 'flex'; window._vpForcedGridFromT = true; }
  }
  var coPanel = function () { if (window._vpOpenCoFromT) window._vpOpenCoFromT(); };
  var ESC = cpPress('Escape');

  // ── the quiz page of a question row (vp.js _vpQuizOpen), over T ──────────
  // (a viewer has it too, as All at once, over the quiz that was being played;
  // it is gone while a question's picture is up in V, which then has the list)
  var qz = probe(function () { return _vpQz; }, null);
  if (qz && (qz.parked || !qz.el || !qz.el.isConnected || (um && qz.mode !== 'take'))) qz = null;
  if (qz) {
    chip = 'this quiz';
    if (qz.mode === 'take') {
      group(named('This quiz, all on one page', um ? null : qz.row));
      put('Answer a question', 'click an answer');
      put('Check the answers: the score and the time', 'Alt+G, or Check answers', cpPress('g', { alt: true }));
      put('Print it', 'the 🖨 Print button');
      if (qz.edit) put('Back to the quiz page', 'Alt+A or Esc', cpPress('a', { alt: true }), true);
      else put('Close', 'Esc', ESC);
    } else {
      group(named('This quiz page', qz.row));
      put('Take the whole quiz on one page', 'Alt+A', cpPress('a', { alt: true }), true);
      put('Play it one question at a time, as a viewer meets it', 'Alt+G', cpPress('g', { alt: true }), true);
      put('Its text beside the cards, on / off', 'Alt+T', cpPress('t', { alt: true }), true);
      put('A new question, at the end of the text', 'Alt+V, with the cursor in the text', null, true);
      put('Go to a question in the text', 'click its card', null, true);
      put('The picture or video a question is about, with its zone', 'double-click its card', null, true);
      put('Print the questions with their answers', 'the 🖨 Print button', null, true);
      put('Close it, back to the table', 'Esc', ESC, true);
    }
  }

  // ── the slide preview over the text editor ───────────────────────────────
  else if ($id('teSlideOverlay')) {
    chip = 'this preview';
    group('This slide preview');
    put('Back to the text editor', 'Esc', ESC, true);
  }

  // ── the viewer: V, a picture, a text page, a quiz, cards, the crop tool ──
  else if (flexOpen('gridFullscreen')) {
    var row = window._vpCurrentRow || null;
    var st = probe(function () { return _vpState; }, null) || {};
    var deck = (row && row._salSrsDeck) || null;
    var real = (deck && deck.quiz) ? deck.quiz : row;
    var K = real ? cpKind(real) : { word: '', link: '' };
    var tBelow = !um && !!window._vpForcedGridFromT;          // opened from T
    var vc = probe(function () { return window._vpCropHelpData ? window._vpCropHelpData() : null; }, null);
    var cards = typeof window._vpSrsEditing === 'function';
    var played = !!(window._vpStill && window._vpStill.play);
    var tRows = function () {        // what the table underneath adds (dev)
      if (!tBelow) return;
      put('The next / the previous row of the table', 'mouse wheel down / up', null, true);
      put('Delete this row (Ctrl+Z on the table brings it back)', 'Delete', null, true);
    };

    if (vc && vc.rows && vc.rows.length && vc.image) {
      chip = 'this tool';
      group('Crop and trim (VECT): a picture');
      put('Move the crop box / change its size', 'drag inside it / drag a corner or a side', null, true);
      put('Lock the box to 16:9 or 9:16', 't', cpPress('t'), true);
      put('Lock the shape the box has now', 'Shift+T', cpPress('T', { shift: true }), true);
      put('Back to the whole picture', 'Shift+F', cpPress('F', { shift: true }), true);
      put('Straighten it: tilt half a degree', '1 / 2', null, true);
      put('Text on the picture / an arrow', 'e / Shift+E', null, true);
      put('Colour: warmth, brightness, contrast', 'b', cpPress('b'), true);
      put('Make it move: still, mp4 or gif', 'm', cpPress('m'), true);
      put('A zoom: the amber box is where it ends', 'z', cpPress('z'), true);
      put('Save it', 'g, or the Crop button', null, true);
      put('Close the tool', 'c', cpPress('c'), true);
    } else if (vc && vc.rows && vc.rows.length) {
      chip = 'this tool';
      group('Crop and trim (VECT): the clip');
      put('Mark where the clip starts / ends, at the frame on the screen', 'a / f', null, true);
      put('One frame back / forward', 's / d, or ← / →', null, true);
      put('The whole video as the clip', 'Shift+A', cpPress('A', { shift: true }), true);
      put('Play / pause', 'Space', cpPress(' '), true);
      put('The timeline stretched onto the clip', 'x', cpPress('x'), true);
      put('Save the clip', 'g, or the Crop button', null, true);
      put('The frame on the screen as a JPEG', 'j, or the JPG button', null, true);
      put('Close the tool', 'c', cpPress('c'), true);
      group('Crop and trim (VECT): the picture');
      put('Move the crop box / change its size', 'drag inside it / drag a corner or a side', null, true);
      put('Swap 16:9 and 9:16', 't', cpPress('t'), true);
      put('The whole frame, no crop', 'Shift+F', cpPress('F', { shift: true }), true);
      put('Follow a subject: stamp the box where it is now', 'r', cpPress('r'), true);
      put('A zoom during the clip: the amber box is where it ends', 'z', cpPress('z'), true);
      put('Text on the picture / an arrow', 'e / Shift+E', null, true);
      put('Colour: warmth, brightness, contrast', 'b', cpPress('b'), true);
      put('Sound in the saved clip, on / off', 'm', cpPress('m'), true);
    } else if (played) {
      chip = 'this quiz';
      group(named('This quiz, being played', real));
      put('Answer the question', 'click an answer');
      put('Skip this question', 'Space', cpPress(' '));
      put('Go on after an answer', 'any key, or the countdown square');
      put('The whole quiz on one page', 'the ☰ All at once button, top right');
      put('The quiz as flashcards, with the check box Add to MyDeck', 'the F at the top left');
      put('Stop the quiz', 'Esc', ESC);
    } else if (cards && deck && deck.mode !== 'quiz') {
      chip = 'this review';
      group('This review of MyDeck');
      put('Turn the card', 'Space, or click it', cpPress(' '));
      put('Say how well you knew it: Again, Hard, Good, Easy', 'A  S  D  F, once the card is turned');
      put('Take this card out of MyDeck (R again puts it back)', 'R, or the Remove chip', cpPress('r'));
      put('Change the words of this card', 'E, or the Edit chip', cpPress('e'));
      put('Back to the card before', '←');
      put('Leave the review', 'Esc', ESC);
    } else if (cards) {
      var isQuiz = !!(deck && deck.mode === 'quiz');
      chip = 'these cards';
      group(named(isQuiz ? 'This quiz, as flashcards' : 'This flash card, as flashcards', real));
      put('Turn the card', 'Space, or click it', cpPress(' '));
      put('The following card / the card before', 'F / A');
      put('Add this card to MyDeck', 'S, or its check box at the right', cpPress('s'));
      if (isQuiz) {
        put('A hint, or answers to choose from', 'click them under the question');
        put('The quiz as it is played, with answers to choose', 'the green F at the top left');
      } else {
        put('The ordinary page in place of the cards', 'the green F at the top left');
      }
      put('Leave the cards', 'E or Esc', ESC);
    } else if ($id('grid-fs-video')) {
      var isFile = !!(st.player && st.player.isDirectVideo);
      var isYT = !!st.isYT || /youtu\.be|youtube\.com|vimeo\.com/i.test(K.link || '');
      chip = 'this video';
      group(named('This video', real));
      put('Play / pause', 'Space', cpPress(' '));
      put('One frame back / forward', '← / →');
      put('Sound on / off', 'M', cpPress('m'));
      put('Louder / softer', '↑ / ↓');
      if (s.sectNav) put('The next / the previous page of the lesson', '→ / ← while it plays');
      if ($id('vp-embed-zoom')) put('Enlarge it: switch the zoom on, then hold the mouse on the picture', 'Z', cpPress('z'));
      else put('Enlarge a spot (double-click = usual size)', 'hold the mouse on the picture');
      if ($id('vp-a') && $id('vp-b')) put('Loop a part, and keep it in My Loops', 'the A and B buttons, then L');
      if (probe(function () { return window._vpSlimToggleable(); }, false)) {
        put('The thin timeline or the full toolbar', 'V', cpPress('v'));
      }
      if (isYT && !isFile) put('Captions on / off', 'Shift+C', cpPress('C', { shift: true }));
      if (st.crop) put('Crop and trim it (VECT)', 'C', cpPress('c'), true);
      if (isFile) {
        put('Its ControlOverlay commands: overlays, arrows, questions', 'Alt+V', cpPress('v', { alt: true }), true);
        put('The frame on the screen as a picture row', 'Ctrl+Alt+S', null, true);
      }
      put('Edit this row: the segments that play', 'E', hk('e'), true);
      tRows();
      put('Close', 'Esc', ESC);
    } else if (s.code === 'Q') {
      chip = 'this quiz';
      group(named('This quiz', real));
      put('Answer', 'tap or click an answer');
      put('Close', 'Esc, or the ✕', ESC);
    } else if ($id('vp-html-topbar')) {
      chip = 'this page';
      group(named(K.q ? 'This quiz, as its text' : (K.flash ? 'This flash card: its text' : 'This text page'), real));
      if (K.q) {
        put('Play the quiz: one question after the other', 'Ctrl+V', cpPress('v', { ctrl: true }), true);
        put('The quiz page: its text at the left, its questions as cards at the right', 'Alt+V',
          cpPress('v', { alt: true }), true);
      }
      if (s.sectNav) put('The next / the previous page', '→ / ←, or the › ‹ at the edges');
      if (typeof window._vpSrsKey === 'function') {
        put('Add a line to MyDeck', 'S with the mouse on the line, or its check box', cpPress('s'));
        put('Its lines as flashcards', 'the green F at the top left');
      }
      if (window._vpReaderMedia) put('Play / pause the video on the page', 'Space', cpPress(' '));
      put('A page longer than the screen', 'drag it up and down');
      put('Edit its text', 'E', hk('e'), true);
      if (!K.q) put('Overlays, arrows and questions on the page (ControlOverlay)', 'Ctrl+V',
        cpPress('v', { ctrl: true }), true);
      tRows();
      put(window._vpTextReader ? 'Close, back to the grid' : 'Close', window._vpTextReader ? '↓ or Esc' : 'Esc', ESC);
    } else {
      chip = 'this picture';
      group(named('This picture', real));
      put('Enlarge a spot', 'hold the mouse on it');
      put('Move around in the enlarged picture', 'drag it');
      put('Back to its usual size', 'double-click');
      if (K.flash) put('Another picture of the same animal', 'the buttons 1 2 3 at the right');
      if (s.sectNav) put('The next / the previous page', '→ / ←, or the › ‹ at the edges');
      if (st.crop) put('Crop it, or make it move (VECT)', 'C', cpPress('c'), true);
      put('Overlays, arrows and questions on it (ControlOverlay)', 'Ctrl+V', cpPress('v', { ctrl: true }), true);
      put('Edit this row', 'E', hk('e'), true);
      if (tBelow) put('The next / the previous row of the table', '↓ / ↑, or the mouse wheel', null, true);
      if (tBelow) put('Delete this row (Ctrl+Z on the table brings it back)', 'Delete', null, true);
      put('Close', 'Esc', ESC);
    }
  }

  // ── E, the video editor ──────────────────────────────────────────────────
  else if (s.code === 'Ev') {
    var er = probe(function () { return data[_brRows[_brIdx]]; }, null);
    var eYT = !!er && /youtu\.be|youtube\.com/i.test(String(er.link || ''));
    chip = 'this video';
    group(named('This video, in the editor', er));
    put('Play / pause', 'Space', cpPress(' '), true);
    put('A tenth of a second back / forward', '← / →', null, true);
    put('Add a segment at this moment', 'Ctrl+click the video', null, true);
    put('Take a segment out', 'Ctrl+click its band on the timeline', null, true);
    put('Name a segment', 'right-click its tab', null, true);
    if (eYT) put('Mark this YouTube video as portrait', 'S', cpPress('s'), true);
    else put('Play only the segments, or the whole video', 'S', cpPress('s'), true);
    put('Show the row as one still frame', 'the ▣ SingleFrame button', null, true);
    put('Sound on / off  ·  captions on / off', 'M  ·  C', null, true);
    put('Its tags, beside the video', 'A', cpPress('a'), true);
    put('The next / the previous row', 'N / J, or ↓ / ↑', null, true);
    put('Save and go back to the table / to the grid', 'T / G', null, true);
  }

  // ── Xe, the text editor ──────────────────────────────────────────────────
  else if (s.code === 'Xe') {
    var xr = probe(function () { return window.XE2.currentRow(); }, null);
    var XK = xr ? cpKind(xr) : null;
    chip = 'this text';
    group(named(XK && XK.q ? 'This quiz, in the text editor' : 'This text, in the editor', xr));
    if (XK && XK.q) {
      put('A new question at the end: multiple choice or a click on a picture', 'Alt+V',
        cpPress('v', { alt: true }), true);
    } else if (xr) {
      put('A ControlOverlay command at the cursor: overlay, popup, question', 'Alt+V, or the 🎬 button',
        cpPress('v', { alt: true }), true);
    }
    put('See it as a slide', 'Alt+S', cpPress('s', { alt: true }), true);
    if (!(XK && XK.q)) {
      put('A divider: a new page starts here', 'Alt+-', cpPress('-', { alt: true, code: 'Minus' }), true);
      put('A source mark (@@@) on this line', 'Alt+C', cpPress('c', { alt: true }), true);
      put('Hide this line from the slide', 'Alt+X', cpPress('x', { alt: true }), true);
      put('A tick box in front of this line', 'Alt+Q / Alt+R', null, true);
      if (xr) put('The selected words as a tag on the row', 'the 🏷 Tag button', null, true);
    }
    if (xr) put('The next / the previous row', 'mouse wheel, before a click in the text', null, true);
    put('Take back everything changed since it was opened', 'the ↶ Revert button', null, true);
    put('Save and close', 'Ctrl+S, or Esc', cpPress('s', { ctrl: true }), true);
  }

  // ── C, the collections ───────────────────────────────────────────────────
  else if (s.code === 'C') {
    var cr = probe(function () {
      if (typeof focus === 'undefined' || focus === null) return null;
      var di = vr(focus.r);
      return (di >= 0 && di < data.length) ? data[di] : null;
    }, null);
    chip = 'this collection';
    if (cr && typeof cr === 'object' && !cr._salMeta) {
      var ct = String(cr.ctype || '').trim().toLowerCase();
      var cw = ct === 't' ? 'a tab of the main page' : (ct === 'f' ? 'a deck of flash cards'
        : (ct === 'u' ? 'a fun grid' : ((ct === '' || ct === 'g') ? 'a grid' : 'a collection')));
      var cn = String(cr.gname || cr.Label || '').trim();
      group('This collection: ' + (cn ? cn + ', ' : '') + cw);
      if (ct !== 't') put('Show it on the grid', 'Enter or M, or right-click its row',
        function () { cMakeActive(); }, true);
      put('Move it up / down in the list', 'Alt+↑ / Alt+↓', null, true);
      put('Change one of its fields', 'double-click the cell', null, true);
      put('Its caption, slideshow or presentation text, in the text editor', 'E on its ctxt, ss or pres cell', null, true);
      put('Delete it', 'Delete', null, true);
    } else {
      group('Collections');
      put('Pick a collection', 'click its row', null, true);
    }
    put('Leave: to the grid / to the table', 'G / T', null, true);
  }

  // ── G, the grid ──────────────────────────────────────────────────────────
  else if (s.code === 'G') {
    var hasCards = !!probe(function () { return window.QuizCells.available(); }, false);
    var quizOn = !!probe(function () { return window.QuizCells.active; }, false);
    var modeOn = !!(s.moving || s.fall || s.turn || s.conveyor || s.fold);
    chip = 'this grid';
    group('This grid' + (s.cfgName ? ': ' + s.cfgName : '') + (hasCards ? ', flash cards' : ''));
    if (modeOn) put('Back to the plain grid: stop what is running', 'R', cpPress('r'));
    if (hasCards) {
      if (quizOn) put('Stop the quiz', 'Q', function () { window.QuizCells.toggle(); });
      else put('Name the animal: a quiz over these cards', 'Q, or the Quiz button', function () { window.QuizCells.toggle(); });
      put('Turn a card over, to its text', 'click the card');
      put('A card full screen, on its picture', 'V with the mouse on it, or swipe right');
      put('Another picture of the same animal', 'the green chip at the top right of a card');
      put('The text pages of a card, full screen', 'swipe up on the card');
    } else {
      put('Play / pause a cell', 'click it');
      put('A cell full screen', 'V with the mouse on it, or swipe right');
      put('The page a cell comes from', 'G with the mouse on it');
    }
    if (s.gText) {
      put('The lesson in cell 1a: the next / the previous page', '→ / ←');
      put('The lesson in the whole window / back in its cell', '↑ / ↓');
    }
    put('Play the grid as a slideshow', 'S', cpPress('s'));
    put('Turn, fall, wander, fold: what the grid can do', 'M', cpPress('m'));
    put('Zoom the whole grid out / in  ·  back to normal', '[ / ]  ·  Z');
    put('Clean view: no labels, no arrow, no line of text', 'L', cpPress('l'));
    if (um) put('Captions of the videos, on / off', 'C', cpPress('c'));
    else put('Captions of the videos, on / off', 'Shift+C', cpPress('C', { shift: true }), true);
    if (!s.layoutLocked) put('Its size: 2×2 to 5×5', '2 / 3 / 4 / 5', null, true);
    put('Keep this layout as a collection', 'Ctrl+Alt+G', null, true);
    put('Collections: choose another grid', 'C', cpPress('c'), true);
    put('Back to the table', 'T', cpPress('t'), true);
    if (um) put('Leave the grid', 'Esc, or the ← at the left edge', ESC);

    var cell = s.cellRow || null;
    if (cell && typeof cell === 'object') {
      var CK = cpKind(cell);
      var open = function () {
        try { if (typeof _lastGridRow !== 'undefined') _lastGridRow = cell; } catch (_) {}
        gridOpenFullscreen(cell);
      };
      group('The cell under the mouse' + (s.cellLabel ? ': ' + s.cellLabel : '') + ', ' + CK.word);
      if (CK.q) {
        put('Open the quiz', 'V, or swipe right on it', open);
      } else if (CK.vid) {
        put('Play / pause it', 'click it');
        put('Full screen', 'V, or swipe right on it', open);
        put('The page it comes from', 'G');
        put('Edit its segments', 'E, or Ctrl+click it', null, true);
      } else if (CK.flash) {
        put('Turn it over, to its text', 'click it');
        put('Full screen, on its picture', 'V, or swipe right on it', open);
        put('Another picture of the same animal', 'the green chip at its top right');
        put('Edit its text', 'E', null, true);
      } else if (CK.pic) {
        put('Full screen', 'V, or swipe right on it', open);
        put('The page it comes from', 'G');
        put('Edit it', 'E, or Ctrl+click it', null, true);
      } else {
        put('Read it full screen', 'V, or swipe right on it', open);
        put('Edit its text', 'double-click it, or E', null, true);
      }
      put('Its menu: table, view, edit, dictionary', 'right-click it', null, true);
      put('Swap it with another cell', 'hold it, then click the other', null, true);
      put('Where the cell centres its picture', 'Alt+click the subject', null, true);
    }
  }

  // ── T, the table: the focused row ────────────────────────────────────────
  else if (s.code === 'T' && !um) {
    var tr = probe(function () {
      if (typeof focus === 'undefined' || focus === null || typeof vr !== 'function') return null;
      var di = vr(focus.r);
      return (di >= 0 && di < data.length) ? data[di] : null;
    }, null);
    if (!tr || typeof tr !== 'object' || tr.UID === undefined) return [];      // no row focused
    var TK = cpKind(tr);
    chip = 'this row';
    group('This row: ' + String(tr.UID) + ', ' + TK.word);
    if (TK.q) {
      var nQ = probe(function () { return window._salPz.qq.play(tr).n; }, 0);
      var nC = probe(function () { return window.salSrs.quizCards(tr).cards.length; }, 0);
      if (nQ) put('Play the quiz: one question after the other, with answers to choose', 'Ctrl+V',
        function () { if (window._vpPlayQqFromT) window._vpPlayQqFromT(); }, true);
      if (nC) put('The quiz as flashcards, with the check box Add to MyDeck', 'Ctrl+V, then the F at the top left',
        function () { fromT(); window._vpQuizCards = tr; gridOpenFullscreen(tr); }, true);
      put('The quiz page: its text at the left, its questions as cards at the right', 'Alt+V', coPanel, true);
      put('Its text as slides', 'V', hk('v'), true);
      put('Edit its text', 'E', hk('e'), true);
    } else if (TK.vid) {
      put('Watch it', 'V', hk('v'), true);
      put('Edit it: choose the segments that play', 'E', hk('e'), true);
      if (!TK.onSite) put('Its ControlOverlay commands, beside the video', 'Alt+V', coPanel, true);
    } else if (TK.flash) {
      put('Open the card', 'V', hk('v'), true);
      put('Edit its text', 'E', hk('e'), true);
    } else if (TK.pic) {
      put('Look at it', 'V', hk('v'), true);
      put('Edit it', 'E', hk('e'), true);
      put('Overlays, arrows and questions on it (ControlOverlay)', 'Alt+V', coPanel, true);
    } else {
      put('Read it as slides', 'V', hk('v'), true);
      put('Edit its text', 'E', hk('e'), true);
      if (TK.hasText) put('Overlays, arrows and questions on its pages (ControlOverlay)', 'Alt+V', coPanel, true);
    }
    if (!TK.q && (TK.vid || TK.pic || TK.link)) {
      put('Go to the page it comes from', 'Alt+G', function () { _tGoSource(); }, true);
    }
    if (TK.vid || TK.pic) put('Search the media finder for more like it', 'P', null, true);
    put('A small preview of it, floating over the table', 'A', function () { rowPreviewOpen(); }, true);
    put('Duplicate it', 'Ctrl+D', function () { var b = $id('dupRowBtn'); if (b) b.click(); }, true);
    put('Delete it (Ctrl+Z on T brings it back)', 'Delete', null, true);
    put('Everything else for this row: its menu', 'right-click the row', null, true);
  }

  if (!out.length) return [];
  _cpRow = { chip: chip, titles: titles };
  return out;
}

function cpIndex(s) {
  var items = [], seen = {}, um = s.userMode;
  function add(it) {
    if (!it.k || !it.d) return;
    var codes = it.codes || [it.screen];
    // (dev1527) a line of the short list (rowit) says itself whether a visitor has it
    if (!it.dev && !it.rowit && codes.length && codes.every(function (c) { return CP_DEV_SCREENS[c]; })) it.dev = true;   // (dev1517)
    if (!it.dev && !it.rowit && CP_DEV_SCREENS[s.code] && codes.indexOf(s.code) >= 0) it.dev = true;   // here, on a dev screen
    if (um && it.dev) return;
    var dk = it.dk || codes, n = normKey(it.k), dup = true;
    for (var i = 0; i < dk.length; i++) {
      var id = dk[i] + '|' + n;
      if (!seen[id]) dup = false;
      seen[id] = true;
    }
    if (dup && !it.keep) return;
    it.codes = codes;
    it.kl = String(it.k).toLowerCase();
    it.hay = (it.k + ' ' + it.d + ' ' + (it.group || '') + ' ' + (it.tags || '') + ' '
            + codes.map(function (c) { return HP_TITLES[c] || c; }).join(' ')).toLowerCase();
    if (it.here === undefined) it.here = codes.indexOf(s.code) >= 0;
    items.push(it);
  }

  // 1 — recipes
  (window.SAL_RECIPES || []).forEach(function (r) {
    if (!r || !r.t || !r.steps) return;
    add({ kind: 'recipe', k: r.t, d: r.steps.join(' '), steps: r.steps, tags: r.tags,
          screen: 'Recipe', dev: r.dev !== false, keep: true, here: false });
  });

  // 2 — the registry (authoritative wording, so it goes in before HELP_DATA)
  var blocked = window.HK_USER_BLOCKED || [];
  (window.HOTKEYS || []).forEach(function (h) {
    if (!h.label || !h.desc) return;
    var isFn = typeof h.fn === 'function';
    var glob = isFn || !h.scope || h.scope === 'global';
    var codes = glob ? ['Global']
      : String(h.scope).split('/').map(function (c) { return c.trim(); });
    // (dev1514) `src` ranks the sources for the one-row-a-key merge at the end
    // (lowest wins). A key that works everywhere is "here" only when it reaches
    // this screen: the doc entries (Esc, 0, Ctrl+K …) used to be filed under
    // "other screens", and a fn key was "here" on a screen that swallows it.
    add({ kind: 'key', k: h.label, d: h.desc, group: h.group, topic: h.topic, codes: codes,
          src: glob ? 5 : 3,
          dev: isFn ? blocked.indexOf(h.key) >= 0 : !!h.dev,
          here: glob ? ((isFn || h.scope === 'global') && cpGlobalHere(h.label, s.code)) : undefined,
          run: isFn ? cpKeyRun(h, s) : null });
  });

  // 3 — this file's own rows
  Object.keys(HP_ADD).forEach(function (code) {
    HP_ADD[code].forEach(function (r) {
      if (um ? r.dev : r.user) return;
      // (dev1514) a row with a live-state gate is "here" only while the gate holds
      var ok = code === s.code && (!r.when || !!probe(function () { return r.when(s); }, false));
      add({ kind: 'key', k: r.k, d: r.d, codes: [code], src: 0, here: ok, dev: !!r.dev });
    });
  });
  HP_CTX.forEach(function (r) {
    var vars = um ? r.variants.filter(function (v) { return !v.dev; }) : r.variants;
    if (!vars.length) return;
    // (dev1514) On a screen the rule belongs to, the variant that holds RIGHT NOW
    // leads the line (the H strip's "now ▸"); the others follow it.
    var live = -1, i, d;
    if (r.screens.indexOf(s.code) >= 0) {
      for (i = 0; i < vars.length; i++) {
        if (probe(function () { return vars[i].on(s); }, false)) { live = i; break; }
      }
    }
    if (live >= 0) {
      var rest = vars.filter(function (v, j) { return j !== live; }).map(function (v) { return v.d; });
      d = vars[live].d + (rest.length ? '  ·  In another state: ' + rest.join(' · ') : '');
    } else {
      d = r.d + ' ' + vars.map(function (v) { return v.d; }).join(' · ');
    }
    add({ kind: 'key', k: r.k, codes: r.screens, dev: !!r.dev, src: 1, hide: r.hide,
          d: d + (r.note ? ' — ' + r.note : '') });
  });
  // (dev1514) A grid mode or its window: its rows are "up now" while it runs and
  // are found only by a search otherwise (five cards each say what R and M do).
  var liveMode = hpMode(s);
  _cpNowTitle = liveMode ? liveMode.title : '';
  HP_MODES.forEach(function (m) {
    var on = (m === liveMode);
    m.rows.forEach(function (r) {
      add({ kind: 'key', k: r.k, d: r.d, group: m.title, codes: [m.title], mode: true,
            now: on, here: on, tags: m.screens.map(function (c) { return HP_TITLES[c] || c; }).join(' ') });
    });
  });
  [HP_EXTRA, window.HP_EXTRA_DEV || {}].forEach(function (tbl) {
    Object.keys(tbl).forEach(function (code) {
      (tbl[code].rows || []).forEach(function (r) {
        add({ kind: 'key', k: r.k, d: r.d, codes: [code], dev: !!r.dev, src: 4 });
      });
    });
  });

  // 4 — the full reference, screen by screen
  var hd = probe(function () { return window._helpData ? window._helpData() : []; }, []) || [];
  hd.forEach(function (sec) {
    if (sec.id === 'GLOBAL' || sec.mobileOnly) return;      // GLOBAL = the registry, above
    (sec.sections || []).forEach(function (sub) {
      (sub.items || []).forEach(function (it) {
        add({ kind: 'key', k: it.key, d: it.desc, group: sub.name, codes: [sec.id], src: 2,
              dev: !!(it.dev || sec.devOnly) });
      });
    });
  });

  // 5 — buttons. Visible ones on this screen, plus T's Housekeeping items.
  var els = document.querySelectorAll(
    'button[title],button[data-tip],[role="button"][title],[role="button"][data-tip],'
    + '.hkitem[title],.hkitem[data-tip]');
  [].forEach.call(els, function (el) {
    if (el.closest('#' + CP_ID) || el.closest('#' + PANEL_ID) || el.disabled) return;
    if (el.closest('#salCbPanel')) return;   // (dev1466) the ControlOverlay panel's cards: 5b below
    if (/^vp-crop-/.test(el.id || '')) return;   // (dev1517) VECT's bar: 5c below
    var isHk = el.classList.contains('hkitem');
    if (isHk ? (um || s.code !== 'T') : !el.getClientRects().length) return;
    var tip = (el.getAttribute('title') || el.getAttribute('data-tip') || '').trim();
    var label = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 44);
    if (!tip) return;
    add({ kind: 'button', k: label || '(button)', d: tip, keep: true, here: true,
          topic: isHk ? 'tool' : '',
          codes: [isHk ? 'T ▸ Housekeeping' : s.code],
          run: function () { el.click(); } });
  });

  // 5b — (dev1466) the ControlOverlay panel, while it is open beside V (grid.js
  // COMMAND BUILDER): what can be done in it right now. Its cards, each with the
  // key on its cap, and its directions, which are in the page whether or not
  // the ? button shows them. Read from the panel as it stands, so the list of
  // commands gives the list's cards and a form gives that form's.
  var co = um ? null : $id('salCbPanel');
  if (co) {
    [].forEach.call(co.querySelectorAll('.sal-cb-btn,.sal-cb-chip,.sal-cb-tab'), function (el) {
      if (!el.getClientRects().length) return;
      var cap = el.querySelector('.sal-cb-key');
      var key = cap ? (cap.textContent || '').trim() : '';
      var txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (key && txt.indexOf(key) === 0) txt = txt.slice(key.length).trim();
      var row = el.parentNode, lab = null;
      if (row && row.children && row.children[0] && row.children[0].tagName === 'LABEL') lab = row.children[0];
      var tip = (el.getAttribute('title') || '').trim();
      add({ kind: 'button', now: true, here: true, keep: true, codes: ['CO panel'],
            k: key || 'click it', tags: 'controloverlay co panel overlay quiz command',
            d: (lab ? (lab.textContent || '').trim() + ': ' : '') + txt + (tip ? '. ' + tip : ''),
            run: function () { el.click(); } });
    });
    [].forEach.call(co.querySelectorAll('.sal-cb-dir'), function (el) {
      String(el.textContent || '').replace(/([.!?])\s+(?=[A-Z(])/g, '$1\n').split('\n').forEach(function (t) {
        t = t.replace(/^[\s.]+/, '').trim();
        if (t.length < 12) return;
        add({ kind: 'key', now: true, here: true, keep: true, codes: ['CO panel'], note: true,
              k: 'directions ?', d: t, tags: 'controloverlay co panel overlay quiz command directions' });
      });
    });
  }

  // 5c — (dev1517) VECT: the crop and trim tool over a video or a picture (vp.js).
  // Phil: "control K in VECT doesn't show context-sensitive info". The keys that
  // count there are the tool's own, the ones on its H sheet, so they are read
  // from that sheet as data (_vpCropHelpData: the very text the sheet shows) and
  // stand first, under the sheet's own headings. The chips and menus of its bar
  // follow, each with the hover text it already carries.
  _cpVect = null;
  var vc = probe(function () { return window._vpCropHelpData ? window._vpCropHelpData() : null; }, null);
  if (vc && vc.rows && vc.rows.length) {
    _cpVect = { heads: [], image: !!vc.image };
    vc.rows.forEach(function (r) {
      var gi = _cpVect.heads.indexOf(r.group);
      if (gi < 0) { gi = _cpVect.heads.length; _cpVect.heads.push(r.group); }
      add({ kind: 'key', vect: gi + 1, here: true, keep: true, codes: ['VECT'], k: r.k, d: r.d,
            group: r.group, tags: 'vect crop trim cut render video picture image' });
    });
    [].forEach.call(document.querySelectorAll('[id^="vp-crop-"][title],[id^="vp-crop-"][data-tip]'), function (el) {
      if (el.closest('#vp-crop-help') || !el.getClientRects().length) return;
      var isSel = el.tagName === 'SELECT';
      var label = isSel ? ((el.options[el.selectedIndex] || {}).text || '') : (el.textContent || '');
      var tip = (el.getAttribute('title') || el.getAttribute('data-tip') || '').trim();
      if (!tip) return;
      label = label.replace(/\s+/g, ' ').trim().slice(0, 40);
      add({ kind: 'button', vect: 99, here: true, keep: true, codes: ['VECT'],
            k: (label || 'chip') + (isSel ? ' ▾ (menu)' : ''), d: tip, tags: 'vect crop trim bar chip menu',
            run: isSel ? null : function () { el.click(); } });
    });
  }

  // 6 — (dev1200) extra sources. Any script may push a function onto
  // window.SAL_SEARCH_SOURCES; it is called on every open and returns rows
  // { k, d, codes:[label], tags?, home? } (home = also listed in an empty box).
  // A source that loads its rows asynchronously calls window.cpRefresh() when
  // they land. The public site registers none.
  (window.SAL_SEARCH_SOURCES || []).forEach(function (fn) {
    var rows = probe(function () { return fn(s); }, []) || [];
    rows.forEach(function (it) {
      it.keep = true;
      if (!it.kind) it.kind = 'key';
      if (it.here === undefined) it.here = false;
      add(it);
    });
  });

  // 6b — (dev1526, dev1527) RIGHT HERE: what the thing that is up can do (the
  // focused row of T, the video in V, the grid and the cell under the mouse …)
  _cpRow = null;
  cpHereItems(s).forEach(add);

  // 7 — (dev1514) ONE ROW A KEY. The same key is described by several sources
  // (on T the key E is in the registry and in the full reference; A is in three
  // places). In a list sorted by key or by purpose they would stand one under the
  // other, so they are merged, by the H strip's own rule: what this screen says
  // of a key beats what is said of it everywhere. The row that wins keeps the
  // others in `also`: they are found by a search and shown when the row is
  // picked. A context rule also stands for the flat rows it `hide`s. The rows of
  // the open ControlOverlay panel and of a running grid mode are left alone.
  function dd(it) { return it.kind === 'key' && it.here && !it.now && !it.note && !it.vect && !it.rowit; }
  var win = {}, alias = {};
  items.forEach(function (it) {
    if (!dd(it)) return;
    var n = normKey(it.k), w = win[n];
    if (!w || (it.src === undefined ? 9 : it.src) < (w.src === undefined ? 9 : w.src)) win[n] = it;
  });
  items.forEach(function (it) {
    if (!dd(it) || !it.hide) return;
    var w = win[normKey(it.k)];
    it.hide.forEach(function (l) {
      var n = normKey(l);
      if (win[n] && win[n] !== w) alias[n] = w;
    });
  });
  items = items.filter(function (it) {
    if (!dd(it)) return true;
    var n = normKey(it.k), w = alias[n] || win[n], guard = 0;
    while (w !== it && alias[normKey(w.k)] && alias[normKey(w.k)] !== w && guard++ < 3) w = alias[normKey(w.k)];
    if (w === it) return true;
    (w.also = w.also || []).push(it);
    w.hay += ' ' + it.hay;
    return false;
  });
  // Labels the H strip drops on this screen because another row already says the
  // same thing in other words: out of the lists, still found by a search.
  var drop = {};
  (HP_DROP[s.code] || []).concat(um ? (HP_DROP_USER[s.code] || []) : []).forEach(function (l) { drop[normKey(l)] = true; });
  if (s.code === 'G') drop[normKey('← →')] = true;
  items.forEach(function (it) { if (dd(it) && drop[normKey(it.k)]) it.dup = true; });
  return items;
}

window.cpRefresh = function () {
  var inp = $id('cpIn');
  if (!inp || !_cpState) return;
  _cpItems = cpIndex(_cpState);
  _cpHits = cpSearch(inp.value);
  cpRender();
};

// (dev1466) THE BOX REVISED. Phil: "show not only what hotkeys and mouse
// actions do, but also what actions are possible and how to do them". Every row
// now reads WHAT first and HOW second: on the left the thing that can be done,
// on the right the key, mouse action or button that does it. The rows stand in
// groups, each under a heading:
//   now   what the open ControlOverlay panel offers at this moment
//   here  what this screen offers
//   rec   the step-by-step recipes ("How do I …"): titles, the steps of the one picked
//   else  the other screens          ahk  the desktop hotkeys          new  what is new
// An empty box is a menu of what is possible here, then the recipes. A search
// puts the group with the best hit first. Tab goes from group to group.
//
// (dev1514) TWO LISTS, ONE KEY. Phil: "make control K bring up first skills
// list, another ^K brings up hotkey list, the third hides", and "group skills
// and keys in logical fashion".
//   skills  what can be done on this screen, what first and how second, in
//           groups BY PURPOSE (CP_TOPICS), then the step-by-step recipes
//   keys    the keys and mouse actions that work on this screen, the key first,
//           in groups BY THE KIND OF KEY (CP_KINDS), each group in key order
// The two answer different questions ("how do I …" and "what does this key
// do"), which is why they are not grouped the same way. What "here" was in
// dev1466 is now the t: groups of the first list and the k: groups of the second.
var _cpView = 'skills', _cpNowTitle = '';
// (dev1517) which rows: 'all' (user + dev, the dev-only ones in their own colour),
// 'dev' (dev-only) or 'user' (what a visitor has too). _cpVect = the open crop tool.
var _cpAud = 'all', _cpVect = null;
// Screens no visitor reaches (CLAUDE.md's table): a row that belongs only to
// these is a dev row whether or not its source flags it.
var CP_DEV_SCREENS = { T: 1, A: 1, Ev: 1, Xe: 1, D: 1, C: 1, I: 1, St: 1, O: 1, X: 1,
                       'T ▸ Housekeeping': 1, VECT: 1, AHK: 1, New: 1 };
var _cpCount = {};

// The purposes, in the order they are listed. A row's purpose comes from, in
// turn: its own `topic` (a registry entry or a table row may carry one),
// CP_TOPIC_FIX, then the words of its description (cpTopic below).
// (dev1517) The names and the order are Phil's: "Navigation (mode to mode T I G C
// most used recently, also X, Q not currently), Display, Modes, VideoImageSkills,
// Filtering, FindingResources, Dictionary, maybe others". The others are mine.
var CP_TOPICS = [
  ['go',   'Navigation: from screen to screen, open, close, the way back'],
  ['move', 'Moving around on this screen: rows, cells, pages, slides'],
  ['look', 'Display: preview, zoom, full screen, clean view, captions'],
  ['mode', 'Modes: turn, fall, wander, fold, step frames, slideshow'],
  ['play', 'Video and image skills: play, frames, loops, cuts, picture rows'],
  ['find', 'Filtering: filter, sort, search the list'],
  ['res',  'Finding resources: source pages, media finder, import'],
  ['dict', 'Dictionary: tags, names'],
  ['edit', 'Editing: rows, cells, text'],
  ['co',   'Quizzes, cards and ControlOverlay commands'],
  ['out',  'Saving: save, download, export'],
  ['tool', 'Tools and housekeeping'],
  ['help', 'Help and search'],
  ['misc', 'Other things you can do here']
];
// [purpose, its words, handicap]. The word that comes EARLIEST in the line
// decides: a description opens with what the key does. On a tie the purpose
// listed first here wins. The general verbs (open, toggle, move …) carry a
// handicap, so "Toggle the filter" is about filtering and "Open the Dictionary on
// the tag under the mouse" is still about opening.
var CP_TOPIC_RULES = [
  ['help', /\bhelp\b|\breference\b|search everything|what can i do/],
  ['co',   /controloverlay|\bquiz|\bquestion|flash ?card|\banki\b|\bf?srs\b|\bmy ?deck\b|\bcommands?\b|\boverlay|\banswer/],
  ['res',  /\bimport|source page|\bfinder\b|reverse-image|google lens|\blinkpage\b/],
  ['find', /\bfilter|\bsearch|\bfind|\bsort/],
  ['dict', /\bdictionary|\btag menu\b|\bnode menu\b|\bnames\b|\btaxon|\bgbif\b/],
  ['mode', /\bmodes\b|\bregular\b|\bfall\b|wander|\bfold|\bturn(s|ing)?\b|moving-cells|step-frame|cascade|slideshow|play the grid|presentation.mode/],
  ['play', /\bplay|\bpause|\bmute|\bframe|\bloops?\b|\bseek|warm-up|pre-roll|slower|faster|\bsound|\baudio|\bstop\b|\bscrub|picture row|\bcrop|lossless cutter/],
  ['look', /\bzoom|\bpan\b|full ?screen|clean view|resize|layout|expand|shrink|centre of interest|letters|preview|long text page|reading pane|caption|\bctext\b/],
  ['edit', /\bedit(s|ing|or)?\b|\bdelete|\bundo|duplicate|\bcommit|\bclear focused|bulk-set|range.select|\btags?\b|\bcut\b|\bswap|\bmark\b|\brate\b|\bcopy|\bpaste|\bfill\b|\bcategory|\binsert\b|\brename|\bbold\b|new row|\badd\b|promote/],
  ['out',  /\bsave (the|current|a|this|annotate)\b|^save \+ close|download|export|upload/],
  ['tool', /screen recorder|\bocr\b|housekeeping|\bbackup/],
  ['go',   /\bopens?\b|\btoggle|\breturn|\bleave|\bclose|\bgo to\b|\bback\b|previous view|dismiss|\bview\b|\bmenu\b|\bscreen\b/, 25],
  ['move', /\bmove|\bnext\b|\bprevious\b|\bpage\b|paging|scroll|navigate|\bcycle|wheel|\bfocus\b|section/, 25]
];
// The rows the words file wrongly, by first screen code + key as normKey writes it.
var CP_TOPIC_FIX = {
  'Global|h/⇧h': 'help', 'Global|z': 'go', 'Global|e': 'edit', 'Global|d': 'dict',
  'T|v': 'go', 'T|r-clicktablerow': 'edit',
  'G|v': 'go', 'G|swipe→cell': 'go', 'G|☰button': 'go', 'G|q/shift+q': 'play',
  'V|l': 'play', 'V|ab💾button': 'play', 'V|ctrl+r-clickv': 'play',
  'V|alt+wheel': 'co', 'V|ctrl+alt+s': 'play', 'V|alt+c': 'play',
  'D|enter': 'move', 'D|clicknode': 'move', 'D|space/enter': 'edit',
  'Xe|✕closebutton': 'go', 'Ev|←→': 'edit', 'Ev|ctrl+clickvideo': 'edit', 'A|typetagfield': 'edit',
  'C|r-clickrow': 'go', 'C|enterorm': 'go', 'SS|double-tap': 'go', 'X|c': 'edit'
};
// (dev1517) Navigation reads in the order Phil uses the screens: T I G C first,
// X and Q last (not in use at present), the rest between.
function cpNavRank(it) {
  cpKeyKind(it);
  var i = ['t', 'i', 'g', 'c'].indexOf(it._k1);
  if (i >= 0) return i;
  return it._k1 === 'x' ? 91 : (it._k1 === 'q' ? 92 : 50);
}

function cpTopic(it) {
  if (it._t) return it._t;
  var key = String(it.k).toLowerCase();
  var t = it.topic || CP_TOPIC_FIX[((it.codes && it.codes[0]) || '') + '|' + normKey(it.k)] || '';
  if (!t && /^esc\b/.test(key)) t = 'go';
  if (!t && it.group === 'Screens') t = 'go';      // the registry's screen keys
  if (!t) {
    var head = ((it.kind === 'button' ? key + ' ' : '') + cpLead(it.d)).toLowerCase().slice(0, 90);
    var best = 1e9;
    CP_TOPIC_RULES.forEach(function (r) {
      var m = r[1].exec(head);
      if (!m) return;
      var p = m.index + (r[2] || 0);
      if (p < best) { best = p; t = r[0]; }
    });
  }
  return (it._t = t || 'misc');
}

// The kinds of key, in the order they are listed.
var CP_KINDS = [
  ['letter', 'Letter keys'],
  ['shift',  'Shift + key'],
  ['ctrl',   'Ctrl + key'],
  ['alt',    'Alt + key'],
  ['other',  'Arrows, Enter, Esc, Space, numbers and signs'],
  ['mouse',  'Mouse: click, wheel, hold, drag'],
  ['touch',  'Touch: swipe, tap, pinch'],
  ['screen', 'On the screen: buttons, menus, boxes']
];
// A label may name several keys ("A  or  Ctrl+I", "Esc / t"): the first one
// files the row. A pointer word wins over a modifier, so Ctrl+click is a mouse
// action and not a Ctrl key. Sets it._ks too, what the group is sorted by.
function cpKeyKind(it) {
  if (it._kk) return it._kk;
  var a = String(it.k || '').replace(/\(.*?\)/g, ' ').split(/\s+or\s+|\s+\/\s+|\s+·\s+|,\s+/)[0].trim();
  var l = a.toLowerCase(), k;
  if (/swipe|\btap\b|pinch|finger/.test(l)) k = 'touch';
  else if (/click|wheel|drag|hold|\blmb\b|\brmb\b|mouse/.test(l)) k = 'mouse';
  else if (/button|menu|☰|chip|\bbox\b|\bbar\b/.test(l)) k = 'screen';
  else if (/^ctrl[+-]|^⌃/.test(l)) k = 'ctrl';
  else if (/^alt[+-]/.test(l)) k = 'alt';
  else if (/^shift[+-]|^⇧/.test(l)) k = 'shift';
  else if (/^[a-z](\s|$)/.test(l)) k = 'letter';
  else if (/^(esc|enter|return|tab|space|del|delete|backspace|home|end|pgup|pgdn|page ?(up|down)|f\d+)\b/.test(l)
        || /^[^a-z]/.test(l)) k = 'other';
  else k = 'screen';
  it._k1 = l;
  it._ks = l.replace(/^((ctrl|alt|shift)[+-]|[⇧⌃]\+?)+/, '') + ' ' + l;
  return (it._kk = k);
}

function cpGroupOf(it) {
  if (it.kind === 'recipe') return 'rec';
  if (it.rowit) return 'row:' + it.rowg;    // (dev1526, dev1527) the short list of what is up
  if (it.now) return 'now';
  if (it.vect) return 'v:' + it.vect;      // (dev1517) VECT, under its sheet's own headings
  var c0 = it.codes && it.codes[0];
  if (c0 === 'AHK') return 'ahk';
  if (c0 === 'New') return 'new';
  if (it.mode) return 'gm';
  if (!it.here) return 'else';
  return _cpView === 'keys' ? 'k:' + cpKeyKind(it) : 't:' + cpTopic(it);
}
// the groups of the list that is up, in the order an empty box shows them
function cpOrder() {
  var o = ((_cpRow && _cpRow.titles) || []).map(function (t, i) { return 'row:' + i; });
  if (_cpView === 'row') return o;           // (dev1526) that list holds nothing else
  o.push('now');
  if (_cpVect) {
    _cpVect.heads.forEach(function (h, i) { o.push('v:' + (i + 1)); });
    o.push('v:99');
  }
  if (_cpView === 'keys') {
    CP_KINDS.forEach(function (k) { o.push('k:' + k[0]); });
    o.push('ahk', 'gm', 'else');
  } else {
    CP_TOPICS.forEach(function (t) { o.push('t:' + t[0]); });
    o.push('rec', 'gm', 'else', 'ahk', 'new');
  }
  return o;
}
function cpGroupTitle(g) {
  var i, tbl;
  if (g.slice(0, 4) === 'row:') return (_cpRow && _cpRow.titles[+g.slice(4)]) || 'Right here';
  if (g === 'now') return $id('salCbPanel') ? 'In the ControlOverlay panel, open now'
    : 'Up now: ' + (_cpNowTitle || 'this window');
  if (g.charAt(0) === 'v') {
    i = +g.slice(2);
    return 'VECT · ' + (i === 99 ? 'the bar: its chips and menus' : ((_cpVect && _cpVect.heads[i - 1]) || 'crop and trim'));
  }
  if (g.charAt(1) === ':') {
    tbl = g.charAt(0) === 'k' ? CP_KINDS : CP_TOPICS;
    for (i = 0; i < tbl.length; i++) if (tbl[i][0] === g.slice(2)) return tbl[i][1];
  }
  if (g === 'rec') return 'How do I … (step by step)';
  if (g === 'gm') return 'Only while a grid mode or its window is up';
  if (g === 'else') return 'On other screens, or not in this state';
  if (g === 'ahk') return 'On the desktop (AutoHotkey)';
  return 'What is new';
}
// a description without its (devNNNN) stamps: the line a row shows
function cpLead(d) {
  return String(d == null ? '' : d).replace(/\s*\(dev\d+[a-z]?\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
}

// Every word typed must appear somewhere in the row. A hit in the key outranks
// one early in the text, which outranks one deep in a paragraph; recipes and the
// current screen's rows float up. An empty box lists what is possible here, the
// recipes and the latest changes: the things worth browsing without a word in mind.
function cpSearch(q) {
  var toks = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  var out = [], best = {}, keys = (_cpView === 'keys'), code = (_cpState || {}).code;
  _cpItems.forEach(function (it, idx) {
    var sc = 0, g = cpGroupOf(it);
    // (dev1526) the This row list holds the row's own lines and nothing else;
    // in the skills list they are found by a search, the hotkey list leaves them out
    // (dev1527) on a screen only the developer has, every line of it is a dev
    // line: d / f / g and the dev colour say nothing there and are left out
    if (_cpView === 'row' ? !it.rowit : (it.rowit && (keys || !toks.length))) return;
    if (!(it.rowit && CP_DEV_SCREENS[code]) && (_cpAud === 'dev' ? !it.dev : (_cpAud === 'user' && it.dev))) return;      // (dev1517) d / f / g
    if (keys) {
      // (dev1514) the hotkey list: keys and mouse actions only. No recipes, no
      // news, no directions; of the buttons only a ControlOverlay card with a key.
      if (it.kind === 'recipe' || g === 'new' || it.note) return;
      if (it.kind === 'button' && !(it.now && it.k !== 'click it')) return;
    }
    if (!toks.length) {
      if (g === 'else' || g === 'gm' || it.dup || (g === 'new' && !it.home) || (g === 'ahk' && !keys)) return;
      // what belongs to this screen alone before what works on every screen
      // (the hotkey list is in key order instead, see the sort below)
      sc = (!keys && g.charAt(0) === 't' && g.charAt(1) === ':' && it.codes.indexOf(code) < 0) ? 1 : 2;
    }
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i], p = it.hay.indexOf(t);
      if (p < 0) return;
      sc += it.kl === t ? 30 : (it.kl.indexOf(t) >= 0 ? 10 : (p < it.kl.length + 90 ? 4 : 1));
    }
    if (toks.length) {
      if (it.kind === 'recipe') sc += 6;
      if (it.here) sc += 3;
      if (it.run) sc += 1;
    }
    if (best[g] === undefined || sc > best[g]) best[g] = sc;
    out.push({ it: it, sc: sc, idx: idx, g: g });
  });
  var base = cpOrder(), order = base.slice();
  if (toks.length) order.sort(function (x, y) {
    return (best[y] || 0) - (best[x] || 0) || base.indexOf(x) - base.indexOf(y);
  });
  var cap = toks.length ? 30 : 400, res = [];
  _cpCount = {};
  order.forEach(function (g) {
    var rows = out.filter(function (o) { return o.g === g; });
    if (!rows.length) return;
    // (dev1514) an unsearched group of the hotkey list reads in key order: A, B, C …
    var byKey = keys && !toks.length && g.charAt(0) === 'k';
    var nav = !keys && !toks.length && g === 't:go';      // (dev1517)
    rows.sort(function (x, y) {
      if (nav && cpNavRank(x.it) !== cpNavRank(y.it)) return cpNavRank(x.it) - cpNavRank(y.it);
      if (byKey && x.it._ks !== y.it._ks) return x.it._ks < y.it._ks ? -1 : 1;
      return y.sc - x.sc || x.idx - y.idx;
    });
    _cpCount[g] = { all: rows.length, shown: Math.min(cap, rows.length) };
    rows.slice(0, cap).forEach(function (o) { o.it._g = g; res.push(o.it); });
  });
  return res;
}

function cpCss() {
  if ($id('cpCss')) return;
  var st = document.createElement('style');
  st.id = 'cpCss';
  st.textContent = [
    '#cpPanel{position:fixed;inset:0;z-index:10000070;background:rgba(0,0,0,0.45);',
      'font-family:monospace;font-size:14px;color:#cde;}',
    '#cpBox{position:absolute;top:8vh;left:50%;transform:translateX(-50%);',
      'width:min(980px,95vw);background:rgba(10,10,26,0.985);border:2px solid #4af;',
      'border-radius:8px;box-shadow:0 10px 40px rgba(0,0,0,0.9);display:flex;flex-direction:column;}',
    // (dev1514) the two lists as tabs; the column names once, above the list
    // (dev1517) the top line: a) s) pick the list, d) f) g) pick whose rows
    '#cpTabs{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px 7px;border-bottom:1px solid #2a2a4a;}',
    '.cp-tab{padding:3px 10px 4px;border:1px solid #2c3c66;border-radius:6px;color:#9fb0cc;cursor:pointer;white-space:nowrap;}',
    '.cp-tab b{margin-right:0.45em;color:#fd8;}',
    '.cp-tab.on{background:#16284a;border-color:#4af;color:#fff;font-weight:bold;}',
    '.cp-gap{flex:0 0 12px;}',
    '.cp-typing .cp-tab b{opacity:0.3;}',          // the letters rest while the text box has the cursor
    '.cp-tab.dv,.cp-tab.dv.on,.cp-row.dv .cp-a{color:#f2b777;}',      // dev-only: its own colour
    '#cpWhere{margin-left:auto;color:#8fd3ff;font-size:0.86em;text-align:right;}',
    '#cpIn{margin:10px;padding:8px 10px;font-family:monospace;font-size:16px;color:#fff;',
      'background:#0c1020;border:1px solid #46c;border-radius:5px;outline:none;}',
    '#cpIn:focus{border-color:#8cf;}',
    '#cpList{max-height:62vh;overflow-y:auto;border-top:1px solid #2a2a4a;}',
    '.cp-cols.kv i{flex:0 0 14em;}',
    '.cp-also{margin:2px 0;color:#9fb0cc;}.cp-also b{color:#fd8;}',
    '.cp-h{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;gap:1em;',
      'padding:6px 10px 4px;background:#101a36;border-bottom:1px solid #2c3c66;color:#8fd3ff;',
      'font-size:0.86em;font-weight:bold;}',
    '.cp-h span{color:#68799c;font-weight:normal;white-space:nowrap;}',
    '.cp-cols{display:flex;gap:0.8em;padding:1px 10px;color:#56648a;border-bottom:1px solid #15192e;}',
    '.cp-cols b{flex:1 1 0;font-weight:normal;}.cp-cols i{flex:0 0 18.4em;font-style:normal;}',
    '.cp-cols u{font-size:0.76em;text-decoration:none;}',
    '.cp-row{display:flex;flex-wrap:wrap;gap:0 0.8em;padding:4px 10px;align-items:baseline;cursor:pointer;',
      'border-bottom:1px solid #15192e;}',
    '.cp-row.sel{background:#16284a;}',
    '.cp-w{flex:0 0 5.4em;color:#79a;font-size:0.8em;word-break:break-word;}',      // (dev1516) wraps, nothing cut
    '.cp-a{flex:1 1 0;min-width:0;color:#e6eefc;line-height:1.4;white-space:pre-wrap;word-break:break-word;}',   // (dev1516)
    '.cp-row.sel .cp-a{white-space:pre-wrap;overflow:visible;}',
    '.cp-row.rec .cp-a{color:#a5ecd0;}',
    '.cp-how{flex:0 0 14em;color:#fd8;font-weight:bold;line-height:1.3;word-break:break-word;}',
    '.cp-how.btn{color:#d3a8ff;}.cp-how.dim{color:#7ec;font-weight:normal;font-size:0.86em;}',
    '.cp-run{flex:0 0 3.6em;color:#3d8;font-size:0.82em;white-space:nowrap;text-align:right;}',
    '.cp-more{flex:0 0 100%;color:#cde;line-height:1.45;padding:3px 0 4px;}',
    '.cp-more ol{margin:0;padding-left:1.9em;}.cp-more li{margin:2px 0;}',
    '.cp-none{padding:14px 12px;color:#667;}',
    '#cpFoot{padding:5px 10px;border-top:1px solid #2a2a4a;background:#0c1020;',
      'font-size:0.8em;color:#667;border-radius:0 0 6px 6px;}'
  ].join('');
  document.head.appendChild(st);
}

function cpRender() {
  var list = $id('cpList');
  if (!list) return;
  if (_cpSel >= _cpHits.length) _cpSel = Math.max(0, _cpHits.length - 1);
  var h = '', last = '', shown = 0, keys = (_cpView === 'keys');
  _cpHits.forEach(function (it, i) {
    var sel = (i === _cpSel), full = (i === _cpFull), g = it._g || 'else';
    if (g !== last) {
      last = g;
      var n = _cpCount[g] || { all: 0, shown: 0 };
      h += '<div class="cp-h">' + esc(cpGroupTitle(g)) + '<span>'
         + (n.shown < n.all ? n.shown + ' of ' + n.all : n.all) + '</span></div>';
    }
    shown++;
    var what, how, howCls = '', more = '';
    if (it.kind === 'recipe') {
      what = '▸ ' + it.k;
      how = it.steps.length + ' steps'; howCls = ' dim';
      if (sel || full) more = '<div class="cp-more"><ol>' + it.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></div>';
    } else if (g === 'new') {
      what = full ? it.d : clip(cpLead(it.d), 420);
      how = String(it.k).replace(/^New in /, ''); howCls = ' dim';
    } else {
      what = full ? it.d : clip(cpLead(it.d), 420);
      how = it.k;
      if (it.kind === 'button' && !it.now) { how = 'button: ' + it.k; howCls = ' btn'; }
      if (it.note) { how = 'its directions'; howCls = ' dim'; }
      // (dev1514) what the other sources say of the same key, under the row picked
      if ((sel || full) && it.also) {
        more = '<div class="cp-more">' + it.also.map(function (a) {
          return '<div class="cp-also"><b>' + esc(a.k) + '</b> is also described as: '
            + esc(full ? a.d : clip(cpLead(a.d), 300)) + '</div>';
        }).join('') + '</div>';
      }
    }
    var elsewhere = (g === 'else' || g === 'gm');
    var cWhat = '<span class="cp-a">' + esc(what) + '</span>';
    var cHow = '<span class="cp-how' + howCls + '">' + esc(how) + '</span>';
    // (dev1517) with user + dev shown together a dev-only row has its own colour
    var dv = !(it.rowit && CP_DEV_SCREENS[(_cpState || {}).code]) && _cpAud === 'all' && it.dev && it.kind !== 'recipe' && g !== 'new' && g !== 'ahk';
    h += '<div class="cp-row' + (sel ? ' sel' : '') + (it.kind === 'recipe' ? ' rec' : '') + (dv ? ' dv' : '') + '" data-i="' + i + '">'
       + (elsewhere ? '<span class="cp-w" title="' + esc(it.codes.join(' / ')) + '">' + esc(it.codes.join(' / ')) + '</span>' : '')
       + (keys ? cHow + cWhat : cWhat + cHow)      // the hotkey list reads key first
       + '<span class="cp-run">' + (it.run ? '⏎ ' + (it.kind === 'button' ? 'click' : 'go') : '') + '</span>'
       + more + '</div>';
  });
  list.innerHTML = h || '<div class="cp-none">Nothing matches. Fewer or shorter words find more.'
    + (_cpAud === 'all' ? '' : ' Only ' + _cpAud + ' rows are shown: g shows all.') + '</div>';
  var foot = $id('cpFoot');
  if (foot) {
    foot.textContent = shown + ' of ' + _cpItems.length
      + '  ·  ↑ ↓ choose  ·  Tab: the next group  ·  Enter: a ⏎ row does it, any other row opens its full text  ·  '
      + (keys ? 'Ctrl+K or Esc closes' : (_cpView === 'row' ? 'Ctrl+K: the skills list' : 'Ctrl+K: the hotkey list') + '  ·  Esc closes');
  }
  var cur = list.querySelector('.cp-row.sel');
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  // the first row of a group: its heading comes into sight with it
  if (cur && cur.previousElementSibling && !cur.previousElementSibling.classList.contains('cp-row') && _cpSel === 0) list.scrollTop = 0;
}
// Tab / Shift+Tab: the first row of the next / the previous group
function cpJump(dir) {
  if (!_cpHits.length) return;
  var g = _cpHits[_cpSel] && _cpHits[_cpSel]._g, i = _cpSel;
  if (dir > 0) {
    while (i < _cpHits.length && _cpHits[i]._g === g) i++;
    if (i >= _cpHits.length) i = 0;
  } else {
    while (i > 0 && _cpHits[i - 1]._g === g) i--;          // the first row of this group
    if (i === _cpSel) {                                      // already there: the group before
      i = i > 0 ? i - 1 : _cpHits.length - 1;
      var g2 = _cpHits[i]._g;
      while (i > 0 && _cpHits[i - 1]._g === g2) i--;
    }
  }
  _cpSel = i; _cpFull = -1;
  cpRender();
  var list = $id('cpList'), cur = list && list.querySelector('.cp-row.sel');
  if (cur) {                                                 // with its heading in sight
    var hd = cur.previousElementSibling;
    while (hd && !hd.classList.contains('cp-h')) hd = hd.previousElementSibling;
    if (hd && hd.nextElementSibling) list.scrollTop = Math.max(0, cur.offsetTop - list.offsetTop - hd.offsetHeight - 22);
  }
}

function cpEnter() {
  var it = _cpHits[_cpSel];
  if (!it) return;
  if (it.run) {
    var run = it.run;
    cpClose(!run.refocus);      // (dev1527) a key sent to the page: the cursor goes back where it was first
    setTimeout(function () { try { run(); } catch (_) {} }, 0);
    return;
  }
  _cpFull = (_cpFull === _cpSel) ? -1 : _cpSel;
  cpRender();
}

// (dev1514) Put up one of the two lists: 'skills' or 'keys'. What was typed
// stays in the box, so a word can be looked up in one list and then the other.
function cpSetView(v) {
  _cpView = (v === 'keys') ? 'keys' : ((v === 'row' && _cpRow) ? 'row' : 'skills');
  cpShow();
}
// (dev1517) whose rows: 'dev', 'user' or 'all'
function cpSetAud(a) {
  _cpAud = (a === 'dev' || a === 'user') ? a : 'all';
  cpShow();
}
// Marks the chips of the top line, words the text box and draws the list anew.
function cpShow() {
  var inp = $id('cpIn');
  if (!inp) return;
  var keys = (_cpView === 'keys'), st = _cpState || {};
  [].forEach.call(document.querySelectorAll('#cpTabs .cp-tab'), function (t) {
    var a = t.getAttribute('data-a');
    if (a ? a === _cpAud : t.getAttribute('data-v') === _cpView) t.classList.add('on'); else t.classList.remove('on');
  });
  inp.placeholder = keys
    ? 'Click here to search the keys: type a key or a word'
    : (_cpView === 'row' ? 'Click here to search this short list'
      : 'Click here to search what you can do: type a word or two');
  var w = $id('cpWhere');
  if (w) {
    w.textContent = 'You are on ' + (HP_TITLES[st.code] || st.code || '')
      + (_cpVect ? ', in VECT (' + (_cpVect.image ? 'a picture' : 'a video') + ')' : '')
      + ($id('salCbPanel') ? ', beside the ControlOverlay panel (it takes most keys)' : '');
  }
  var c = $id('cpCols');
  if (c) {
    c.className = 'cp-cols' + (keys ? ' kv' : '');
    c.innerHTML = keys ? '<i><u>key or mouse action</u></i><b><u>what it does</u></b>'
      : '<b><u>what can be done</u></b><i><u>how</u></i>';
  }
  _cpSel = 0; _cpFull = -1;
  _cpHits = cpSearch(inp.value);
  cpRender();
  var list = $id('cpList');
  if (list) list.scrollTop = 0;
}

// (dev1517) Phil: "cursor in filter to type text only with click in text box.
// When text box not active, label: hotkeys a) hotkey list s) skills list and then
// on same top line: d) dev only f) user only g) user plus dev. (default is g, with
// special font or color for dev-only." So the box opens WITHOUT the cursor: the
// letters a s d f g are commands until the text box is clicked, and a click
// anywhere else in the box takes the cursor out again.
function cpOpen(view) {
  if (cpIsOpen()) return;
  cpCss();
  _cpState = hpState();
  // (dev1527) the cell of G the mouse is on, read now: once the box is up it is
  // the box that is under the mouse
  if (_cpState.code === 'G') {
    _cpState.cellRow = probe(function () { return window._gridRowUnderMouse(); }, null) || null;
    _cpState.cellLabel = probe(function () {
      var cs = document.querySelectorAll('#gridContainer .grid-cell'), i;
      for (i = 0; i < cs.length; i++) if (cs[i]._rowData === _cpState.cellRow) return cs[i].getAttribute('data-cell') || '';
      return '';
    }, '');
  }
  _cpItems = cpIndex(_cpState);
  _cpAud = 'all';
  _cpPrevFocus = document.activeElement;
  // The cursor leaves whatever had it (an editor under the box), as it did when
  // the text box took it: a letter pressed here must not be typed there.
  var pf = _cpPrevFocus;
  if (pf && pf !== document.body && typeof pf.blur === 'function') { try { pf.blur(); } catch (_) {} }
  var p = document.createElement('div');
  p.id = CP_ID;
  p.innerHTML = '<div id="cpBox">'
    + '<div id="cpTabs">'
    +   (_cpRow ? '<span class="cp-tab" data-v="row"><b>r)</b>' + esc(_cpRow.chip) + '</span>' : '')
    +   '<span class="cp-tab" data-v="keys"><b>a)</b>hotkey list</span>'
    +   '<span class="cp-tab" data-v="skills"><b>s)</b>skills list</span>'
    +   (_cpState.userMode ? '' : '<span class="cp-gap"></span>'
    +     '<span class="cp-tab dv" data-a="dev"><b>d)</b>dev only</span>'
    +     '<span class="cp-tab" data-a="user"><b>f)</b>user only</span>'
    +     '<span class="cp-tab" data-a="all"><b>g)</b>user + dev</span>')
    +   '<span id="cpWhere"></span></div>'
    + '<input id="cpIn" type="text" autocomplete="off" spellcheck="false">'
    + '<div id="cpCols" class="cp-cols"></div>'
    + '<div id="cpList"></div><div id="cpFoot"></div></div>';
  document.body.appendChild(p);
  var inp = $id('cpIn'), box = $id('cpBox');
  inp.addEventListener('input', function () {
    _cpSel = 0; _cpFull = -1;
    _cpHits = cpSearch(inp.value);
    cpRender();
  });
  inp.addEventListener('focus', function () { if (box) box.classList.add('cp-typing'); });
  inp.addEventListener('blur', function () { if (box) box.classList.remove('cp-typing'); });
  // mousedown, not click: the list is redrawn on selection, and a redraw between
  // press and release would swallow the click.
  p.addEventListener('mousedown', function (e) {
    if (e.target === inp) return;                       // the one click that gives the text box the cursor
    e.preventDefault();
    if (document.activeElement === inp) inp.blur();     // any other click gives the letters back
    if (e.target === p) { cpClose(); return; }
    var tab = e.target.closest ? e.target.closest('.cp-tab') : null;
    if (tab) {
      if (tab.getAttribute('data-a')) cpSetAud(tab.getAttribute('data-a'));
      else cpSetView(tab.getAttribute('data-v'));
      return;
    }
    var row = e.target.closest ? e.target.closest('.cp-row') : null;
    if (!row) return;
    _cpSel = +row.getAttribute('data-i') || 0;
    cpEnter();
  });
  cpSetView(view);
}

function cpClose(ran) {
  var p = $id(CP_ID);
  if (p) p.remove();
  var f = _cpPrevFocus;
  _cpPrevFocus = null;
  // Closed without running anything: put the caret back where it was (an editor
  // the search was opened over). After a run the action owns the focus.
  if (!ran && f && f.isConnected && typeof f.focus === 'function' && f !== document.body) {
    try { f.focus(); } catch (_) {}
  }
}

window.cpOpen = cpOpen;
window.cpClose = cpClose;
window.cpIsOpen = cpIsOpen;

// Registered ahead of the H listener below, so Esc closes the search before it
// closes the strip. While the box is up EVERY key stops here, so no screen
// underneath gets to treat a letter as its own hotkey.
window.addEventListener('keydown', function (e) {
  var k = e.key;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === 'k' || k === 'K')) {
    e.preventDefault(); e.stopImmediatePropagation();
    // (dev1514) three presses: the skills list, the hotkey list, gone
    // (dev1526) on T with a row focused the row's own list comes before them
    if (!cpIsOpen()) cpOpen('row');
    else if (_cpView === 'row') cpSetView('skills');
    else if (_cpView === 'skills') cpSetView('keys');
    else cpClose();
    return;
  }
  if (!cpIsOpen()) return;
  e.stopImmediatePropagation();
  var step = 0, inp = $id('cpIn'), typing = !!inp && document.activeElement === inp;
  if (k === 'Escape') { e.preventDefault(); cpClose(); return; }
  if (k === 'Enter')  { e.preventDefault(); cpEnter(); return; }
  if (k === 'Tab')    { e.preventDefault(); cpJump(e.shiftKey ? -1 : 1); return; }   // (dev1466)
  if (k === 'ArrowDown') step = 1;
  else if (k === 'ArrowUp') step = -1;
  else if (k === 'PageDown') step = 8;
  else if (k === 'PageUp') step = -8;
  if (step) {
    e.preventDefault();
    _cpSel = Math.max(0, Math.min(_cpHits.length - 1, _cpSel + step));
    cpRender();
    return;
  }
  // (dev1517) Without the cursor in the text box the letters are commands, and
  // no other character goes anywhere (the page under the box must not get it).
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && typeof k === 'string' && k.length === 1) {
    e.preventDefault();
    var lk = k.toLowerCase();
    if (lk === 'a') cpSetView('keys');
    else if (lk === 's') cpSetView('skills');
    else if (lk === 'r' && _cpRow) cpSetView('row');
    else if (!(_cpState || {}).userMode && (lk === 'd' || lk === 'f' || lk === 'g')) {
      cpSetAud(lk === 'd' ? 'dev' : (lk === 'f' ? 'user' : 'all'));
    }
  }
}, true);

// (dev1463) The quiz page of a question row (vp.js _vpQuizOpen; Alt+V on a row
// of ltype q) owns the keyboard while it is up and its text is put aside.
// Registered here for the same reason as the listener below.
window.addEventListener('keydown', function (e) {
  if (typeof window._salQuizKey === 'function') window._salQuizKey(e);
}, true);

// (dev1308) The video command builder (grid.js COMMAND BUILDER; Alt+V in Xe
// and in V) owns the keyboard while it is up. Registered here for the same
// reason as the listener below: first in the script list, so it is asked
// before core.js's dispatcher, the viewer and the editor. It lets through
// what it does not want (in V: Space and the arrows for the video).
window.addEventListener('keydown', function (e) {
  if (typeof window._salCbKey === 'function') window._salCbKey(e);
}, true);
// (dev1360) The Names screen (dev only) owns the keyboard while it is up, and
// Shift+D opens it from T and D. Here for the same reason.
window.addEventListener('keydown', function (e) {
  if (typeof window._salNamesKey === 'function') window._salNamesKey(e);
}, true);

// ─────────────────────────────────────────────────────────────────────────────
// KEY OWNERSHIP — registered here, first in the script list, so it beats
// core.js's window-capture dispatcher (same node, so stopImmediatePropagation is
// what is needed to stop it, not stopPropagation).
// ─────────────────────────────────────────────────────────────────────────────
window.addEventListener('keydown', function (e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  var ae = document.activeElement;
  var tag = ae && ae.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      || (ae && ae.isContentEditable)) return;        // typing wins, always
  // The hamburger panel owns its own h (hmKeyHandler → full Help). Leave it.
  var hm = $id('hmPanel');
  if (hm && hm.classList.contains('open')) return;

  // (dev1398) The screen in front has its own use for a plain h: it gets the key.
  if (e.key === 'h' && !e.shiftKey
      && probe(function () { return !!(window.igOwnsKey && window.isIgScreenOpen() && window.igOwnsKey('h', e)); }, false)) return;
  if (e.key === 'h' || e.key === 'H') {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.shiftKey) {
      if (typeof isHelpOpen === 'function' && typeof openHelp === 'function') {
        isHelpOpen() ? closeHelp() : openHelp();
      }
    } else {
      // (dev0870) A live crop/trim session answers H itself — its cheat-sheet
      // lists the keys that are actually on screen, where this panel would show
      // the video player's. Returns false when no crop is open, and then the
      // context panel takes it as before.
      var cropTook = probe(function () {
        return !!(window._vpCropHelpToggle && window._vpCropHelpToggle());
      }, false);
      // (dev0926) …and so does LLC, the lossless cutter, for the same reason:
      // its keys are its own, and this panel would list the video player's.
      if (!cropTook) {
        cropTook = probe(function () {
          return !!(window._llcHelpToggle && window._llcHelpToggle());
        }, false);
      }
      // (dev1347) …and so does a question over the video with a hint to show
      // (or one with eight answers, where H is the eighth).
      if (!cropTook) {
        cropTook = probe(function () {
          return !!(window._salPz && window._salPz.askKey && window._salPz.askKey(e));
        }, false);
      }
      if (!cropTook) hpToggle();
    }
    return false;
  }
  // Esc closes the panel first — same precedence the clean-playback panel has.
  if (e.key === 'Escape' && hpIsOpen()) {
    e.preventDefault(); e.stopImmediatePropagation();
    hpClose();
    return false;
  }
}, true);

})();
