
// ══════════════════════════════════════════════════════════════════════════════
// TEXT SLIDE EDITOR (contentEditable rich text for ftext column)
// ══════════════════════════════════════════════════════════════════════════════
let _textEditorOverlay = null;
let _textEditorCell = null;
let _textEditorRow = null;
// (dev0378) Which row field the editor reads/writes. Default 'ftext' (slides /
// quizzes). T's `ttxt` column and C's `ctxt` column open the SAME editor with
// opts.field set, so the rich-text/Save plumbing is shared. Non-ftext fields
// skip the slide-only side effects (title prompt, link binding, VidRange).
let _textEditorField = 'ftext';

// (dev0756) Why are we about to run the v1 editor? There are only three routes
// left, and each gets named on screen — a red banner in the v1 header (below)
// plus a toast, because v1 vs v2 is otherwise a toolbar-shape difference that is
// easy to miss until you notice <details> blocks have been mangled.
// Set _xeV1Reason for the header; returns nothing.
let _xeV1Reason = '';
function _xeWarnV1Fallback() {
  if (!window.XE2) {
    _xeV1Reason = window.XE2_LOAD_ERROR || 'xe2.js / xe2-bundle.js did not load';
  } else if (!window.XE2.isEnabled()) {
    _xeV1Reason = '?xe2=0 is in the URL — remove it to get v2 back';
  } else {
    _xeV1Reason = 'v2 open() threw: ' + (window.XE2_LAST_OPEN_ERROR || 'see console');
  }
  console.error('[xe] ⚠ FALLING BACK TO THE v1 EDITOR — ' + _xeV1Reason);
  if (typeof window.toast === 'function') {
    try { window.toast('⚠ v1 EDITOR (v2 unavailable) — ' + _xeV1Reason, 7000); } catch (e) {}
  }
}

function gridOpenTextEditor(cellStr, row, opts) {
  opts = opts || {};
  // (zip0155) Defensive: if a previous text-editor overlay was left in the
  // DOM (e.g. early-failed call, double-open from rapid double-click),
  // remove it first. Otherwise document.getElementById('teSave') below
  // would resolve to the STALE overlay's button — clicking the new
  // visible Save button would dispatch onto an orphan node and silently
  // do nothing. Also clean any lingering helper elements.
  const stale = document.getElementById('textEditorOverlay');
  if (stale) stale.remove();
  const staleStyle = document.getElementById('teStyles');
  if (staleStyle) staleStyle.remove();
  _textEditorOverlay = null;

  _textEditorCell = cellStr;
  _textEditorField = (opts && opts.field) || 'ftext';

  // If no row exists for this cell, create one
  if (!row) {
    row = {
      UID: nextUID(),
      cell: cellStr,
      show: '1',
      VidRange: 'text',
      ftext: '',
      DateAdded: isoNow(),
      DateModified: isoNow()
    };
    data.push(row);
  }
  _textEditorRow = row;

  // (dev0590) Xe v2 (TipTap schema editor) — (dev0620) now the DEFAULT.
  // (dev0756) v2 is no longer optional: the header "v1" button and the
  // localStorage 'xe2' opt-out are gone, so the ONLY way past this line is a
  // deliberate ?xe2=0 or an actual v2 failure. Delegates to the schema editor
  // where <details> can't be corrupted; the v1 contenteditable path below is
  // untouched and remains the involuntary fallback.
  // See xe2.js / memory project_xe_editor_rebuild.
  if (window.XE2 && window.XE2.isEnabled() && window.XE2.open(cellStr, row, opts)) {
    return;
  }
  // (dev0756) Reaching here means the next thing you type goes into the OLD
  // contenteditable editor. That used to be silent — the two editors look
  // similar enough that a whole session's ctxt edits went into v1 unnoticed
  // (dev0755). Say so, on screen, every single time.
  _xeWarnV1Fallback();

  // (zip0168) Linkify URL patterns in existing ftext so the editor shows
  // clickable links. On save, the linkified HTML persists — old plain-text
  // URLs become anchor tags after the first edit-save cycle.
  // (dev0712) _linkifyHtml, NOT renderFtext — renderFtext now also strips
  // everything below a ⊘ cut line, which is right for a slide and fatal for an
  // editor (the parked notes would be gone the moment this content is saved).
  const rawExisting = row[_textEditorField] || '';
  const existingText = (typeof _linkifyHtml === 'function')
    ? _linkifyHtml(rawExisting)
    : rawExisting;
  const hasMedia = !!(row.link);
  
  _textEditorOverlay = document.createElement('div');
  _textEditorOverlay.id = 'textEditorOverlay';
  _textEditorOverlay.style.cssText = `
    position:fixed; inset:0; z-index:35000;
    background:rgba(0,0,0,0.95); display:flex;
    align-items:stretch; justify-content:stretch;
    padding:20px; outline:none;
    right:340px;
  `;
  // (zip0179) Make overlay focusable so ArrowUp/Down navigation works
  // even when the editor itself is NOT focused (e.g. when arriving here
  // via openEditorForRow row-to-row navigation). Without this, focus
  // falls back to <body> and the overlay's keydown listener never fires.
  _textEditorOverlay.tabIndex = -1;
  
  const mediaNote = hasMedia ? `<span style="color:#8f8; font-size:11px; margin-left:12px;">(has ${isVideoRow(row)?'video':'image'})</span>` : '';
  
  _textEditorOverlay.innerHTML = `
    <div id="teBox" style="background:#1a1a2e; border:1px solid #444; border-radius:12px;
                flex:1; display:flex; flex-direction:column; box-shadow:0 8px 32px rgba(0,0,0,0.5);">
      <div id="teHeaderBar" title="${_xeV1Reason ? 'FALLBACK EDITOR — ' + escH(_xeV1Reason) : 'Swipe ← (drag right-to-left) to save and go back'}" style="display:flex; justify-content:space-between; align-items:center;
                  padding:22px 16px; min-height:64px; touch-action:none;
                  border-bottom:2px solid #f66; background:#5c2b30;">
        <span style="color:#ff8; font-weight:bold;"><span style="color:#f88;">⚠ v1</span> Text Slide · ${cellStr}${mediaNote} <span style="color:#e9a;font-weight:normal;font-size:11px;">· ${_xeV1Reason ? escH(_xeV1Reason) : 'fallback editor'}</span></span>
        <span id="teStats" style="color:#9ab; font-weight:normal; font-size:11px; font-family:monospace;" title="ftext size · % real text · % strippable junk (inline styles/classes/empty wrappers; image & link URLs are NOT junk)"></span>
        <span id="teSaved" style="color:#6d8; font-weight:normal; font-size:11px; font-family:monospace; white-space:nowrap;" title="Last autosave — ftext is written to the row ~1s after you stop typing"></span>
        <div style="display:flex; gap:8px;">
          <button id="teSlide" class="tbtn" style="padding:6px 12px; border-color:#8ef; color:#8ef;" title="Preview as slide — auto-saves first. Key: S (when not typing). Esc closes preview.">▶ <u>S</u>lide</button>
          <button id="teSlideshow" class="tbtn" style="padding:6px 12px; border-color:#fc8; color:#fc8;" title="Play embedded images as a full-window slideshow (5s/slide, click or Esc to exit).">▶▶ Slideshow</button>
          <button id="teClose" class="tbtn" style="padding:6px 12px;">✕ Close</button>
          <button id="teSave" class="tbtn" style="padding:6px 12px; border-color:#0f0; color:#0f0;">✓ Save</button>
        </div>
      </div>
      
      <!-- Formatting toolbar -->
      <div id="teToolbar" style="display:flex; flex-wrap:wrap; gap:4px; padding:8px 16px; background:#0d0d1e; border-bottom:1px solid #333;">
        <button class="te-btn" data-cmd="bold" title="Bold (Ctrl+B)"><b>B</b></button>
        <button class="te-btn" data-cmd="italic" title="Italic (Ctrl+I)"><i>I</i></button>
        <button class="te-btn" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
        <span style="width:1px; background:#444; margin:0 6px;"></span>
        <button class="te-btn" data-cmd="formatBlock" data-val="h1" title="Heading 1">H1</button>
        <button class="te-btn" data-cmd="formatBlock" data-val="h2" title="Heading 2">H2</button>
        <button class="te-btn" data-cmd="formatBlock" data-val="h3" title="Heading 3">H3</button>
        <button class="te-btn" data-cmd="formatBlock" data-val="h4" title="Heading 4">H4</button>
        <button class="te-btn" data-cmd="formatBlock" data-val="h5" title="Heading 5">H5</button>
        <button class="te-btn" data-cmd="formatBlock" data-val="h6" title="Heading 6">H6</button>
        <button class="te-btn" data-cmd="formatBlock" data-val="p" title="Paragraph">P</button>
        <button class="te-btn" id="teSmall" title="Small text — wrap selection in <small> (toggle off if already small)"><small>sm</small></button>
        <span style="width:1px; background:#444; margin:0 6px;"></span>
        <button class="te-btn" data-cmd="justifyLeft" title="Left align">◀</button>
        <button class="te-btn" data-cmd="justifyCenter" title="Center">◆</button>
        <span style="width:1px; background:#444; margin:0 6px;"></span>
        <button class="te-btn" id="teCollapse" title="Insert empty collapsible section (opens; type a summary, then add anything inside — including images/tables)">▶…</button>
        <button class="te-btn" id="teWrap" title="Wrap current selection in a collapsible section — turns multi-line content, pictures, or tables into a hideable block">[▶…]</button>
        <button class="te-btn" id="teWrap2" title="Wrap selection as a collapsible, split into title + detail — the FIRST line becomes the click-to-expand summary, the remaining lines become the hidden body">[[2]]</button>
        <button class="te-btn" id="teUndetail" title="Undetail — turn the collapsible block at the cursor back into a heading (H3) with a bullet list of its lines underneath (inverse of [▶…])">Un[▶]</button>
        <button class="te-btn" id="teDupDetails" style="border-color:#4a4; color:#8f8;" title="Duplicate the collapsible block at the cursor — an exact copy appears directly below it. Use THIS to clone a block: copying a rendered block with Ctrl+C/Ctrl+V mangles it (the browser adds hidden wrappers and freezes image sizes).">⧉</button>
        <button class="te-btn" id="teLineBefore" title="Blank line ABOVE the detail block at the cursor — inserted OUTSIDE the block, so new text there is not absorbed into it (same as Ctrl+Shift+Enter)">¶↑</button>
        <button class="te-btn" id="teLineAfter" title="Blank line BELOW the detail block at the cursor — inserted OUTSIDE the block, so new text there is not absorbed into it (same as Ctrl+Enter)">¶↓</button>
        <button class="te-btn" id="teExpandAll" title="Expand all collapsible blocks in this slide">▼ All</button>
        <button class="te-btn" id="teCollapseAll" title="Collapse all collapsible blocks in this slide">▶ All</button>
        <button class="te-btn" id="teCut" title="Hide the SELECTED text/lines from the rendered slide (grid, Xs, exports) while keeping it here in Xe as reference notes. Select a region first — everything AFTER it still renders. Click the banner above a hidden block to show it again.">⊘ Hide</button>
        <button class="te-btn" id="teHr" title="Insert a divider line across the page — separates sections (renders as a horizontal rule in the slide)">══</button>
        <button class="te-btn" id="teImage" title="Insert image or direct video file — accepts UID number or https:// URL, with size and alignment. A .mp4/.webm URL is detected automatically and plays inline in the slide.">🖼</button>
        <button class="te-btn" id="teLink" title="Link the selected text — enter any URL (a bare domain like pwassm.github.io/braintrain is auto-prefixed with https://). Select link text first; blank URL removes the link.">🔗</button>
        <span style="width:1px; background:#444; margin:0 6px;"></span>
        <button class="te-btn" id="teTextColor"  title="Slide-wide text color — choose one for the whole slide">A▾</button>
        <button class="te-btn" id="teBgColor"    title="Slide-wide background color">▣▾</button>
        <span style="width:1px; background:#444; margin:0 6px;"></span>
        <button class="te-btn" id="teErase" style="border-color:#a44; color:#f99;" title="Erase ALL text in this slide — the reliable equivalent of Ctrl+A then Backspace (which can leave a stray block behind). The slide's colors are kept.">🗑 Erase all</button>
      </div>
      
      <!-- Editor area - FULLSCREEN -->
      <div id="teEditor" style="
        flex:1; overflow-y:auto;
        padding:24px 32px; color:#fff; font-family:sans-serif; font-size:18px; line-height:1.7;
        background:#0a0a1a; outline:none; cursor:text;
        -webkit-user-modify:read-write; -moz-user-modify:read-write;
      ">${existingText || ''}</div>

      <div id="teLinkBar" style="display:flex;align-items:center;gap:8px;padding:5px 16px;
           background:#0d0d1e;border-top:1px solid #333;">
        <span style="color:#67a;font-size:11px;white-space:nowrap;">Video URL:</span>
        <input id="teLinkInput" type="text" placeholder="paste video or image URL (sets row.link)"
          style="flex:1;padding:3px 8px;background:#0a0a1a;border:1px solid #444;color:#ccc;
                 border-radius:4px;font-family:monospace;font-size:11px;outline:none;">
        <button id="teLinkPaste" title="Paste from clipboard"
          style="background:#222;border:1px solid #555;color:#aaa;padding:3px 8px;
                 border-radius:4px;cursor:pointer;">📋</button>
      </div>

      <div style="padding:8px 16px; color:#556; font-size:11px; border-top:1px solid #333;">
        Ctrl+B/I/U · Ctrl+S save+close · Esc close · S = slide · brisk drag ← anywhere = save+back to T/G (slow drag still selects text) · Shift+Enter new collapsible · ¶↑/¶↓ or Ctrl(+Shift)+Enter = blank line outside block · ⋮⋮ handle = select block to hide/move
      </div>
    </div>
  `;
  
  document.body.appendChild(_textEditorOverlay);

  // (zip0185) Lift the hop cover (if any) once the new Xe overlay is in DOM.
  // Tiny delay so the browser paints Xe before the cover comes off.
  {
    const _hopCover = document.getElementById('ve-hop-cover');
    if (_hopCover) {
      setTimeout(() => { const c = document.getElementById('ve-hop-cover'); if (c) c.remove(); }, 60);
      clearTimeout(window._veHopCoverTimer);
    }
  }

  // If A is already open, navigate it to this row. Do NOT auto-open A.
  // User presses A hotkey inside E to open Annotate panel.
  {
    const _xeDi = (typeof data !== 'undefined') ? data.indexOf(row) : -1;
    const _anEl = document.getElementById('browseOverlay');
    const _anOpen = _anEl && _anEl.style.display === 'flex';
    if (_anOpen && _xeDi >= 0 && typeof brShow === 'function') {
      const _fi = (window._brRows || []).indexOf(_xeDi);
      if (_fi >= 0) { window._brIdx = _fi; brShow(_fi); }
    }
  }

  // CRITICAL: Set contenteditable AFTER adding to DOM
  const editor = document.getElementById('teEditor');
  editor.setAttribute('contenteditable', 'true');
  editor.contentEditable = 'true';
  
  // Add toolbar button styles
  let style = document.getElementById('teStyles');
  if (!style) {
    style = document.createElement('style');
    style.id = 'teStyles';
    document.head.appendChild(style);
  }
  style.textContent = `
    .te-btn {
      padding:6px 10px; background:#1a1a2e; border:1px solid #444;
      color:#ccc; cursor:pointer; border-radius:4px; font-size:13px;
      user-select:none;
    }
    .te-btn:hover { background:#2a2a4e; color:#fff; }
    .te-btn:active { background:#3a3a5e; }
    #teEditor { user-select:text !important; -webkit-user-select:text !important; }
    /* (dev0755) A FAT, bright caret. The default 1px caret is genuinely hard to
       spot on the dark editor among floated media and collapsibles, and losing
       it is half of "I can't tell what this edit will apply to". caret-color is
       supported everywhere; caret-shape:block is progressive (Chromium 139+)
       and simply ignored where it isn't. The em-dash-wide block caret sits on
       the character it will overwrite, so the insertion point is unmissable. */
    #teEditor { caret-color:#ffcc33; caret-shape:block; }
    #teEditor * { user-select:text !important; -webkit-user-select:text !important; }
    #teEditor a, #teSlideContent a { color:#5bf !important; }
    /* (dev0246) Summary text/links — explicit color so anchors-only summaries
       don't render as black-on-dark in any preview context. */
    /* (dev0592) Working, CONSISTENT heading ladder. dev0591 flattened every
       heading to the body size, which made H1–H6 look like no-ops (changing size
       is their whole job). Restored here as ONE em ladder used verbatim in every
       render context (editor + Xs + iframe + grid), so an H-level is the SAME size
       everywhere — a summary H1 == a body H1. That cross-context mismatch (same
       tag, different size) was the ORIGINAL "hard to make text the same size"
       complaint; identical em values fix it while keeping the buttons useful. */
    #teSlideContent summary, #teSlideContent summary a { color:#8ef !important; }
    #teEditor p, #teEditor div, #teEditor summary, #teEditor li, #teEditor span {
      font-size:18px; font-weight:normal; color:#fff;
    }
    #teEditor h1, #teEditor h2, #teEditor h3, #teEditor h4, #teEditor h5, #teEditor h6 {
      color:#fff; font-weight:bold; margin:0 0 8px; line-height:1.25;
    }
    #teEditor h1 { font-size:2em; }
    #teEditor h2 { font-size:1.5em; }
    #teEditor h3 { font-size:1.25em; }
    #teEditor h4 { font-size:1.1em; }
    #teEditor h5 { font-size:1em; }
    #teEditor h6 { font-size:0.9em; }
    #teEditor small { font-size:0.8em; opacity:0.85; }
    /* (dev0619) A slide-wide text color (A▾ → inline color on the .te-slide
       wrapper) must WIN over the editor's default white element rules above —
       inheritance loses to any direct element rule, so the chosen color never
       showed in Xe (all-white) and only partially in Xs (headings/summaries
       kept their own colors → mixed lines). Scope: only slides whose wrapper
       carries an explicit color. Links stay #5bf for readability. */
    #teEditor .te-slide[style*="color:"] :is(p,div,summary,li,span,h1,h2,h3,h4,h5,h6) { color:inherit; }
    #teSlideContent .te-slide[style*="color:"] summary { color:inherit !important; }
    #teEditor a, #teEditor summary a { color:#5bf !important; }
    #teSlideContent small { font-size:0.8em; opacity:0.85; }
    #teEditor p { margin:0 0 8px; }
    /* (dev0379) No bullets — not needed and they disrupt formatting. */
    #teEditor ul, #teEditor ol { list-style:none !important; margin:8px 0; padding-left:0 !important; }
    #teEditor li { list-style:none !important; margin:0 0 4px; }
    /* (dev0360) ══ divider line */
    #teEditor hr, #teSlideContent hr { border:none; border-top:2px solid #4a5a7a; margin:16px 0; height:0; }
    #teEditor details { margin:8px 0; padding:8px 8px 8px 28px; background:#111; border-left:3px solid #06f;
      clear:both; overflow:hidden; position:relative; }
    /* (dev0243) Drag/select handle on the left edge of every details. Click
       it to select the whole <details> block — then Ctrl+X to cut, Ctrl+V
       to paste anywhere (the paste handler preserves <details> markup).
       contenteditable=false so the caret can never land inside the handle. */
    .te-dh { position:absolute; left:4px; top:6px; width:18px; height:22px;
      display:flex; align-items:center; justify-content:center;
      cursor:grab; color:#6af; font-size:14px; user-select:none;
      background:rgba(0,0,0,0.0); border-radius:3px; line-height:1; }
    .te-dh:hover { background:rgba(0,80,160,0.4); color:#cdf; }
    .te-dh:active { cursor:grabbing; }
    #teEditor details.te-selected { outline:2px solid #4af; outline-offset:2px; }
    /* (dev0247) Parked / hidden-from-render content. Default rule below
       hides it everywhere; the Xe-editor override re-shows it (faded with
       a banner) so the user can still see and edit it. */
    #teEditor .te-cut {
      display:block; opacity:0.55;
      border-top:2px dashed #f88; margin-top:14px; padding:22px 0 0;
      position:relative;
      /* (dev0712) red tint — "this will not render" at a glance. */
      background:rgba(200,50,50,0.16);
    }
    /* (dev0712) Cut line: everything below it is dropped from the slide too. */
    #teEditor .te-cut-below { background:rgba(200,50,50,0.26); }
    #teEditor .te-cut-below ~ * { background:rgba(200,50,50,0.13); opacity:0.7; }
    #teEditor .te-cut::before {
      content:'⊘ Hidden from the rendered slide — click here to show it again.';
      position:absolute; top:-12px; left:8px;
      background:#3a0a0a; color:#fcc; border:1px solid #f88;
      padding:2px 8px; border-radius:4px; font-size:10px;
      font-family:monospace; cursor:pointer; user-select:none;
    }
    #teEditor .te-cut-below::before {
      content:'⊘ CUT — nothing below this line shows in the slide. Click here to remove the cut.';
    }
    /* (dev0379) Summary now matches detail lines (white, normal weight, same
       size — set in the uniform rule above). Keep it clickable + a hit area. */
    #teEditor summary { cursor:pointer; padding:4px 0;
      min-height:1.2em; white-space:pre-wrap; }
    #teEditor summary:empty::before { content:'Click to expand — type summary here'; color:#558; font-weight:normal; font-style:italic; }
    #teEditor summary::-webkit-details-marker { color:#06f; }
    #teEditor details[open] summary { margin-bottom:8px; }
    #teEditor details > div { min-height:1.4em; padding:4px 0; }
    #teSlideContent details { clear:both; overflow:hidden; margin:8px 0; padding:8px; }
  `;
  
  // Wire toolbar buttons - use mousedown to prevent focus loss
  document.querySelectorAll('.te-btn[data-cmd]').forEach(btn => {
    btn.onmousedown = (e) => {
      e.preventDefault(); // Prevent focus loss from editor
      const cmd = btn.dataset.cmd;
      const val = btn.dataset.val || null;
      // (dev0359) Route heading/paragraph (formatBlock) through a guarded
      // helper. The native execCommand('formatBlock') DESTROYS a <details>
      // block when the caret sits in its <summary> (or the block is selected
      // via its ⋮⋮ handle) — it wraps the <details> in the heading and rips
      // the body out into a second, summary-less <details>. It also lossily
      // merges a multi-paragraph selection into one block of <br>s.
      // _teFormatBlock keeps the <details> intact in every case.
      if (cmd === 'formatBlock') { _teFormatBlock(val); return; }
      document.execCommand(cmd, false, val);
    };
  });
  
  // Wire collapse button separately (inserts HTML, not execCommand).
  // (zip0135) Insert empty <details>/<summary>/<div> so user gets just the
  // caret. Sample text was paternalistic — user knows what to type.
  document.getElementById('teCollapse').onmousedown = (e) => {
    e.preventDefault();
    // (dev0242) Insert OPEN so the body div is visible — user can drop images,
    // tables, or paragraphs inside immediately. A trailing <p> sibling gives
    // them somewhere to click out to. Summary stays empty; CSS placeholder
    // ("Click to expand — type summary here") shows until user types.
    const html = '<details open><summary></summary><div><br></div></details><p><br></p>';
    document.execCommand('insertHTML', false, html);
    // Move caret into the new summary so user starts typing the title
    setTimeout(() => {
      const ed = document.getElementById('teEditor');
      if (!ed) return;
      const summaries = ed.querySelectorAll('details > summary');
      const last = summaries[summaries.length - 1];
      if (last) {
        const r = document.createRange();
        r.setStart(last, 0); r.collapse(true);
        const s = window.getSelection();
        s.removeAllRanges(); s.addRange(r);
      }
    }, 0);
  };

  // (dev0247, redesigned dev0594) ⊘ Hide — wrap the SELECTED region in a
  // <div class="te-cut">. Hidden in every render context (CSS sets display:none
  // for .te-cut globally); shown faded with a banner inside #teEditor so the
  // user can still see/edit/recover it. Unlike the old "Cut" (which parked
  // everything from the caret to the END of the slide — burying content the
  // user still wanted rendered), this hides ONLY the selection, so anything
  // after it keeps rendering. Class name stays 'te-cut' for backward
  // compatibility with content already hidden in saved rows.
  document.getElementById('teCut').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount) { ed.focus(); return; }
    const range = sel.getRangeAt(0);
    // Hide operates on a REGION. With no selection there's nothing to bound, so
    // prompt for one rather than silently hiding everything below (the old bug).
    if (sel.isCollapsed) {
      if (typeof toast === 'function') toast('Select the text or lines to hide first, then click Hide', 1800);
      return;
    }
    // If the selection is already inside a .te-cut, no-op.
    let n = range.commonAncestorContainer;
    while (n && n !== ed) {
      if (n.nodeType === 1 && n.classList && n.classList.contains('te-cut')) {
        if (typeof toast === 'function') toast('That is already hidden', 1200);
        return;
      }
      n = n.parentNode;
    }
    const frag = range.extractContents();
    const wrap = document.createElement('div');
    wrap.className = 'te-cut';
    wrap.appendChild(frag);
    if (!wrap.textContent.trim() && !wrap.querySelector('img,video,details,table')) {
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      wrap.appendChild(p);
    }
    range.insertNode(wrap);
    // Place caret just AFTER the hidden block so writing continues in the
    // still-visible content below it. Create a fresh <p> if nothing follows.
    let after = wrap.nextSibling;
    if (!after) {
      after = document.createElement('p');
      after.appendChild(document.createElement('br'));
      ed.appendChild(after);
    }
    const r = document.createRange();
    r.selectNodeContents(after);
    r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
    if (typeof toast === 'function') toast('Hidden — click the banner to show it again', 1500);
  };

  // (dev0594) 🗑 Erase all — the reliable equivalent of Ctrl+A + Backspace.
  // Native select-all-delete can leave a stray block (the dev0593 corruption
  // that swallows new content); this hard-resets to one clean empty paragraph.
  // The .te-slide colour wrapper is preserved (empty) so an erase keeps the
  // slide's text/background theme.
  document.getElementById('teErase').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const only = ed.children.length === 1 ? ed.children[0] : null;
    const slideWrap = (only && only.classList && only.classList.contains('te-slide')) ? only : null;
    const host = slideWrap || ed;
    host.innerHTML = '<p><br></p>';
    const target = host.querySelector('p') || host;
    const r = document.createRange();
    r.selectNodeContents(target);
    r.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
    if (typeof toast === 'function') toast('Erased all text', 1000);
  };

  // Click the faded banner to SHOW hidden content again — unwrap the .te-cut
  // div in place, restoring its children as direct children of the editor.
  document.getElementById('teEditor').addEventListener('click', e => {
    const cut = e.target && e.target.classList && e.target.classList.contains('te-cut')
      ? e.target : null;
    if (!cut) return;
    // Only the banner area (the ::before pseudo) is clickable for unhide —
    // detect by checking the click Y is within the banner band (top 24px).
    const rect = cut.getBoundingClientRect();
    if (e.clientY - rect.top > 24) return;
    e.preventDefault(); e.stopPropagation();
    while (cut.firstChild) cut.parentNode.insertBefore(cut.firstChild, cut);
    cut.remove();
    if (typeof toast === 'function') toast('Shown again', 900);
  });

  // (dev0242) Wrap current selection in a collapsible. Lets the user take
  // any existing content (multi-line top section, an image, a table) and
  // turn it into a hideable block. If the selection is empty, falls back to
  // inserting an empty collapsible (same as the ▶… button).
  document.getElementById('teWrap').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) {
      document.getElementById('teCollapse').onmousedown(e);
      return;
    }
    const range = sel.getRangeAt(0);
    // Guard: selection must be inside the editor
    let container = range.commonAncestorContainer;
    if (container.nodeType === 3) container = container.parentNode;
    if (!ed.contains(container)) return;
    const frag = range.extractContents();
    const details = document.createElement('details');
    details.setAttribute('open', '');
    const summary = document.createElement('summary');
    const body = document.createElement('div');
    body.appendChild(frag);
    details.appendChild(summary);
    details.appendChild(body);
    range.insertNode(details);
    // Place caret in the summary so user types the title
    const r = document.createRange();
    r.setStart(summary, 0); r.collapse(true);
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
  };

  // (dev0360) [[2]] — wrap selection as a collapsible, SPLIT: the first line
  // becomes the summary (click-to-expand title), the rest becomes the hidden
  // body. Empty selection → empty collapsible (same fallback as [▶…]).
  document.getElementById('teWrap2').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) {
      document.getElementById('teCollapse').onmousedown(e);
      return;
    }
    const range = sel.getRangeAt(0);
    let container = range.commonAncestorContainer;
    if (container.nodeType === 3) container = container.parentNode;
    if (!ed.contains(container)) return;
    const frag = range.extractContents();
    const parts = _teSplitFirstLine(frag);
    const details = document.createElement('details');
    details.setAttribute('open', '');
    const summary = document.createElement('summary');
    summary.appendChild(parts.first);
    const body = document.createElement('div');
    body.appendChild(parts.rest);
    if (!body.childNodes.length) {
      const p = document.createElement('p'); p.appendChild(document.createElement('br')); body.appendChild(p);
    }
    details.appendChild(summary);
    details.appendChild(body);
    range.insertNode(details);
    const r = document.createRange();
    r.selectNodeContents(summary); r.collapse(false);
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
  };

  // (dev0360) ══ Draw line — insert a full-width divider (horizontal rule) at
  // the caret to separate sections. Trailing <p> gives a spot to keep typing.
  document.getElementById('teHr').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    ed.focus();
    document.execCommand('insertHTML', false, '<hr class="te-hr"><p><br></p>');
  };

  // (dev0341) Small text — wrap the selection in <small> (execCommand has no
  // 'small'). Toggles off if the selection already sits inside a <small>.
  document.getElementById('teSmall').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) {
      if (typeof toast === 'function') toast('Select some text first', 1000);
      return;
    }
    const range = sel.getRangeAt(0);
    let anc = range.commonAncestorContainer;
    if (anc.nodeType === 3) anc = anc.parentNode;
    if (!ed.contains(anc)) return;
    const enclosing = anc.closest && anc.closest('small');
    if (enclosing && ed.contains(enclosing)) {
      // Unwrap: move children up, drop the <small>.
      const parent = enclosing.parentNode;
      while (enclosing.firstChild) parent.insertBefore(enclosing.firstChild, enclosing);
      parent.removeChild(enclosing);
      ed.focus();
      return;
    }
    // (dev0587) extractContents() across a collapsible boundary splits the
    // <details>, leaving a summary-less fragment the save-time sanitizer then
    // deletes — the hidden body vanishes. Refuse when the selection only
    // partly overlaps a details (fully-inside is safe).
    if (_teRangePartlyCrossesDetails(ed, range)) {
      if (typeof toast === 'function') toast('Selection crosses a collapsible block — select inside it', 2400);
      return;
    }
    const frag = range.extractContents();
    const small = document.createElement('small');
    small.appendChild(frag);
    range.insertNode(small);
    const r = document.createRange();
    r.selectNodeContents(small);
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
  };

  // (dev0381) Link — wrap the selected text in an <a> so any text (not just a
  // bare https:// URL) becomes a clickable link in the Xs slide. A bare domain
  // (e.g. pwassm.github.io/braintrain) is auto-prefixed with https://. With the
  // caret inside an existing link, this edits its href; a blank URL removes it.
  document.getElementById('teLink').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount) { if (typeof toast === 'function') toast('Select the text to link first', 1400); return; }
    const range = sel.getRangeAt(0).cloneRange();
    let anc = range.commonAncestorContainer;
    if (anc.nodeType === 3) anc = anc.parentNode;
    if (!ed.contains(anc)) return;
    const existingA = anc.closest ? anc.closest('a') : null;
    if (sel.isCollapsed && !existingA) { if (typeof toast === 'function') toast('Select the text to link first', 1400); return; }
    const selText = range.toString().trim();
    const promptLbl = selText ? ('"' + (selText.length > 40 ? selText.slice(0, 40) + '…' : selText) + '"') : 'this link';
    // (dev0382) Default the prompt to the SELECTED text when it already looks
    // like a domain/URL, so selecting "pwassm.github.io/braintrain" and clicking
    // 🔗 yields the right link in one step. Previously the prompt defaulted to a
    // bare "https://"; accepting that (thinking the selection was the URL) made
    // href="https://" — a broken link. Else fall back to "https://".
    const _looksUrl = s => /^(https?:\/\/)?[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/\S*)?$/i.test(s);
    const _defUrl = existingA ? (existingA.getAttribute('href') || '')
      : (_looksUrl(selText) ? selText : 'https://');
    let url = prompt('Link URL for ' + promptLbl
      + '\n\nMy sites:\n  sealifeandmore.org  (WordPress — Instagram videos)\n  pwassm.github.io/braintrain\n\n(leave blank to remove the link)',
      _defUrl);
    if (url === null) return;            // cancelled
    url = url.trim();
    // Blank URL → unwrap an existing link (no-op otherwise).
    if (!url) {
      if (existingA && ed.contains(existingA)) {
        const parent = existingA.parentNode;
        while (existingA.firstChild) parent.insertBefore(existingA.firstChild, existingA);
        parent.removeChild(existingA);
      }
      ed.focus();
      return;
    }
    // Add a scheme for bare domains so the link actually resolves.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    // Reject a scheme-only / hostless URL (e.g. just "https://") so we never
    // create a broken link that errors when clicked.
    const _hostOk = /^https?:\/\/[^\s\/]+\.[^\s\/]+/i.test(url) || /^(mailto:|tel:)/i.test(url);
    if (!_hostOk) {
      if (typeof toast === 'function') toast('That isn’t a full web address — no link made', 2000);
      ed.focus();
      return;
    }
    // Editing an existing anchor → just update it.
    if (existingA && ed.contains(existingA)) {
      existingA.setAttribute('href', url);
      existingA.setAttribute('target', '_blank');
      existingA.setAttribute('rel', 'noopener');
      ed.focus();
      return;
    }
    // Wrap the selection in a fresh anchor.
    const frag = range.extractContents();
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
    a.style.color = '#5bf';
    a.appendChild(frag);
    range.insertNode(a);
    const r = document.createRange();
    r.selectNodeContents(a);
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
  };

  // (dev0341) Expand-all / Collapse-all every <details> block in the slide.
  document.getElementById('teExpandAll').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (ed) ed.querySelectorAll('details').forEach(d => d.setAttribute('open', ''));
  };
  document.getElementById('teCollapseAll').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (ed) ed.querySelectorAll('details').forEach(d => d.removeAttribute('open'));
  };

  // (dev0755) ⧉ Duplicate — an exact copy of the collapsible at the caret is
  // inserted directly below it. This exists because the OBVIOUS way to clone a
  // block (click its ⁝⁝ handle, Ctrl+C, Ctrl+V) routes through Chrome's
  // clipboard serializer, which leaks <slot pseudo="details-content"> wrappers
  // and freezes responsive %-widths to computed px — how Greeting_working ended
  // up with media that could not be deleted or resized. A DOM clone has neither
  // problem. Nested blocks: the INNERMOST one containing the caret is copied.
  document.getElementById('teDupDetails').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount) { ed.focus(); return; }
    let n = sel.getRangeAt(0).startContainer;
    if (n.nodeType === 3) n = n.parentNode;
    const details = n.closest ? n.closest('details') : null;
    if (!details || !ed.contains(details)) {
      if (typeof toast === 'function') toast('Put the cursor inside the collapsible you want to duplicate', 2200);
      return;
    }
    const copy = details.cloneNode(true);
    // Drop the injected drag handles — the MutationObserver re-adds a fresh one.
    copy.querySelectorAll('.te-dh').forEach(h => h.remove());
    copy.setAttribute('open', '');
    details.parentNode.insertBefore(copy, details.nextSibling);
    // Caret onto the COPY's title so it can be renamed straight away.
    const sum = copy.querySelector('summary');
    if (sum) {
      const r = document.createRange();
      r.selectNodeContents(sum);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    ed.focus();
    // A DOM clone fires no 'input' event, so the type-autosave never sees it —
    // persist explicitly, exactly as the input listener does.
    if (typeof _textEditorDoSave === 'function' && _textEditorDoSave()) {
      const sv = document.getElementById('teSaved');
      if (sv) sv.textContent = '✓ autosaved ' + new Date().toTimeString().slice(0, 8);
    }
    if (typeof toast === 'function') toast('Duplicated — the caret is in the copy’s title', 1600);
  };

  // (dev0573) ¶↑ / ¶↓ — blank line ABOVE / BELOW the detail block at the caret,
  // inserted OUTSIDE the block. Button twins of Ctrl+Shift+Enter / Ctrl+Enter:
  // the WYSIWYG problem was that new lines typed next to a <details> get
  // absorbed INTO it; these guarantee an independent paragraph. Work on the
  // block whether it's collapsed or expanded (caret in summary or body).
  document.getElementById('teLineBefore').onmousedown = (e) => {
    e.preventDefault();
    _teInsertLineAroundDetails('before');
  };
  document.getElementById('teLineAfter').onmousedown = (e) => {
    e.preventDefault();
    _teInsertLineAroundDetails('after');
  };

  // (dev0341) Undetail — inverse of [▶…] Wrap. Turn the <details> block at the
  // caret into an <h3> (from its summary) followed by a <ul> whose <li>s are the
  // block's lines. Handles the contenteditable nesting (905_d_d-style
  // <div><div>line</div>…</div>) by descending one wrapper level when present.
  document.getElementById('teUndetail').onmousedown = (e) => {
    e.preventDefault();
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount) { ed.focus(); return; }
    let n = sel.getRangeAt(0).startContainer;
    if (n.nodeType === 3) n = n.parentNode;
    const details = n.closest ? n.closest('details') : null;
    if (!details || !ed.contains(details)) {
      if (typeof toast === 'function') toast('Put the cursor inside a collapsible block first', 1800);
      return;
    }
    // Summary → heading (keep inner HTML so anchors survive).
    // Strip inline-style/class junk while keeping anchors, so undetailing a
    // legacy block (e.g. a summary with leftover <span style> wrappers) emits
    // clean markup rather than carrying the bloat into the heading/bullets.
    const clean = (frag) => (typeof _sanitizePastedHtml === 'function')
      ? _sanitizePastedHtml(frag || '') : (frag || '');
    const summary = details.querySelector(':scope > summary');
    const h = document.createElement('h3');
    h.innerHTML = clean(summary && summary.innerHTML.trim());
    // Body = first non-summary, non-handle child.
    const body = Array.from(details.children).find(c =>
      c.tagName !== 'SUMMARY' && !(c.classList && c.classList.contains('te-dh')));
    const ul = document.createElement('ul');
    if (body) {
      // Descend one level if the body is a single wrapper holding the real lines.
      let container = body;
      const elKids = Array.from(body.children);
      if (elKids.length === 1 && /^(DIV|P)$/.test(elKids[0].tagName) &&
          Array.from(elKids[0].children).some(c => /^(DIV|P|LI)$/.test(c.tagName))) {
        container = elKids[0];
      }
      const lineEls = Array.from(container.children).filter(c => /^(DIV|P|LI)$/.test(c.tagName));
      if (lineEls.length) {
        lineEls.forEach(le => {
          const txt = (le.textContent || '').replace(/​/g, '').trim();
          if (!txt && !le.querySelector('img,a')) return; // skip blank lines
          const li = document.createElement('li');
          li.innerHTML = clean(le.innerHTML);
          ul.appendChild(li);
        });
      } else {
        // No line children — whole body becomes one bullet.
        const li = document.createElement('li');
        li.innerHTML = clean(container.innerHTML);
        if (li.textContent.trim() || li.querySelector('img,a')) ul.appendChild(li);
      }
    }
    const parent = details.parentNode;
    const frag = document.createDocumentFragment();
    frag.appendChild(h);
    if (ul.children.length) frag.appendChild(ul);
    parent.replaceChild(frag, details);
    // Caret into the new heading.
    const r = document.createRange();
    r.selectNodeContents(h); r.collapse(false);
    sel.removeAllRanges(); sel.addRange(r);
    ed.focus();
  };

  // (zip0135) Image insertion. Opens a small modal asking for source
  // (UID lookup or https:// URL), size, and alignment. Inserts a centered
  // <figure> wrapping an <img>, OR a left-floated <img>, depending on
  // chosen alignment. Sizes set width via inline style so the slide layout
  // remains predictable across viewport widths.
  document.getElementById('teImage').onmousedown = (e) => {
    e.preventDefault();
    // Save the current selection so we can restore it after the modal dismisses
    const sel = window.getSelection();
    const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    teShowImageModal((html) => {
      const editor = document.getElementById('teEditor');

      // (zip0138) If the cursor is inside a <details>, insert the image
      // INSIDE that details (right after its <summary>) instead of as a
      // sibling. This keeps the image visually associated with its Q&A
      // card and confines float behavior to that card.
      let insideDetails = null;
      if (range) {
        let n = range.startContainer;
        while (n && n !== editor) {
          if (n.nodeType === 1 && n.tagName === 'DETAILS') { insideDetails = n; break; }
          n = n.parentNode;
        }
      }

      if (insideDetails) {
        const summary = insideDetails.querySelector(':scope > summary');
        const tmp = document.createElement('div');
        tmp.innerHTML = html;
        // Insert each child after the summary in order
        const refNode = summary ? summary.nextSibling : insideDetails.firstChild;
        while (tmp.firstChild) {
          insideDetails.insertBefore(tmp.firstChild, refNode);
        }
        editor.focus();
        return;
      }

      // No enclosing details — fall back to inserting at the saved cursor.
      if (range) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      editor.focus();
      document.execCommand('insertHTML', false, html);
    });
  };

  // (zip0137) Slide-wide color pickers. Apply color to the editor element
  // itself (and persist via a wrapping <div class="te-slide" style="color:X;
  // background:Y;"> on save) so the chosen colors travel with the saved
  // ftext content into the slide preview and the Grid fullscreen view.
  document.getElementById('teTextColor').onmousedown = e => {
    e.preventDefault();
    teShowColorPicker(e.currentTarget, 'text');
  };
  document.getElementById('teBgColor').onmousedown = e => {
    e.preventDefault();
    teShowColorPicker(e.currentTarget, 'bg');
  };
  
  // Wire save/close buttons
  // (zip0155) Scope the queries to the freshly-created _textEditorOverlay
  // rather than document. If any stale teSave/teClose nodes remained in
  // the DOM (from a botched previous open), getElementById would return
  // the OLD one and the buttons the user clicks wouldn't fire. The
  // gridOpenTextEditor cleanup at the top of the function should make
  // this redundant in normal flow, but the scoped query is cheap insurance.
  const _ov = _textEditorOverlay;
  _ov.querySelector('#teSave').onclick  = () => textEditorSave();
  _ov.querySelector('#teClose').onclick = () => textEditorClose();
  // (dev0592) R→L drag on the header bar = save + return to G/T (mirrors the Xs
  // top-bar swipe). The editor body can't host the gesture — a drag there selects
  // text — so the header is the swipe zone. Pointer events cover mouse + touch.
  (function wireXeHeaderSwipeBack() {
    const bar = _ov.querySelector('#teHeaderBar');
    if (!bar) return;
    let s = null;
    const xy = (e) => window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    bar.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('button')) return; // let buttons work
      const p = xy(e); s = { x: p.x, y: p.y, t: Date.now() };
      try { bar.setPointerCapture(e.pointerId); } catch (_) {}
    });
    bar.addEventListener('pointerup', (e) => {
      if (!s) return;
      const p = xy(e), dx = p.x - s.x, dy = p.y - s.y, ms = Date.now() - s.t;
      s = null;
      if (dx < -60 && Math.abs(dy) < Math.abs(dx) && ms < 900) textEditorSave();
    });
    bar.addEventListener('pointercancel', () => { s = null; });
  })();
  // (zip0160) Slide button auto-saves before previewing. The S key (when
  // the editor's contenteditable is not focused) also triggers slide.
  _ov.querySelector('#teSlide').onclick = () => {
    _textEditorDoSave(); // save silently (no close, no grid refresh toast)
    textEditorPreviewSlide();
  };
  // (zip0228) Slideshow button — play embedded images as a full-window
  // slideshow. Save first so we play the saved state, not in-progress edits.
  _ov.querySelector('#teSlideshow').onclick = () => {
    _textEditorDoSave();
    if (typeof slideshowOpen === 'function') {
      const editor = document.getElementById('teEditor');
      const html = editor ? editor.innerHTML : (_textEditorRow && _textEditorRow.ftext) || '';
      // (dev0241) Close Xe before opening the slideshow so it doesn't sit
      // behind the slideshow overlay.
      textEditorClose();
      slideshowOpen(html);
    }
  };

  // (zip0160) S key = Slide when the contenteditable editor is NOT focused.
  // When the user clicks outside the editor area (on the toolbar, or on
  // empty space inside the Xe overlay), activeElement reverts to <body> or
  // the overlay — the editor loses focus. At that point, pressing S should
  // trigger the slide preview rather than inserting a letter.
  // (dev0246) Guard Backspace/Delete against merging across a <details>
  // boundary. Without this, hitting Backspace on the empty <p>/<li> below
  // a closed (visually collapsed) <details> silently destroys the details
  // and all its hidden inner content — the worst kind of data loss because
  // the details was invisible at the moment of deletion.
  //
  // New behavior: if you Backspace at the start of an empty block whose
  // previous sibling is a <details>, the empty block is removed (your
  // intent) and the caret is placed at the END of the details body. If
  // the block is NOT empty, we block the merge entirely — the caret moves
  // into the details body so you can continue editing there.
  // Symmetric handling for Delete at end of a block whose next sibling
  // is a <details>.
  _ov.addEventListener('keydown', function(e) {
    if (e.key !== 'Backspace' && e.key !== 'Delete') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return;
    const range = sel.getRangeAt(0);

    // Find the immediate-child-of-editor block containing the caret
    let block = range.startContainer;
    if (block.nodeType === 3) block = block.parentNode;
    while (block && block.parentNode !== ed && block !== ed) block = block.parentNode;
    if (!block || block === ed) return;

    // Caret at start of block?
    const atStart = (() => {
      if (range.startOffset !== 0) return false;
      let n = range.startContainer;
      while (n && n !== block) {
        if (n.previousSibling) return false;
        n = n.parentNode;
      }
      return true;
    })();
    // Caret at end of block?
    const atEnd = (() => {
      let n = range.startContainer;
      if (n.nodeType === 3 && range.startOffset !== n.length) return false;
      if (n.nodeType === 1 && range.startOffset !== n.childNodes.length) return false;
      while (n && n !== block) {
        if (n.nextSibling) return false;
        n = n.parentNode;
      }
      return true;
    })();

    function placeInDetails(d, end) {
      if (!d.hasAttribute('open')) d.setAttribute('open', '');
      const body = Array.from(d.children).find(c =>
        c.tagName !== 'SUMMARY' && !(c.classList && c.classList.contains('te-dh')));
      if (!body) return;
      const r = document.createRange();
      if (end) { r.selectNodeContents(body); r.collapse(false); }
      else { r.setStart(body, 0); r.collapse(true); }
      sel.removeAllRanges(); sel.addRange(r);
    }
    function blockIsEmpty(b) {
      const txt = (b.textContent || '').replace(/​/g, '').trim();
      if (txt) return false;
      // No images / other media either
      if (b.querySelector && b.querySelector('img,video,table,details')) return false;
      return true;
    }

    if (e.key === 'Backspace' && atStart) {
      const prev = block.previousElementSibling;
      if (prev && prev.tagName === 'DETAILS') {
        e.preventDefault(); e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        const wasEmpty = blockIsEmpty(block);
        if (wasEmpty) block.remove();
        placeInDetails(prev, true /* end */);
      }
    } else if (e.key === 'Delete' && atEnd) {
      const next = block.nextElementSibling;
      if (next && next.tagName === 'DETAILS') {
        e.preventDefault(); e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        const wasEmpty = blockIsEmpty(block);
        if (wasEmpty) block.remove();
        placeInDetails(next, false /* start */);
      }
    }
  }, true);

  // (dev0245, removed dev0594) The confirm() dialog that popped up when a
  // selection including a <details> was about to be replaced by a keystroke is
  // gone — the user found the warning unwanted and wants detail blocks to
  // delete like any other selected content. Native selection-replace now
  // proceeds silently (Ctrl+Z still undoes it). The dev0246 Backspace/Delete
  // boundary guard above (which silently protects an INVISIBLE collapsed
  // details from being merged away) is intentionally kept — it isn't a warning.

  // (dev0244/0245) Capture-phase Enter handler — runs BEFORE the browser's
  // native behavior so we can:
  //   (a) Stop a SELECTION-REPLACE delete when the selection includes a
  //       <details> block (e.g. user clicked the ⋮⋮ handle to select it
  //       and then hit Enter — without this guard, contenteditable would
  //       delete the whole block).
  //   (b) Move the caret out of <summary> on Enter (Chrome's native handler
  //       otherwise toggles parent details and discards our caret-move).
  //   (c) Ctrl+Enter / Alt+Enter: exit the current <details> by inserting
  //       a fresh empty <p> AFTER the enclosing details and placing the
  //       caret there. This is the supported way to put a blank row
  //       between detail blocks.
  _ov.addEventListener('keydown', function(e) {
    if (e.key !== 'Enter' || e.metaKey) return;
    const ed = document.getElementById('teEditor');
    if (!ed) return;
    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);

    // (a) Selection contains a <details>? Don't let Enter replace-delete it.
    if (!sel.isCollapsed) {
      // Build a list of <details> elements inside the range
      const frag = range.cloneContents();
      if (frag.querySelector && frag.querySelector('details')) {
        e.preventDefault(); e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        // Collapse to AFTER the end of the selection and insert a paragraph
        // so the user gets the new line they intended, without losing data.
        const endContainer = range.endContainer;
        // Find the nearest top-level <details> ancestor of the end of the
        // selection, then place the caret just after it.
        let anchor = endContainer, aDetails = null;
        while (anchor && anchor !== ed) {
          if (anchor.nodeType === 1 && anchor.tagName === 'DETAILS') aDetails = anchor;  // (dev0589) outermost
          anchor = anchor.parentNode;
        }
        if (aDetails) {
          const p = document.createElement('p');
          p.appendChild(document.createElement('br'));
          // (dev0589) Sibling of the details in its own parent (may be a
          // .te-slide color wrapper), not forced to be a direct child of ed.
          aDetails.parentNode.insertBefore(p, aDetails.nextSibling);
          const r = document.createRange();
          r.setStart(p, 0); r.collapse(true);
          sel.removeAllRanges(); sel.addRange(r);
          ed.querySelectorAll('details.te-selected').forEach(d => d.classList.remove('te-selected'));
        } else {
          // Fallback: just collapse the selection without deleting
          sel.collapseToEnd();
        }
        return;
      }
    }

    // (c0) Ctrl/Alt+Shift+Enter — insert an empty line ABOVE the enclosing
    // <details>. (dev0379) Solves the "can't type above a details block sitting
    // at the very top of the editor" problem: there's no preceding node to click
    // into, and Enter is reserved for collapse/navigation. Mirror of (c) below.
    if ((e.ctrlKey || e.altKey) && e.shiftKey) {
      let n = range.startContainer, details = null;
      while (n && n !== ed) {
        if (n.nodeType === 1 && n.tagName === 'DETAILS') details = n;
        n = n.parentNode;
      }
      // (dev0589) Insert the blank line as a sibling of the outermost <details>
      // in ITS OWN parent (which may be a .te-slide color wrapper, not the
      // editor). The old "must be a direct child of ed" guard failed inside a
      // wrapper and dropped the line at the very top of the whole slide.
      if (details) {
        e.preventDefault(); e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        details.parentNode.insertBefore(p, details);
        const r = document.createRange();
        r.setStart(p, 0); r.collapse(true);
        sel.removeAllRanges(); sel.addRange(r);
        return;
      }
    }

    // (c) Ctrl+Enter / Alt+Enter — exit the enclosing <details> (line BELOW it)
    if ((e.ctrlKey || e.altKey) && !e.shiftKey) {
      let n = range.startContainer;
      let details = null;
      while (n && n !== ed) {
        if (n.nodeType === 1 && n.tagName === 'DETAILS') details = n;  // (dev0589) outermost
        n = n.parentNode;
      }
      // (dev0589) Sibling of the outermost <details> in its own parent — works
      // whether that parent is the editor or a .te-slide color wrapper.
      if (details) {
        e.preventDefault(); e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        details.parentNode.insertBefore(p, details.nextSibling);
        const r = document.createRange();
        r.setStart(p, 0); r.collapse(true);
        sel.removeAllRanges(); sel.addRange(r);
        return;
      }
    }

    // (b) Enter inside <summary> → into body
    if (!e.ctrlKey && !e.altKey) {
      let n = range.startContainer;
      let summary = null, details = null;
      while (n && n !== ed && n !== document.body) {
        if (n.nodeType === 1) {
          if (n.tagName === 'SUMMARY' && !summary) summary = n;
          if (n.tagName === 'DETAILS' && !details) details = n;
        }
        n = n.parentNode;
      }
      if (summary && details && ed.contains(summary)) {
        _teHandleEnterInSummary(e, summary, details, ed);
      }
    }
  }, true);

  _ov.addEventListener('keydown', function(e) {
    // (dev0350) Two-stage Esc. If the contenteditable editor is FOCUSED (user is
    // typing), the first Esc just blurs it (focus → the overlay) and stays in Xe;
    // a SECOND Esc (editor no longer focused) leaves Xe. When NOT focused, Esc
    // auto-saves and returns to the previous screen — G if we arrived via a grid
    // ctrl-click (_cameFromGrid), else the revealed screen beneath (T). Xs (slide
    // preview) sits on top with its own Esc, so from Xs the first Esc returns here.
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      const ae = document.activeElement;
      const editorFocused = !!ae && (ae.id === 'teEditor' || (ae.closest && ae.closest('#teEditor')));
      if (editorFocused) {
        ae.blur();
        if (_textEditorOverlay) { try { _textEditorOverlay.focus(); } catch (_) {} }
        return;   // first Esc only unfocuses; stay in Xe
      }
      if (typeof _textEditorDoSave === 'function') _textEditorDoSave();
      const backToGrid = !!window._cameFromGrid;
      textEditorClose();
      if (backToGrid) { window._cameFromGrid = false; if (typeof gridShow === 'function') gridShow(); }
      return;
    }
    // (dev0626) Alt+S = Slide preview from ANYWHERE in Xe — including while
    // typing in the editor (bare S below only fires unfocused). e.code so a
    // keyboard-layout Alt-composition can't hide the S.
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyS') {
      e.preventDefault();
      e.stopPropagation();
      _textEditorDoSave();
      textEditorPreviewSlide();
      return;
    }
    if (e.key === 's' || e.key === 'S') {
      // Only fire if the contenteditable editor itself is NOT focused.
      const ae = document.activeElement;
      const editorFocused = ae && (ae.id === 'teEditor' || ae.closest('#teEditor'));
      if (!editorFocused && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        _textEditorDoSave();
        textEditorPreviewSlide();
      }
    }

    // (zip0184) ArrowUp / ArrowDown — navigate filtered rows while Xe is open.
    // (dev0358) BUT only when the contenteditable editor is NOT focused. When the
    // user is typing in #teEditor, arrows must move the TEXT CURSOR (browser
    // default) — not hop to another row. Row navigation happens when focus is
    // outside the editor (after the first Esc blur, or focus on overlay chrome).
    // _brRows is refreshed from the live filter so a filtered T isn't walked into
    // invisible rows. openEditorForRow routes to Xe (text), Ie (image), or Ev.
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const _ae = document.activeElement;
      const _edFocused = !!_ae && (_ae.id === 'teEditor' || (_ae.closest && _ae.closest('#teEditor')));
      if (_edFocused) return;   // typing in the editor → let the arrow move the caret
      e.preventDefault(); e.stopPropagation();

      // Always rebuild from current filter so filtered T navigation stays correct
      window._brRows = (typeof brGetVisibleRows === 'function')
        ? brGetVisibleRows() : (window._brRows || []);
      const rows = window._brRows;
      if (!rows.length) { if (typeof toast === 'function') toast('No visible rows.', 1400); return; }

      // Find current row position
      const di = (typeof data !== 'undefined' && _textEditorRow)
        ? data.indexOf(_textEditorRow) : -1;
      const curFi = di >= 0 ? rows.indexOf(di) : (window._brIdx || 0);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const target = curFi + step;
      if (target < 0 || target >= rows.length) {
        if (typeof toast === 'function')
          toast('No more rows ' + (step > 0 ? 'below' : 'above') + '.', 1400);
        return;
      }
      window._brIdx = target;
      const nextRow = (typeof data !== 'undefined') ? data[rows[target]] : null;
      if (!nextRow) return;

      // (zip0185) Cover the screen so T doesn't flash through the brief
      // window between closing Xe and the next E mounting.
      if (typeof window._veShowHopCover === 'function') window._veShowHopCover();

      // Save current, close Xe, open appropriate editor for next row
      _textEditorDoSave();
      textEditorClose();
      if (typeof window.openEditorForRow === 'function') {
        window.openEditorForRow(nextRow);
      }
    }
  }, true);

  // (zip0161) Swipe on the title bar:
  //   L→R  = auto-save + show slide (Xs preview)
  // (dev0573) The R→L branch moved OFF the title bar: it's now the overlay-wide
  // FAST flick below (the title-bar-only zone was too easy to miss).
  const titleBar = _textEditorOverlay.querySelector('#teBox > div');
  if (titleBar) {
    let sStart = null;
    titleBar.addEventListener('pointerdown', e => {
      // (dev0243) Strict scope: only treat as a swipe start if the pointerdown
      // landed on the title bar itself or a non-interactive span inside it.
      // Buttons (Save/Close/Slide/etc.) handle their own clicks and must not
      // double-fire as a swipe. The editor/toolbar/footer never get here
      // because the listener is attached to the title bar only — but this
      // check defends against rare bubbling-from-popup edge cases too.
      const t = e.target;
      if (!t || (t.tagName === 'BUTTON' || (t.closest && t.closest('button')))) {
        sStart = null;
        return;
      }
      sStart = { x: e.clientX, y: e.clientY, t: Date.now(), tgt: t };
    });
    titleBar.addEventListener('pointerup', e => {
      if (!sStart) return;
      const dx = e.clientX - sStart.x;
      const dy = e.clientY - sStart.y;
      const ms = Date.now() - sStart.t;
      sStart = null;
      if (dx < 40 || Math.abs(dy) >= dx || ms > 800) return;
      // L→R: save + preview slide
      _textEditorDoSave();
      textEditorPreviewSlide();
    });
    titleBar.addEventListener('pointercancel', () => { sStart = null; });
  }

  // (dev0573) FAST R→L flick ANYWHERE on Xe = auto-save + leave (back to G if we
  // arrived from the grid, else reveal T underneath) — mirrors the Esc exit.
  // (dev0579) Rework: the old gate (≥120px within 250ms measured over the WHOLE
  // gesture) only caught lightning flicks — a natural brisk drag takes 350-600ms
  // and never fired. Now we sample pointermove into a short trail and gate on
  // RELEASE VELOCITY (the last ~160ms of travel): a brisk right-to-left drag
  // triggers no matter how long the whole gesture took, while a slow selection
  // drag — or a fast drag that STOPS before release (careful text selection) —
  // never does. Gestures that start on a button or input are ignored (those own
  // their own pointer UX). Capture phase so child handlers can't hide the
  // gesture; no preventDefault, so clicks/selection are never interfered with.
  {
    let _flick = null;          // { trail: [{x,y,t}, …] } while the pointer is down
    const TAIL_MS = 160;        // velocity window: movement just before release
    _textEditorOverlay.addEventListener('pointerdown', e => {
      const t = e.target;
      if (t && t.closest && t.closest('button, input')) { _flick = null; return; }
      _flick = { trail: [{ x: e.clientX, y: e.clientY, t: Date.now() }] };
    }, true);
    _textEditorOverlay.addEventListener('pointermove', e => {
      if (!_flick) return;
      const now = Date.now();
      _flick.trail.push({ x: e.clientX, y: e.clientY, t: now });
      // Prune so trail[0] stays the newest sample ≥ TAIL_MS old — the anchor
      // the release velocity is measured against.
      while (_flick.trail.length > 2 && _flick.trail[1].t < now - TAIL_MS) _flick.trail.shift();
    }, true);
    _textEditorOverlay.addEventListener('pointerup', e => {
      if (!_flick) return;
      const anchor = _flick.trail[0];
      _flick = null;
      const dx = e.clientX - anchor.x;
      const dy = e.clientY - anchor.y;
      const ms = Math.max(1, Date.now() - anchor.t);
      if (dx > -80) return;                          // real leftward travel at release
      if (Math.abs(dy) > Math.abs(dx) * 0.6) return; // mostly horizontal
      if (Math.abs(dx) / ms < 0.45) return;          // px/ms — brisk, not a slow select
      _textEditorDoSave();
      const backToGrid = !!window._cameFromGrid;
      textEditorClose();
      if (backToGrid) { window._cameFromGrid = false; if (typeof gridShow === 'function') gridShow(); }
    }, true);
    _textEditorOverlay.addEventListener('pointercancel', () => { _flick = null; }, true);
  }
  
  // Keyboard handling on editor
  editor.addEventListener('keydown', e => {
    if (e.ctrlKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      textEditorSave();
    }
    // (zip0182) Esc no longer closes Xe — the global handler in core.js blurs
    // the contenteditable instead. Xe edits are auto-saved on row change /
    // explicit close, so there's no "cancel" path; Esc is now purely a defocus.
    // (zip0161) Enter/Shift+Enter collapsible section handling:
    //
    //  Inside <summary>:
    //    Enter alone    → move cursor into the body <div> (natural navigation)
    //    Shift+Enter    → insert <br> for a multi-line summary header
    //
    //  Outside any <details>:
    //    Shift+Enter    → insert a new empty collapsible block
    //                     (same as clicking the ▶… toolbar button)
    //
    //  Inside <details> body (not <summary>):
    //    Shift+Enter    → normal line break (browser default)
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const sel = window.getSelection();
      if (!sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      // Walk up to find enclosing <summary> or <details>
      let summary = null, details = null;
      let n = range.startContainer;
      while (n && n !== editor) {
        if (n.nodeType === 1) {
          if (n.tagName === 'SUMMARY' && !summary) summary = n;
          if (n.tagName === 'DETAILS' && !details) details = n;
        }
        n = n.parentNode;
      }

      if (summary) {
        // (dev0244) Delegate to the shared handler; the early capture-phase
        // listener on the overlay also calls into this path. Kept here as
        // a defense for browsers where the capture listener might be bypassed.
        if (_teHandleEnterInSummary(e, summary, details, editor)) return;
      }

      if (!details && e.shiftKey) {
        // Shift+Enter outside any details → insert new collapsible block
        e.preventDefault();
        const colHtml = '<details><summary></summary><div><br></div></details><p></p>';
        document.execCommand('insertHTML', false, colHtml);
        // Move cursor into the newly inserted <summary>
        setTimeout(() => {
          const summaries = editor.querySelectorAll('details > summary');
          const last = summaries[summaries.length - 1];
          if (last) {
            const r = document.createRange();
            r.setStart(last, 0);
            r.collapse(true);
            const s = window.getSelection();
            s.removeAllRanges();
            s.addRange(r);
          }
        }, 0);
        return;
      }
      // All other cases: let browser handle normally
    }
    // Allow Ctrl+B, Ctrl+I, Ctrl+U to work naturally
  });

  // (dev0242) Paste handler that preserves <details> / hidden content.
  // When the user cuts content containing collapsed <details> from inside
  // the editor, the clipboard's text/html holds the full markup — but
  // contenteditable's default paste sometimes drops uncommon tags. Bypass
  // the default by inserting clipboard HTML verbatim. Also: when cutting,
  // make sure the selection's serialized HTML includes the inner DOM of
  // any closed <details> in range (browsers already do this for the
  // Selection API, but we force a clean serialization on cut to be safe).
  editor.addEventListener('paste', e => {
    const cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    const html = cd.getData('text/html');
    if (html && /<details[\s>]/i.test(html)) {
      // Deliberate <details> paste (e.g. an internal block copy via the cut
      // handler) — preserve the exact structure, don't sanitize it away.
      e.preventDefault();
      // Strip <html>/<body>/<meta> wrappers some browsers add
      let frag = html.replace(/^[\s\S]*?<body[^>]*>|<\/body>[\s\S]*$/gi, '');
      // Strip Office/Google clipboard junk classes but keep the structure
      frag = frag.replace(/<!--[\s\S]*?-->/g, '');
      // (dev0755) …but Chrome's serializer leaks the <details> element's OWN
      // shadow DOM — <slot id="details-content" pseudo="details-content"> —
      // whenever the copy came off a RENDERED slide (Xs / the greeting page).
      // This branch inserts verbatim, so that alien skeleton reached ftext and
      // survived every save (c.json Greeting_working: media inside a slot could
      // not be deleted or resized). Unwrap slots, keep their children.
      frag = _teStripSlots(frag);
      document.execCommand('insertHTML', false, frag);
      return;
    }
    // (dev0341) Rich web paste — run it through the shared sanitizer so editor
    // pastes don't bloat ftext with <style> blocks, inline styles, class= and
    // framework junk (the 904_d_d <style>-tail problem). Plain-text pastes have
    // no text/html and fall through to the browser default.
    if (html && html.trim() && typeof _sanitizePastedHtml === 'function') {
      const clean = _sanitizePastedHtml(html);
      if (clean) {
        e.preventDefault();
        document.execCommand('insertHTML', false, clean);
        return;
      }
    }
    // Otherwise: let the browser handle normally (plain text or simple html)
  });
  // On cut, force-serialize the full selection (including closed <details>
  // contents) into text/html. The Selection API includes hidden DOM in the
  // range so this is generally already correct, but we set it explicitly so
  // a later paste anywhere gets the full structure.
  editor.addEventListener('cut', e => {
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const container = document.createElement('div');
    container.appendChild(range.cloneContents());
    if (!/<details[\s>]/i.test(container.innerHTML)) return; // no hidden content involved
    e.preventDefault();
    const cd = e.clipboardData || window.clipboardData;
    cd.setData('text/html', container.innerHTML);
    cd.setData('text/plain', container.textContent);
    range.deleteContents();
  });

  // (zip0136) Double-click on an inserted image opens the image modal
  // pre-filled with the image's current src and size, so the user can
  // resize, re-align, or replace it. The original <img> is removed and
  // a new one inserted at the same position with the chosen settings.
  // (dev0716) …and on an inserted <video>, whose controls own the single click.
  editor.addEventListener('dblclick', e => {
    if (!e.target || (e.target.tagName !== 'IMG' && e.target.tagName !== 'VIDEO')) return;
    e.preventDefault(); e.stopPropagation();
    teEditImage(e.target);
  });
  
  // (dev0243) Click outside box to close — but only on a clean click,
  // not a drag-release that started inside the editor. Without this guard,
  // a R→L mouse drag inside the text area that releases on the overlay
  // strip beyond the box (right:340px gap) used to fire as an outside
  // click and close Xe.
  let _ovDownTarget = null;
  _textEditorOverlay.addEventListener('pointerdown', e => { _ovDownTarget = e.target; });
  _textEditorOverlay.addEventListener('click', e => {
    if (e.target === _textEditorOverlay && _ovDownTarget === _textEditorOverlay) {
      textEditorClose();
    }
    _ovDownTarget = null;
  });
  
  // Focus editor after a short delay
  setTimeout(() => {
    if (opts.skipEditorFocus) {
      // (zip0179) Arrived here via row-to-row arrow navigation — keep focus
      // on the overlay so ArrowUp/Down keep walking rows instead of moving
      // the caret inside the text. User can click into the editor to type.
      _textEditorOverlay.focus();
    } else {
      editor.focus();
      // (dev0572) The editor now opens BLANK (or with the row's existing text) —
      // no "Title / Your content here" placeholder to select-all over.
    }
    // (zip0134) Clean stray empty <details> on open so the user doesn't see
    // the residual caret/dropdown UI from previously saved malformed content.
    _sanitizeTextEditorHtml(editor);
    // (dev0243) Add a left-edge selection handle to every <details> so
    // users can click ⋮⋮ to select the entire block, then Ctrl+X / Ctrl+V.
    _teEnsureDetailsHandles(editor);
    // Click on a handle selects its <details> for cut/paste.
    editor.addEventListener('click', e => {
      const h = e.target && e.target.closest && e.target.closest('.te-dh');
      if (!h) return;
      e.preventDefault(); e.stopPropagation();
      const d = h.closest('details');
      if (d) _teSelectDetails(d);
    });
    // Re-run handle injection after any DOM change (typing creates new
    // <details> via the toolbar, paste injects more, etc.).
    const mo = new MutationObserver(() => _teEnsureDetailsHandles(editor));
    mo.observe(editor, { childList: true, subtree: true });
    editor._teHandleObserver = mo;
    // (zip0137) If saved content has a .te-slide wrapper with a background,
    // paint the editor surface so the user sees the slide colors while editing.
    teSyncEditorBgFromWrapper();
    // (dev0278) Live size/junk readout, refreshed as the user edits.
    editor.addEventListener('input', teUpdateStats);
    teUpdateStats();
    // (dev0572) Autosave as you type. Xe already saves on Esc / Slide / swipe;
    // this makes in-progress typing durable too (esp. the reserved HTML
    // instruction cell), writing ftext back to the row + ml.json ~0.9s after the
    // last keystroke. Debounced so a long paragraph isn't a save per character.
    // The timeout re-checks that the editor is still mounted before saving, so a
    // late tick after Close is a silent no-op; textEditorClose also clears it.
    // (dev0573) The save WAS happening but was invisible — save() doesn't repaint
    // the T table, so its ftext column looked stale ("autosave isn't working").
    // Now: the #teSaved header stamp confirms each autosave live (cleared the
    // moment you type again), and textEditorClose re-renders T on the way out.
    editor.addEventListener('input', () => {
      const _sv = document.getElementById('teSaved');
      if (_sv) _sv.textContent = '';
      clearTimeout(window._teAutosaveTimer);
      window._teAutosaveTimer = setTimeout(() => {
        if (document.getElementById('teEditor') && typeof _textEditorDoSave === 'function') {
          if (_textEditorDoSave()) {
            const _sv2 = document.getElementById('teSaved');
            if (_sv2) _sv2.textContent = '✓ autosaved ' + new Date().toTimeString().slice(0, 8);
          }
        }
      }, 900);
    });
    // Pre-fill and wire the video URL bar
    const _li = document.getElementById('teLinkInput');
    if (_li) {
      _li.value = _textEditorRow.link || '';
      const _lpBtn = document.getElementById('teLinkPaste');
      if (_lpBtn) _lpBtn.onclick = async () => {
        try { const t = (await navigator.clipboard.readText()).trim(); if (t) _li.value = t; } catch (_e) {}
      };
    }
  }, 100);
}

// (dev0278) Live size/junk readout in the Xe header. Junk = strippable
// markup (inline styles/classes, framework attrs, empty wrappers); image/link
// URLs are treated as content, not junk. Turns red at ≥15% junk to flag a
// bloated paste that's worth re-cleaning.
function teUpdateStats() {
  const ed = document.getElementById('teEditor');
  const out = document.getElementById('teStats');
  if (!ed || !out || typeof ftextStats !== 'function') return;
  const s = ftextStats(ed.innerHTML);
  const kb = s.bytes >= 1024 ? (s.bytes / 1024).toFixed(1) + ' KB' : s.bytes + ' B';
  out.textContent = '· ' + kb + ' · ' + s.textPct + '% text'
    + (s.junkPct > 0 ? ' · ⚠ ' + s.junkPct + '% junk' : '');
  out.style.color = s.junkPct >= 15 ? '#f88' : '#9ab';
}

// (zip0160) Save-without-close helper. Writes the current editor HTML back
// to the row and calls save(), but does NOT close the overlay or update the
// grid cell. Used by the Slide button (auto-save before preview) and could
// be called from Ctrl+S if we want a non-destructive save in the future.
// (dev0774) Persist the row the text editor just wrote — to the RIGHT FILE.
// dev0773 fixed this in xe2's doSave, but v1 has the identical bug and v1 is
// still reachable (?xe2=0, or any v2 failure falling through gridOpenTextEditor).
// save() writes ml.json from `data`; c.json is written ONLY by collection.js
// cSaveToFile(). A config row (gname, no UID) sent to save() therefore updated
// memory, said "Saved", and wrote nothing — and in C-mode `data` IS the config
// table, so save() would also aim 60 collection rows at the ml.json wipe guard.
// Shared by both v1 save paths so neither can drift from the other again.
function _tePersistRow(row) {
  const isCfgRow = row && row.UID === undefined && row.gname !== undefined;
  if (!isCfgRow) { if (typeof save === 'function') save(); return; }
  const inC = Array.isArray(window._gridConfigs) && window._gridConfigs.indexOf(row) >= 0;
  if (inC && typeof window.cSaveToFile === 'function') {
    Promise.resolve(window.cSaveToFile()).then(ok => {
      if (!ok && typeof toast === 'function') toast('⚠ c.json disk write failed — saved to localStorage only', 3000);
    }).catch(e => console.warn('[xe] cSaveToFile failed', e));
  } else if (typeof toast === 'function') {
    toast('⚠ NOT saved to c.json — this row isn’t in the loaded config table. Open the C screen and retry.', 5000);
  }
}

function _textEditorDoSave() {
  const editor = document.getElementById('teEditor');
  if (!editor || !_textEditorRow) return false;
  _sanitizeTextEditorHtml(editor);
  const html = editor.innerHTML.trim();
  _textEditorRow[_textEditorField] = html;
  _textEditorRow.DateModified = isoNow();
  // (dev0378) link binding + VidRange='text' are slide-only (ftext). Editing
  // ttxt/ctxt must not touch the row's media link or range.
  if (_textEditorField === 'ftext') {
    const _liD = document.getElementById('teLinkInput');
    if (_liD !== null) _textEditorRow.link = _liD.value.trim();
    if (!_textEditorRow.link) _textEditorRow.VidRange = 'text';
  }
  _tePersistRow(_textEditorRow);
  return true;
}

function textEditorSave() {
  const editor = document.getElementById('teEditor');
  if (!editor || !_textEditorRow) return;

  // (zip0134) Sanitize stray empty <details> elements that contenteditable
  // sometimes leaves behind (e.g. when the user adds a collapsible block,
  // edits the contents, and the wrapper ends up with only a stray <p></p>
  // and no <summary>). Removing them prevents the empty caret-with-text
  // dropdown that the user reported.
  _sanitizeTextEditorHtml(editor);

  // (dev0378) link/VidRange are slide-only (ftext). ttxt/ctxt are free-form
  // details blocks — save them verbatim without those rituals.
  // (dev0573) The "Enter a title for this slide" prompt is GONE: the first line
  // of the slide IS its title — no separate stored copy, so it auto-updates
  // whenever the first line is edited. (H2-style it via the toolbar if wanted.)
  const _slideField = (_textEditorField === 'ftext');

  // Save to the bound field (keeps existing video/image data)
  _textEditorRow[_textEditorField] = editor.innerHTML.trim();
  _textEditorRow.DateModified = isoNow();
  if (_slideField) {
    const _liS = document.getElementById('teLinkInput');
    if (_liS !== null) _textEditorRow.link = _liS.value.trim();
    // Only set VidRange to 'text' if there's no media link
    if (!_textEditorRow.link) {
      _textEditorRow.VidRange = 'text';
    }
  }

  _tePersistRow(_textEditorRow);   // (dev0774) config rows → c.json, not ml.json
  textEditorClose();

  // Refresh grid cell (ftext slides only — ttxt/ctxt don't drive a grid cell)
  if (_slideField) gridUpdateCell(_textEditorCell, _textEditorRow);
  toast('✓ Saved ' + (_slideField ? 'text slide' : _textEditorField), 1000);
}

// (dev0593) Repair the structural corruption contenteditable produces when a
// select-all + Backspace leaves a stray empty block (typically an <h1>) that
// then swallows everything the user types or pastes after it. Three idempotent
// fixes, run on every save so the damage self-heals and can't reach the render:
//   1. Unwrap headings that (illegally) contain block content. A heading is
//      phrasing-only, so <h1><ul>…</h1> or <h1><div><hr></h1> is always damage;
//      unwrapping frees the trapped content AND surfaces any buried <hr>.
//   2. Hoist section-divider <hr>s (outside <details>) up to a direct child of
//      the slide root, so the grid section-splitter — which only breaks at a
//      top-level <hr> — sees dividers a wrapper had swallowed.
//   3. Drop empty leftovers (list spacers, empty headings/wrappers) with no
//      text or media. Intentional blank lines carry a <br> and are preserved.
function _teNormalizeSlideDom(rootEl) {
  if (!rootEl) return;
  const BLOCK = new Set(['UL','OL','LI','DIV','DETAILS','HR','TABLE','BLOCKQUOTE',
    'P','H1','H2','H3','H4','H5','H6']);
  const unwrap = (el) => {
    const p = el.parentNode; if (!p) return;
    while (el.firstChild) p.insertBefore(el.firstChild, el);
    p.removeChild(el);
  };
  // 1. Unwrap block-holding headings (repeat for nested cases, guarded).
  let pass = 0;
  while (pass++ < 8) {
    const bad = Array.from(rootEl.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      .filter(h => Array.from(h.children).some(c => BLOCK.has(c.tagName)));
    if (!bad.length) break;
    bad.forEach(unwrap);
  }
  // Slide root = the .te-slide colour wrapper when it's the sole element child.
  const kids = Array.from(rootEl.children);
  const root = (kids.length === 1 && kids[0].classList &&
                kids[0].classList.contains('te-slide')) ? kids[0] : rootEl;
  // 2. Hoist buried section dividers to top level (unwrap preserves order).
  root.querySelectorAll('hr').forEach(hr => {
    if (hr.closest('details')) return;
    let guard = 0;
    while (hr.parentNode && hr.parentNode !== root && guard++ < 30) unwrap(hr.parentNode);
  });
  // 3. Remove empty leftovers — no text, no media, no <br> line-break.
  const isEmpty = (el) => !el.textContent.trim() &&
    !el.querySelector('img,video,br,hr,details,table,a');
  let changed = true, guard = 0;
  while (changed && guard++ < 20) {
    changed = false;
    root.querySelectorAll('li,ul,ol,p,div,span,h1,h2,h3,h4,h5,h6').forEach(el => {
      if (el === root) return;
      if (isEmpty(el)) { el.remove(); changed = true; }
    });
  }
}

// (zip0134/0135) Walk the editor DOM and remove malformed <details>
// elements that contenteditable can produce. Only removes ones with NO
// <summary> child at all — that's the "stray <details><p></p></details>"
// pattern the user reported. Empty <summary> is allowed because the user
// may have just inserted a fresh collapsible and not yet typed in it.
function _sanitizeTextEditorHtml(rootEl) {
  if (!rootEl) return;
  _teNormalizeSlideDom(rootEl);   // (dev0593) repair select-all-delete corruption first
  const allDetails = rootEl.querySelectorAll('details');
  allDetails.forEach(d => {
    const summaries = d.querySelectorAll(':scope > summary');
    if (summaries.length === 0) d.remove();
  });
  // (dev0243) Strip transient drag-handles before content is read for save —
  // handles are UI chrome, not part of the saved ftext.
  rootEl.querySelectorAll('.te-dh').forEach(h => h.remove());
  rootEl.querySelectorAll('details.te-selected').forEach(d => d.classList.remove('te-selected'));
}

// (dev0573) Insert an empty paragraph immediately BEFORE or AFTER the detail
// block at the caret — always OUTSIDE the block (top-level sibling), so the new
// line can't be absorbed into the <details>. Shared by the ¶↑/¶↓ toolbar
// buttons; same insertion the Ctrl+Shift+Enter / Ctrl+Enter keydown paths do.
// Falls back to a ⋮⋮-selected block when the caret isn't inside one.
function _teInsertLineAroundDetails(where) {
  const ed = document.getElementById('teEditor');
  if (!ed) return;
  const sel = window.getSelection();
  let details = null;
  if (sel && sel.rangeCount) {
    let n = sel.getRangeAt(0).startContainer;
    while (n && n !== ed) {
      if (n.nodeType === 1 && n.tagName === 'DETAILS') details = n;  // keep climbing → outermost
      n = n.parentNode;
    }
  }
  if (!details) details = ed.querySelector('details.te-selected');
  if (!details) {
    if (typeof toast === 'function') toast('Put the cursor inside a detail block first', 1800);
    return;
  }
  // (dev0589) Insert as a sibling of the <details> in ITS OWN parent — not as
  // a child of the editor. When the slide carries a .te-slide color/background
  // wrapper, every block (incl. this <details>) lives INSIDE that single
  // wrapper; climbing to the editor's direct child then dropped the blank line
  // before the whole wrapper (top of everything) or after it (END of the text)
  // instead of immediately above/below the detail block.
  const parent = details.parentNode;
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  parent.insertBefore(p, where === 'before' ? details : details.nextSibling);
  const r = document.createRange();
  r.setStart(p, 0); r.collapse(true);
  sel.removeAllRanges(); sel.addRange(r);
  ed.focus();
}

// (dev0243) Ensure every <details> in the editor has a small left-edge
// handle the user can click to select the whole block (for cut/paste).
// Idempotent — safe to call after insertions, pastes, or sanitize calls.
function _teEnsureDetailsHandles(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('details').forEach(d => {
    if (d.querySelector(':scope > .te-dh')) return;
    const h = document.createElement('span');
    h.className = 'te-dh';
    h.setAttribute('contenteditable', 'false');
    h.setAttribute('title', 'Click to select this block — then Ctrl+X to cut, Ctrl+V to paste');
    h.textContent = '⋮⋮';
    d.insertBefore(h, d.firstChild);
  });
}

// (dev0244) Move the caret out of a <summary> and into its parent <details>
// body on Enter. Returns true if handled. Uses requestAnimationFrame so the
// selection survives the browser's native summary/Enter handling (which on
// Chrome can otherwise toggle the details open/closed and discard our move).
function _teHandleEnterInSummary(e, summary, details, editor) {
  if (!summary || !details) return false;
  e.preventDefault();
  e.stopPropagation();
  if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();

  if (e.shiftKey) {
    document.execCommand('insertLineBreak', false, null);
    return true;
  }

  // Force the details open so the body is layout-visible and can receive caret
  if (!details.hasAttribute('open')) details.setAttribute('open', '');

  // Ensure a body <div> exists with at least a <br> so the caret has a target
  let bodyEl = Array.from(details.children).find(c => c.tagName !== 'SUMMARY'
    && !(c.classList && c.classList.contains('te-dh')));
  if (!bodyEl) {
    bodyEl = document.createElement('div');
    bodyEl.appendChild(document.createElement('br'));
    details.appendChild(bodyEl);
  }
  if (!bodyEl.firstChild) bodyEl.appendChild(document.createElement('br'));

  // Defer the caret move to the next frame so any native Enter-in-summary
  // behavior (toggle, focus shuffle) completes first, then we win.
  const place = () => {
    try {
      // Make body explicitly editable (defense — should already inherit)
      if (editor && editor.isContentEditable) {
        const sel = window.getSelection();
        const r = document.createRange();
        // Prefer placing inside the first text node if present, else before <br>
        const first = bodyEl.firstChild;
        if (first && first.nodeType === 3) {
          r.setStart(first, 0);
        } else {
          r.setStart(bodyEl, 0);
        }
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        // Belt and braces: also use Selection.collapse
        if (typeof sel.collapse === 'function') sel.collapse(bodyEl, 0);
        editor.focus();
      }
    } catch (_) {}
  };
  requestAnimationFrame(place);
  // Also try immediately in case rAF is starved
  place();
  return true;
}

// Select the entire <details> element so Ctrl+X / Ctrl+C captures it
// (including all hidden inner content).
function _teSelectDetails(detailsEl) {
  if (!detailsEl) return;
  const editor = document.getElementById('teEditor');
  if (editor) {
    editor.querySelectorAll('details.te-selected').forEach(d => d.classList.remove('te-selected'));
  }
  detailsEl.classList.add('te-selected');
  const range = document.createRange();
  range.selectNode(detailsEl);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  if (editor) editor.focus();
}

// (dev0359) ── Safe formatBlock for the H1–H6 / P toolbar buttons ───────────
// Background: document.execCommand('formatBlock') is destructive inside a
// <details>. With the caret in a <summary> it wraps the whole <details> in the
// heading and orphans the body into a second, summary-less <details>; with a
// multi-paragraph selection it merges the paragraphs into one block of <br>s.
// This helper keeps the native command (and its undo history) for the common
// safe case — a single block that is NOT a summary and NOT inside a <details>
// — and falls back to a manual, structure-preserving re-tag otherwise.
const _TE_BLOCK_RE = /^(P|H[1-6]|DIV|SUMMARY|LI|BLOCKQUOTE)$/;

// Innermost block-level ancestor of `node` within the editor (or null).
function _teNearestBlock(ed, node) {
  let n = (node && node.nodeType === 3) ? node.parentNode : node;
  while (n && n !== ed) {
    if (n.tagName && _TE_BLOCK_RE.test(n.tagName)) return n;
    n = n.parentNode;
  }
  return null;
}

// (dev0587) True when the range enters or exits a <details> — i.e. it overlaps
// one without fully containing both endpoints. Such a selection can't be
// extractContents()'d or native-formatBlock'd without splitting the collapsible
// (which the save sanitizer then deletes, losing the hidden body). A selection
// wholly inside one details is safe and returns false.
function _teRangePartlyCrossesDetails(ed, range) {
  const ds = ed.querySelectorAll('details');
  for (const d of ds) {
    if (!range.intersectsNode(d)) continue;
    if (!d.contains(range.startContainer) || !d.contains(range.endContainer)) return true;
  }
  return false;
}

// A heading inside a <summary> still belongs to the summary — never re-tag it
// directly (that yields invalid <summary><p>…). Snap such a block up to its
// enclosing <summary> so the summary path handles it.
function _teSnapToSummary(ed, b) {
  if (b && b.closest) {
    const sm = b.closest('summary');
    if (sm && ed.contains(sm)) return sm;
  }
  return b;
}

// (dev0729) Every block the selection actually covers, summaries included —
// used instead of the two-endpoint walk whenever a <details> is in range. Each
// hit is snapped to its enclosing <summary> (a heading inside a summary belongs
// to the summary), then any block that CONTAINS another hit is dropped: those
// are scaffolding (the .te-slide colour wrapper, a details body div) and
// re-tagging one would swallow its children into a single heading.
function _teBlocksInRange(ed, range) {
  const out = [];
  ed.querySelectorAll('p,h1,h2,h3,h4,h5,h6,div,summary,li,blockquote').forEach(b => {
    if (b.classList && b.classList.contains('te-slide')) return;
    if (!range.intersectsNode(b)) return;
    const t = _teSnapToSummary(ed, b);
    if (t && out.indexOf(t) === -1) out.push(t);
  });
  return out.filter(b => !out.some(o => o !== b && b.contains(o)));
}

// Resize a <summary> WITHOUT breaking the <details>: a summary legally holds a
// single heading element, so H1–H6 wrap its content in that heading (margin:0
// keeps it on the marker line); P/DIV unwrap any existing heading back to a
// plain summary.
function _teSetSummaryHeading(summary, tag) {
  if (!summary) return;
  const inner = summary.querySelector(
    ':scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6');
  if (/^H[1-6]$/i.test(tag)) {
    const h = document.createElement(tag);
    // (dev0588) display:inline keeps the title on the marker's line — a block
    // heading wraps below the inside-positioned ▶/▼ marker (see index.html rule).
    // Carried inline so saved ftext renders right outside this stylesheet too.
    h.setAttribute('style', 'margin:0;display:inline');
    if (inner) { while (inner.firstChild) h.appendChild(inner.firstChild); summary.replaceChild(h, inner); }
    else { while (summary.firstChild) h.appendChild(summary.firstChild); summary.appendChild(h); }
  } else if (inner) {
    while (inner.firstChild) summary.insertBefore(inner.firstChild, inner);
    summary.removeChild(inner);
  }
}

// Re-tag one block in place, preserving its children. Summaries and list items
// get special handling so the surrounding structure survives.
function _teRetagBlock(b, tag) {
  if (!b) return;
  if (b.tagName === 'SUMMARY') { _teSetSummaryHeading(b, tag); return; }
  if (b.tagName === 'LI') return; // don't turn list items into headings
  if (b.tagName.toLowerCase() === String(tag).toLowerCase()) return;
  const el = document.createElement(tag);
  while (b.firstChild) el.appendChild(b.firstChild);
  b.parentNode.replaceChild(el, b);
}

function _teFormatBlock(tag) {
  const ed = document.getElementById('teEditor');
  if (!ed) return;
  const sel = window.getSelection();
  if (!sel.rangeCount) { ed.focus(); return; }

  // Block selected via its ⋮⋮ handle → resize its summary (the title).
  const selDetails = ed.querySelector('details.te-selected');
  if (selDetails) {
    _teRetagBlock(selDetails.querySelector(':scope > summary'), tag);
    ed.focus();
    return;
  }

  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === 3 ? range.startContainer.parentNode : range.startContainer;
  const endEl   = range.endContainer.nodeType === 3   ? range.endContainer.parentNode   : range.endContainer;
  const b1 = _teSnapToSummary(ed, _teNearestBlock(ed, startEl));
  const b2 = _teSnapToSummary(ed, _teNearestBlock(ed, endEl));
  // (dev0587) A <details> ANYWHERE in the range — not just under an endpoint —
  // must block the native path. Selecting across a whole collapsible (e.g. an
  // intro line + a details below it, then H1) left both endpoints OUTSIDE any
  // details, so the old endpoint-only check took the native branch;
  // execCommand('formatBlock') then mangled the details into a summary-less
  // block and the save-time sanitizer DELETED it — the hidden body was lost.
  let rangeHitsDetails = false;
  ed.querySelectorAll('details').forEach(d => { if (range.intersectsNode(d)) rangeHitsDetails = true; });
  const inDetails = rangeHitsDetails
                 || !!((startEl.closest && startEl.closest('details')) ||
                       (endEl.closest && endEl.closest('details')));
  const summaryTouched = (b1 && b1.tagName === 'SUMMARY') || (b2 && b2.tagName === 'SUMMARY');

  // Safe case: leave it to the native command (keeps undo history + list logic).
  if (!inDetails && !summaryTouched) { document.execCommand('formatBlock', false, tag); return; }

  // (dev0729) A real selection that spans blocks — Ctrl+A above all — re-tags
  // EVERY block it covers, <summary> titles included. Ctrl+A leaves both range
  // endpoints on the editor element itself, so _teNearestBlock returned null for
  // each and the old code fell through to native formatBlock; that re-tags the
  // body blocks but never a <summary> (not a formatBlock target), so "highlight
  // everything → H1" sized a collapsible's body and left its title at body size
  // (UID 1960). The endpoint-pair walk below also skipped any block BETWEEN the
  // two endpoints — e.g. the summary sitting between an intro line and a body.
  if (!range.collapsed) {
    const spanned = _teBlocksInRange(ed, range);
    if (spanned.length) { spanned.forEach(b => _teRetagBlock(b, tag)); ed.focus(); return; }
  }
  if (!b1 || !b2) { document.execCommand('formatBlock', false, tag); return; }

  // Manual path — collect the block siblings spanned and re-tag each in place.
  let blocks;
  if (b1 === b2) {
    blocks = [b1];
  } else if (b1.parentNode === b2.parentNode) {
    blocks = [];
    let n = b1;
    while (n) {
      if (n.tagName && _TE_BLOCK_RE.test(n.tagName)) blocks.push(n);
      if (n === b2) break;
      n = n.nextElementSibling;
    }
    if (!blocks.length || blocks[blocks.length - 1] !== b2) blocks = [b1, b2];
  } else {
    blocks = [b1, b2];
  }
  blocks.forEach(b => _teRetagBlock(b, tag));
  ed.focus();
}

// (dev0360) Split an extracted fragment into its first "line" and the rest, for
// the [[2]] split-wrap. If the fragment leads with a block (p/div/h*/li), that
// block's contents are the line and the remaining siblings are the rest.
// Otherwise the content is inline — split at the first <br>. With neither, the
// whole fragment is the line (empty rest). Returns { first, rest } fragments.
function _teSplitFirstLine(frag) {
  const BLOCK = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/;
  const first = document.createDocumentFragment();
  // Skip leading whitespace-only text nodes when sniffing the lead element.
  let lead = frag.firstChild;
  while (lead && lead.nodeType === 3 && !lead.textContent.trim()) lead = lead.nextSibling;
  if (lead && lead.nodeType === 1 && BLOCK.test(lead.tagName)) {
    while (lead.firstChild) first.appendChild(lead.firstChild);
    // Drop everything up to and including the (now-empty) lead block.
    let n = frag.firstChild;
    while (n && n !== lead) { const nx = n.nextSibling; frag.removeChild(n); n = nx; }
    frag.removeChild(lead);
    return { first, rest: frag };
  }
  // (dev0586) Inline lead content: the first line ends at the first <br> OR at
  // the first block-level sibling, whichever comes first. Chrome contenteditable
  // commonly leaves the first line as a bare text node followed by <div> line-
  // blocks — the old code only split on <br>, hit the block, and (with br still
  // null) dumped EVERY line into the summary. Splitting at the block boundary
  // too keeps line 1 as the title and the rest as the hidden body. A <br> split
  // is consumed; a block split stays in the body.
  let splitNode = null, dropSplit = false;
  for (let n = frag.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && n.tagName === 'BR') { splitNode = n; dropSplit = true; break; }
    if (n.nodeType === 1 && BLOCK.test(n.tagName)) { splitNode = n; dropSplit = false; break; }
  }
  if (splitNode) {
    while (frag.firstChild && frag.firstChild !== splitNode) first.appendChild(frag.firstChild);
    if (dropSplit) frag.removeChild(splitNode);
    return { first, rest: frag };
  }
  while (frag.firstChild) first.appendChild(frag.firstChild);
  return { first, rest: document.createDocumentFragment() };
}

// (zip0137) Slide-wide color picker. Two modes: 'text' sets the slide's
// text color, 'bg' sets the background color. Applied to a wrapping
// <div class="te-slide" style="..."> around the editor content so the
// colors travel with the saved HTML into the slide preview and the Grid
// fullscreen view. If no wrapper exists, one is created on first use.
function teShowColorPicker(anchorBtn, mode) {
  // Remove any existing picker so re-clicking the same button toggles
  const old = document.getElementById('teColorPicker');
  if (old) { old.remove(); return; }

  const COLORS = [
    { v: '',         label: 'default' },                      // unset → reset
    { v: '#ffffff',  label: 'white' },
    { v: '#000000',  label: 'black' },
    { v: '#ff4444',  label: 'red' },
    { v: '#ff8c00',  label: 'orange' },
    { v: '#ffd700',  label: 'yellow' },
    { v: '#44cc44',  label: 'green' },
    { v: '#4488ff',  label: 'blue' },
    { v: '#aa66ff',  label: 'purple' },
    { v: '#aaaaaa',  label: 'gray' },
    { v: '#0a0a1a',  label: 'editor-bg' },                    // matches default editor bg
  ];

  const r = anchorBtn.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.id = 'teColorPicker';
  pop.style.cssText = 'position:fixed;z-index:36800;background:#0d0d1e;'
    + 'border:1px solid #4af;border-radius:8px;padding:8px;'
    + 'box-shadow:0 6px 24px rgba(0,0,0,0.7);'
    + 'left:' + r.left + 'px;top:' + (r.bottom + 4) + 'px;'
    + 'display:grid;grid-template-columns:repeat(6,1fr);gap:6px;';

  COLORS.forEach(c => {
    const sw = document.createElement('button');
    sw.style.cssText = 'width:28px;height:28px;border:1px solid #555;'
      + 'border-radius:4px;cursor:pointer;'
      + 'background:' + (c.v || 'repeating-linear-gradient(45deg,#444,#444 4px,#222 4px,#222 8px)')
      + ';' + (c.v === '#ffffff' ? 'border-color:#888;' : '');
    sw.title = c.label + (c.v ? ' (' + c.v + ')' : ' — clear/reset');
    sw.onclick = () => {
      teApplySlideColor(mode, c.v);
      pop.remove();
    };
    pop.appendChild(sw);
  });

  // Click outside to dismiss
  function onDoc(e) {
    if (!pop.contains(e.target) && e.target !== anchorBtn) {
      pop.remove();
      document.removeEventListener('mousedown', onDoc, true);
    }
  }
  document.addEventListener('mousedown', onDoc, true);

  document.body.appendChild(pop);
}

// Ensure the editor body content is wrapped in a single .te-slide div, then
// set or clear color/background on that wrapper. Mode is 'text' or 'bg'.
// Empty value clears the property.
function teApplySlideColor(mode, value) {
  const editor = document.getElementById('teEditor');
  if (!editor) return;
  let wrap = editor.querySelector(':scope > div.te-slide');
  if (!wrap) {
    // Wrap all current content in a fresh .te-slide div
    wrap = document.createElement('div');
    wrap.className = 'te-slide';
    while (editor.firstChild) wrap.appendChild(editor.firstChild);
    editor.appendChild(wrap);
  }
  if (mode === 'text') {
    if (value) wrap.style.color = value;
    else wrap.style.removeProperty('color');
  } else if (mode === 'bg') {
    if (value) {
      wrap.style.background = value;
      // Also paint the editor surface so the user sees the result while editing
      editor.style.background = value;
    } else {
      wrap.style.removeProperty('background');
      editor.style.background = '';
    }
  }
  // If wrapper has no remaining inline styles, unwrap it again so the
  // saved HTML stays clean.
  if (!wrap.getAttribute('style')) {
    while (wrap.firstChild) editor.insertBefore(wrap.firstChild, wrap);
    wrap.remove();
    // Restore default editor background when text-mode wrapper goes away
    if (mode !== 'bg') editor.style.background = '';
  }
}

// On editor open, sync the editor surface to the saved wrapper's
// background so the user sees what they saved. (Text color comes through
// naturally because of CSS inheritance from the wrapper.)
function teSyncEditorBgFromWrapper() {
  const editor = document.getElementById('teEditor');
  if (!editor) return;
  const wrap = editor.querySelector(':scope > div.te-slide');
  if (wrap && wrap.style.background) {
    editor.style.background = wrap.style.background;
  }
}


// (zip0135) Image insertion modal for the text/HTML slide editor.
// Asks for source (UID number → looked up in data; or full URL) plus size
// and alignment, then calls the supplied callback with the HTML to insert
// at the user's cursor position.
//
// Size choices use inline width style so the slide layout is predictable
// regardless of viewport. "Small / Medium / Large / Full" map to fixed
// widths that work on the slide preview overlay (≤ 1200px wide).
//
// (zip0136) Optional `defaults` arg pre-fills the form so dblclick-to-edit
// can show the existing image's current settings: { src, size, align }.
//
// (dev0716) DIRECT VIDEO FILES. The same modal now recognises a media-file
// extension on the source and switches to <video> — a self-hosted .mp4/.webm
// (e.g. media.sealifeandmore.com off R2) plays inline in the slide with native
// controls, at the same size/alignment/caption settings an image gets. This is
// deliberately ONE button rather than a second "insert video" icon: the user
// pastes a URL and the modal works out what it is. NOT for YouTube/Vimeo — a
// watch page is not a media file, and those need an iframe embed (grid/V own
// that path).
var TE_MEDIA_VIDEO_RE = /\.(mp4|webm|ogv|ogg|mov|m4v)$/i;
var TE_MEDIA_IMAGE_RE = /\.(jpg|jpeg|png|gif|webp|svg|bmp|avif)$/i;
function teUrlPath(u) { return String(u || '').trim().split(/[?#]/)[0]; }
function teIsVideoUrl(u) { return TE_MEDIA_VIDEO_RE.test(teUrlPath(u)); }
function teIsImageUrl(u) { return TE_MEDIA_IMAGE_RE.test(teUrlPath(u)); }
window.teIsVideoUrl = teIsVideoUrl;

// (dev0779) The "UIDoftheday" source token is GONE, and with it the placeholder
// box, the schema class that carried it and the render-time swap. It put a
// program instruction inside the author's prose — the editor had to learn a
// marker, the schema had to preserve it, and every render context had to know
// to replace it. The image of the day is a property of the INTRO PAGE, not of
// the text, so boot.js now composes it between the ctxt's two sections and the
// HTML stays plain HTML.

// (dev0769) THE ROWS A UID MEANS. `data` is not always ml.json: openCScreen
// (collection.js) swaps the global to c.json's collections for as long as the C
// screen is up and parks the T rows in _tSave.data. Xe opened from C — which is
// exactly how the Introduction ctxt is edited — therefore looked every UID up in
// a 60-row table that has no UID column at all, and rejected every one of them.
// That is the "709 is not a valid UID" report: the row was never missing, the
// modal was reading the wrong table.
function teMlRows() {
  try {
    if (typeof _cMode !== 'undefined' && _cMode
        && typeof _tSave !== 'undefined' && _tSave && Array.isArray(_tSave.data)) return _tSave.data;
  } catch (e) {}
  return (typeof data !== 'undefined' && Array.isArray(data)) ? data : [];
}
window.teMlRows = teMlRows;

// (dev0733) Media width, from the image modal's Size choice. The four named
// buckets are FIXED PIXELS — which is why a row of media that lined up in Xe
// (a ~1470px editing column) wrapped on the landing page (.smGreeting caps the
// column at 760px): 200+400+700px simply doesn't fit there. A percentage width
// is of the LINE, so the same row keeps its proportions in every render context
// and on a phone. Anything else (a hand-written width) is passed through.
const TE_WIDTH_MAP = { small: '200px', medium: '400px', large: '700px', full: '100%' };
function teSizeToWidth(size) {
  if (TE_WIDTH_MAP[size]) return TE_WIDTH_MAP[size];
  if (/^\d+(\.\d+)?%$/.test(String(size || '').trim())) return String(size).trim();
  return '400px';
}
// Wrapper CSS for a floated image/video. A PIXEL width keeps the classic 14px
// outside margin. A PERCENT width can't: three floats at 20/30/50% already fill
// the line exactly, and any outside margin then pushes the last one onto its own
// row — the wrap this whole change exists to stop. So the gutter moves INSIDE
// the box (border-box + padding), where it costs no line width. The caption sits
// in that same content box, so it stays centred under the picture either way.
// (dev1030) `noGap` drops the gutter entirely, so two 50% clips floated Left sit
// flush as one strip. Readback: teFloatHasGap() below.
// (dev1031) 11px below instead of 6: stacked rows of media sit 5px further apart.
function teFloatCss(width, align, noGap) {
  const side = align === 'right' ? 'right' : 'left';
  const isPct = /%\s*$/.test(String(width || ''));
  if (noGap) {
    return 'float:' + side + ';width:' + width + ';'
      + (isPct ? 'box-sizing:border-box;' : '') + 'margin:6px 0 11px;';
  }
  if (isPct) {
    return 'float:' + side + ';width:' + width + ';box-sizing:border-box;'
      + 'padding-' + (side === 'left' ? 'right' : 'left') + ':14px;margin:6px 0 11px;';
  }
  return 'float:' + side + ';width:' + width + ';'
    + (side === 'left' ? 'margin:6px 14px 11px 0;' : 'margin:6px 0 11px 14px;');
}
window.teFloatCss = teFloatCss;
// (dev1030) Did teFloatCss put a gutter on this float? Takes a CSSStyleDeclaration
// (el.style, or a probe span's). The gutter is inside padding for a % width and
// an outside margin for a px one; either one non-zero = a gap.
function teFloatHasGap(st) {
  if (!st) return true;
  const px = v => parseFloat(v) || 0;
  return px(st.paddingLeft) + px(st.paddingRight) + px(st.marginLeft) + px(st.marginRight) > 0;
}
window.teFloatHasGap = teFloatHasGap;
// (dev1030) Caption text size. Small is the size every caption has had since
// dev0634, so an old caption reads back as Small and a re-Replace leaves it be.
const TE_CAP_SIZES = { small: '0.78em', medium: '1em', large: '1.3em' };
function teCapSizeOf(fontSize) {
  const f = String(fontSize || '').trim();
  for (const k in TE_CAP_SIZES) if (TE_CAP_SIZES[k] === f) return k;
  return 'small';
}
window.teCapSizeOf = teCapSizeOf;
// (dev1031) Caption justification. Only an explicit `left` reads back as Left;
// every caption written before this was centered.
function teCapAlignOf(textAlign) {
  return String(textAlign || '').trim() === 'left' ? 'left' : 'center';
}
window.teCapAlignOf = teCapAlignOf;
// Map an existing inline width back to a Size choice for edit-in-place:
// a named bucket, or the literal percentage so the % option re-selects with
// the value the media already has.
function teWidthToSize(w) {
  w = String(w || '').trim();
  if (/^\d+(\.\d+)?%$/.test(w) && w !== '100%') return w;
  for (const k in TE_WIDTH_MAP) if (TE_WIDTH_MAP[k] === w) return k;
  return 'medium';
}

function teShowImageModal(onInsert, defaults) {
  defaults = defaults || {};
  // Remove any existing modal so re-clicking the button doesn't stack
  const old = document.getElementById('teImageModal');
  if (old) old.remove();

  const dSrc   = defaults.src   || '';
  const dSize  = defaults.size  || 'medium';
  const dAlign = defaults.align || 'center';
  // (dev0733) A percentage size arrives as the literal width ("30%"); the radio
  // that owns it is "pct", and the dropdown beside it carries the number.
  const dIsPct = /^\d+(\.\d+)?%$/.test(dSize);
  const dPct   = dIsPct ? dSize : '33%';
  const isEdit = !!defaults.src;
  // (dev1030) No-gap float and caption size — both read back on edit-in-place.
  const dNoGap   = !!defaults.noGap;
  const dCapSize = TE_CAP_SIZES[defaults.capSize] ? defaults.capSize : 'small';
  const dCapAlign = defaults.capAlign === 'left' ? 'left' : 'center';   // (dev1031)
  const _escAttr = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  // (dev0716) Video playback flags. Editing an existing <video> pre-fills from
  // its attributes; a fresh insert gets the sane default — visible controls,
  // no autoplay, sound on until the user asks for muted.
  const dVid = Object.assign({ controls: true, autoplay: false, loop: false, muted: false, startopen: false },
                             defaults.video || {});

  const modal = document.createElement('div');
  modal.id = 'teImageModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:36500;'
    + 'background:rgba(0,0,0,0.7);display:flex;align-items:center;'
    + 'justify-content:center;font-family:monospace;';
  modal.innerHTML = `
    <div style="background:#0d0d1e;border:2px solid #4af;border-radius:10px;
                padding:18px 22px;min-width:420px;max-width:560px;color:#eee;
                box-shadow:0 12px 40px rgba(0,0,0,0.9);">
      <div style="display:flex;align-items:center;margin-bottom:14px;">
        <h2 id="teImgTitle" style="margin:0;font-size:14px;color:#8ef;flex:1;">🖼 ${isEdit ? 'Edit image' : 'Insert image'}</h2>
        <button id="teImgClose" style="background:none;border:1px solid #555;color:#aaa;
                padding:3px 9px;border-radius:5px;cursor:pointer;font-family:monospace;">✕</button>
      </div>

      <label style="display:block;font-size:11px;color:#8ef;margin-bottom:4px;">
        Source — UID number (looks up row.link) or full https:// URL
        <span style="color:#666;">· .mp4 / .webm plays as video</span>
      </label>
      <input id="teImgSrc" type="text" autocomplete="off" placeholder="e.g. 27   or   https://example.com/foo.jpg   or   https://…/clip.mp4"
        value="${dSrc.replace(/"/g, '&quot;')}"
        style="width:100%;box-sizing:border-box;padding:6px 8px;background:#0a0a1a;
               border:1px solid #555;color:#fff;border-radius:4px;font-family:monospace;
               font-size:13px;outline:none;margin-bottom:12px;">

      <fieldset style="border:1px solid #333;border-radius:6px;padding:8px 12px;
                       margin-bottom:10px;">
        <legend style="color:#8ef;font-size:11px;padding:0 6px;">Size</legend>
        <label style="margin-right:14px;cursor:pointer;"><input type="radio" name="teImgSize" value="small"${dSize==='small'?' checked':''}>  Small (200px)</label>
        <label style="margin-right:14px;cursor:pointer;"><input type="radio" name="teImgSize" value="medium"${dSize==='medium'?' checked':''}>  Medium (400px)</label>
        <label style="margin-right:14px;cursor:pointer;"><input type="radio" name="teImgSize" value="large"${dSize==='large'?' checked':''}>  Large (700px)</label>
        <label style="cursor:pointer;"><input type="radio" name="teImgSize" value="full"${dSize==='full'?' checked':''}>  Full width</label>
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid #333;">
          <label style="cursor:pointer;"><input type="radio" name="teImgSize" value="pct"${dIsPct?' checked':''}>  % of line</label>
          <select id="teImgPct" style="margin-left:8px;background:#0a0a1a;border:1px solid #555;color:#fff;
                  border-radius:4px;font-family:monospace;font-size:12px;padding:3px 6px;outline:none;">
            ${(() => {
              const list = ['15%','20%','25%','30%','33%','40%','50%','60%','66%','75%'];
              // Keep an off-list width the media already has, so re-opening the
              // modal and pressing Replace can't silently resize it.
              if (dIsPct && !list.includes(dPct)) list.unshift(dPct);
              return list.map(p => `<option value="${p}"${p===dPct?' selected':''}>${p}</option>`).join('');
            })()}
          </select>
          <span style="color:#666;font-size:11px;margin-left:8px;">scales with the page —
            side-by-side media stay side by side (20+30+50 fills a line)</span>
        </div>
      </fieldset>

      <fieldset style="border:1px solid #333;border-radius:6px;padding:8px 12px;
                       margin-bottom:14px;">
        <legend style="color:#8ef;font-size:11px;padding:0 6px;">Alignment</legend>
        <label style="margin-right:14px;cursor:pointer;"><input type="radio" name="teImgAlign" value="left"${dAlign==='left'?' checked':''}>  Left (text wraps right)</label>
        <label style="margin-right:14px;cursor:pointer;"><input type="radio" name="teImgAlign" value="center"${dAlign==='center'?' checked':''}>  Centered</label>
        <label style="cursor:pointer;"><input type="radio" name="teImgAlign" value="right"${dAlign==='right'?' checked':''}>  Right (text wraps left)</label>
        <div style="margin-top:8px;padding-top:8px;border-top:1px solid #333;">
          <label style="cursor:pointer;"><input type="checkbox" id="teImgNoGap"${dNoGap?' checked':''}>  No gap</label>
          <span style="color:#666;font-size:11px;margin-left:8px;">Left/Right only — two 50% clips both
            set Left then sit touching</span>
        </div>
      </fieldset>

      <fieldset id="teImgVidOpts" style="display:none;border:1px solid #383;border-radius:6px;
                       padding:8px 12px;margin-bottom:14px;background:rgba(0,50,20,0.25);">
        <legend style="color:#8f8;font-size:11px;padding:0 6px;">Video (direct file — plays in the slide)</legend>
        <label style="margin-right:14px;cursor:pointer;"><input type="checkbox" id="teVidControls"${dVid.controls?' checked':''}>  Controls</label>
        <label style="margin-right:14px;cursor:pointer;"><input type="checkbox" id="teVidAutoplay"${dVid.autoplay?' checked':''}>  Autoplay (forces muted)</label>
        <label style="margin-right:14px;cursor:pointer;" title="Plays when its slide page opens full window (Xs, the V reader), with sound when the browser allows"><input type="checkbox" id="teVidStartOpen"${dVid.startopen?' checked':''}>  Start on open</label>
        <label style="margin-right:14px;cursor:pointer;"><input type="checkbox" id="teVidLoop"${dVid.loop?' checked':''}>  Loop</label>
        <label style="cursor:pointer;"><input type="checkbox" id="teVidMuted"${dVid.muted?' checked':''}>  Muted</label>
      </fieldset>

      <!-- (dev1031) A textarea: Enter starts a new caption line (saved as <br>). -->
      <div style="display:flex;align-items:flex-start;gap:6px;margin-bottom:10px;">
        <label style="color:#8ef;font-size:11px;white-space:nowrap;flex-shrink:0;padding-top:6px;">Caption</label>
        <textarea id="teImgCaption" rows="2" placeholder="optional — shows below the picture; Enter = new line"
          style="flex:1;padding:5px 8px;background:#0a0a1a;border:1px solid #555;color:#fff;
                 border-radius:4px;font-family:monospace;font-size:12px;outline:none;
                 resize:vertical;min-height:34px;">${_escAttr(defaults.caption)}</textarea>
        <button id="teImgCaptionPaste" title="Paste from clipboard"
          style="background:#222;border:1px solid #555;color:#aaa;padding:5px 8px;
                 border-radius:4px;cursor:pointer;flex-shrink:0;">📋</button>
      </div>
      <div style="margin:-4px 0 6px 56px;font-size:12px;">
        <span style="color:#8ef;font-size:11px;margin-right:8px;display:inline-block;width:44px;">Size</span>
        <label style="margin-right:12px;cursor:pointer;"><input type="radio" name="teImgCapSize" value="small"${dCapSize==='small'?' checked':''}>  Small</label>
        <label style="margin-right:12px;cursor:pointer;"><input type="radio" name="teImgCapSize" value="medium"${dCapSize==='medium'?' checked':''}>  Medium</label>
        <label style="cursor:pointer;"><input type="radio" name="teImgCapSize" value="large"${dCapSize==='large'?' checked':''}>  Large</label>
      </div>
      <div style="margin:0 0 10px 56px;font-size:12px;">
        <span style="color:#8ef;font-size:11px;margin-right:8px;display:inline-block;width:44px;">Justify</span>
        <label style="margin-right:12px;cursor:pointer;"><input type="radio" name="teImgCapAlign" value="left"${dCapAlign==='left'?' checked':''}>  Left</label>
        <label style="cursor:pointer;"><input type="radio" name="teImgCapAlign" value="center"${dCapAlign==='center'?' checked':''}>  Center</label>
      </div>

      <div style="text-align:right;">
        <button id="teImgCancel" style="background:#222;border:1px solid #555;color:#aaa;
                padding:6px 14px;border-radius:5px;cursor:pointer;font-family:monospace;
                font-size:13px;margin-right:6px;">Cancel</button>
        <button id="teImgInsert" style="background:#0a3052;border:1px solid #4af;color:#8ef;
                padding:6px 18px;border-radius:5px;cursor:pointer;font-family:monospace;
                font-size:13px;">${isEdit ? 'Replace' : 'Insert'}</button>
      </div>
      <div id="teImgErr" style="color:#f88;font-size:11px;margin-top:8px;min-height:14px;"></div>
    </div>`;
  document.body.appendChild(modal);

  // Resolve a "source" (UID or URL) into an actual media URL.
  // Returns { url, kind:'image'|'video' } on success, { error } on failure.
  // (dev0716) A URL ending .mp4/.webm/.ogv/.mov/.m4v resolves as a VIDEO; the
  // UID branch accepts a video link the same way it accepts an image one.
  function resolveSrc(raw) {
    const v = (raw || '').trim();
    if (!v) return { error: 'Source is empty.' };
    if (/^https?:\/\//i.test(v)) {
      // Full URL — accept as-is
      return { url: v, kind: teIsVideoUrl(v) ? 'video' : 'image' };
    }
    // Treat as UID lookup. Accept numeric or alphanumeric.
    // (dev0769) teMlRows(), not `data` — see its comment: from the C screen the
    // global `data` is c.json, and every UID lookup here missed.
    const rows = teMlRows();
    const row = rows.find(r => r && String(r.UID) === v);
    // (dev0768) …and if it misses, say what WAS loaded. A bare "No row with UID
    // 709" looks exactly the same whether the UID is a typo or the tab is
    // holding a stale/partial ml.json — and the second case is the one that
    // wastes an afternoon, because the row is right there on disk. The count and
    // range make it self-evident which one you are looking at.
    if (!row) {
      const nums = [];
      for (let i = 0; i < rows.length; i++) {
        const u = parseFloat(rows[i] && rows[i].UID);
        if (!isNaN(u)) nums.push(u);
      }
      const rng = nums.length ? Math.min.apply(null, nums) + '–' + Math.max.apply(null, nums) : 'none';
      return { error: 'No row with UID "' + v + '" — this tab has ' + rows.length
        + ' rows loaded (UIDs ' + rng + ').'
        + (rows.length ? '\nIf that row exists on disk, this tab is showing stale data — hard-reload (Ctrl+Shift+R).' : '') };
    }
    if (!row.link) return { error: 'Row UID "' + v + '" has no link.' };
    if (teIsVideoUrl(row.link)) return { url: row.link, kind: 'video' };
    if (!teIsImageUrl(row.link)) {
      return { error: 'Row UID "' + v + '" link is not an image or video file.\n'
        + '(YouTube/Vimeo pages can\'t be embedded here — use a direct .mp4)\n'
        + row.link.slice(0, 60) };
    }
    return { url: row.link, kind: 'image' };
  }

  // Build the HTML for a given URL + size + alignment + optional caption.
  // (dev0716) `kind==='video'` emits a <video> with the same wrapper/size/float
  // markup an <img> gets, so alignment, captions and the Xe edit-in-place path
  // behave identically for both. preload="metadata" keeps a slide with several
  // clips cheap to open — only the first frame + duration are fetched.
  function buildHtml(url, size, align, caption, kind, vopts, noGap, capSize, capAlign) {
    // (dev0733) `size` is either a named px bucket or a literal percentage
    // ("30%") from the "% of line" option — see teSizeToWidth.
    const w = teSizeToWidth(size);
    const isVid = kind === 'video';
    // (dev0775) An UNTOUCHED caption is re-emitted as the HTML it already was,
    // not rebuilt from its flattened text. The modal's caption box is plain
    // text, so anything richer than words — a link, bold, italics — survived
    // being shown here but not being written back: re-sizing a picture silently
    // stripped the link out of its own caption. Only when the author actually
    // edits the text do we fall back to escaping what they typed.
    const dCapText = String(defaults.caption || '').trim();
    const dCapHtml = String(defaults.captionHtml || '');
    const capUnchanged = dCapHtml && String(caption || '').trim() === dCapText;
    // (dev1031) Multi-line: each Enter in the caption box becomes a <br>.
    const cap = caption ? caption.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/\r?\n/g, '<br>') : '';
    const capInner = capUnchanged ? dCapHtml : cap;
    const capHtml = capInner
      // (dev0634) no color — caption inherits the slide/section text color
      // (was #aaa gray, which stuck out and infected lines typed near it).
      // (dev1031) 4px under the picture (was ~17px once the <p> margins and the
      // inline baseline gap were added in) — the .te-media rule zeroes those.
      ? '<div style="font-size:' + (TE_CAP_SIZES[capSize] || TE_CAP_SIZES.small)
        + ';text-align:' + (capAlign === 'left' ? 'left' : 'center')
        + ';margin-top:4px;line-height:1.35;">' + capInner + '</div>'
      : '';
    // Autoplay only works muted in every current browser, so tie the two.
    const v = Object.assign({ controls: true, autoplay: false, loop: false, muted: false, startopen: false }, vopts || {});
    const flags = isVid
      ? (v.controls ? ' controls' : '')
        + (v.autoplay ? ' autoplay' : '')
        + (v.loop ? ' loop' : '')
        + ((v.muted || v.autoplay) ? ' muted' : '')
        + (v.startopen ? ' data-startopen="1"' : '')   // (dev1267) played by _salSlideMedia
        + ' playsinline preload="metadata"'
      : '';
    // tag(styleCss) → the media element itself
    const tag = (css) => isVid
      ? '<video src="' + url + '" style="' + css + '"' + flags + '></video>'
      : '<img src="' + url + '" style="' + css + '" alt="">';

    if (align === 'left' || align === 'right') {
      const fl = teFloatCss(w, align, noGap);
      // (dev1030) No gap = square corners too, so the flush pair reads as one
      // strip instead of showing a notch where two rounded corners meet.
      const rad = noGap ? '' : 'border-radius:4px;';
      if (capInner) return '<div class="te-media" style="' + fl + '">'
        + tag('display:block;width:100%;' + rad) + capHtml + '</div>';
      return tag(fl + rad);
    }
    // Centered: wrap in figure/div with margin auto for predictable centering.
    // (dev1030) clear:both — a centered clip starts BELOW any floats above it.
    // Without it, two floats a pixel different in height (1080x1920 beside
    // 1080x1922) left a 1px sliver under the shorter one; a 50% clip fit that
    // sliver's half-line exactly, and "centered" rendered flush left.
    // (dev1031) The WRAPPER carries the width now (margin auto centres it) and
    // the media fills it as a block. That puts the caption in a box exactly as
    // wide as the picture — a Left caption starts under the picture's left edge,
    // not at the far side of the page — and a block has no inline baseline gap
    // under it. `te-media` zeroes the xe2 <p> margins inside (index.html rule).
    // 17px above/below (was 12): stacked pictures sit 5px further apart.
    return '<div class="te-media" style="clear:both;width:' + w
      + ';max-width:100%;margin:17px auto;text-align:center;">'
      + tag('display:block;width:100%;border-radius:4px;')
      + capHtml + '</div>';
  }

  function close() { modal.remove(); }
  modal.querySelector('#teImgClose').onclick = close;
  modal.querySelector('#teImgCancel').onclick = close;
  modal.addEventListener('click', e => { if (e.target === modal) close(); });

  // (dev0716) Live source sniff — retitle the modal and reveal the video
  // options as soon as what's typed/pasted looks like a media file, so the
  // form tells the user what it is about to insert before they commit.
  function syncKind() {
    const raw = (modal.querySelector('#teImgSrc').value || '').trim();
    let isVid = teIsVideoUrl(raw);
    if (!isVid && raw && !/^https?:\/\//i.test(raw)) {
      const row = teMlRows().find(r => r && String(r.UID) === raw);
      if (row && row.link) isVid = teIsVideoUrl(row.link);
    }
    modal.querySelector('#teImgVidOpts').style.display = isVid ? 'block' : 'none';
    modal.querySelector('#teImgTitle').textContent =
      (isVid ? '🎬 ' : '🖼 ') + (isEdit ? 'Edit ' : 'Insert ') + (isVid ? 'video' : 'image');
    const ins = modal.querySelector('#teImgInsert');
    ins.textContent = isEdit ? 'Replace' : (isVid ? 'Insert video' : 'Insert');
  }

  function doInsert() {
    const srcRaw = modal.querySelector('#teImgSrc').value;
    let size  = (modal.querySelector('input[name="teImgSize"]:checked')  || {}).value || 'medium';
    // (dev0733) "% of line" carries its value in the dropdown beside the radio.
    if (size === 'pct') size = modal.querySelector('#teImgPct').value || '33%';
    const align = (modal.querySelector('input[name="teImgAlign"]:checked') || {}).value || 'center';
    const caption = (modal.querySelector('#teImgCaption').value || '').trim();
    const r = resolveSrc(srcRaw);
    if (r.error) {
      modal.querySelector('#teImgErr').textContent = r.error;
      return;
    }
    const vopts = {
      controls: modal.querySelector('#teVidControls').checked,
      autoplay: modal.querySelector('#teVidAutoplay').checked,
      loop:     modal.querySelector('#teVidLoop').checked,
      muted:    modal.querySelector('#teVidMuted').checked,
      startopen: modal.querySelector('#teVidStartOpen').checked,   // (dev1267)
    };
    const noGap   = modal.querySelector('#teImgNoGap').checked;
    const capSize = (modal.querySelector('input[name="teImgCapSize"]:checked') || {}).value || 'small';
    const capAlign = (modal.querySelector('input[name="teImgCapAlign"]:checked') || {}).value || 'center';
    const html = buildHtml(r.url, size, align, caption, r.kind, vopts, noGap, capSize, capAlign);
    close();
    if (typeof onInsert === 'function') onInsert(html);
  }
  modal.querySelector('#teImgInsert').onclick = doInsert;
  // (dev0733) Touching the % dropdown selects the % radio — otherwise picking a
  // percentage while "Medium" is still checked silently does nothing.
  modal.querySelector('#teImgPct').addEventListener('change', () => {
    const r = modal.querySelector('input[name="teImgSize"][value="pct"]');
    if (r) r.checked = true;
  });
  modal.querySelector('#teImgSrc').addEventListener('input', syncKind);
  modal.querySelector('#teImgSrc').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); doInsert(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  syncKind();

  // Esc anywhere on the modal closes
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      document.removeEventListener('keydown', onKey, true);
      close();
    }
  }
  document.addEventListener('keydown', onKey, true);

  // Wire caption paste button
  modal.querySelector('#teImgCaptionPaste').onclick = async () => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) modal.querySelector('#teImgCaption').value = t;
    } catch (_e) {}
  };

  // Auto-focus source; if empty and clipboard holds a URL, pre-fill it
  setTimeout(async () => {
    const srcInput = modal.querySelector('#teImgSrc');
    if (!srcInput.value) {
      try {
        const t = (await navigator.clipboard.readText()).trim();
        if (/^https?:\/\//i.test(t)) { srcInput.value = t; syncKind(); }
      } catch (_e) {}
    }
    srcInput.focus();
  }, 30);
}

// (zip0136) Inspect an existing <img> in the editor and open the image
// modal pre-filled with its current settings, so the user can resize,
// re-align, or replace the source. On Replace, the original <img> (or its
// wrapping centered-figure <div>) is removed and the new HTML inserted at
// that position.
function teEditImage(img) {
  // (dev0716) <video> is edited through the same modal — it carries the same
  // width/float markup, so every readback below applies unchanged.
  if (!img || (img.tagName !== 'IMG' && img.tagName !== 'VIDEO')) return;
  const isVid = img.tagName === 'VIDEO';

  // Recover settings from the inline style we wrote in buildHtml.
  // src: try the data-source-uid attribute first (TODO if added later);
  //      fall back to img.src.
  const src = img.getAttribute('src') || '';

  // Map the current width back to a Size choice — a named px bucket, or the
  // literal percentage (dev0733), so re-opening the modal shows what it has.
  // An unrecognised width (hand-edited, pasted) falls back to medium.
  // In the captioned/floated form the media is width:100% inside a wrapper that
  // carries the real width — read the wrapper in that case, not the 100%.
  const ownW = (img.style.width || '').trim();
  const wrapEl = img.closest && img.closest('div[style*="width"]');
  const size = teWidthToSize((ownW === '100%' && wrapEl && wrapEl.style.width) || ownW);

  // Alignment: left-floated images have float:left; right-floated have
  // float:right; centered ones live inside a wrapping <div style="text-align:center">.
  let align = 'center';
  const float = (img.style.float || '').trim();
  if (float === 'left')  align = 'left';
  if (float === 'right') align = 'right';

  // Identify the node we'll replace. For centered images that's the
  // wrapping div; for floated images it's the img itself.
  const wrapper = img.parentElement;
  const isCenteredWrap = wrapper && wrapper.tagName === 'DIV'
    && /text-align\s*:\s*center/i.test(wrapper.getAttribute('style') || '');
  const replaceTarget = isCenteredWrap ? wrapper : img;

  // If the source is a UID-resolved URL (i.e. matches some row.link),
  // pre-fill the source field with the UID rather than the raw URL.
  let displaySrc = src;
  if (typeof data !== 'undefined' && Array.isArray(data)) {
    const row = data.find(r => r && r.link === src);
    if (row && row.UID !== undefined) displaySrc = String(row.UID);
  }

  teShowImageModal((html) => {
    // Replace the old node with a temp marker, then insert HTML at the
    // marker position via execCommand to preserve undo history.
    const marker = document.createElement('span');
    marker.id = 'te-img-replace-marker';
    replaceTarget.parentNode.replaceChild(marker, replaceTarget);

    // Place caret at the marker so insertHTML lands here
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNode(marker);
    sel.removeAllRanges();
    sel.addRange(range);

    document.getElementById('teEditor').focus();
    document.execCommand('insertHTML', false, html);

    // Marker should be replaced by insertHTML, but tidy up if not
    const stale = document.getElementById('te-img-replace-marker');
    if (stale) stale.remove();
  }, { src: displaySrc, size: size, align: align,
       noGap: align !== 'center' && !teFloatHasGap(img.style),
       video: isVid ? { controls: img.hasAttribute('controls'),
                        autoplay: img.hasAttribute('autoplay'),
                        loop:     img.hasAttribute('loop'),
                        muted:    img.hasAttribute('muted'),
                        startopen: img.hasAttribute('data-startopen') } : null });
}

// (zip0134) Slide preview: render the saved-or-current ftext at full screen
// the way it appears when clicked from the Grid. Closes via R-to-L swipe,
// Esc, or click outside.
function textEditorPreviewSlide(htmlOverride, xsOpts) {
  // (dev1266) xsOpts (from xe2.js): { seg, onClose }. seg = how many ══
  // dividers sit before the Xe cursor, so Xs opens on the section being worked
  // on. onClose(seg) is called on every way out (Esc, swipe, ✕, outside click)
  // with the divider count of the page left showing, so Xe can go there.
  xsOpts = xsOpts || {};
  // (dev0620) Optional htmlOverride so the v2 editor (xe2.js) can reuse this
  // Xs preview — v2 has no #teEditor, it passes its live serialized ftext.
  let rawHtml;
  if (typeof htmlOverride === 'string') {
    rawHtml = htmlOverride.trim();
  } else {
    const editor = document.getElementById('teEditor');
    if (!editor) return;
    // Use the live editor content (not the saved row) so user can preview
    // unsaved changes.
    rawHtml = editor.innerHTML.trim();
  }
  // (zip0168) Linkify URLs at render time so old ftext also displays
  // clickable links, even if the editor's HTML was plain text URLs.
  const html = (typeof renderFtext === 'function') ? renderFtext(rawHtml) : rawHtml;
  // Reuse the slide rendering style from gridOpenFullscreen.
  const old = document.getElementById('teSlideOverlay');
  if (old) old.remove();
  const ov = document.createElement('div');
  ov.id = 'teSlideOverlay';
  ov.style.cssText = 'position:fixed;inset:0;z-index:36000;background:#0a0a1a;'
    + 'display:flex;align-items:center;justify-content:center;padding:40px;';
  ov.innerHTML = `
    <style>#teSlideContent a { color: #5bf; }
      #teSlideContent table{border-collapse:collapse;margin:12px 0;max-width:100%;}
      #teSlideContent th,#teSlideContent td{border:1px solid #999;padding:6px 10px;text-align:left;vertical-align:top;}
      #teSlideContent th{font-weight:bold;}
      #teSlideContent h1,#teSlideContent h2,#teSlideContent h3,#teSlideContent h4,#teSlideContent h5,#teSlideContent h6{font-weight:bold;margin:0 0 8px;}
      #teSlideContent h1{font-size:2em;} #teSlideContent h2{font-size:1.5em;} #teSlideContent h3{font-size:1.25em;} #teSlideContent h4{font-size:1.1em;color:#adf;} #teSlideContent h5{font-size:1em;color:#bdf;} #teSlideContent h6{font-size:0.9em;color:#cdf;}
      #teSlideContent hr{border:none;border-top:2px solid #4a5a7a;margin:16px 0;height:0;}
      #teSlideContent small{font-size:0.8em;opacity:0.85;}
      /* (dev0591) Details under a centered summary: shrink the block to its
         content width and center it so the body left-aligns under the ▼ arrow
         (the summary keeps its inline text-align:center). */
      #teSlideContent details:has(> summary[style*="center"]){width:fit-content;max-width:100%;margin:8px auto;text-align:left;}
      /* (dev0619) Slide-wide text color wins over the h3–h6 tint ladder above,
         matching Xe/G — only when the .te-slide wrapper has an explicit color. */
      #teSlideContent .te-slide[style*="color:"] :is(h1,h2,h3,h4,h5,h6){color:inherit;}</style>
    <div id="teSlideTopBar" style="position:absolute;top:0;left:0;right:0;height:64px;
         display:flex;align-items:center;justify-content:space-between;
         padding:0 16px;background:#3a4d75;border-bottom:2px solid #6af;">
      <span id="teSlideHint" style="font-family:monospace;font-size:13px;color:#cde;">
        ← Swipe on this bar to go back · Esc to go back
      </span>
      <div style="display:flex;gap:8px;align-items:center;">
        <!-- (dev0902) Tick-box view control. Hidden unless this slide
             actually carries boxes, so it never clutters an ordinary
             preview. Cycles off → shown → ticked-only; core.js owns both
             the labels and the CSS classes that do the work. -->
        <button id="teSlideCbMode" style="display:none;background:rgba(0,40,80,0.45);border:1px solid #6af;color:#9cf;
                padding:4px 12px;border-radius:4px;cursor:pointer;font-family:monospace;font-size:12px;"
                title="Show or hide the quiz/review tick boxes on this slide. Third press leaves only the lines you have ticked. Clicking a box here ticks it in the editor behind, so it is saved with the slide.">
          &#9744; Boxes
        </button>
        <button id="teSlideshowFromSlide" style="background:rgba(80,40,0,0.45);border:1px solid #fc8;color:#fc8;
                padding:4px 12px;border-radius:4px;cursor:pointer;font-family:monospace;font-size:12px;"
                title="Play embedded images as a full-window slideshow (5s/slide, click or Esc to exit).">
          ▶▶ Slideshow
        </button>
        <button id="teSlideClose" style="background:#1a1a2e;border:1px solid #555;color:#aaa;
                padding:4px 10px;border-radius:4px;cursor:pointer;font-family:monospace;">
          ✕ Close
        </button>
      </div>
    </div>
    <!-- (dev0734) 1200px is now --sal-prose-w-slide (index.html :root), the
         Xs half of the shared prose-width pair with the landing greeting's
         --sal-prose-w. Same value as before; named so the two can converge. -->
    <div id="teSlideContent" style="max-width:var(--sal-prose-w-slide,1200px);width:100%;color:#fff;
                font-family:sans-serif;font-size:24px;line-height:1.6;
                background:#0a0a1a;padding:40px 60px;border-radius:8px;
                max-height:90vh;overflow-y:auto;margin-top:64px;"></div>
  `;
  document.body.appendChild(ov);

  // (dev0617) Xs shows ONE section per page — split at each top-level <hr>
  // (same splitter as the 1a grid cell and the fullscreen viewer) instead of
  // the whole document with separator lines. →/← page through sections.
  const _segMap = [];
  const _sects = (typeof window._salSplitSections === 'function')
    ? window._salSplitSections(html, _segMap) : [html];
  let _sIdx = 0;
  // (dev1266) Start on the cursor's section. A segment past a HideFromHere cut
  // is not in the map: land on the last page.
  if (typeof xsOpts.seg === 'number' && xsOpts.seg > 0) {
    const m = _segMap[xsOpts.seg];
    _sIdx = Math.min(typeof m === 'number' ? m : _sects.length - 1, _sects.length - 1);
  }
  const _startIdx = _sIdx;
  const _content = ov.querySelector('#teSlideContent');
  const _hint = ov.querySelector('#teSlideHint');

  // (dev0624) A section whose ENTIRE content is a cell designation ("1a"…"5e",
  // "1L", "1P"…"3P") or "G" doesn't render as text — it opens that cell's row
  // in the V fullscreen viewer (or the whole grid for "G") while Xs stays the
  // key owner: ←/→ still page sections (this overlay's capture handler was
  // registered before vpKeyHandler, so its stopImmediatePropagation wins), Esc
  // closes everything back to Xe. Returns 'G', a canonical cell string, or null.
  function _sectCellSpec(sectHtml) {
    const tmp = document.createElement('div');
    tmp.innerHTML = sectHtml || '';
    if (tmp.querySelector('img,video,iframe,hr,table')) return null; // media = not a bare designation
    const t = (tmp.textContent || '').replace(/[ ​]/g, ' ').trim();
    if (/^g$/i.test(t)) return 'G';
    if (t.length === 2 && /[1-9]/.test(t[0]) && /[a-iPL]/i.test(t[1])) {
      const c2 = t[1];
      return t[0] + (/[pl]/i.test(c2) ? c2.toUpperCase() : c2.toLowerCase());
    }
    return null;
  }
  let _cellMode = null;      // null | 'cell' | 'grid'
  let _cellObserver = null;  // watches for the viewer being closed by its own UI
  // (dev0627) The viewer/grid live INSIDE #rotateWrap, which is position:fixed
  // and therefore its own stacking context — no z-index in there can ever beat
  // the body-level Xe overlays (35000). The dev0626 z-boost was trapped; the
  // editor overlay itself must vanish while the designation cell is up.
  let _cellHiddenEditor = null;
  function _hideEditorOverlay() {
    const eo = document.getElementById('xe2Overlay') || _textEditorOverlay;
    if (eo) { _cellHiddenEditor = eo; eo.style.visibility = 'hidden'; }
  }
  function _unhideEditorOverlay() {
    if (_cellHiddenEditor) { _cellHiddenEditor.style.visibility = ''; _cellHiddenEditor = null; }
  }
  function _leaveCellMode() {
    if (_cellObserver) { _cellObserver.disconnect(); _cellObserver = null; }
    if (_cellMode === 'cell') {
      if (typeof vpClose === 'function') { try { vpClose(); } catch (_) {} }
      const fs = document.getElementById('gridFullscreen');
      if (fs) fs.style.zIndex = '';   // (dev0626) drop the above-Xe boost
    } else if (_cellMode === 'grid') {
      // NOT gridClose() — that calls textEditorClose() and would kill Xe under us.
      if (typeof gridCleanupPlayers === 'function') { try { gridCleanupPlayers(); } catch (_) {} }
      const go = document.getElementById('gridOverlay');
      if (go) { go.style.display = 'none'; go.style.zIndex = ''; }
    }
    _cellMode = null;
    _unhideEditorOverlay();
    ov.style.display = 'flex';
  }
  // If the viewer/grid is dismissed by its own UI (swipe-close, ✕), un-hide Xs
  // so the user isn't left staring at a blank screen with no overlay.
  function _watchExternalClose(el, expectShown) {
    if (!el || typeof MutationObserver !== 'function') return;
    _cellObserver = new MutationObserver(() => {
      if (_cellMode && el.style.display !== expectShown) _leaveCellMode();
    });
    _cellObserver.observe(el, { attributes: true, attributeFilter: ['style'] });
  }
  function _enterCellMode(spec) {
    if (spec === 'G') {
      if (typeof gridShow !== 'function') return false;
      ov.style.display = 'none';
      _hideEditorOverlay();
      _cellMode = 'grid';
      gridShow();
      // (dev0626) G ships at z-index 28000 — UNDER the Xe overlay (35000), so
      // hiding Xs just exposed Xe. Boost above Xe/Xs while the slide owns it.
      const go = document.getElementById('gridOverlay');
      if (go) go.style.zIndex = '36200';
      _watchExternalClose(go, 'grid');
      return true;
    }
    const row = (typeof getRowByCellForGrid === 'function') ? getRowByCellForGrid(spec) : null;
    if (!row) {
      if (typeof toast === 'function') toast('No row in cell ' + spec, 1400);
      return false;
    }
    if (typeof gridOpenFullscreen !== 'function') return false;
    ov.style.display = 'none';
    _hideEditorOverlay();
    _cellMode = 'cell';
    gridOpenFullscreen(row);
    // (dev0626) Same stacking fix as G: the V viewer ships at 28500, below the
    // Xe overlay (35000) — without the boost the "fullscreen cell" was Xe.
    const fs = document.getElementById('gridFullscreen');
    if (fs) fs.style.zIndex = '36200';
    _watchExternalClose(fs, 'flex');
    return true;
  }
  function _showSect() {
    _leaveCellMode();
    // (dev0636) Canonical matcher now lives in grid.js (window._salSectCellSpec)
    // so vp.js applies the identical rule in Gu; local fn kept as fallback.
    const spec = (typeof window._salSectCellSpec === 'function')
      ? window._salSectCellSpec(_sects[_sIdx]) : _sectCellSpec(_sects[_sIdx]);
    if (spec && _enterCellMode(spec)) return;
    _content.innerHTML = _sects[_sIdx] || '';
    _content.scrollTop = 0;
    if (_media) _media.startOnOpen();   // (dev1267) Start-on-open videos, zoom back to 1x
    if (_hint && _sects.length > 1) {
      _hint.textContent = 'Page ' + (_sIdx + 1) + '/' + _sects.length
        + ' · → next · ← prev · Esc / swipe ← on this bar to go back';
    }
  }

  function close() {
    _leaveCellMode();   // (dev0624) tear down a designation-cell viewer / grid too
    if (_media) { _media.destroy(); _media = null; }   // (dev1267)
    document.removeEventListener('keydown', onKey, true);
    // (dev0638) drop the floating page/exit buttons (body-level, not in ov)
    const _nb = document.getElementById('teSlideNavBtns');
    if (_nb) _nb.remove();
    // (dev0902) hand the tick write-back back to whoever had it
    window._salCbApply = _cbPrevApply;
    ov.remove();
    // (dev1266) Back in Xe: if a different page was showing, hand Xe the
    // first divider-segment of that page. Same page = leave the cursor alone.
    if (typeof xsOpts.onClose === 'function' && _sIdx !== _startIdx) {
      const k = _segMap.lastIndexOf(_sIdx);   // empties before a page map to it too; the last one is the page itself
      if (k >= 0) { try { xsOpts.onClose(k); } catch (_) {} }
    }
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      close();
      return;
    }
    // (dev0626) Space = next slide (like →). Intercepted even over a
    // designation-cell viewer — Xs paging wins over V's play/pause there,
    // matching the arrow rule.
    // (dev1267) Space plays / pauses the page's video when it has one; on a page
    // without video it still turns the page.
    if (e.key === ' ' && !_cellMode && _media && _media.toggle()) {
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    if (_sects.length > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === ' ')) {
      e.preventDefault(); e.stopImmediatePropagation();
      _page(e.key === 'ArrowLeft' ? -1 : 1);
    }
  }
  // (dev0638) Shared pager — used by onKey above and the floating ‹ › buttons.
  function _page(dir) {
    if (_sects.length < 2) return;
    const ni = _sIdx + dir;
    if (ni < 0 || ni >= _sects.length) {
      if (typeof toast === 'function') toast(dir > 0 ? 'Last page' : 'First page', 900);
      return;
    }
    _sIdx = ni;
    _showSect();
  }
  // (dev0624) Register BEFORE the first _showSect: if the opening section is a
  // cell designation, gridOpenFullscreen registers vpKeyHandler at document
  // capture, and same-phase order is registration order — ours must be first
  // so ←/→/Esc stay slide navigation while a designation cell is fullscreen.
  document.addEventListener('keydown', onKey, true);
  // (dev1267) Video click/Space play-pause, Start on open, hold/pinch magnify,
  // volume swipe on a video, swipe left/right pages (grid.js _salSlideMedia).
  let _media = (typeof window._salSlideMedia === 'function')
    ? window._salSlideMedia(_content, { page: (d) => _page(d) }) : null;
  _showSect();
  // (dev0638) Floating ‹ › page buttons + red ✕ — the same affordance V's
  // sectioned viewer got in dev0637/38, so Xs (the desktop/dev path) pages by
  // mouse too. Body-level, NOT inside ov, at z 36400: above ov AND above a
  // designation cell's boosted V viewer (36200), so paging/exit stay clickable
  // while a media page is up. close() removes the holder.
  const _navHolder = document.createElement('div');
  _navHolder.id = 'teSlideNavBtns';
  _navHolder.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:36400;';
  (function _buildNavBtns() {
    const mk = (txt, side, topCss, extra) => {
      const b = document.createElement('button');
      b.textContent = txt;
      b.style.cssText = 'position:absolute;top:' + topCss + ';' + side + ':10px;'
        + 'transform:translateY(-50%);pointer-events:auto;width:46px;height:46px;'
        + 'border-radius:50%;border:1px solid rgba(255,255,255,0.35);'
        + 'background:rgba(0,0,0,0.45);color:#fff;font-size:26px;line-height:1;'
        + 'cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;'
        + (extra || '');
      b.addEventListener('pointerdown', e => e.stopPropagation());
      _navHolder.appendChild(b);
      return b;
    };
    if (_sects.length > 1) {
      mk('‹', 'left',  '50%').addEventListener('click', e => { e.stopPropagation(); _page(-1); });
      mk('›', 'right', '50%').addEventListener('click', e => { e.stopPropagation(); _page(1); });
    }
    mk('✕', 'right', 'calc(50% + 58px)',
      'background:rgba(60,0,0,0.65);border-color:#f44;color:#f88;font-size:20px;')
      .addEventListener('click', e => { e.stopPropagation(); close(); });
    document.body.appendChild(_navHolder);
  })();
  // (dev0902) TICK BOXES in the preview.
  //
  // Clicks are already handled — core.js's delegated .te-cb listener is on the
  // document and this preview is a plain div in it (unlike the V reader, which
  // is a srcdoc iframe and has to be wired separately). What this adds is the
  // WRITE-BACK: the preview renders _api.getFtext(), so the Nth box on screen
  // is the Nth checkBox node in the live document, and a tick made here goes
  // straight into the editor — where autosave persists it like any other edit.
  // Without this the tick would look right and be gone on Esc.
  const _cbBtn = ov.querySelector('#teSlideCbMode');
  let _cbMode = 'off';
  if (_cbBtn && typeof window._salCbHasBoxes === 'function' && window._salCbHasBoxes(html)) {
    _cbBtn.style.display = '';
    const paintCb = () => {
      const L = window._SAL_CB_LABELS || {};
      _cbBtn.textContent = L[_cbMode] || '\u2610 Boxes';
      if (typeof window._salCbSetMode === 'function') window._salCbSetMode(_content, _cbMode);
    };
    _cbBtn.onclick = () => {
      _cbMode = (typeof window._salCbNextMode === 'function')
        ? window._salCbNextMode(_cbMode) : 'on';
      paintCb();
    };
    paintCb();
  }
  // Owner hook: set while this preview is up, restored on close so a later
  // V reader is not left writing into a closed editor.
  const _cbPrevApply = window._salCbApply;
  window._salCbApply = function (idx, checked) {
    if (window.XE2 && typeof window.XE2.setCheckboxByIndex === 'function') {
      return window.XE2.setCheckboxByIndex(idx, checked);
    }
    return false;
  };

  ov.querySelector('#teSlideClose').onclick = close;
  // (zip0228) Slideshow button on the Xs top bar — plays images from the
  // ftext currently being previewed. stopPropagation so the overlay's
  // outside-click handler doesn't fire and close Xs underneath.
  const ssBtn = ov.querySelector('#teSlideshowFromSlide');
  if (ssBtn) {
    ssBtn.onclick = (e) => {
      e.stopPropagation();
      // (dev0241) Close Xs before opening the slideshow so it doesn't sit
      // behind the slideshow overlay.
      if (typeof close === 'function') close();
      if (typeof slideshowOpen === 'function') slideshowOpen(rawHtml);
    };
  }
  // Click outside content closes
  ov.addEventListener('click', e => { if (e.target === ov) close(); });

  // (zip0161) R→L swipe on the top bar (only) closes Xs, returning to Xe.
  // Using the top bar instead of the whole overlay avoids accidental dismissal
  // while scrolling the slide content.
  // (zip0174) Updated to use rotateXY so swipe direction is correct in
  // CSS-rotated portrait mode on phones.
  const topBar = ov.querySelector('#teSlideTopBar');
  let sStart = null;
  topBar.addEventListener('pointerdown', e => {
    const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    sStart = { x: _p.x, y: _p.y, t: Date.now() };
  });
  topBar.addEventListener('pointerup', e => {
    if (!sStart) return;
    const _p = window.rotateXY ? window.rotateXY(e) : { x: e.clientX, y: e.clientY };
    const dx = _p.x - sStart.x;
    const dy = _p.y - sStart.y;
    const ms = Date.now() - sStart.t;
    sStart = null;
    if (dx < -40 && Math.abs(dy) < Math.abs(dx) && ms < 800) close();
  });
  topBar.addEventListener('pointercancel', () => { sStart = null; });
}

function textEditorClose() {
  // (dev0590) If the Xe v2 overlay is open, tear it down too — external closers
  // (gridClose, Escape-nav) call textEditorClose and must close either editor.
  if (window.XE2 && document.getElementById('xe2Overlay')) { try { window.XE2.close(); } catch (_) {} }
  // (dev0572) Cancel any pending type-autosave so it can't fire against a
  // torn-down editor / the next row opened after this one.
  clearTimeout(window._teAutosaveTimer);
  // (zip0183) Remember the last Xe row so, after teardown, T's focus lands on
  // the row that was open (even after it re-sorts, below).
  const _closedRow = _textEditorRow;
  if (_textEditorOverlay) {
    const ed = _textEditorOverlay.querySelector('#teEditor');
    if (ed && ed._teHandleObserver) { ed._teHandleObserver.disconnect(); ed._teHandleObserver = null; }
    _textEditorOverlay.remove();
    _textEditorOverlay = null;
  }
  const style = document.getElementById('teStyles');
  if (style) style.remove();
  _textEditorCell = null;
  _textEditorRow = null;
  // (dev0573) Repaint T so its ftext/DateModified columns show this session's
  // edits — save() writes data+disk but never re-renders the table, which made
  // Xe's autosave look broken from T. One render per close is cheap; when the
  // grid is on top the repaint is invisible but harmless.
  // (dev0625) Also re-run buildSort() FIRST: an Xe edit stamps row.DateModified,
  // but render() alone reuses the stale sortedIdx, so in a DateModified-sorted
  // view ("LastModOnTop") the just-edited row kept its old position while showing
  // a newer timestamp — which read as "the modification date isn't updating."
  // Every other data mutation (insertRow/deleteRow/inline cell edits) already
  // does buildSort()+render(); Xe's close was the odd one out. Re-focus AFTER the
  // re-sort so the edited row is highlighted at its new spot (e.g. jumped to top).
  if (typeof buildSort === 'function') { try { buildSort(); } catch (_) {} }
  if (_closedRow && typeof window._setFocusToRow === 'function') {
    try { window._setFocusToRow(_closedRow); } catch (_) {}
  }
  if (typeof render === 'function') { try { render(); } catch (_) {} }
}

function gridClose() {
  // (dev0374/0385/0387/0460) Halt the whole moving-cells family — conveyor, both
  // fly variants and the perimeter waterfall. (dev0706) The list moved to
  // collection.js's _gmStopAll so this and _returnToMenuFromGrid (boot.js, the
  // user-mode way out) share one stop; a fifth engine only has to be added there.
  if (typeof window._gmStopAll === 'function') window._gmStopAll();
  gridCleanupPlayers();
  gridClearCut();
  gridHideContextMenu();
  window._gridBufPanelClose?.();    // (dev0674) sticky clean-playback card
  window._gmModesClose?.();      // (dev0705/0844) MODES card
  window._gmHeavyCardClose?.();     // (dev0800) "run it anyway?" card
  textEditorClose();
  document.getElementById('gridOverlay').style.display = 'none';
  document.getElementById('gridFullscreen').style.display = 'none';
  buildTable(); // Refresh table to show any cell swaps
}
