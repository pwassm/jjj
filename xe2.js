// ══════════════════════════════════════════════════════════════════════════════
// XE v2 — schema-based text-slide editor (TipTap / ProseMirror)
// ──────────────────────────────────────────────────────────────────────────────
// Replaces Xe's contenteditable+execCommand base (xe.js) with a schema editor
// where <details> is a first-class node and structure cannot be corrupted
// (the dev0243/0341/0587/0589 whack-a-mole class becomes non-representable).
//
// LOAD ORDER: xe2-bundle.js (vendored TipTap IIFE → window.XE2Lib) must load
// BEFORE this file. This module is inert unless window.XE2Lib is present — that
// is the single biggest cause of an unwanted v1 session, so the bailout below
// is loud (see gridOpenTextEditor's _xeWarnV1Fallback in xe.js).
// (dev0756) v2 is the only selectable editor: no localStorage flag, no v1
// button. ?xe2=0 forces one page load of v1 and nothing more.
//
// ftext stays HTML. Serialization keeps the exact current shape
// (<details><summary>..</summary>..blocks..</details>, <hr>, .te-slide wrapper)
// so G (grid.js _gridSectionSetup) and Xs (innerHTML consumers) are unaffected.
// It hooks the SAME globals v1 uses to persist: save(), gridUpdateCell(),
// toast(), isoNow(), render(), _setFocusToRow(). See memory:
// project_xe_editor_rebuild.
// ══════════════════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var L = window.XE2Lib;
  if (!L) {
    // (dev0756) Record WHY, so gridOpenTextEditor can name it in the on-screen
    // warning instead of dropping into v1 with only a console line nobody reads.
    window.XE2_LOAD_ERROR = 'xe2-bundle.js did not load (window.XE2Lib missing)';
    console.error('[xe2] ' + window.XE2_LOAD_ERROR + ' — Xe v2 unavailable, edits will fall back to v1.');
    return;
  }

  var Editor = L.Editor, Node = L.Node, Mark = L.Mark, mergeAttributes = L.mergeAttributes;
  var StarterKit = L.StarterKit, Image = L.Image, Underline = L.Underline, Link = L.Link;
  var Table = L.Table, TableRow = L.TableRow, TableCell = L.TableCell, TableHeader = L.TableHeader;

  // ══ SCHEMA ══════════════════════════════════════════════════════════════════
  // <details> as summary + block+ DIRECTLY (no wrapper div) so output HTML is
  // byte-compatible with the current ftext format.
  // (dev0730) The title carries a SIZE. A <summary> holds inline content only —
  // a heading node can never live inside it — so H1/H2/H3, P and A+/A− were
  // silent no-ops on a collapsible's title while they resized every body line.
  // The level lives on this node as an attribute instead and serializes to the
  // exact markup v1 wrote (<summary><h1 style="margin:0;display:inline">…), so
  // every render context (G, Xs, the fullscreen reader) sizes it with the CSS it
  // already has, and a v1-authored title parses back into the attribute rather
  // than being flattened to plain text on the next autosave.
  var _SUM_H = ':scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6';

  // (dev1061) SMALL TEXT. A line (paragraph) or a collapsible's title can sit
  // BELOW the normal size, at one of these fractions of it, stored as an inline
  // em font-size on that block. em, not px: every context multiplies it by its
  // own base (Xe 18px, V's reader up to 25px, G's scaled thumbnail), so a step
  // is the same PROPORTION everywhere and no render CSS had to learn about it.
  // Only these values parse back in. Any other font-size on a <p> — pasted junk,
  // v1's px sizes — is dropped on load exactly as before.
  var SMALL_SIZES = [0.5, 0.6, 0.7, 0.8, 0.9];
  function _parseSmallEm(el) {
    var m = /^\s*(0?\.\d+)em\s*$/.exec((el && el.style && el.style.fontSize) || '');
    if (!m) return null;
    var v = Math.round(parseFloat(m[1]) * 100) / 100;
    return SMALL_SIZES.indexOf(v) >= 0 ? v : null;
  }
  function _renderSmallEm(attrs) {
    return attrs.fontSize ? { style: 'font-size: ' + attrs.fontSize + 'em' } : {};
  }

  var DetailsSummary = Node.create({
    name: 'detailsSummary',
    content: 'inline*',
    defining: true,
    isolating: true,
    addAttributes: function () {
      return {
        level: {
          default: 0,             // 0 = plain title; 1-6 = that heading size
          parseHTML: function (el) {
            var h = el.querySelector(_SUM_H);
            return h ? Number(h.tagName.slice(1)) : 0;
          },
          renderHTML: function () { return {}; },   // composed in renderHTML below
        },
        // (dev1061) A title below normal size (level 0 only; a heading level
        // and a small size never coexist — see _rungAttrsForSummary).
        fontSize: { default: null, parseHTML: _parseSmallEm, renderHTML: _renderSmallEm },
      };
    },
    parseHTML: function () {
      return [{
        tag: 'summary',
        // Title text comes from INSIDE the heading when there is one.
        contentElement: function (el) { return el.querySelector(_SUM_H) || el; },
      }];
    },
    renderHTML: function (p) {
      var lv = p.node && p.node.attrs ? p.node.attrs.level : 0;
      var attrs = mergeAttributes(p.HTMLAttributes);
      // margin:0;display:inline keeps the title on the ▶ marker's line — a block
      // heading wraps below the inside-positioned marker (index.html dev0588).
      if (lv >= 1 && lv <= 6) return ['summary', attrs, ['h' + lv, { style: 'margin:0;display:inline' }, 0]];
      return ['summary', attrs, 0];
    },
  });

  var Details = Node.create({
    name: 'details',
    group: 'block',
    content: 'detailsSummary block+',
    defining: true,
    isolating: true,
    addAttributes: function () {
      return {
        // (dev0883) READ from the HTML, never WRITTEN back to it. Open/closed
        // is an EDITOR state, not a property of the slide: expanding a block to
        // read or edit it is the only way anyone ever opens one here, and the
        // ▼ All / ▶ All buttons promise in their tooltips that they act "HERE,
        // in the editor". Serialising it broke that promise — a card whose
        // whole point is that you try to remember before you look shipped with
        // every answer already showing.
        //
        // Nothing is lost by never writing it: the reader has a Show all
        // button (dev0882), and an author-placed ▼▼ icon (dev0763) opens
        // everything on a tap. Rows that already carry 'open' keep it until
        // they are next saved from Xe, at which point they close.
        open: {
          default: false,
          parseHTML: function (el) { return el.hasAttribute('open'); },
          renderHTML: function () { return {}; },
        },
      };
    },
    parseHTML: function () { return [{ tag: 'details' }]; },
    renderHTML: function (p) { return ['details', mergeAttributes(p.HTMLAttributes), 0]; },
    // (dev0714) The EDITOR shows a plain <div class="xe2-details"> stand-in, not
    // a real <details>. Chrome's native <details> is built on an internal
    // shadow/slot tree, and native mouse selection (drag, shift+click) refuses
    // to CROSS from one slotted child to the next — so highlighting two body
    // lines inside a collapsible clamped to the first line, which made [[2]]
    // nesting unreachable. A div has no slots; selection behaves normally.
    // Saved ftext is unaffected: serialize() → getHTML() uses renderHTML above,
    // so real <details> still goes to disk. Open/closed never relied on the
    // native toggle anyway (dev0623 suppresses it; the open attr + CSS do the
    // work), the attribute is mirrored onto the div for the same selectors.
    addNodeView: function () {
      return function (props) {
        var dom = document.createElement('div');
        dom.className = 'xe2-details';
        if (props.node.attrs.open) dom.setAttribute('open', '');
        return {
          dom: dom,
          contentDOM: dom,
          update: function (node) {
            if (node.type.name !== 'details') return false;
            if (node.attrs.open) dom.setAttribute('open', '');
            else dom.removeAttribute('open');
            return true;
          },
          // Our own open-attr writes above would otherwise be reported back to
          // ProseMirror as DOM drift and trigger a re-parse.
          ignoreMutation: function (m) { return m.type === 'attributes'; },
        };
      };
    },
  });

  // <small> as a mark (StarterKit has no small).
  var Small = Mark.create({
    name: 'small',
    parseHTML: function () { return [{ tag: 'small' }]; },
    renderHTML: function (p) { return ['small', mergeAttributes(p.HTMLAttributes), 0]; },
  });

  // (dev1204) Superscript, subscript, highlight and a text COLOUR on a few words,
  // as marks. A headless pass over every saved text showed these were the only
  // things a save still dropped: 122 <sup> in two rows (m², CO₂ footnotes), five
  // <mark>, and eight coloured <span>/<font>. Colour keeps the colour ONLY — a
  // span's font-size is still dropped on purpose (a size belongs to the line).
  function _tagMark(name, tag) {
    return Mark.create({
      name: name,
      parseHTML: function () { return [{ tag: tag }]; },
      renderHTML: function (p) { return [tag, mergeAttributes(p.HTMLAttributes), 0]; },
    });
  }
  var Sup = _tagMark('sup', 'sup'), Sub = _tagMark('sub', 'sub'), Highlight = _tagMark('highlight', 'mark');
  var TextColor = Mark.create({
    name: 'textColor',
    addAttributes: function () {
      return {
        color: {
          default: null,
          parseHTML: function (el) { return (el.style && el.style.color) || el.getAttribute('color') || null; },
          renderHTML: function (a) { return a.color ? { style: 'color: ' + a.color } : {}; },
        },
      };
    },
    parseHTML: function () {
      return [
        { tag: 'span', getAttrs: function (el) { return (el.style && el.style.color) ? {} : false; } },
        { tag: 'font[color]' },
      ];
    },
    renderHTML: function (p) { return ['span', mergeAttributes(p.HTMLAttributes), 0]; },
  });
  // (dev1263) The blue triangle's own colour. Not inclusive, so letters typed
  // right after a triangle (even after clicking back there) stay the normal
  // colour; with plain textColor the blue spread onto the following words.
  var TriColor = Mark.create({
    name: 'triColor',
    inclusive: false,
    priority: 1100,
    parseHTML: function () { return [{ tag: 'span[data-tri]' }]; },
    renderHTML: function () { return ['span', { 'data-tri': '', style: 'color: #66aaff' }, 0]; },
  });

  // (dev1204) A <video>/<audio> written as <video><source src="…"></video> has no
  // src attribute of its own; without this it came through as a clip with no file.
  function _mediaSrc(el) {
    var s = el.getAttribute('src');
    if (s) return s;
    var c = el.querySelector('source[src]');
    return c ? c.getAttribute('src') : null;
  }

  // Image that PRESERVES the inline style (float/width/margin) ftext uses for
  // sizing + alignment. Default extension-image drops all of it.
  // (dev0630) INLINE (see buildExtensions .configure) so it lives INSIDE a
  // paragraph exactly as ftext stores it (<p><img …></p>). As a block node it
  // couldn't sit in a paragraph, so on load ProseMirror hoisted/mangled every
  // inserted image — the editor diverged from Xs (which renders the raw HTML).
  // Inline also makes a single click select the image (NodeSelection → blue
  // outline) and lets text be typed before/after it and wrap around a float.
  var StyledImage = Image.extend({
    addAttributes: function () {
      var parent = this.parent ? this.parent() : {};
      return Object.assign({}, parent, {
        style: {
          default: null,
          parseHTML: function (el) { return el.getAttribute('style'); },
          renderHTML: function (attrs) { return attrs.style ? { style: attrs.style } : {}; },
        },
        uid: _uidAttr(),   // (dev1274)
      });
    },
  });

  // (dev1274) data-uid: the ml.json row a slot's clip/picture was pasted from
  // (Ctrl+V of a UID in a slot plays the row's link but keeps its UID). Absent
  // everywhere else, so existing rows serialize exactly as before.
  function _uidAttr() {
    return {
      default: null,
      parseHTML: function (el) { return el.getAttribute('data-uid'); },
      renderHTML: function (attrs) { return attrs.uid ? { 'data-uid': attrs.uid } : {}; },
    };
  }

  // (dev0716) DIRECT-FILE VIDEO (<video src="…mp4">) as a first-class node.
  // The 🖼 modal can now emit one (xe.js buildHtml, kind==='video'). Without a
  // schema node ProseMirror would drop the tag on the way in AND on the way out
  // — i.e. opening any slide that already contained a <video> and letting it
  // autosave would DELETE the video. Inline + atom for the same reasons as
  // StyledImage (dev0630): ftext stores media inside a paragraph, one click
  // selects it, and text can wrap around a float.
  var Video = Node.create({
    name: 'video',
    group: 'inline',
    inline: true,
    atom: true,
    draggable: true,
    addAttributes: function () {
      function boolAttr(name) {
        return {
          default: false,
          parseHTML: function (el) { return el.hasAttribute(name); },
          renderHTML: function (attrs) { var o = {}; if (attrs[name]) o[name] = name; return o; },
        };
      }
      return {
        src:    { default: null, parseHTML: _mediaSrc },
        style:  { default: null,
                  parseHTML: function (el) { return el.getAttribute('style'); },
                  renderHTML: function (attrs) { return attrs.style ? { style: attrs.style } : {}; } },
        poster: { default: null },
        preload:{ default: null },
        controls: boolAttr('controls'),
        autoplay: boolAttr('autoplay'),
        loop:     boolAttr('loop'),
        muted:    boolAttr('muted'),
        playsinline: boolAttr('playsinline'),
        // (dev1267) "Start on open" — kept as data-startopen, or the first
        // autosave would drop it (a tag/attr with no schema place is deleted).
        startopen: { default: false,
                     parseHTML: function (el) { return el.hasAttribute('data-startopen'); },
                     renderHTML: function (attrs) { return attrs.startopen ? { 'data-startopen': '1' } : {}; } },
        // (dev1274) The row a clip came from when a UID was pasted into a slot.
        uid: _uidAttr(),
      };
    },
    parseHTML: function () { return [{ tag: 'video' }]; },
    renderHTML: function (p) { return ['video', mergeAttributes(p.HTMLAttributes)]; },
  });

  // (dev1204) <audio> — same reason as Video and Iframe: no row holds one today,
  // but a tag with no schema node is deleted by the first autosave after it
  // arrives. The editor does not offer inserting one; it only has to carry it.
  var Audio = Node.create({
    name: 'audio',
    group: 'inline',
    inline: true,
    atom: true,
    draggable: true,
    addAttributes: function () {
      function boolAttr(name) {
        return {
          default: false,
          parseHTML: function (el) { return el.hasAttribute(name); },
          renderHTML: function (attrs) { var o = {}; if (attrs[name]) o[name] = name; return o; },
        };
      }
      return {
        src:    { default: null, parseHTML: _mediaSrc },
        style:  { default: null,
                  parseHTML: function (el) { return el.getAttribute('style'); },
                  renderHTML: function (attrs) { return attrs.style ? { style: attrs.style } : {}; } },
        preload:{ default: null },
        controls: boolAttr('controls'),
        autoplay: boolAttr('autoplay'),
        loop:     boolAttr('loop'),
        muted:    boolAttr('muted'),
      };
    },
    parseHTML: function () { return [{ tag: 'audio' }]; },
    renderHTML: function (p) { return ['audio', mergeAttributes(p.HTMLAttributes)]; },
  });

  // (dev0731) EMBEDDED FRAME (<iframe>) — same reasoning as Video above, found
  // the hard way: a headless round-trip of all 702 ftext rows showed UID 989
  // (a pasted article) losing ALL TEN of its embeds, because a tag with no
  // schema node is dropped on the way in AND on the way out. Opening such a row
  // and letting it autosave DELETED the embeds. Attributes are passed through
  // verbatim rather than modelled — the editor doesn't offer inserting one, it
  // only has to carry what is already there without damaging it.
  var Iframe = Node.create({
    name: 'iframe',
    group: 'inline',
    inline: true,
    atom: true,
    draggable: true,
    addAttributes: function () {
      var attrs = {};
      ['src', 'style', 'width', 'height', 'frameborder', 'scrolling', 'allow',
       'referrerpolicy', 'loading', 'title', 'name', 'sandbox', 'srcdoc'].forEach(function (a) {
        attrs[a] = {
          default: null,
          parseHTML: function (el) { return el.getAttribute(a); },
          renderHTML: function (v) { var o = {}; if (v[a] != null) o[a] = v[a]; return o; },
        };
      });
      attrs.allowfullscreen = {
        default: false,
        parseHTML: function (el) { return el.hasAttribute('allowfullscreen'); },
        renderHTML: function (v) { return v.allowfullscreen ? { allowfullscreen: 'allowfullscreen' } : {}; },
      };
      return attrs;
    },
    parseHTML: function () { return [{ tag: 'iframe' }]; },
    renderHTML: function (p) { return ['iframe', mergeAttributes(p.HTMLAttributes)]; },
  });

  // (dev0620) Slide SECTION wrapper — <div class="te-slide" style="color:..;
  // background:..">. In v1 ONE wrapper spanned the whole ftext; here it is a
  // first-class block node, so each ══(hr)-delimited section can carry its OWN
  // colors. grid.js _salSplitSections + _gridThumbApplySlideColors and the
  // dev0619 [style*="color:"] CSS already tolerate per-section wrappers.
  var SlideSection = Node.create({
    name: 'slideSection',
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes: function () {
      return {
        color: {
          default: '',
          parseHTML: function (el) { return el.style.color || ''; },
          renderHTML: function () { return {}; }, // composed in node renderHTML
        },
        background: {
          default: '',
          parseHTML: function (el) { return el.style.background || el.style.backgroundColor || ''; },
          renderHTML: function () { return {}; },
        },
        // (dev0632) side-margin "fit" level — stored as inline padding-left/right
        // (%) so Xs/G/fullscreen render it with zero extra code.
        pad: {
          default: '',
          parseHTML: function (el) { return el.style.paddingLeft || ''; },
          renderHTML: function () { return {}; },
        },
      };
    },
    parseHTML: function () { return [{ tag: 'div.te-slide' }]; },
    renderHTML: function (p) {
      var a = p.node.attrs, css = '';
      if (a.color) css += 'color: ' + a.color + '; ';
      if (a.background) css += 'background: ' + a.background + '; ';
      if (a.pad) css += 'padding-left: ' + a.pad + '; padding-right: ' + a.pad + ';';
      var attrs = { 'class': 'te-slide' };
      if (css) attrs.style = css.trim();
      return ['div', mergeAttributes(p.HTMLAttributes, attrs), 0];
    },
  });

  // (dev0622) Generic styled <div> block — v1's image modal emits centered /
  // captioned images as <div style="text-align:center..."><img>..<div>caption
  // </div></div>, and many saved rows contain them. Without a node for it the
  // schema UNWRAPPED those divs on save (centering + caption style lost).
  // .te-slide divs are excluded (SlideSection owns those).
  var StyledDiv = Node.create({
    name: 'styledDiv',
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes: function () {
      return {
        style: {
          default: null,
          parseHTML: function (el) { return el.getAttribute('style'); },
          renderHTML: function (attrs) { return attrs.style ? { style: attrs.style } : {}; },
        },
        // (dev0779) The te-slot class preservation added in dev0770 is gone with
        // the placeholder it existed for. No class survives here again, which is
        // what keeps a pasted web page's framework classes out of ftext.
        // (dev1031) …except `te-media`, the 🖼 modal's own picture+caption
        // wrapper (index.html zeroes the <p> margins inside it). Only that one
        // name is kept, so pasted framework classes are still dropped.
        media: {
          default: false,
          parseHTML: function (el) { return !!(el.classList && el.classList.contains('te-media')); },
          renderHTML: function (attrs) { return attrs.media ? { 'class': 'te-media' } : {}; },
        },
        // (dev1044) The SLOT FRAME (▯▯▯ button): `te-frame` on the row, `te-fslot`
        // on each cell. Kept for the same reason as te-media: the class is how
        // the editor knows a row is a frame (slots survive a cut, a pasted clip
        // fills its slot) and how the New tab sizes it.
        slots: {
          default: false,
          parseHTML: function (el) { return !!(el.classList && el.classList.contains('te-frame')); },
          renderHTML: function (attrs) { return attrs.slots ? { 'class': 'te-frame' } : {}; },
        },
        slot: {
          default: false,
          parseHTML: function (el) { return !!(el.classList && el.classList.contains('te-fslot')); },
          renderHTML: function (attrs) { return attrs.slot ? { 'class': 'te-fslot' } : {}; },
        },
        // (dev1274) A slot shows the UID of the clip in it (Xe only, via CSS
        // attr()). Kept in step with the clip by _slotAppend; read only on a
        // te-fslot, so a pasted page's data-uid divs don't carry one in.
        uid: {
          default: null,
          parseHTML: function (el) { return (el.classList && el.classList.contains('te-fslot')) ? el.getAttribute('data-uid') : null; },
          renderHTML: function (attrs) { return attrs.uid ? { 'data-uid': attrs.uid } : {}; },
        },
      };
    },
    parseHTML: function () {
      return [{
        tag: 'div[style]',
        getAttrs: function (el) {
          if (el.classList && (el.classList.contains('te-slide') || el.classList.contains('te-cut'))) return false;
          return { style: el.getAttribute('style'), media: el.classList.contains('te-media') };
        },
      }];
    },
    renderHTML: function (p) { return ['div', mergeAttributes(p.HTMLAttributes), 0]; },
  });

  // (dev0623) v1 ⊘ Hide markup — <div class="te-cut"> is hidden in every render
  // context (.te-cut{display:none!important} in index.html + the vp iframe) but
  // kept as notes. Without this node the schema UNWRAPPED it on save, i.e. a
  // v2 save would have UN-hidden old parked text.
  // (dev0712) `below` = this block is a CUT LINE, not a hidden block: nothing
  // from here down renders (core.js _salApplyCutBelow). An EMPTY te-cut written
  // before this change is read as one — it hid nothing by itself, so a marker is
  // all it can ever have been — and is re-saved with the explicit class.
  var TeCut = Node.create({
    name: 'teCut',
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes: function () {
      return {
        below: {
          default: false,
          parseHTML: function (el) {
            if (el.classList && el.classList.contains('te-cut-below')) return true;
            return !(el.textContent || '').trim()
              && !el.querySelector('img,video,iframe,audio,svg,table,details,hr');
          },
          renderHTML: function () { return {}; },   // class composed below
        },
      };
    },
    parseHTML: function () { return [{ tag: 'div.te-cut' }]; },
    renderHTML: function (p) {
      return ['div', mergeAttributes(p.HTMLAttributes, {
        'class': p.node.attrs.below ? 'te-cut te-cut-below' : 'te-cut',
      }), 0];
    },
  });

  // (dev0763) ▼▼ / ▶▶ — an expand-all / collapse-all control the author places
  // IN the text. An inline atom: the reader taps it and every collapsible in
  // that slide opens or shuts (core.js _salXAllToggle). The glyphs are two
  // plain triangles overlapped by CSS, not ⏬/⏩, which Android paints as
  // colour emoji. Without this schema node the span would not survive a save.
  var XAll = Node.create({
    name: 'xAll',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: function () {
      return {
        mode: {
          default: 'open',
          parseHTML: function (el) { return el.getAttribute('data-xall') === 'close' ? 'close' : 'open'; },
          renderHTML: function (attrs) { return { 'data-xall': attrs.mode === 'close' ? 'close' : 'open' }; },
        },
      };
    },
    parseHTML: function () { return [{ tag: 'span[data-xall]' }]; },
    renderHTML: function (p) {
      return ['span', mergeAttributes(p.HTMLAttributes, { 'class': 'te-xall' }),
              p.node.attrs.mode === 'close' ? '▶▶' : '▼▼'];
    },
  });

  // (dev0902) TICK BOX — the blue quiz flag and the red review flag an author
  // drops at the START of a line. An inline atom, exactly like XAll above and
  // for the same reason: without a schema node the span is invisible to
  // ProseMirror, dropped on the way IN and on the way OUT, so opening a slide
  // that already had boxes and letting autosave fire would delete every one.
  //
  // The glyph is the node's rendered TEXT rather than CSS content, so a render
  // context that never got the stylesheet still shows a box (core.js's
  // .te-cb block explains the whole contract). An atom has no content, so the
  // parser ignores what is inside the span and never doubles it.
  var CB_GLYPH = { q: ['☐', '☑'], r: ['☐', '☒'] };
  function _cbGlyph(kind, checked) { return CB_GLYPH[kind === 'r' ? 'r' : 'q'][checked ? 1 : 0]; }

  var CheckBox = Node.create({
    name: 'checkBox',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: function () {
      return {
        kind: {
          default: 'q',
          parseHTML: function (el) { return el.getAttribute('data-cb') === 'r' ? 'r' : 'q'; },
          renderHTML: function (attrs) { return { 'data-cb': attrs.kind === 'r' ? 'r' : 'q' }; },
        },
        checked: {
          default: false,
          parseHTML: function (el) { return el.getAttribute('data-checked') === '1'; },
          renderHTML: function (attrs) { return attrs.checked ? { 'data-checked': '1' } : {}; },
        },
      };
    },
    parseHTML: function () { return [{ tag: 'span[data-cb]' }]; },
    renderHTML: function (p) {
      return ['span', mergeAttributes(p.HTMLAttributes, { 'class': 'te-cb' }),
              _cbGlyph(p.node.attrs.kind, p.node.attrs.checked)];
    },
    // Unlike the ▼▼ icon, a box is not inert in the editor: clicking it TICKS
    // it. Ticking is the entire job of the thing, and doing it here (rather than
    // only on the rendered slide) is what lets a pass through a card's notes be
    // one screen of work. mousedown, not click, so the caret never lands inside
    // the atom first; removing a box is the same toolbar button that made it.
    addNodeView: function () {
      return function (props) {
        var cur = props.node;
        var dom = document.createElement('span');
        function paint() {
          dom.className = 'te-cb';
          dom.setAttribute('data-cb', cur.attrs.kind === 'r' ? 'r' : 'q');
          if (cur.attrs.checked) dom.setAttribute('data-checked', '1');
          else dom.removeAttribute('data-checked');
          dom.textContent = _cbGlyph(cur.attrs.kind, cur.attrs.checked);
          dom.title = (cur.attrs.kind === 'r' ? 'Review flag' : 'Quiz flag')
                    + ' — click to ' + (cur.attrs.checked ? 'untick' : 'tick');
        }
        paint();
        dom.addEventListener('mousedown', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var pos = (typeof props.getPos === 'function') ? props.getPos() : null;
          if (typeof pos !== 'number') return;
          var ed = props.editor;
          try {
            ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, null,
              { kind: cur.attrs.kind, checked: !cur.attrs.checked }));
          } catch (e) { console.warn('[xe2] tick failed', e); }
        });
        return {
          dom: dom,
          update: function (node) {
            if (node.type.name !== 'checkBox') return false;
            cur = node; paint(); return true;
          },
          // Our own attribute/text writes above are not DOM drift.
          ignoreMutation: function () { return true; },
        };
      };
    },
  });

  // (dev0632) text-align as a first-class attribute on paragraphs/headings —
  // the vendored bundle has no TextAlign extension, so a minimal global attr
  // serializes to style="text-align:…" (what Xs/G already render).
  var TextAlignAttr = L.Extension.create({
    name: 'xe2TextAlign',
    addGlobalAttributes: function () {
      return [{
        types: ['paragraph', 'heading'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: function (el) { return el.style.textAlign || null; },
            renderHTML: function (attrs) { return attrs.textAlign ? { style: 'text-align: ' + attrs.textAlign } : {}; },
          },
        },
      }];
    },
  });

  // (dev1061) The small sizes, on paragraphs only (above normal is headings).
  // Merges with text-align into one style attribute: "text-align: center;
  // font-size: 0.6em".
  var FontSizeAttr = L.Extension.create({
    name: 'xe2FontSize',
    addGlobalAttributes: function () {
      return [{
        types: ['paragraph'],
        attributes: {
          fontSize: { default: null, parseHTML: _parseSmallEm, renderHTML: _renderSmallEm },
        },
      }];
    },
  });

  function buildExtensions() {
    return [
      StarterKit,
      TextAlignAttr,
      FontSizeAttr,
      DetailsSummary, Details, Small, SlideSection, StyledDiv, TeCut, XAll,
      Sup, Sub, Highlight, TextColor, TriColor,   // (dev1204) (dev1263 TriColor)
      CheckBox,
      Underline,
      // (dev0851) allowBase64: TipTap's Image parses with
      // `img[src]:not([src^="data:"])` by default, so a data: image was
      // invisible to the schema — dropped on the way IN and on the way OUT,
      // i.e. opening any slide holding one and letting autosave fire DELETED
      // it. Same class of bug as the missing <video>/<iframe> nodes above.
      // Cards themselves link to R2, but an exported card .html pasted back in
      // carries base64, and this makes that survivable rather than destructive.
      StyledImage.configure({ inline: true, allowBase64: true }),
      Video,
      Audio,
      Iframe,
      Link.configure({ openOnClick: false, autolink: false }),
      Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
    ];
  }

  // (dev0620) The .te-slide wrapper is now a schema node (SlideSection above),
  // so ftext goes into TipTap verbatim — a legacy whole-doc wrapper parses as
  // one section and serializes back byte-identically. parseFtext/serialize kept
  // as exported names for the headless round-trip tests.
  function parseFtext(raw) { return { inner: raw || '', slide: null }; }

  // (dev0740) An empty TipTap document serializes to '<p></p>', never ''. So
  // opening a row with no ftext, touching nothing and letting the ~1s autosave
  // run wrote '<p></p>' onto a field that had been genuinely empty — a row that
  // now counts as "has ftext" everywhere downstream, purely because someone
  // looked at it. Collapse an empty document back to the empty string.
  //
  // '' and not `delete`: core.js's ftext-loss guard treats an ABSENT ftext as
  // "in-memory copy was stripped, restore it from disk" and would put the
  // '<p></p>' straight back. It leaves '' alone as a deliberate clear, which is
  // exactly what this is.
  function _isBlankDoc(html) {
    if (!html) return true;
    var s = String(html);
    if (!s.trim()) return true;
    var d = document.createElement('div');
    d.innerHTML = s;
    // Anything with no text of its own still counts as content — a slide that
    // is one image, one video or a divider must never serialize to empty.
    if (d.querySelector('img,video,audio,iframe,hr,table,details,svg,embed,object,source')) {
      return false;
    }
    return (d.textContent || '').replace(/[ ​]/g, ' ').trim() === '';
  }

  function serialize(editor) {
    var html = editor.getHTML();
    return _isBlankDoc(html) ? '' : html;
  }

  // (dev0628) PASTE SANITIZER — v1 parity (xe.js paste listener → core.js
  // _sanitizePastedHtml). v2 had NO paste handling, so a rich web paste went
  // into ProseMirror RAW: every framework <div style="--ricos-…"> matched the
  // StyledDiv rule and the whole styled-div soup became the document (UID1778's
  // Wix article pasted as junk that displayed as one un-deletable image).
  // <details> pastes (internal block copies) bypass the sanitizer — the schema
  // owns that structure — losing only HTML comments, same as v1.
  // (dev0754) Chrome's clipboard serializer leaks the <details> element's OWN
  // shadow-DOM plumbing — <slot id="details-content" pseudo="details-content"> —
  // when a selection is copied off a RENDERED slide (Xs / the greeting page),
  // where details is a real element. The schema has no idea what a <slot> is,
  // so a pasted block kept that alien skeleton: media inside it couldn't be
  // deleted or re-sized (the Greeting_working breakage). Unwrap every slot,
  // keeping its children.
  function _stripSlotWrappers(html) {
    if (!/<slot[\s>]/i.test(html)) return html;
    var d = document.createElement('div');
    d.innerHTML = html;
    var s;
    while ((s = d.querySelector('slot'))) {
      while (s.firstChild) s.parentNode.insertBefore(s.firstChild, s);
      s.remove();
    }
    return d.innerHTML;
  }

  function _transformPastedHTML(html) {
    if (!html) return html;
    // (dev0630) INTERNAL copy — a block cut/copied out of THIS editor. PM's own
    // clipboard serializer tags it data-pm-slice; the schema round-trips those
    // nodes verbatim (details / te-slide colors preserved, already clean), so
    // pass it through untouched. This is the ONLY case that skips the sanitizer.
    if (/data-pm-slice/i.test(html)) return html;
    html = _stripSlotWrappers(html);
    // Everything else is a FOREIGN paste (web page, v1 copy). ALWAYS sanitize.
    // The old rule bypassed sanitizing for ANY paste containing a <details>
    // anywhere — but PMC/NCBI pages carry <details> sections, so a whole article
    // paste went in raw and its inline styles leaked (UID1782's reddish italic
    // "Introduction" = a surviving <p style="color:#a66;font-style:italic;">).
    // The sanitizer KEEPS <details>/<summary> tags, it only strips junk
    // styles/attrs, so pasted collapsibles still come in as structure.
    if (typeof window._sanitizePastedHtml === 'function') {
      var clean = window._sanitizePastedHtml(html);
      if (clean && clean.trim()) return clean;
    }
    return html;
  }

  // (dev1168) A PLAIN-TEXT paste never reaches _transformPastedHTML, so literal
  // <em>…</em> typed into AI-written text went in as visible tags (UID 2727). Only
  // when such tags are present, send it down the HTML path, where the sanitizer's
  // _literalTagsToReal turns them into real formatting. pasteHTML gets no event, so
  // its nested handlePaste sees no clipboardData and returns false (no recursion).
  // Tiptap's **bold** paste rule still runs: pasteHTML marks the paste the same way.
  function _handlePlainPasteLiteralTags(view, event) {
    var cd = event && event.clipboardData;
    if (!cd || cd.getData('text/html')) return false;
    var text = cd.getData('text/plain');
    if (!text || !/<\/?(?:em|i|b|strong|entity)>/i.test(text)) return false;
    if (view.state.selection.$from.parent.type.spec.code) return false;
    var esc = document.createElement('div');
    var html = text.split(/(?:\r\n?|\n)+/).filter(Boolean).map(function (line) {
      esc.textContent = line;
      return '<p>' + esc.innerHTML + '</p>';
    }).join('');
    view.pasteHTML(html);
    return true;
  }

  // (dev0732) A <video muted> only STARTS muted when an HTML PARSER built it.
  // Verified in this Chrome: innerHTML'd `<video muted>` → .muted === true, but
  // createElement + setAttribute('muted') → .muted === FALSE (the content
  // attribute maps to defaultMuted, and only the parser copies that into the
  // live muted property). Xs / the grid / the greeting page all render ftext
  // through innerHTML, so Muted works there — but ProseMirror builds the
  // editor's DOM with createElement, so the very same video autoplayed WITH
  // SOUND inside Xe. Re-assert the property on the element itself.
  function _forceMutedVideos(el) {
    if (!el || !el.querySelectorAll) return;
    var vids = el.querySelectorAll('video[muted],video[autoplay]');
    for (var i = 0; i < vids.length; i++) {
      if (!vids[i].muted) { vids[i].defaultMuted = true; vids[i].muted = true; }
    }
  }

  // (dev1204) PASTE A PICTURE'S ADDRESS, GET THE PICTURE. On an EMPTY line, a
  // clipboard that is nothing but the web address of an image or a video file
  // goes in as that picture/clip (400px, A+/A− or 🖼 to change it) instead of as
  // a line of address text. Anywhere else — mid-sentence, on a line with words,
  // over a selection — it pastes as text exactly as before, and so does 📋T.
  function _handleMediaUrlPaste(editor, view, event) {
    var cd = event && event.clipboardData;
    if (!cd || !editor) return false;
    var text = (cd.getData('text/plain') || '').trim();
    if (text.length > 2000 || !/^https?:\/\/\S+$/i.test(text)) return false;
    var sel = view.state.selection, par = sel.$from.parent;
    if (!sel.empty || par.type.name !== 'paragraph' || par.content.size) return false;
    var bare = text.split(/[?#]/)[0];
    var isVid = (typeof window.teIsVideoUrl === 'function')
      ? !!window.teIsVideoUrl(text) : /\.(mp4|webm|ogv|mov|m4v)$/i.test(bare);
    var isImg = /\.(jpe?g|png|gif|webp|avif)$/i.test(bare);
    if (!isVid && !isImg) return false;
    var q = text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    var css = 'max-width:100%;width:400px;border-radius:4px;';
    try {
      editor.chain().focus().insertContent(isVid
        ? '<video src="' + q + '" style="' + css + '" controls playsinline preload="metadata"></video>'
        : '<img src="' + q + '" style="' + css + '" alt="">').run();
    } catch (e) { return false; }
    event.preventDefault();
    _toast('Pasted as a ' + (isVid ? 'clip' : 'picture') + ' — click it, then A+ / A− to resize');
    return true;
  }

  // (dev1274) Ctrl+V OF A UID INTO AN EMPTY FRAME SLOT. The clipboard is just a
  // row number and the caret sits in a slot with no clip yet: the row's link
  // goes in as the clip (it plays when clicked: controls, no autoplay) or the
  // picture, with the UID kept on it as data-uid. Anywhere else a number pastes
  // as text, as before.
  function _handleSlotUidPaste(editor, view, event) {
    var cd = event && event.clipboardData;
    if (!cd || !editor) return false;
    var uid = (cd.getData('text/plain') || '').trim();
    if (!/^\d+(\.\d+)?$/.test(uid)) return false;
    var sel = view.state.selection;
    var $f = sel.$from, cell = null, cellPos = null;
    for (var d = $f.depth; d >= 1; d--) { if (_isSlotCell($f.node(d))) { cell = $f.node(d); cellPos = $f.before(d); break; } }
    if (!cell) return false;
    // (dev1275) A slot that already has a clip: the UID SWAPS it (caret
    // anywhere in the slot, or the clip clicked). The caption stays.
    var old = null, oldPos = null;
    cell.descendants(function (c, p) {
      if (!old && /^(image|video|iframe)$/.test(c.type.name)) { old = c; oldPos = cellPos + 1 + p; }
      return !old;
    });
    if (!old && (!sel.empty || sel.$from.parent.type.name !== 'paragraph')) return false;
    if (old) {
      // Only with the clip clicked, or the caret on the clip's own line or an
      // empty line. A number pasted into caption words stays text.
      var par = sel.$from.parent, onClipLine = false;
      if (sel.empty && par.type.name === 'paragraph') {
        par.forEach(function (c) { if (c === old) onClipLine = true; });
        if (!par.content.size) onClipLine = true;
      }
      if (!sel.node && !onClipLine) return false;
    }
    event.preventDefault();
    var rows = (typeof window.teMlRows === 'function') ? window.teMlRows() : [];
    var row = null;
    for (var i = 0; i < rows.length; i++) { if (rows[i] && String(rows[i].UID) === uid) { row = rows[i]; break; } }
    if (!row) { _toast('No row with UID ' + uid + ' in this tab (' + rows.length + ' rows loaded)'); return true; }
    var link = String(row.link || '').trim();
    var bare = link.split(/[?#]/)[0];
    var isVid = (typeof window.teIsVideoUrl === 'function') ? !!window.teIsVideoUrl(link) : /\.(mp4|webm|ogv|mov|m4v)$/i.test(bare);
    var isImg = /\.(jpe?g|png|gif|webp|avif)$/i.test(bare);
    if (!isVid && !isImg) {
      _toast('UID ' + uid + ' is not a video or picture file, so it cannot go in a slot (YouTube/Vimeo pages can\'t play here)');
      return true;
    }
    if (old) {
      try {
        var sc = view.state.schema;
        var nn = isVid
          ? sc.nodes.video.create({ src: link, uid: uid, style: 'width:100%;', controls: true, playsinline: true, preload: 'metadata' })
          : sc.nodes.image.create({ src: link, uid: uid, style: 'width:100%;', alt: '' });
        if (old.type.name === 'iframe' || !old.isInline) { _toast('This slot holds an embed; cut it out first, then paste the UID'); return true; }
        view.dispatch(view.state.tr.replaceWith(oldPos, oldPos + old.nodeSize, nn).scrollIntoView());
        editor.commands.focus();
      } catch (e) { _toast('Could not swap in UID ' + uid); return true; }
      _toast('Slot now holds UID ' + uid + (old.attrs.uid ? ' (was ' + old.attrs.uid + ')' : ''));
      return true;
    }
    var q = link.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    try {
      editor.chain().focus().insertContent(isVid
        ? '<video src="' + q + '" data-uid="' + uid + '" style="width:100%;" controls playsinline preload="metadata"></video>'
        : '<img src="' + q + '" data-uid="' + uid + '" style="width:100%;" alt="">').run();
    } catch (e) { _toast('Could not paste UID ' + uid); return true; }
    _toast('UID ' + uid + ' in the slot. Enter after it, then type, for a caption');
    return true;
  }

  function createEditor(element, raw, opts) {
    opts = opts || {};
    var editor = null;
    editor = new Editor({
      element: element,
      extensions: buildExtensions(),
      content: raw || '',
      editable: opts.editable !== false,
      editorProps: Object.assign({
        transformPastedHTML: _transformPastedHTML,
        handlePaste: function (view, event) {
          return _handleMediaUrlPaste(editor, view, event) || _handleSlotUidPaste(editor, view, event) ||
            _handlePlainPasteLiteralTags(view, event);
        },
      }, opts.editorProps),
    });
    _addSlotKeeper(editor);   // (dev1044)
    // Once for the initial render, then after every doc change — ProseMirror
    // re-creates the <video> element whenever the node is touched (inserting,
    // dragging, or re-editing it through the 🖼 modal), and each new one arrives
    // unmuted again.
    _forceMutedVideos(element);
    editor.on('create', function () { _forceMutedVideos(element); });
    editor.on('update', function () { _forceMutedVideos(element); });
    // (dev0771) IN THE EDITOR, a click on a link EDITS it. Link.configure sets
    // openOnClick:false, so until now clicking one did nothing at all — which is
    // what "inert" meant. Following a link is the reader's job (Xs, the landing
    // page, the V slide); here the useful action is "let me change this".
    // Selects the whole link first, so a new label replaces the old text rather
    // than being dropped inside it.
    element.addEventListener('click', function (e) {
      var a = (e.target && e.target.closest) ? e.target.closest('a[href]') : null;
      if (!a || !element.contains(a)) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        var pos = editor.view.posAtDOM(a, 0);
        editor.chain().focus().setTextSelection(pos + 1).extendMarkRange('link').run();
      } catch (_) { editor.commands.focus(); }
      setLink(editor);
    }, true);
    if (opts.onUpdate) editor.on('update', opts.onUpdate);
    return {
      editor: editor,
      slide: null,
      getFtext: function () { return serialize(editor); },
    };
  }

  // ══ FLAG ════════════════════════════════════════════════════════════════════
  // (dev0620) v2 is now the DEFAULT editor.
  // (dev0756) v2 is now the ONLY editor you can choose. The old opt-out was
  // localStorage 'xe2'='0', written by a `v1` button that sat between ✕ Close and
  // ✓ Save in the v2 header — one misclick disabled v2 PERMANENTLY for that
  // browser, and nothing on screen said so. That is how dev0755's ctxt edit ended
  // up in v1. The localStorage key is now ignored entirely (and any stale '0' left
  // over from that button is actively cleared below); the only remaining escape
  // hatch is a deliberate ?xe2=0 in the URL, which lasts exactly one page load.
  function isEnabled() {
    try {
      if (/[?&]xe2=0(&|$)/.test(location.search)) return false;
    } catch (e) {}
    return true;
  }
  // Retired — v1 is no longer selectable. Kept as no-op stubs because they were
  // published on window.XE2 and may be muscle-memory in the console.
  function enable() { console.log('[xe2] v2 is always on — nothing to enable'); }
  function disable() { console.warn('[xe2] XE2.disable() is retired — v1 is not selectable. Use ?xe2=0 for a one-shot fallback.'); }

  // (dev0756) Scrub the retired opt-out key. isEnabled() already ignores it, but
  // leaving a stale 'xe2'='0' in localStorage would keep confusing anyone who
  // inspects it looking for "why am I in v1".
  try { if (localStorage.getItem('xe2') !== null) localStorage.removeItem('xe2'); } catch (e) {}

  // ══ EDITOR OVERLAY ══════════════════════════════════════════════════════════
  var _api = null;      // { editor, slide, getFtext }
  var _row = null, _cell = null, _field = 'ftext';
  // (dev1148) Set when the record is not an ml.json/c.json row — D's Facts boxes
  // open a TAG here. { onSave(html) → false on failure, onClose() }.
  var _ext = null;
  var _saveTimer = null;
  // (dev1204) What this session has done to the record, so a save can be
  // skipped when there is nothing to save, and undone when there is.
  var _dirty = false;       // something was typed/changed since open
  var _wrote = false;       // a save of this session reached the record
  var _lossHold = false;    // the open-time check found something the editor can't keep
  var _openRaw = '';        // the field exactly as it was when the editor opened
  var _openMeta = null;     // { mod, vid, hadVid } — DateModified / VidRange at open

  function nowIso() { return (typeof window.isoNow === 'function') ? window.isoNow() : new Date().toISOString(); }

  function stampSaved(warn) {
    var el = document.getElementById('xe2Saved');
    if (!el) return;
    el.style.color = warn ? '#f77' : '#6d8';
    el.textContent = warn || ('✓ autosaved ' + new Date().toTimeString().slice(0, 8));
  }

  // (dev1204) OPEN-TIME LOSS CHECK. The schema drops whatever it has no node
  // for, silently, and the first autosave then writes the loss to disk — the
  // route by which <video>, <iframe>, data: images, te-cut and tick boxes were
  // each lost once before getting a node of their own. Compare what the field
  // holds with what the editor would write back, BEFORE anything is saved:
  // every picture, clip, frame, table, collapsible and every character of text
  // must still be there. Returns a list of what is missing, or null.
  // DOMParser documents are inert — nothing in them is fetched or run.
  var _LOSS_TAGS = [['img[src]', 'picture'], ['video', 'video'], ['audio', 'audio clip'],
    ['iframe', 'embedded frame'], ['svg', 'drawing (svg)'], ['table', 'table'],
    ['details', 'collapsible'], ['object,embed', 'embedded object'], ['canvas', 'canvas'],
    ['math', 'formula'], ['input,select,textarea,button,form', 'form control']];
  function _lossReport(raw, out, field) {
    if (!raw || !String(raw).trim()) return null;
    if (field === 'ftext' && /^\s*[\[{]/.test(raw)) {
      try {
        JSON.parse(raw);
        return ['this is quiz DATA (JSON), not slide text — editing it here would break the quiz'];
      } catch (e) { /* not JSON after all */ }
    }
    var a, b;
    try {
      var P = new DOMParser();
      a = P.parseFromString('<body>' + raw + '</body>', 'text/html').body;
      b = P.parseFromString('<body>' + (out || '') + '</body>', 'text/html').body;
    } catch (e) { return null; }
    if (!a || !b) return null;
    var lost = [];
    _LOSS_TAGS.forEach(function (t) {
      var d = a.querySelectorAll(t[0]).length - b.querySelectorAll(t[0]).length;
      if (d > 0) lost.push(d + ' ' + t[1] + (d === 1 ? '' : 's'));
    });
    function txt(el) {
      var junk = el.querySelectorAll('script,style');
      for (var i = 0; i < junk.length; i++) junk[i].remove();
      return (el.textContent || '').replace(/[\s ​-‍﻿]+/g, '').length;
    }
    var dt = txt(a) - txt(b);
    if (dt > 0) lost.push(dt + ' character' + (dt === 1 ? '' : 's') + ' of text');
    return lost.length ? lost : null;
  }

  function _showLossBar(ov, lost) {
    var tb = ov.querySelector('#xe2Toolbar');
    if (!tb) return;
    var bar = document.createElement('div');
    bar.id = 'xe2LossBar';
    bar.style.cssText = 'background:#5c2b30;border-bottom:2px solid #f66;color:#fdd;padding:10px 14px;font-size:13px;line-height:1.45;';
    var msg = document.createElement('div');
    msg.textContent = '⚠ NOTHING IS BEING SAVED. This editor cannot keep everything in this text — saving from here would drop: '
      + lost.join(', ') + '.';
    var row = document.createElement('div');
    row.style.cssText = 'margin-top:8px;display:flex;gap:8px;';
    var leave = document.createElement('button');
    leave.className = 'xe2-btn'; leave.textContent = '✕ Close, leave it untouched';
    leave.onclick = function () { close(); };
    var go = document.createElement('button');
    go.className = 'xe2-btn'; go.style.cssText = 'border-color:#f66;color:#fbb;';
    go.textContent = 'Edit anyway (lose those)';
    go.onclick = function () {
      _lossHold = false;
      bar.remove();
      if (_dirty) { clearTimeout(_saveTimer); _saveTimer = setTimeout(function () { doSave(); }, 1000); }
    };
    row.appendChild(leave); row.appendChild(go);
    bar.appendChild(msg); bar.appendChild(row);
    tb.parentNode.insertBefore(bar, tb);
  }

  // Write current editor HTML to the row + persist to disk (no close).
  // (dev0773) TWO KINDS OF ROW, TWO FILES, and until now only one writer was
  // ever called. window.save() writes ML.JSON from `data`; c.json is written
  // ONLY by collection.js cSaveToFile(). So editing a CONFIG row's ctxt here
  // updated the in-memory _cData row, stamped "✓ autosaved", toasted "✓ Saved
  // ctxt" — and wrote nothing to c.json. The edit reached disk only if some
  // LATER C-screen action happened to call cSaveToFile in the same session;
  // a hard reload first (exactly what "check the live site" invites) silently
  // discarded it. That is how the Intro's video-of-the-day marker vanished
  // three times in a row while every editor step verified clean.
  //
  // A config row is one with a gname and no UID. Route it to cSaveToFile —
  // and NOT to save(): in C-mode `data` IS _cData, so save() would try to
  // write the 60 collection rows out as ml.json (the wipe guard is the only
  // thing standing in the way). The identity check on _gridConfigs makes sure
  // the row we just mutated is actually in the array cSaveToFile writes;
  // if it is not, say so out loud instead of pretending the save happened.
  // (dev1204) `explicit` = the user asked (✓ Save, Ctrl+S, swipe-back), as
  // opposed to the autosave timer.
  //  · While the open-time loss warning is up, NOTHING is written.
  //  · Opened, nothing changed, and the record already holds exactly this text:
  //    nothing is written. ✓ Save on a row you only looked at used to rewrite
  //    the whole file and stamp DateModified = now, which re-sorted the row to
  //    the top of a LastModOnTop view for no reason. A row whose text the
  //    editor would TIDY (old junk, a stray empty heading) is still rewritten
  //    by an explicit Save — that is the documented way to clean one up.
  function doSave(explicit) {
    if (!_api || !_row) return false;
    clearTimeout(_saveTimer); _saveTimer = null;
    if (_lossHold) {
      if (explicit) _toast('⚠ Not saved — answer the red warning at the top first');
      return false;
    }
    var html = _api.getFtext();
    // (dev1148) An outside owner takes the HTML and saves it to its own file:
    // no ml.json write, and no DateModified/VidRange stamped on a tag.
    if (_ext && typeof _ext.onSave === 'function') {
      if (!_dirty && html === _openRaw) return true;
      var okExt = false;
      try { okExt = _ext.onSave(html) !== false; } catch (e) { console.warn('[xe2] onSave failed', e); }
      if (okExt) { _wrote = true; stampSaved(); }
      return okExt;
    }
    if (!_dirty && html === (_row[_field] || '')) return true;
    _row[_field] = html;
    _row.DateModified = nowIso();
    if (_field === 'ftext' && !_row.link) _row.VidRange = 'text';
    _wrote = true;
    _persistRow();
    return true;
  }

  // Send the row's file to disk: c.json for a config row, ml.json otherwise.
  function _persistRow() {
    var isCfgRow = _row.UID === undefined && _row.gname !== undefined;
    if (isCfgRow) {
      var inC = Array.isArray(window._gridConfigs) && window._gridConfigs.indexOf(_row) >= 0;
      if (inC && typeof window.cSaveToFile === 'function') {
        try {
          Promise.resolve(window.cSaveToFile()).then(function (ok) {
            if (!ok) _toast('⚠ c.json disk write failed — saved to localStorage only');
          });
        } catch (e) { console.warn('[xe2] cSaveToFile failed', e); }
      } else {
        _toast('⚠ NOT saved to c.json — this row isn’t in the loaded config table. Open the C screen and retry.');
      }
    } else if (typeof window.save === 'function') {
      try { window.save(); } catch (e) { console.warn('[xe2] save() failed', e); }
      // (dev1204) core.js refuses the disk write once ANOTHER tab has saved
      // ml.json after this one loaded it (dev1185). The editor went on stamping
      // "✓ autosaved" over a write that never happened. Say so where the eye is.
      var stale = false;
      try { stale = (typeof _mlStale !== 'undefined') && !!_mlStale; } catch (e) {}
      if (stale) {
        stampSaved('⚠ NOT ON DISK — another tab saved ml.json. Copy your text, then Ctrl+R');
        return;
      }
    }
    stampSaved();
  }

  function commitAndClose() {
    if (_lossHold) { _toast('⚠ Not saved — answer the red warning at the top first'); return; }
    var changed = _dirty || _wrote;
    doSave(true);
    changed = changed || _wrote;
    var cell = _cell, row = _row, field = _field;
    close();
    if (field === 'ftext' && typeof window.gridUpdateCell === 'function') {
      try { window.gridUpdateCell(cell, row); } catch (e) {}
    }
    if (typeof window.toast === 'function') {
      window.toast(changed ? '✓ Saved ' + (field === 'ftext' ? 'text slide' : field) + ' (v2)'
                           : 'No changes — nothing to save', 1100);
    }
  }

  // (dev1204) ↶ REVERT — put the record back exactly as it was when the editor
  // opened, and close. Autosave means ✕ Close never discarded anything (its
  // tooltip said "without saving", but everything older than a second was
  // already on disk), so there was no way to back out of an edit that went
  // wrong except Ctrl+Z, which stops at 100 steps and dies with the editor.
  function revertAndClose() {
    if (!_api || !_row) { close(); return; }
    clearTimeout(_saveTimer); _saveTimer = null;
    if (!_dirty && !_wrote) { close(); _toast('Nothing was changed'); return; }
    if (!window.confirm('Revert?\n\nEverything changed since this editor was opened is thrown away and the text goes back to what it was.')) return;
    _dirty = false;
    var cell = _cell, row = _row, field = _field, ok = true, isExt = !!_ext;
    if (_wrote) {
      if (_ext && typeof _ext.onSave === 'function') {
        try { ok = _ext.onSave(_openRaw) !== false; } catch (e) { ok = false; }
      } else {
        // '' and not `delete`: an ABSENT ftext is read by core.js's wipe guard as
        // "stripped, restore from disk" — and disk now holds the edited text.
        row[field] = _openRaw;
        if (_openMeta) {
          if (_openMeta.mod !== undefined) row.DateModified = _openMeta.mod;
          if (_openMeta.hadVid) row.VidRange = _openMeta.vid; else delete row.VidRange;
        }
        _persistRow();
      }
    }
    close();
    if (field === 'ftext' && !isExt && typeof window.gridUpdateCell === 'function') {
      try { window.gridUpdateCell(cell, row); } catch (e) {}
    }
    _toast(ok ? '↶ Reverted — the text is as it was when you opened it' : '⚠ Revert could not be saved');
  }

  function close() {
    // (dev1204) The autosave waits 1s after the last keystroke, and close()
    // used to cancel it — so Esc, ✕, or stepping to another row within a second
    // of typing threw that last second away. Write it first.
    // (dev1308) The video command box goes with the editor it writes into.
    if (window.salCb && typeof window.salCb.close === 'function') { try { window.salCb.close(); } catch (e) {} }
    if (_saveTimer && _api && _row && !_lossHold) { try { doSave(); } catch (e) {} }
    clearTimeout(_saveTimer); _saveTimer = null;
    _dirty = false; _wrote = false; _lossHold = false;
    _parked = false;   // (dev1455)
    if (_api) { try { _api.editor.destroy(); } catch (e) {} _api = null; }
    var ov = document.getElementById('xe2Overlay'); if (ov) ov.remove();
    var st = document.getElementById('xe2Styles'); if (st) st.remove();
    document.removeEventListener('keydown', _onKeydown, true);
    // (dev1148) Not an ml.json row, so no T re-sort / refocus / render — hand
    // back to the owner instead.
    if (_ext) {
      var ext = _ext;
      _ext = null; _row = null; _cell = null;
      if (typeof ext.onClose === 'function') { try { ext.onClose(); } catch (e) {} }
      return;
    }
    // (dev0625) Re-sort BEFORE refocus/render: doSave() stamped _row.DateModified,
    // but render() alone reuses the stale sortedIdx, so in a DateModified-sorted
    // view ("LastModOnTop") the edited row kept its old position while showing a
    // newer timestamp — reading as "the modification date isn't updating." Match
    // v1 textEditorClose (which does the same). _setFocusToRow runs after the sort
    // so the row is highlighted at its new position.
    if (typeof window.buildSort === 'function') { try { window.buildSort(); } catch (e) {} }
    if (_row && typeof window._setFocusToRow === 'function') { try { window._setFocusToRow(_row); } catch (e) {} }
    _row = null; _cell = null;
    if (typeof window.render === 'function') { try { window.render(); } catch (e) {} }
  }

  // (dev0756) switchToV1() removed along with its header button. It called
  // disable(), so "let me just peek at v1 for this one cell" silently became
  // "every text edit from now on is v1". v1 is now reachable only as an
  // involuntary fallback, and gridOpenTextEditor announces it when that happens.

  // ── details commands ────────────────────────────────────────────────────────
  function insertCollapsible(editor) {
    editor.chain().focus().insertContent({
      type: 'details',
      attrs: { open: true },
      content: [
        { type: 'detailsSummary' },
        { type: 'paragraph' },
      ],
    }).run();
  }
  function setAllDetails(editor, open) {
    var state = editor.state, tr = state.tr, changed = false;
    state.doc.descendants(function (node, pos) {
      if (node.type.name === 'details' && node.attrs.open !== open) {
        tr.setNodeMarkup(pos, undefined, Object.assign({}, node.attrs, { open: open }));
        changed = true;
      }
    });
    if (changed) editor.view.dispatch(tr);
  }

  // ── (dev0621) details family — v1 parity: [▶…] wrap, [[2]] title+body split,
  //    Un[▶] undetail, ¶↑/¶↓ blank line OUTSIDE the block ─────────────────────
  // Wrap the selected top-level lines in a <details>. splitTitle=false ([▶…]):
  // empty summary, caret placed in it, block left open. splitTitle=true ([[2]]):
  // first selected line becomes the summary, the rest becomes the (collapsed) body.
  // (dev0712) A selection INSIDE a collapsible is legal — it NESTS, which is how
  // a point inside an existing block becomes its own sub-block: highlight the
  // point's line plus the n lines under it, hit [[2]], and the first highlighted
  // line becomes the summary of a secondary collapsible holding the rest. The old
  // blanket "Already inside a collapsible — Un[▶] first" refused that outright.
  // Only the summary line itself is off limits: details is `detailsSummary
  // block+`, so a range starting at index 0 would eat the title and the node
  // could not be rebuilt.
  function wrapSelectionInDetails(editor, splitTitle) {
    var state = editor.state;
    var sel = state.selection;
    var range = sel.$from.blockRange(sel.$to);
    if (!range) return;
    var parent = range.parent;
    if (!_wrappableParent(parent)) {
      _toast('Select whole lines (not list items / table cells) to wrap');
      return;
    }
    if (parent.type.name === 'details' && range.startIndex === 0) {
      _toast('Select the lines UNDER the title, not the title line itself');
      return;
    }
    // (dev0713) A highlight that STARTS inside a collapsible and runs past its
    // end lifts the common range up to the doc, so the whole outer block would
    // be swallowed into a new one. Selecting a couple of lines and overshooting
    // the closing edge is easy to do with the mouse — say so instead.
    if (_findAncestor(state, 'details') && parent.type.name !== 'details') {
      _toast('The highlight runs outside the collapsible — select only lines inside it');
      return;
    }
    var nodes = [];
    for (var i = range.startIndex; i < range.endIndex; i++) nodes.push(parent.child(i));
    if (!nodes.length) return;
    var detType = editor.schema.nodes.details;
    var sumType = editor.schema.nodes.detailsSummary;
    var paraType = editor.schema.nodes.paragraph;
    var summaryNode, body;
    if (splitTitle && nodes[0].isTextblock) {
      summaryNode = sumType.create(null, nodes[0].content);
      body = nodes.slice(1);
    } else {
      summaryNode = sumType.create();
      body = nodes;
    }
    if (!body.length) body = [paraType.create()];
    var det;
    try { det = detType.create({ open: !splitTitle }, [summaryNode].concat(body)); }
    catch (e) { _toast('That selection can’t go inside a collapsible'); return; }
    try {
      editor.view.dispatch(state.tr.replaceWith(range.start, range.end, det));
      if (!splitTitle) editor.commands.setTextSelection(range.start + 2); // caret into the empty summary
    } catch (e) { console.warn('[xe2] wrap-in-details failed', e); }
    editor.commands.focus();
  }

  // Block containers whose children are plain lines we may re-group. Lists and
  // table cells are excluded — their children are list items / cells, not lines.
  function _wrappableParent(parent) {
    var n = parent.type.name;
    return n === 'doc' || n === 'slideSection' || n === 'details' || n === 'teCut' || n === 'styledDiv';
  }

  // (dev0712) ⊘ HideFromHere — drop a CUT LINE after the current line. Everything
  // below it stops rendering in the slide (core.js _salApplyCutBelow) while
  // staying here, tinted red, as notes.
  // (dev0763) Now a real toggle: cursor on the marker + click = the marker goes
  // and everything below renders again. (It used to take ⊘ Hide to undo, which
  // nothing on screen said.)
  function insertCutLine(editor) {
    var state = editor.state;
    var here = _findAncestor(state, 'teCut');
    if (here && here.node.attrs.below) {
      try {
        editor.view.dispatch(state.tr.delete(here.pos, here.pos + here.node.nodeSize));
        _toast('Cut removed — everything below shows in the slide again');
      } catch (e) { console.warn('[xe2] cut-line removal failed', e); }
      editor.commands.focus();
      return;
    }
    if (_findAncestor(state, 'details')) { _toast('Move the cursor outside the collapsible first'); return; }
    if (here) { _toast('Cursor is inside a HideSection block — move it out first'); return; }
    var $from = state.selection.$from, pos;
    try { pos = $from.after($from.depth); } catch (e) { pos = null; }
    if (pos == null) { _toast('Click the line the cut should follow first'); return; }
    var cut;
    try { cut = editor.schema.nodes.teCut.create({ below: true }, [editor.schema.nodes.paragraph.create()]); }
    catch (e) { return; }
    try {
      editor.view.dispatch(state.tr.insert(pos, cut));
      _toast('HideFromHere added — nothing below it shows in the slide');
    } catch (e) { _toast('A cut line can’t go here'); }
    editor.commands.focus();
  }

  // Un[▶]: dissolve the collapsible at the cursor — summary text becomes an H3
  // line, the body blocks stay as-is. (v1 made a bullet list, but bullets are
  // suppressed in every render context since dev0379, so plain blocks it is.)
  function undetail(editor) {
    var state = editor.state;
    var det = _findAncestor(state, 'details');
    if (!det) { _toast('Cursor is not inside a collapsible'); return; }
    var hType = editor.schema.nodes.heading;
    var out = [];
    det.node.forEach(function (ch) {
      if (ch.type.name === 'detailsSummary') {
        if (ch.content.size) out.push(hType.create({ level: 3 }, ch.content));
      } else out.push(ch);
    });
    if (!out.length) out = [editor.schema.nodes.paragraph.create()];
    try {
      editor.view.dispatch(state.tr.replaceWith(det.pos, det.pos + det.node.nodeSize, _frag(state, out)));
    } catch (e) { console.warn('[xe2] undetail failed', e); }
    editor.commands.focus();
  }

  // (dev0754) ⧉ — duplicate the collapsible at the cursor: an identical copy
  // is inserted right below it, cloned at the ProseMirror-node level. This is
  // the LOSSLESS way to clone a media block — selecting a rendered <details>
  // and copy/pasting it runs through Chrome's clipboard serializer, which
  // leaks shadow-DOM <slot> wrappers and freezes responsive %-widths to px
  // (how Greeting_working broke). With nested blocks the innermost one at the
  // cursor is the one duplicated.
  function duplicateCollapsible(editor) {
    var state = editor.state;
    var det = _findAncestor(state, 'details');
    if (!det) { _toast('Click inside the collapsible you want to duplicate first'); return; }
    var pos = det.pos + det.node.nodeSize;
    try {
      editor.view.dispatch(state.tr.insert(pos, det.node.copy(det.node.content)));
      editor.commands.setTextSelection(pos + 2); // caret onto the copy's title line
      _toast('Duplicated — the caret is in the COPY’s title');
    } catch (e) {
      console.warn('[xe2] duplicate-collapsible failed', e);
      _toast('Could not duplicate this collapsible');
    }
    editor.commands.focus();
  }

  // ¶↑ / ¶↓: blank paragraph OUTSIDE the collapsible at the cursor, so text
  // typed there is not absorbed into the block. where: -1 above, +1 below.
  function lineOutsideDetails(editor, where) {
    var state = editor.state;
    var det = _findAncestor(state, 'details');
    if (!det) { _toast('Cursor is not inside a collapsible'); return; }
    var pos = (where < 0) ? det.pos : det.pos + det.node.nodeSize;
    try {
      editor.view.dispatch(state.tr.insert(pos, editor.schema.nodes.paragraph.create()));
      editor.commands.setTextSelection(pos + 1);
    } catch (e) { console.warn('[xe2] line-outside failed', e); }
    editor.commands.focus();
  }

  // ── (dev1266) Xe <-> Xs on the same section ────────────────────────────────
  // A "segment" = how many ══ dividers come before a spot, counting each
  // horizontalRule except those inside a collapsible: the same dividers the
  // shared splitter (grid.js _salSplitSections) pages at, so Xs can map it.
  function _cursorSegment(editor) {
    var st = editor.state, from = st.selection.from, n = 0;
    st.doc.descendants(function (node, pos) {
      if (pos >= from) return false;
      if (node.type.name === 'details') return false;
      if (node.type.name === 'horizontalRule') n++;
    });
    return n;
  }
  // Put the cursor at the top of segment k and scroll it into view.
  function _gotoSegment(editor, k) {
    var doc = editor.state.doc, n = 0, after = (k > 0) ? -1 : 0, target = -1;
    if (k > 0) {
      doc.descendants(function (node, pos) {
        if (after >= 0) return false;
        if (node.type.name === 'details') return false;
        if (node.type.name === 'horizontalRule' && ++n === k) { after = pos + node.nodeSize; return false; }
      });
      if (after < 0) return;
    }
    doc.descendants(function (node, pos) {
      if (target >= 0) return false;
      if (pos >= after && node.isTextblock) { target = pos + 1; return false; }
    });
    if (target < 0) return;
    try {
      editor.chain().focus().setTextSelection(target).run();
      var at = editor.view.domAtPos(target).node;
      var el = (at && at.nodeType === 3) ? at.parentElement : at;
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
    } catch (e) { console.warn('[xe2] go to section failed', e); }
  }
  function _openXs() {
    if (!_api || typeof window.textEditorPreviewSlide !== 'function') return;
    var ed = _api.editor, seg = 0;
    try { seg = _cursorSegment(ed); } catch (_) {}
    window.textEditorPreviewSlide(_api.getFtext(), {
      seg: seg,
      onClose: function (k) { if (_api && _api.editor === ed) _gotoSegment(ed, k); },
    });
  }

  // ── (dev0620) section commands ──────────────────────────────────────────────
  function _frag(state, nodes) { return state.doc.content.constructor.fromArray(nodes); }

  // Nearest ancestor node of the given type containing the selection, or null.
  function _findAncestor(state, name) {
    var $from = state.selection.$from;
    for (var d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type.name === name) {
        return { node: $from.node(d), pos: $from.before(d), depth: d };
      }
    }
    return null;
  }
  function _findSection(state) { return _findAncestor(state, 'slideSection'); }

  function _toast(msg) { if (typeof window.toast === 'function') window.toast(msg, 1500); }

  // Set text/bg color on the SECTION containing the cursor. mode 'text'|'bg';
  // empty value clears. A legacy whole-doc wrapper still holding ══(hr)
  // dividers is first split into per-section wrappers so each slide can be
  // colored independently. Cursor outside any wrapper → the hr-delimited
  // top-level segment around it gets wrapped in a fresh colored section.
  function applySectionColor(editor, mode, value) {
    var state = editor.state;
    var secType = editor.schema.nodes.slideSection;
    if (!secType) return;
    var key = (mode === 'bg') ? 'background' : (mode === 'pad') ? 'pad' : 'color';
    var sec = _findSection(state);

    if (sec) {
      var hasHr = false;
      sec.node.forEach(function (ch) { if (ch.type.name === 'horizontalRule') hasHr = true; });
      if (hasHr) {
        // migrate: one wrapper spanning dividers → one wrapper per section,
        // recoloring ONLY the cursor's segment, all in ONE transaction (after a
        // replaceWith the mapped selection lands past the replacement, so a
        // re-find would pick the wrong section).
        var childIdx = state.selection.$from.index(sec.depth);
        var targetSeg = 0, segScan = 0, scanI = 0;
        sec.node.forEach(function (ch) {
          if (scanI === childIdx) targetSeg = segScan;
          if (ch.type.name === 'horizontalRule') segScan++;
          scanI++;
        });
        var pieces = [], cur = [], segN = 0;
        var flushPiece = function () {
          if (!cur.length) return;
          var a = Object.assign({}, sec.node.attrs);
          if (segN === targetSeg) a[key] = value || '';
          if (!a.color && !a.background && !a.pad) cur.forEach(function (n) { pieces.push(n); }); // fully cleared → no wrapper
          else pieces.push(secType.create(a, cur));
          cur = [];
        };
        sec.node.forEach(function (ch) {
          if (ch.type.name === 'horizontalRule') { flushPiece(); segN++; pieces.push(ch); }
          else cur.push(ch);
        });
        flushPiece();
        try {
          editor.view.dispatch(state.tr.replaceWith(sec.pos, sec.pos + sec.node.nodeSize, _frag(state, pieces)));
        } catch (e) { console.warn('[xe2] section migrate failed', e); }
        editor.commands.focus();
        return;
      }
      var attrs = Object.assign({}, sec.node.attrs);
      attrs[key] = value || '';
      try {
        if (!attrs.color && !attrs.background && !attrs.pad) {
          // both cleared → drop the wrapper so saved HTML stays clean
          editor.view.dispatch(state.tr.replaceWith(sec.pos, sec.pos + sec.node.nodeSize, sec.node.content));
        } else {
          editor.view.dispatch(state.tr.setNodeMarkup(sec.pos, undefined, attrs));
        }
      } catch (e) { console.warn('[xe2] section color failed', e); }
      editor.commands.focus();
      return;
    }

    if (!value) { editor.commands.focus(); return; } // nothing to clear
    // wrap the top-level blocks between the surrounding dividers
    var doc = state.doc, idx = state.selection.$from.index(0);
    var startIdx = 0, endIdx = doc.childCount, i;
    for (i = 0; i < doc.childCount; i++) {
      if (doc.child(i).type.name !== 'horizontalRule') continue;
      if (i < idx) startIdx = i + 1;
      else { endIdx = i; break; }
    }
    var nodes = [], from = 0, to = 0, pos = 0;
    for (i = 0; i < doc.childCount; i++) {
      var c = doc.child(i);
      if (i === startIdx) from = pos;
      if (i >= startIdx && i < endIdx) {
        if (c.type.name === 'slideSection') { nodes = null; break; } // mixed segment — bail
        nodes.push(c);
      }
      pos += c.nodeSize;
      if (i === endIdx - 1) to = pos;
    }
    // (dev0733) Say so rather than dying quietly. These two bails are the one
    // path where a colour/margin click looks like a dead button: part of this
    // segment is already wrapped in its own section, so there is nothing safe to
    // wrap around the rest. Silence read as "the margin tool does nothing".
    if (!nodes) {
      _toast('This stretch is already split into sections — put the cursor inside one of them');
      return;
    }
    if (!nodes.length) { _toast('Nothing here to give a margin to'); return; }
    var a2 = { color: '', background: '', pad: '' };
    a2[key] = value;
    try {
      editor.view.dispatch(state.tr.replaceWith(from, to, secType.create(a2, nodes)));
    } catch (e) { console.warn('[xe2] section wrap failed', e); }
    editor.commands.focus();
  }

  // ══ button: inside a colored section, SPLIT the section at the cursor and
  // put the divider between the halves (each keeps the color) — a plain hr
  // dropped inside the wrapper would get the wrapper unwrapped by grid.js's
  // dev0593 hoist, losing the color. Outside a section: plain hr.
  function insertSectionBreak(editor) {
    var state = editor.state, sec = _findSection(state);
    if (!sec) { editor.chain().focus().setHorizontalRule().run(); return; }
    var $from = state.selection.$from;
    if ($from.depth !== 2 || $from.node(1).type.name !== 'slideSection') {
      if (typeof window.toast === 'function') window.toast('Move the cursor out of the collapsible first, then insert the divider', 1600);
      return;
    }
    try {
      var tr = state.tr.split($from.pos, 2);
      tr.insert($from.pos + 2, editor.schema.nodes.horizontalRule.create());
      editor.view.dispatch(tr);
      editor.commands.focus();
    } catch (e) {
      editor.chain().focus().setHorizontalRule().run();
    }
  }

  // ── (dev0632) alignment ─────────────────────────────────────────────────────
  // One button set covers BOTH cases: an image selected (blue outline) gets its
  // float/margin restyled; otherwise the paragraphs/headings in the selection
  // get text-align. Images wrapped by the 🖼 modal (centered/captioned divs)
  // are re-aligned via the modal (double-click the image).
  // styledDiv ancestor (containing an image) of the current selection, or null.
  function _imageWrapperAt(state, sel) {
    var $pos = state.doc.resolve(sel.from);
    for (var d = $pos.depth; d >= 1; d--) {
      if ($pos.node(d).type.name !== 'styledDiv') continue;
      var n = $pos.node(d), has = false;
      n.descendants(function (c) { if (c.type.name === 'image') has = true; });
      if (has) return { node: n, pos: $pos.before(d) };
    }
    return null;
  }
  function alignImage(editor, align) {
    var state = editor.state, sel = state.selection, node = sel.node;
    var st = _styleProbe(node.attrs.style);
    // (dev0633) captioned/centered image (modal wrapper): restyle the WRAPPER
    // so the caption travels with the image and text can flow beside a float —
    // same shapes v1's modal buildHtml emits. Restyling only the inner <img>
    // did nothing useful inside a centered wrapper.
    var wrap = _imageWrapperAt(state, sel);
    if (wrap) {
      var ws = _styleProbe(wrap.node.attrs.style);
      var w = ws.width || st.width || '400px';
      var wrapCss, imgCss;
      // (dev0733) One float-CSS source of truth with the modal's buildHtml, so a
      // percentage width keeps its inside gutter instead of reverting to the
      // 14px outside margin that pushes the last item off the line.
      var _fl = (typeof window.teFloatCss === 'function') ? window.teFloatCss
        : function (wd, side) {
            return 'float:' + side + ';width:' + wd + ';'
              + (side === 'right' ? 'margin:6px 0 6px 14px;' : 'margin:6px 14px 6px 0;');
          };
      if (align === 'left' || align === 'right') { wrapCss = _fl(w, align); imgCss = 'display:block;width:100%;border-radius:4px;'; }
      // (dev1030) clear:both — same as the modal's centered wrapper (xe.js buildHtml).
      // (dev1031) …and the same dev1031 shape: the wrapper is the width, the media fills it.
      else { wrapCss = 'clear:both;width:' + w + ';max-width:100%;margin:17px auto;text-align:center;'; imgCss = 'display:block;width:100%;border-radius:4px;'; }
      try {
        var trw = state.tr;
        trw.setNodeMarkup(wrap.pos, undefined, Object.assign({}, wrap.node.attrs, { style: wrapCss, media: true }));
        trw.setNodeMarkup(sel.from, undefined, Object.assign({}, node.attrs, { style: imgCss }));
        // (dev0634) Drop the CARET into the block after the wrapper (creating a
        // paragraph if none) instead of re-selecting the image — with the image
        // still node-selected, typing REPLACED it, and beside a float there was
        // no line to click into. Now align-left → just type: text flows on the
        // image's right.
        var wAfter = wrap.pos + wrap.node.nodeSize;
        var $wAfter = state.doc.resolve(wAfter);
        if (!$wAfter.nodeAfter || !$wAfter.nodeAfter.isTextblock) {
          trw.insert(wAfter, editor.schema.nodes.paragraph.create());
        }
        editor.view.dispatch(trw);
        editor.commands.setTextSelection(wAfter + 1);
      } catch (e) { console.warn('[xe2] wrapper align failed', e); }
      editor.commands.focus();
      return;
    }
    // (dev0733) A bare (unwrapped) image floats by the same rules — a percentage
    // width gets the inside gutter, a pixel width the classic outside margin.
    var css = 'max-width:100%;border-radius:4px;';
    if (align === 'left' || align === 'right') {
      if (/%\s*$/.test(String(st.width || '')) && typeof window.teFloatCss === 'function') {
        css += window.teFloatCss(st.width, align);
      } else {
        if (st.width) css += 'width:' + st.width + ';';
        css += (align === 'left') ? 'float:left;margin:4px 14px 10px 0;' : 'float:right;margin:4px 0 10px 14px;';
      }
    } else {
      if (st.width) css += 'width:' + st.width + ';';
      css += 'float:none;clear:both;display:block;margin:10px auto;';   // (dev1030) clear:both
    }
    try {
      editor.view.dispatch(editor.state.tr.setNodeMarkup(sel.from, undefined,
        Object.assign({}, node.attrs, { style: css })));
      // (dev0634) Caret right AFTER the image (not a NodeSelection) so typing
      // adds text beside a float instead of replacing the highlighted image.
      editor.commands.setTextSelection(sel.to);
    } catch (e) { console.warn('[xe2] image align failed', e); }
    editor.commands.focus();
  }
  function applyAlign(editor, align) {
    var sel = editor.state.selection;
    if (sel.node && sel.node.type && sel.node.type.name === 'image') { alignImage(editor, align); return; }
    var state = editor.state, tr = state.tr;
    // (dev0633) "left" normally CLEARS the attr (left is the default) — but a
    // line inside a centered wrapper div (the modal's text-align:center image
    // wrapper) INHERITS center, so clearing looked like a no-op (the b/c lines
    // that "can't be left justified"). Inside such an ancestor, write an
    // explicit text-align:left that beats the inherited one.
    var explicitLeft = false;
    if (align === 'left') {
      var $f = sel.$from;
      for (var d = 1; d <= $f.depth; d++) {
        var an = $f.node(d);
        if (an.type.name === 'styledDiv') {
          var ta = _styleProbe(an.attrs.style).textAlign;
          if (ta && ta !== 'left') explicitLeft = true;
        }
      }
    }
    state.doc.nodesBetween(sel.from, sel.to, function (node, pos) {
      if (node.type.name === 'paragraph' || node.type.name === 'heading') {
        tr.setNodeMarkup(pos, undefined, Object.assign({}, node.attrs,
          { textAlign: (align === 'left') ? (explicitLeft ? 'left' : null) : align }));
      }
    });
    if (tr.steps.length) editor.view.dispatch(tr);
    editor.commands.focus();
  }

  // (dev0632) section side-margin picker — 4 fit levels, applied to the
  // .te-slide wrapper of the section under the cursor (wrapper created on
  // demand, same machinery as the section colors).
  function showMarginPicker(anchorBtn) {
    var old = document.getElementById('xe2MarginPicker');
    if (old) { old.remove(); return; }
    var LEVELS = [
      { v: '',    label: 'Full width — no side margin' },
      { v: '6%',  label: 'Slim margin (6% each side)' },
      { v: '12%', label: 'Medium margin (12% each side)' },
      { v: '20%', label: 'Wide margin (20% each side)' },
    ];
    // (dev0733) Mark the level this section already has. Without it the picker
    // gave no read-out at all, so re-picking the level it was already on looked
    // identical to the tool not working.
    var curPad = '';
    if (_api) {
      var _sec = _findSection(_api.editor.state);
      if (_sec) curPad = _sec.node.attrs.pad || '';
    }
    var r = anchorBtn.getBoundingClientRect();
    var pop = document.createElement('div');
    pop.id = 'xe2MarginPicker';
    pop.style.cssText = 'position:fixed;z-index:36800;background:#0d0d1e;border:1px solid #4af;' +
      'border-radius:8px;padding:6px;box-shadow:0 6px 24px rgba(0,0,0,0.7);' +
      'left:' + r.left + 'px;top:' + (r.bottom + 4) + 'px;display:flex;flex-direction:column;gap:4px;';
    LEVELS.forEach(function (lv) {
      var b = document.createElement('button');
      b.className = 'xe2-btn';
      b.style.textAlign = 'left';
      // little "fit" preview bar + label
      var inset = lv.v ? parseFloat(lv.v) : 0;
      b.innerHTML = '<span style="display:inline-block;width:64px;height:10px;background:#223;border:1px solid #456;' +
        'border-radius:2px;vertical-align:middle;margin-right:8px;position:relative;overflow:hidden;">' +
        '<span style="position:absolute;top:1px;bottom:1px;left:' + inset + '%;right:' + inset + '%;background:#6af;border-radius:1px;"></span>' +
        '</span>' + lv.label + (lv.v === curPad ? ' <span style="color:#6d8;">&#10003;</span>' : '');
      b.onmousedown = function (ev) { ev.preventDefault(); };
      b.onclick = function () {
        pop.remove();
        if (_api) applySectionColor(_api.editor, 'pad', lv.v);
      };
      pop.appendChild(b);
    });
    function onDoc(e) {
      if (!pop.contains(e.target) && e.target !== anchorBtn) {
        pop.remove();
        document.removeEventListener('mousedown', onDoc, true);
      }
    }
    document.addEventListener('mousedown', onDoc, true);
    document.body.appendChild(pop);
  }

  // A+/A− text size stepper: walks the current block along an em ladder.
  // Stays schema-clean — no inline font-size spans (the v1 corruption vector);
  // a size is a property of the whole line.
  // (dev1061) Ten rungs, 0.5× to 2×. BELOW normal the rungs are paragraphs
  // with a small size (SMALL_SIZES); above it they are headings as before. h6
  // used to be the one rung below normal — bold, so the first A− on a quote
  // turned it bold, and it went no smaller than 0.9. An h6 or h5 already in a
  // slide still steps from the rung its size matches (0.9 / normal).
  // The picker (Aa▾) offers the same ten rungs by name.
  var SIZE_LADDER = [
    ['paragraph', 0.5], ['paragraph', 0.6], ['paragraph', 0.7], ['paragraph', 0.8], ['paragraph', 0.9],
    ['paragraph', null], ['heading', 4], ['heading', 3], ['heading', 2], ['heading', 1]];
  var NORMAL_RUNG = 5;
  var RUNG_EM = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2];   // same em values as every render context
  var RUNG_NAME = ['50%', '60%', '70%', '80%', '90%', 'Normal', 'H4', 'H3', 'H2', 'H1'];

  // The rung a heading level sits on (h5 is 1em = normal, h6 is 0.9em).
  function _rungOfLevel(lv) {
    return lv === 1 ? 9 : lv === 2 ? 8 : lv === 3 ? 7 : lv === 4 ? 6 : lv === 6 ? 4 : NORMAL_RUNG;
  }
  // The rung of a paragraph, heading or summary node.
  function _rungOfNode(node) {
    if (!node) return NORMAL_RUNG;
    var t = node.type.name;
    if (t === 'heading') return _rungOfLevel(node.attrs.level);
    if (t === 'detailsSummary' && node.attrs.level) return _rungOfLevel(node.attrs.level);
    var i = SMALL_SIZES.indexOf(node.attrs.fontSize);
    return i >= 0 ? i : NORMAL_RUNG;
  }
  // The rung of the line the cursor is on.
  function currentRung(editor) {
    var $f = editor.state.selection.$from;
    for (var d = $f.depth; d > 0; d--) {
      var t = $f.node(d).type.name;
      if (t === 'paragraph' || t === 'heading' || t === 'detailsSummary') return _rungOfNode($f.node(d));
    }
    return NORMAL_RUNG;
  }
  // A rung → the attributes a summary needs to render at that same size.
  function _rungAttrsForSummary(idx) {
    var n = SIZE_LADDER[idx];
    return n[0] === 'heading' ? { level: n[1], fontSize: null } : { level: 0, fontSize: n[1] };
  }

  // (dev0730) Heading level of the <summary> the cursor sits in — 0 for a plain
  // title, null when the cursor isn't in a summary at all (i.e. the ordinary
  // heading commands apply). See the DetailsSummary `level` attribute.
  function summaryLevel(editor) {
    var $f = editor.state.selection.$from;
    for (var d = $f.depth; d > 0; d--) {
      if ($f.node(d).type.name === 'detailsSummary') return $f.node(d).attrs.level || 0;
    }
    return null;
  }
  // (dev1061) A heading level and a small size never sit on one title together.
  function setSummaryLevel(editor, level) {
    editor.chain().focus().updateAttributes('detailsSummary', { level: level, fontSize: null }).run();
  }

  // (dev0880) The position of the <summary> belonging to the <details> the
  // cursor is inside — when the cursor is in a BODY line, not in the summary
  // itself. updateAttributes('detailsSummary') cannot reach it from there: it
  // acts on the node at the selection, and from a body paragraph that is not
  // the summary. Details content is 'detailsSummary block+', so the summary is
  // always the first child. Returns null when the cursor is not in a details,
  // or is in the summary already (setSummaryLevel handles that case).
  function summaryPosForBody(editor) {
    var $f = editor.state.selection.$from;
    for (var d = $f.depth; d > 0; d--) {
      var name = $f.node(d).type.name;
      if (name === 'detailsSummary') return null;      // in the title, not the body
      if (name === 'details') {
        var pos = $f.before(d) + 1;
        var n = editor.state.doc.nodeAt(pos);
        return (n && n.type.name === 'detailsSummary') ? pos : null;
      }
    }
    return null;
  }
  function setSummaryAttrsAt(editor, pos, attrs) {
    var n = editor.state.doc.nodeAt(pos);
    if (!n || (n.attrs.level === attrs.level && (n.attrs.fontSize || null) === attrs.fontSize)) return;
    var tr = editor.state.tr;
    tr.setNodeMarkup(pos, undefined, Object.assign({}, n.attrs, attrs));
    editor.view.dispatch(tr);
  }
  // H1/H2/H3 button: the block for a body line, the title size for a summary.
  // Re-clicking the level a title already has clears it, matching toggleHeading.
  function headingOrSummary(editor, level) {
    var cur = summaryLevel(editor);
    if (cur === null) { editor.chain().focus().toggleHeading({ level: level }).run(); return; }
    setSummaryLevel(editor, cur === level ? 0 : level);
  }
  // (dev1061) P = back to a normal line: headings become paragraphs and a small
  // size is cleared. Goes through _paragraphSizeCmd, not setParagraph — on a
  // line that is ALREADY a paragraph, TipTap's setParagraph falls through to
  // clearNodes, which lifts the line out of its list or collapsible.
  function paragraphOrSummary(editor) {
    if (summaryLevel(editor) === null) editor.chain().focus().command(_paragraphSizeCmd(null)).run();
    else setSummaryLevel(editor, 0);
  }

  // (dev1061) Every heading and paragraph the selection touches becomes a
  // paragraph at `size` (null = normal). Collapsible titles are skipped — they
  // size through their own attributes. A retype is setNodeMarkup, which moves
  // nothing, and it keeps the line's alignment. One transaction, one undo.
  function _paragraphSizeCmd(size) {
    return function (p) {
      var tr = p.tr, sel = tr.selection, P = tr.doc.type.schema.nodes.paragraph;
      tr.doc.nodesBetween(sel.from, sel.to, function (node, pos) {
        var t = node.type.name;
        if (t === 'detailsSummary') return false;
        if (t === 'heading') {
          tr.setNodeMarkup(pos, P, { textAlign: node.attrs.textAlign || null, fontSize: size });
          return false;
        }
        if (t === 'paragraph') {
          if ((node.attrs.fontSize || null) !== size) {
            tr.setNodeMarkup(pos, undefined, Object.assign({}, node.attrs, { fontSize: size }));
          }
          return false;
        }
      });
      return true;
    };
  }

  // Put the line(s) under the cursor on rung `idx` of the ladder.
  function applyRung(editor, idx) {
    if (idx < 0 || idx >= SIZE_LADDER.length) return;
    // A summary takes the rung as its own attributes (level / fontSize).
    if (summaryLevel(editor) !== null) {
      editor.chain().focus().updateAttributes('detailsSummary', _rungAttrsForSummary(idx)).run();
      return;
    }
    var n = SIZE_LADDER[idx];
    // (dev0880) Take the summary's position BEFORE the block changes. Retyping a
    // paragraph to a heading does not move anything, so the position stays good
    // either way — but reading it first keeps that assumption in one place.
    var sumPos = summaryPosForBody(editor);
    if (n[0] === 'paragraph') editor.chain().focus().command(_paragraphSizeCmd(n[1])).run();
    else editor.chain().focus().setHeading({ level: n[1] }).run();
    // (dev0880) A SUMMARY IS THE TITLE OF ITS OWN BODY AND MUST NOT END UP
    // SMALLER THAN IT. A summary at level 0 sits at the paragraph rung, so the
    // moment a body line was stepped up to h3 the collapsible read upside down:
    // the heading of the thing set two rungs below the thing. Sizing a body line
    // now carries the title with it, so the two stay level.
    //
    // Stepping the SUMMARY itself is left alone (the branch above returns early)
    // — that is an explicit, deliberate change to the title, and the body should
    // not be dragged along behind it.
    if (sumPos !== null) setSummaryAttrsAt(editor, sumPos, _rungAttrsForSummary(idx));
  }

  // (dev1204) A+ / A− on a SELECTED picture or clip (click it: blue outline)
  // resizes it — px widths by a fifth, % widths by ten points — instead of
  // needing a trip through the 🖼 modal for every nudge. The width lives on the
  // caption wrapper when there is one (the picture inside fills it), else on
  // the picture itself, so that is where it is changed. The picture stays
  // selected, so the button can be pressed repeatedly.
  function stepMediaSize(editor, dir) {
    var state = editor.state, sel = state.selection, selPos = sel.from, node = sel.node;
    var $p = state.doc.resolve(selPos), d;
    for (d = $p.depth; d >= 1; d--) {
      if (_isSlotCell($p.node(d))) { _toast('A picture in a frame slot always fills its slot'); return; }
    }
    var cands = [];
    if (node.type.name === 'styledDiv') {
      cands.push({ node: node, pos: selPos });
      node.descendants(function (n, p) {
        if (n.type.name === 'image' || n.type.name === 'video') cands.push({ node: n, pos: selPos + 1 + p });
      });
    } else {
      for (d = $p.depth; d >= 1; d--) {
        var anc = $p.node(d);
        if (anc.type.name !== 'styledDiv') continue;
        if (_isMediaWrapper(anc)) cands.push({ node: anc, pos: $p.before(d) });
        break;
      }
      cands.push({ node: node, pos: selPos });
    }
    var hit = null, num = 0, unit = '', odd = false;
    for (var i = 0; i < cands.length && !hit; i++) {
      var w = String(_styleProbe(cands[i].node.attrs.style).width || '').trim();
      var m = /^(\d+(?:\.\d+)?)(px|%)$/.exec(w);
      if (m) { hit = cands[i]; num = parseFloat(m[1]); unit = m[2]; }
      else if (w) odd = true;
    }
    if (!hit) {
      if (odd) { _toast('This one has a special width — double-click it and use the 🖼 box to resize'); return; }
      hit = cands[cands.length - 1];
      var el = null;
      try { el = editor.view.nodeDOM(hit.pos); } catch (e) {}
      num = (el && el.getBoundingClientRect) ? Math.round(el.getBoundingClientRect().width) : 0;
      if (!num) num = 400;
      unit = 'px';
    }
    var nv = unit === '%'
      ? Math.max(10, Math.min(100, Math.round(num + dir * 10)))
      : Math.max(60, Math.min(2400, Math.round(num * (dir > 0 ? 1.2 : 1 / 1.2) / 10) * 10));
    if (nv === num) { _toast(dir > 0 ? 'Already as wide as it goes' : 'Already as narrow as it goes'); return; }
    var st = _styleProbe(hit.node.attrs.style);
    st.setProperty('width', nv + unit);
    try {
      var tr = state.tr.setNodeMarkup(hit.pos, undefined, Object.assign({}, hit.node.attrs, { style: st.cssText }));
      try { tr.setSelection(sel.constructor.create(tr.doc, selPos)); } catch (e2) {}
      editor.view.dispatch(tr);
      _toast('Width: ' + nv + unit);
    } catch (e3) { console.warn('[xe2] media resize failed', e3); }
  }

  function stepBlockSize(editor, dir) {
    if (_isMediaUnitSelection(editor.state.selection)) { stepMediaSize(editor, dir); return; }
    var ni = currentRung(editor) + dir;
    if (ni < 0 || ni >= SIZE_LADDER.length) {
      _toast(dir < 0 ? 'Already the smallest size (50%)' : 'Already the largest size (H1)');
      return;
    }
    applyRung(editor, ni);
    _toast('Text size: ' + RUNG_NAME[ni] + _vSizeNote(ni));
  }

  // (dev1061) What a rung comes out at in V's full-window reader on THIS
  // screen. The reader's base is clamp(16px, 1.15vw + 9px, 25px) (vp.js
  // _bodyCss) and every rung is an em of it. G has no one answer: a cell scales
  // its text to the cell.
  function _vBasePx() {
    var w = window.innerWidth || 1280;
    return Math.max(16, Math.min(25, 0.0115 * w + 9));
  }
  function _vSizeNote(idx) {
    return '  (≈' + Math.round(_vBasePx() * RUNG_EM[idx]) + 'px in V)';
  }

  // (dev1061) Aa▾ — every size by name, largest first, each drawn at its real
  // proportion, with a ✓ on the one the cursor's line has now.
  function showSizePicker(anchorBtn) {
    var old = document.getElementById('xe2SizePicker');
    if (old) { old.remove(); return; }
    if (!_api) return;
    var cur = currentRung(_api.editor);
    var r = anchorBtn.getBoundingClientRect();
    var pop = document.createElement('div');
    pop.id = 'xe2SizePicker';
    pop.style.cssText = 'position:fixed;z-index:36800;background:#0d0d1e;border:1px solid #4af;' +
      'border-radius:8px;padding:6px;box-shadow:0 6px 24px rgba(0,0,0,0.7);' +
      'left:' + r.left + 'px;top:' + (r.bottom + 4) + 'px;display:flex;flex-direction:column;gap:3px;' +
      'max-height:calc(100vh - ' + Math.round(r.bottom + 16) + 'px);overflow:auto;';
    var head = document.createElement('div');
    head.style.cssText = 'color:#89a;font-size:11px;padding:2px 4px 4px;max-width:300px;line-height:1.35;';
    head.textContent = 'Size of the line(s) under the cursor. Ordinary screen text is about 14–16px. ' +
      'In G a cell scales its text to fit the cell.';
    pop.appendChild(head);
    function onDoc(e) {
      if (!pop.contains(e.target) && e.target !== anchorBtn) {
        pop.remove();
        document.removeEventListener('mousedown', onDoc, true);
      }
    }
    for (var i = SIZE_LADDER.length - 1; i >= 0; i--) {
      (function (idx) {
        var b = document.createElement('button');
        b.className = 'xe2-btn';
        b.style.cssText = 'text-align:left;display:flex;align-items:center;gap:10px;padding:4px 9px;';
        var bold = SIZE_LADDER[idx][0] === 'heading' ? 'bold' : 'normal';
        b.innerHTML = '<span style="display:inline-block;min-width:60px;font-size:' + Math.round(16 * RUNG_EM[idx]) +
          'px;font-weight:' + bold + ';color:#eee;line-height:1.1;">Aa</span>' +
          '<span style="min-width:52px;">' + RUNG_NAME[idx] + '</span>' +
          '<span style="color:#89a;font-size:11px;">≈' + Math.round(_vBasePx() * RUNG_EM[idx]) + 'px in V</span>' +
          (idx === cur ? ' <span style="color:#6d8;">&#10003;</span>' : '');
        b.onmousedown = function (ev) { ev.preventDefault(); };
        b.onclick = function () {
          pop.remove();
          document.removeEventListener('mousedown', onDoc, true);
          if (_api) applyRung(_api.editor, idx);
        };
        pop.appendChild(b);
      })(i);
    }
    document.addEventListener('mousedown', onDoc, true);
    document.body.appendChild(pop);
  }

  // Color swatch popup (same palette as v1's teShowColorPicker).
  function showColorPicker(anchorBtn, mode) {
    var old = document.getElementById('xe2ColorPicker');
    if (old) { old.remove(); return; } // re-click toggles
    var COLORS = [
      { v: '',        label: 'default — clear/reset' },
      { v: '#ffffff', label: 'white' }, { v: '#000000', label: 'black' },
      { v: '#ff4444', label: 'red' },   { v: '#ff8c00', label: 'orange' },
      { v: '#ffd700', label: 'yellow' }, { v: '#44cc44', label: 'green' },
      { v: '#4488ff', label: 'blue' },  { v: '#aa66ff', label: 'purple' },
      { v: '#aaaaaa', label: 'gray' },  { v: '#0a0a1a', label: 'editor-bg' },
    ];
    var r = anchorBtn.getBoundingClientRect();
    var pop = document.createElement('div');
    pop.id = 'xe2ColorPicker';
    pop.style.cssText = 'position:fixed;z-index:36800;background:#0d0d1e;border:1px solid #4af;' +
      'border-radius:8px;padding:8px;box-shadow:0 6px 24px rgba(0,0,0,0.7);' +
      'left:' + r.left + 'px;top:' + (r.bottom + 4) + 'px;' +
      'display:grid;grid-template-columns:repeat(6,1fr);gap:6px;';
    COLORS.forEach(function (c) {
      var sw = document.createElement('button');
      sw.style.cssText = 'width:28px;height:28px;border:1px solid #555;border-radius:4px;cursor:pointer;' +
        'background:' + (c.v || 'repeating-linear-gradient(45deg,#444,#444 4px,#222 4px,#222 8px)') + ';' +
        (c.v === '#ffffff' ? 'border-color:#888;' : '');
      sw.title = c.label + (c.v ? ' (' + c.v + ')' : '');
      sw.onmousedown = function (ev) { ev.preventDefault(); }; // keep editor selection
      sw.onclick = function () {
        pop.remove();
        if (!_api) return;
        if (mode === 'sel') {   // (dev1204) the selected words, not the section
          var ed = _api.editor;
          if (ed.state.selection.empty) { _toast('Highlight the words to colour first'); return; }
          if (c.v) ed.chain().focus().setMark('textColor', { color: c.v }).run();
          else ed.chain().focus().unsetMark('textColor').run();
          return;
        }
        applySectionColor(_api.editor, mode, c.v);
      };
      pop.appendChild(sw);
    });
    function onDoc(e) {
      if (!pop.contains(e.target) && e.target !== anchorBtn) {
        pop.remove();
        document.removeEventListener('mousedown', onDoc, true);
      }
    }
    document.addEventListener('mousedown', onDoc, true);
    document.body.appendChild(pop);
  }

  // ── (dev0623) image editing ─────────────────────────────────────────────────
  function _styleProbe(css) {
    var el = document.createElement('span');
    el.style.cssText = css || '';
    return el.style;
  }
  // (dev0733) A percentage width is its own Size choice in the modal — hand the
  // literal value back so re-opening 🖼 on a 30%-wide clip shows 30%, not the
  // px bucket its rendered size happens to land in.
  function _sizeBucket(width) {
    width = String(width || '').trim();
    if (width === '100%') return 'full';
    if (/^\d+(\.\d+)?%$/.test(width)) return width;
    var n = parseFloat(width);
    if (!n) return 'medium';
    if (n <= 280) return 'small';
    if (n <= 540) return 'medium';
    return 'large';
  }

  // If the selection is an image (NodeSelection) or sits inside a styledDiv
  // image wrapper (centered / captioned / floated form from the modal), return
  // { from, to, defaults:{src,size,align,caption} } for edit-in-place.
  // (dev0716) `video` counts as media here too, so the 🖼 button edits an
  // inserted clip's size/alignment/caption exactly like an image's.
  function _mediaDefaults(node) {
    if (!node || node.type.name !== 'video') return null;
    var a = node.attrs;
    return { controls: !!a.controls, autoplay: !!a.autoplay, loop: !!a.loop, muted: !!a.muted, startopen: !!a.startopen };
  }

  // ── THE MEDIA UNIT (dev0757) ────────────────────────────────────────────────
  // A picture or clip and its caption are ONE object: clicking the picture must
  // select both, so Ctrl+X takes the caption with it and Ctrl+V puts it back.
  // The 🖼 modal (xe.js buildHtml) emits three shapes:
  //   centered           <div style="text-align:center"><img>[<div>cap</div>]</div>
  //   float + caption    <div style="float:left;width:400px"><img><div>cap</div></div>
  //   float, no caption  <img style="float:left;width:400px">      ← no wrapper
  // so the unit is "the styledDiv around the media, if there is one, else the
  // media node itself".
  //
  // Is this styledDiv really just one piece of media (+ its caption)? Nested
  // styledDivs are skipped, because that is exactly what a caption is. Anything
  // with loose text of its own is PROSE that happens to contain a picture — a
  // shape legacy ftext is full of — and must NOT be swallowed: under-selecting
  // is a nuisance, but eating a paragraph on Ctrl+X loses work.
  function _isMediaWrapper(node) {
    // (dev1044) A slot frame or one of its slots is never "the picture": a
    // click on a clip in a slot selects the clip (or its caption wrapper), so
    // Ctrl+X takes the clip and leaves the slot.
    if (node.attrs && (node.attrs.slots || node.attrs.slot)) return false;
    var media = 0, stray = '';
    node.descendants(function (n) {
      if (n.type.name === 'styledDiv') return false;               // caption cell
      if (n.type.name === 'image' || n.type.name === 'video') { media++; return false; }
      if (n.isText) stray += n.text;
      return true;
    });
    return media === 1 && stray.trim() === '';
  }

  // Document position to node-select for a click on this <img>/<video> element.
  // INNERMOST qualifying styledDiv, not outermost: the 🖼×3 flex row is itself a
  // styledDiv holding three styledDiv cells, and clicking one picture there has
  // to select that CELL, never the whole row.
  function _mediaUnitPos(view, dom) {
    var pos = view.posAtDOM(dom, 0);
    var node = view.state.doc.nodeAt(pos);
    if (!node || (node.type.name !== 'image' && node.type.name !== 'video')) return null;
    var $pos = view.state.doc.resolve(pos);
    for (var d = $pos.depth; d >= 1; d--) {
      var anc = $pos.node(d);
      if (anc.type.name !== 'styledDiv') continue;
      if (!_isMediaWrapper(anc)) break;   // prose container — an outer one is only bigger
      return $pos.before(d);
    }
    return pos;
  }

  // Is the current selection a whole media unit (bare media OR its wrapper)?
  function _isMediaUnitSelection(sel) {
    var n = sel && sel.node;
    if (!n || !n.type) return false;
    if (n.type.name === 'image' || n.type.name === 'video') return true;
    return n.type.name === 'styledDiv' && _isMediaWrapper(n);
  }

  // Shared by both _findImageEditContext shapes: read src/size/align/caption off
  // a styledDiv media wrapper so the 🖼 modal can open pre-filled.
  function _wrapperEditCtx(wrapNode, from, to) {
    var found = null;
    wrapNode.descendants(function (n) {
      if (!found && (n.type.name === 'image' || n.type.name === 'video')) found = n;
    });
    if (!found) return null;
    var ws = _styleProbe(wrapNode.attrs.style), is = _styleProbe(found.attrs.style);
    var align = (ws.float === 'left' || ws.cssFloat === 'left') ? 'left'
              : (ws.float === 'right' || ws.cssFloat === 'right') ? 'right' : 'center';
    var width = ws.width || is.width || '';
    var caption = '', capFont = '', capAlignCss = '';
    wrapNode.descendants(function (n) {
      if (n.type.name === 'styledDiv') {
        // (dev1031) Line breaks survive the round trip: a <br> and a paragraph
        // boundary each come back as a newline in the caption box.
        var lines = [];
        n.forEach(function (blk) {
          var s = '';
          blk.descendants(function (t) {
            if (t.isText) s += t.text;
            else if (t.type.name === 'hardBreak') s += '\n';
          });
          lines.push(s);
        });
        caption += lines.join('\n');
        var cst = _styleProbe(n.attrs.style);
        capFont = cst.fontSize || capFont;                // (dev1030)
        capAlignCss = cst.textAlign || capAlignCss;       // (dev1031)
      }
      return n.type.name !== 'styledDiv';
    });
    // (dev1030) No-gap and caption size read back, so Replace keeps them.
    var cs = window.teCapSizeOf ? window.teCapSizeOf(capFont) : 'small';
    var ca = window.teCapAlignOf ? window.teCapAlignOf(capAlignCss) : 'center';
    var noGap = align !== 'center' && !!window.teFloatHasGap && !window.teFloatHasGap(ws);
    return {
      from: from, to: to,
      defaults: { src: found.attrs.src, uid: found.attrs.uid || '', size: _sizeBucket(width), align: align,   // (dev1312) uid
                  caption: caption.trim(), video: _mediaDefaults(found),
                  noGap: noGap, capSize: cs, capAlign: ca },
    };
  }

  function _findImageEditContext(editor) {
    var state = editor.state, sel = state.selection;
    // (dev0757) The selection can now BE the wrapper (a click selects the whole
    // unit). The ancestor walk below would never find it — $from resolves to the
    // position BEFORE the node, and that parent chain excludes the node itself —
    // so handle this shape first, or 🖼 would insert a new picture instead of
    // editing the one that is visibly selected.
    // (dev0775) Carry the caption's HTML, not just its text. _wrapperEditCtx
    // reads captions with `if (t.isText) caption += t.text`, which drops every
    // MARK on the way — so a caption containing a link came back as bare words,
    // and rebuilding from it silently destroyed the link. That is how
    // "…eelgrass <a href=?i=709>See more</a>" became "…eelgrass See more" in
    // c.json from nothing but a re-size. Read it off the rendered DOM (the view
    // has it already) and hand it back so an UNEDITED caption is re-emitted
    // verbatim instead of being reconstructed from flattened text.
    function _withCaptionHtml(ctx) {
      if (!ctx) return ctx;
      try {
        var dom = editor.view.nodeDOM(ctx.from);
        if (dom && dom.querySelectorAll) {
          var capEl = null;
          dom.querySelectorAll('div').forEach(function (d2) {
            if (!d2.querySelector('img,video')) capEl = d2;   // last non-media div = caption
          });
          if (capEl) ctx.defaults.captionHtml = capEl.innerHTML;
        }
      } catch (_) {}
      return ctx;
    }
    // (dev1275) A wrapper that holds a slot frame, or more than one picture or
    // clip, is never "the picture". A 400px te-media wrapper with a whole
    // 3x2 frame inside it (row 3198) was taken for one clip: double-click any
    // clip, Replace, and all six were swapped for one.
    function _holdsMany(n) {
      var media = 0, frame = false;
      n.descendants(function (c) {
        if (c.attrs && (c.attrs.slots || c.attrs.slot)) frame = true;
        if (c.type.name === 'image' || c.type.name === 'video') media++;
        return !frame;
      });
      return frame || media > 1;
    }
    if (sel.node && sel.node.type && sel.node.type.name === 'styledDiv' && !_holdsMany(sel.node)) {
      var selCtx = _wrapperEditCtx(sel.node, sel.from, sel.from + sel.node.nodeSize);
      if (selCtx) return _withCaptionHtml(selCtx);
    }
    // outermost styledDiv ancestor that contains an image/video = modal wrapper
    var $from = sel.$from;
    for (var d = 1; d <= $from.depth; d++) {
      var wrapNode = $from.node(d);
      if (wrapNode.type.name !== 'styledDiv') continue;
      // (dev1044) Never the frame or a slot: with the caret in an empty slot,
      // the frame's first clip would be "found" here and 🖼 would REPLACE the
      // whole frame with one picture. Skipped, 🖼 inserts into the slot.
      if (wrapNode.attrs.slots || wrapNode.attrs.slot) continue;
      if (_holdsMany(wrapNode)) continue;   // (dev1275)
      var ctx =_wrapperEditCtx(wrapNode, $from.before(d), $from.before(d) + wrapNode.nodeSize);
      if (ctx) return _withCaptionHtml(ctx);
    }
    // bare selected image/video node
    var selNode = sel.node && sel.node.type
      && (sel.node.type.name === 'image' || sel.node.type.name === 'video') ? sel.node : null;
    if (selNode) {
      var st = _styleProbe(selNode.attrs.style);
      var al = (st.float === 'left' || st.cssFloat === 'left') ? 'left'
             : (st.float === 'right' || st.cssFloat === 'right') ? 'right' : 'center';
      return {
        from: sel.from, to: sel.to,
        defaults: { src: selNode.attrs.src, uid: selNode.attrs.uid || '', size: _sizeBucket(st.width), align: al, caption: '',   // (dev1312) uid
                    video: _mediaDefaults(selNode),
                    noGap: al !== 'center' && !!window.teFloatHasGap && !window.teFloatHasGap(st) },
      };
    }
    return null;
  }

  function insertImage(editor) {
    // (dev0622) Reuse v1's full image modal (UID-or-URL source, size, alignment,
    // caption) — it just hands back HTML; StyledDiv/StyledImage preserve it.
    // (dev0623) If an image is selected (click it, or double-click), the modal
    // opens pre-filled and REPLACES that image instead of inserting a new one.
    var editCtx = _findImageEditContext(editor);
    if (typeof window.teShowImageModal === 'function') {
      window.teShowImageModal(function (html) {
        if (editCtx) {
          editor.chain().focus()
            .deleteRange({ from: editCtx.from, to: editCtx.to })
            .insertContentAt(editCtx.from, html).run();
        } else {
          editor.chain().focus().insertContent(html).run();
        }
      }, editCtx ? editCtx.defaults : undefined);
      return;
    }
    // Fallback when v1's modal isn't loaded — still honours a video URL.
    var url = prompt('Image or video URL (https://…):', '');
    if (!url) return;
    url = url.trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    var css = 'max-width:100%;width:400px;display:inline-block;border-radius:4px;';
    var isVid = (typeof window.teIsVideoUrl === 'function')
      ? window.teIsVideoUrl(url) : /\.(mp4|webm|ogv|mov|m4v)$/i.test(url.split(/[?#]/)[0]);
    editor.chain().focus().insertContent(
      isVid
        ? '<video src="' + url.replace(/"/g, '&quot;') + '" style="' + css + '" controls playsinline preload="metadata"></video>'
        : '<img src="' + url.replace(/"/g, '&quot;') + '" style="' + css + '">'
    ).run();
  }

  // (dev0623) Row of up to 3 images side by side (flex; 3 = left/center/right,
  // 2 = left/right). Each cell is a styledDiv, so you can click into a cell and
  // type a caption line under its image.
  function _resolveImgSrc(v) {
    v = (v || '').trim();
    if (!v) return null;
    if (/^https?:\/\//i.test(v)) return v;
    // (dev0769) Same trap the 🖼 modal was in: from the C screen `window.data` is
    // c.json's collections, not ml.json, so every UID here missed too. teMlRows
    // (xe.js) knows which table a UID belongs to.
    var rows = (typeof window.teMlRows === 'function') ? window.teMlRows()
             : (Array.isArray(window.data) ? window.data : []);
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && String(rows[i].UID) === v) return rows[i].link || null;
    }
    return null;
  }
  function insertImageRow(editor) {
    var raw = prompt('Image row — up to 3 sources (UID number or https:// URL), separated by spaces or commas:', '');
    if (!raw) return;
    var parts = raw.split(/[,\s]+/).filter(Boolean).slice(0, 3);
    var urls = [], bad = [];
    parts.forEach(function (p) {
      var u = _resolveImgSrc(p);
      if (u) urls.push(u); else bad.push(p);
    });
    if (bad.length) _toast('No image link for: ' + bad.join(', '));
    if (!urls.length) return;
    var cells = urls.map(function (u) {
      return '<div style="flex:1 1 0;min-width:0;text-align:center;">' +
        '<img src="' + u.replace(/"/g, '&quot;') + '" style="max-width:100%;border-radius:4px;" alt=""></div>';
    }).join('');
    editor.chain().focus().insertContent(
      '<div style="display:flex;gap:12px;justify-content:space-between;align-items:flex-start;margin:12px 0;">' + cells + '</div>'
    ).run();
  }

  // ── (dev1044) SLOT FRAME ▯▯▯ ────────────────────────────────────────────────
  // A row of 2-4 EMPTY slots, side by side, for portrait clips (three of them
  // fill a phone's sideways screen). Fill one by clicking it and pasting a clip
  // cut elsewhere with Ctrl+X, or by clicking it and using 🖼. Plain styledDivs
  // with the te-frame / te-fslot class, so no new node type and every render
  // context draws it as the flex row it is. NOT "te-slot": that name belongs to
  // dev0770's old Video-of-the-day placeholder, which c.json still holds.
  var SLOTS_ROW_CSS = 'display:flex;gap:8px;justify-content:center;align-items:flex-start;margin:12px 0;';
  var SLOT_CELL_CSS = 'flex:1 1 0%;min-width:0;text-align:center;';
  function _isSlotsRow(n) { return !!(n && n.type && n.type.name === 'styledDiv' && n.attrs.slots); }
  function _isSlotCell(n) { return !!(n && n.type && n.type.name === 'styledDiv' && n.attrs.slot); }
  // (dev1274) `style` = a sibling slot's, so a refilled slot in a landscape
  // frame keeps its 16:9 shape.
  function _emptySlotCell(schema, style) {
    return schema.nodes.styledDiv.create({ style: style || SLOT_CELL_CSS, slot: true }, schema.nodes.paragraph.create());
  }

  // (dev1274) n across, `rows` frames stacked, portrait or landscape. Each row
  // is its own te-frame, so the slot keeper and every render context treat it
  // exactly like the old single row. Landscape slots carry aspect-ratio:16/9
  // so an empty one already has the clip's shape.
  // (dev1276) FRAME WIDTH, as % of the line, centred. `--fw` (the same as a
  // fraction) is for the New wide page, where boot.js sizes a frame from the
  // text column (--sm-txr) rather than the whole line. 100 = no width at all,
  // exactly the dev1044 frame.
  function _frameCss(css, pct) {
    css = String(css || SLOTS_ROW_CSS).replace(/(^|;)\s*(width|--fw|margin|margin-left|margin-right)\s*:[^;]*/gi, '$1')
      .replace(/;{2,}/g, ';').replace(/^;/, '');
    if (css && !/;\s*$/.test(css)) css += ';';
    if (!pct || pct >= 100) return css + 'margin:12px 0;';
    return css + 'width:' + pct + '%;--fw:' + (pct / 100) + ';margin:12px auto;';
  }
  function _frameWidthOf(node) {
    var m = /(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)%/i.exec((node && node.attrs.style) || '');
    return m ? Math.round(parseFloat(m[1])) : 100;
  }
  // The frame the caret is in, and the frames stacked right above and below it
  // (one ▯▯▯ insert makes one te-frame per row): [{pos, node}].
  function _frameGroupAtCaret(editor) {
    var $f = editor.state.selection.$from;
    for (var d = $f.depth; d >= 1; d--) {
      if (!_isSlotsRow($f.node(d))) continue;
      var parent = $f.node(d - 1), idx = $f.index(d - 1), start = $f.start(d - 1);
      // Same frame = touching rows with the same style and the same slots;
      // a different frame that happens to sit right against it is left alone.
      var me = parent.child(idx);
      var sig = function (n) {
        return _isSlotsRow(n) ? (n.attrs.style || '') + '|' + n.childCount + '|' + (n.firstChild ? n.firstChild.attrs.style : '') : null;
      };
      var key = sig(me), lo = idx, hi = idx;
      while (lo > 0 && sig(parent.child(lo - 1)) === key) lo--;
      while (hi < parent.childCount - 1 && sig(parent.child(hi + 1)) === key) hi++;
      var out = [], p = start;
      for (var i = 0; i < parent.childCount; i++) {
        if (i >= lo && i <= hi) out.push({ pos: p, node: parent.child(i) });
        p += parent.child(i).nodeSize;
      }
      return out;
    }
    return null;
  }
  function setFrameWidth(editor, pct) {
    var g = _frameGroupAtCaret(editor);
    if (!g) return false;
    var tr = editor.state.tr;
    g.forEach(function (f) {
      tr.setNodeMarkup(f.pos, undefined, Object.assign({}, f.node.attrs, { style: _frameCss(f.node.attrs.style, pct) }));
    });
    editor.view.dispatch(tr);
    editor.commands.focus();
    return true;
  }

  function insertSlotFrame(editor, n, rows, shape, widthPct) {
    rows = Math.max(1, rows || 1);
    var cellCss = SLOT_CELL_CSS + (shape === 'landscape' ? 'aspect-ratio:16/9;' : '');
    var cells = '';
    for (var i = 0; i < n; i++) cells += '<div class="te-fslot" style="' + cellCss + '"><p></p></div>';
    var html = '', rowCss = _frameCss(SLOTS_ROW_CSS, widthPct);
    for (var r = 0; r < rows; r++) html += '<div class="te-frame" style="' + rowCss + '">' + cells + '</div>';
    html += '<p></p>';
    // Goes AFTER whatever is selected (a clicked picture is never replaced),
    // and with the caret already in a frame, BELOW that frame, never inside
    // one of its slots.
    var sel = editor.state.selection, $from = sel.$from, at = sel.empty ? sel.from : sel.to;
    for (var d = $from.depth; d >= 1; d--) {
      if (_isSlotsRow($from.node(d))) { at = $from.after(d); break; }
    }
    // (dev1275) …and never inside a picture's own wrapper (te-media, or a
    // div that is one picture + caption): the frame went in there in row 3198
    // and took the wrapper's 400px width. Below the outermost such wrapper.
    $from = editor.state.doc.resolve(at);
    for (var d2 = 1; d2 <= $from.depth; d2++) {
      var an = $from.node(d2);
      if (an.type.name === 'styledDiv' && !an.attrs.slots && !an.attrs.slot && (an.attrs.media || _isMediaWrapper(an))) {
        at = $from.after(d2); break;
      }
    }
    editor.chain().focus().insertContentAt(at, html).run();
    // Caret into the first slot, ready for Ctrl+V. insertContentAt may have
    // replaced an empty line, so look from just before `at`.
    var rowPos = null;
    editor.state.doc.nodesBetween(Math.max(0, at - 2), editor.state.doc.content.size, function (node, pos) {
      if (rowPos !== null) return false;
      if (_isSlotsRow(node) && pos >= at - 2) { rowPos = pos; return false; }
      return true;
    });
    if (rowPos !== null) editor.chain().setTextSelection(rowPos + 3).scrollIntoView().run();
  }

  function showSlotPicker(anchorBtn) {
    var old = document.getElementById('xe2SlotPicker');
    if (old) { old.remove(); return; }
    var r = anchorBtn.getBoundingClientRect();
    var pop = document.createElement('div');
    pop.id = 'xe2SlotPicker';
    pop.style.cssText = 'position:fixed;z-index:36800;background:#0d0d1e;border:1px solid #4af;' +
      'border-radius:8px;padding:6px;box-shadow:0 6px 24px rgba(0,0,0,0.7);' +
      'left:' + r.left + 'px;top:' + (r.bottom + 4) + 'px;display:flex;flex-direction:column;gap:6px;' +
      'color:#cde;font:12px sans-serif;';
    // (dev1274) Shape, slots across and rows, remembered for next time.
    var pick = { shape: 'portrait', across: 3, rows: 1, width: 100 };
    try { Object.assign(pick, JSON.parse(localStorage.getItem('xe2SlotPick') || '{}')); } catch (e) {}
    var WIDTHS = [100, 80, 60, 40];
    // (dev1276) Caret in a frame: resize THAT frame (all its stacked rows)
    // first, then the usual "insert a new one" choices below.
    var grp = _api ? _frameGroupAtCaret(_api.editor) : null;
    if (grp) {
      var cur = _frameWidthOf(grp[0].node);
      var line0 = document.createElement('div');
      line0.style.cssText = 'display:flex;align-items:center;gap:4px;padding-bottom:6px;border-bottom:1px solid #2a4a6a;';
      line0.innerHTML = '<span style="width:96px;">This frame\'s width</span>';
      WIDTHS.forEach(function (v) {
        var b = document.createElement('button');
        b.className = 'xe2-btn';
        b.textContent = v + '%';
        if (v === cur) { b.style.background = '#0a3052'; b.style.borderColor = '#4af'; }
        b.onmousedown = function (ev) { ev.preventDefault(); };
        b.onclick = function () {
          pop.remove();
          document.removeEventListener('mousedown', onDoc, true);
          if (_api) setFrameWidth(_api.editor, v);
        };
        line0.appendChild(b);
      });
      pop.appendChild(line0);
      var newHdr = document.createElement('div');
      newHdr.textContent = 'Or insert a new frame below:';
      pop.appendChild(newHdr);
    }
    function choiceRow(label, key, values, names) {
      var line = document.createElement('div');
      line.style.cssText = 'display:flex;align-items:center;gap:4px;';
      line.innerHTML = '<span style="width:52px;">' + label + '</span>';
      values.forEach(function (v, i) {
        var b = document.createElement('button');
        b.className = 'xe2-btn';
        b.textContent = names ? names[i] : String(v);
        b.dataset.k = key; b.dataset.v = String(v);
        b.onmousedown = function (ev) { ev.preventDefault(); };
        b.onclick = function () { pick[key] = v; refresh(); };
        line.appendChild(b);
      });
      pop.appendChild(line);
    }
    choiceRow('Shape', 'shape', ['portrait', 'landscape'], ['▯ Portrait', '▭ Landscape']);
    choiceRow('Across', 'across', [1, 2, 3, 4]);
    choiceRow('Rows', 'rows', [1, 2, 3]);
    choiceRow('Width', 'width', WIDTHS, WIDTHS.map(function (v) { return v + '%'; }));   // (dev1276)
    var prev = document.createElement('div');
    prev.style.cssText = 'display:flex;flex-direction:column;gap:3px;align-items:center;padding:4px 0;';
    pop.appendChild(prev);
    var go = document.createElement('button');
    go.className = 'xe2-btn';
    go.style.cssText = 'border-color:#4af;color:#8ef;';
    go.onmousedown = function (ev) { ev.preventDefault(); };
    go.onclick = function () {
      pop.remove();
      document.removeEventListener('mousedown', onDoc, true);
      try { localStorage.setItem('xe2SlotPick', JSON.stringify(pick)); } catch (e) {}
      if (_api) insertSlotFrame(_api.editor, pick.across, pick.rows, pick.shape, pick.width);
    };
    pop.appendChild(go);
    function refresh() {
      var bs = pop.querySelectorAll('button[data-k]');
      for (var i = 0; i < bs.length; i++) {
        var on = String(pick[bs[i].dataset.k]) === bs[i].dataset.v;
        bs[i].style.background = on ? '#0a3052' : '';
        bs[i].style.borderColor = on ? '#4af' : '';
      }
      var land = pick.shape === 'landscape', w = land ? 22 : 9, h = land ? 13 : 16, html = '';
      for (var r = 0; r < pick.rows; r++) {
        html += '<div>';
        for (var c = 0; c < pick.across; c++) html += '<span style="display:inline-block;width:' + w + 'px;height:' + h + 'px;border:1px solid #6af;border-radius:2px;margin:0 1px;"></span>';
        html += '</div>';
      }
      prev.innerHTML = html;
      go.textContent = 'Insert ' + pick.across + ' across × ' + pick.rows + (pick.rows > 1 ? ' rows, ' : ' row, ') + pick.shape +
        ((pick.width || 100) < 100 ? ', ' + pick.width + '% wide' : '');
    }
    refresh();
    function onDoc(e) {
      if (!pop.contains(e.target) && e.target !== anchorBtn) {
        pop.remove();
        document.removeEventListener('mousedown', onDoc, true);
      }
    }
    document.addEventListener('mousedown', onDoc, true);
    document.body.appendChild(pop);
  }

  // What a clip or picture looks like once it sits in a slot: it fills the slot
  // (width 100%, no float, no px width, no outside margin), and a caption
  // wrapper is centred rather than floated. Returns the author's own string
  // when nothing needs changing, so an already-fitted clip is never rewritten.
  var _SLOT_DROP = ['float', 'width', 'max-width', 'min-width', 'display', 'box-sizing',
    'margin', 'margin-left', 'margin-right', 'margin-top', 'margin-bottom',
    'padding', 'padding-left', 'padding-right'];
  function _slotCss(css, isMedia) {
    var st = _styleProbe(css || '');
    var before = st.cssText;
    _SLOT_DROP.forEach(function (p) { st.removeProperty(p); });
    if (isMedia) st.setProperty('width', '100%');
    else st.setProperty('text-align', 'center');
    return st.cssText === before ? css : st.cssText;
  }

  // The frame keeps its slots, and a clip in a slot fills it. Runs after every
  // change to the document (a ProseMirror appendTransaction, so it lands in the
  // same undo step as the change it answers). It touches te-frame rows only.
  //   1. A frame that lost a slot gets an empty one back, where it was. Cutting
  //      a captioned clip out of a slot would otherwise delete the SLOT too
  //      (ProseMirror removes a block left with nothing in it), and the frame
  //      would shrink to 2 wide clips. Deleting the whole frame is unaffected.
  //   2. Every picture/clip inside a slot is fitted to it (_slotCss).
  function _slotAppend(trs, oldState, newState) {
    if (!trs.some(function (t) { return t.docChanged; })) return null;
    var tr = newState.tr, changed = false;
    function mapPos(p, assoc) { for (var i = 0; i < trs.length; i++) p = trs[i].mapping.map(p, assoc); return p; }
    var rows = [];
    oldState.doc.descendants(function (n, pos) {
      if (_isSlotsRow(n)) { rows.push({ pos: pos, size: n.nodeSize, count: n.childCount }); return false; }
      return true;
    });
    // The slot the old selection sat in: a refilled slot goes back to ITS place.
    var selCell = null, $f = oldState.selection.$from, $t = oldState.selection.$to;
    for (var d = $f.depth; d >= 1; d--) {
      if (_isSlotCell($f.node(d)) && _isSlotsRow($f.node(d - 1))) {
        if ($t.depth >= d && $t.before(d) === $f.before(d)) selCell = { rowPos: $f.before(d - 1), index: $f.index(d - 1) };
        break;
      }
    }
    for (var i = rows.length - 1; i >= 0; i--) {      // last first: earlier positions stay valid
      var r = rows[i];
      var na = mapPos(r.pos, 1), nb = mapPos(r.pos + r.size, -1);
      var node = newState.doc.nodeAt(na);
      if (!_isSlotsRow(node) || node.nodeSize !== nb - na) continue;   // frame gone or moved
      var missing = r.count - node.childCount;
      if (missing <= 0) continue;
      var idx = (selCell && selCell.rowPos === r.pos) ? Math.min(selCell.index, node.childCount) : node.childCount;
      var p = na + 1;
      for (var k = 0; k < idx; k++) p += node.child(k).nodeSize;
      var add = [];
      var sib = node.childCount ? node.child(0).attrs.style : null;   // (dev1274)
      for (var m = 0; m < missing; m++) add.push(_emptySlotCell(newState.schema, sib));
      tr.insert(p, add);
      changed = true;
    }
    tr.doc.descendants(function (n, pos) {
      if (!_isSlotCell(n)) return true;
      // (dev1274) The slot's UID label follows the clip in it: set when a
      // UID-pasted clip arrives, cleared when it is cut out or moved.
      var cu = null;
      n.descendants(function (c) {
        if (cu === null && (c.type.name === 'image' || c.type.name === 'video') && c.attrs.uid) cu = c.attrs.uid;
        return cu === null;
      });
      if ((n.attrs.uid || null) !== cu) {
        tr.setNodeMarkup(pos, undefined, Object.assign({}, n.attrs, { uid: cu }));
        changed = true;
      }
      n.descendants(function (c, cpos) {
        var abs = pos + 1 + cpos, ns;
        if (c.type.name === 'styledDiv') {
          if (!c.attrs.slots && !c.attrs.slot && _isMediaWrapper(c)) {
            ns = _slotCss(c.attrs.style, false);
            if (ns !== c.attrs.style) { tr.setNodeMarkup(abs, undefined, Object.assign({}, c.attrs, { style: ns })); changed = true; }
          }
          return true;
        }
        if (c.type.name === 'image' || c.type.name === 'video') {
          ns = _slotCss(c.attrs.style, true);
          if (ns !== c.attrs.style) { tr.setNodeMarkup(abs, undefined, Object.assign({}, c.attrs, { style: ns })); changed = true; }
          return false;
        }
        return true;
      });
      return false;
    });
    return changed ? tr : null;
  }

  // XE2Lib doesn't export ProseMirror's Plugin class; every plugin already in
  // the state is an instance of it, so borrow the constructor from one.
  function _addSlotKeeper(editor) {
    try {
      var P = editor.state.plugins.length && editor.state.plugins[0].constructor;
      if (!P) return;
      editor.registerPlugin(new P({ appendTransaction: _slotAppend }));
    } catch (e) { console.warn('[xe2] slot keeper not installed', e); }
  }

  // ── (dev0623) ⊘ HideSection — v1 parity: wrap the selected lines in div.te-cut
  // (hidden in every render, kept as notes in Xe). Cursor inside a hidden
  // block → the same button SHOWS it again (unwraps).
  // (dev0763) A HideFromHere marker is also a teCut node, but it isn't a hidden
  // SECTION — unwrapping it here silently deleted the author's cut without ever
  // saying so. Send it to its own button instead.
  function toggleHide(editor) {
    var state = editor.state;
    var cut = _findAncestor(state, 'teCut');
    if (cut && cut.node.attrs.below) {
      _toast('That red line is a HideFromHere marker — click ⊘ HideFromHere to remove it');
      editor.commands.focus();
      return;
    }
    if (cut) {
      try {
        editor.view.dispatch(state.tr.replaceWith(cut.pos, cut.pos + cut.node.nodeSize, cut.node.content));
        _toast('Shown again — renders in the slide now');
      } catch (e) { console.warn('[xe2] unhide failed', e); }
      editor.commands.focus();
      return;
    }
    var sel = state.selection;
    var range = sel.$from.blockRange(sel.$to);
    if (!range) return;
    var parent = range.parent;
    var nodes = [];
    for (var i = range.startIndex; i < range.endIndex; i++) nodes.push(parent.child(i));
    if (!nodes.length) return;
    if (!_cutHasText(nodes)) { _toastEmptyCut(editor); return; }
    try {
      var cutNode = editor.schema.nodes.teCut.create(null, nodes);
      editor.view.dispatch(state.tr.replaceWith(range.start, range.end, cutNode));
    } catch (e) { _toast('That selection can’t be hidden as a block — select whole lines'); }
    editor.commands.focus();
  }

  // (dev0882) THE EMPTY-CUT FOOTGUN. A teCut with no text parses back as
  // `below:true` — a HideFromHere marker — because before dev0712 an empty
  // hidden block could not have meant anything else. So hiding a BLANK line
  // silently stopped the slide rendering from that point down, which is the
  // "I hid one line and the text after the second part didn't show" report.
  // Reproduced in jsdom against the real _salApplyCutBelow: an empty te-cut
  // anywhere in section 2 of a 4-section card leaves TWO sections.
  //
  // The read side has to stay as it is — old rows depend on it — so this is
  // refused at the point of creation instead, which is the only place that
  // still knows the author meant "hide", not "cut".
  function _cutHasText(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      if ((nodes[i].textContent || '').trim()) return true;
    }
    return false;
  }
  function _toastEmptyCut(editor) {
    _toast('That line is empty — an empty hidden block reads as HideFromHere and would stop the slide rendering from there down');
    editor.commands.focus();
  }

  // (dev0882) ⊘ HideLine — hide the ONE line the cursor is on, with no
  // selection to make first. HideSection is the same idea over a block range;
  // a single note line (a confidence readout, a source, a reminder to
  // yourself) is what it is actually used for, and selecting the line first
  // was the whole of the cost. Same teCut node, so every render context
  // already hides it and nothing new had to learn about it.
  function hideLine(editor) {
    var state = editor.state;
    var cut = _findAncestor(state, 'teCut');
    if (cut && cut.node.attrs.below) {
      _toast('That red line is a HideFromHere marker — click ⊘ HideFromHere to remove it');
      editor.commands.focus();
      return;
    }
    if (cut) {
      try {
        editor.view.dispatch(state.tr.replaceWith(cut.pos, cut.pos + cut.node.nodeSize, cut.node.content));
        _toast('Shown again — renders in the slide now');
      } catch (e) { console.warn('[xe2] unhide failed', e); }
      editor.commands.focus();
      return;
    }
    var $from = state.selection.$from;
    var range = $from.blockRange($from);
    if (!range) { _toast('Put the cursor on the line you want hidden'); return; }
    var parent = range.parent, nodes = [];
    for (var i = range.startIndex; i < range.endIndex; i++) nodes.push(parent.child(i));
    if (!nodes.length) return;
    if (!_cutHasText(nodes)) { _toastEmptyCut(editor); return; }
    try {
      var cutNode = editor.schema.nodes.teCut.create(null, nodes);
      editor.view.dispatch(state.tr.replaceWith(range.start, range.end, cutNode));
      _toast('Line hidden — kept here as a note, shows in no render');
    } catch (e) { _toast('That line can’t be hidden here'); }
    editor.commands.focus();
  }
  // (dev0763) Drop an expand-all (▼▼) or collapse-all (▶▶) icon at the cursor.
  // It is inert HERE — clicking it in the editor just puts the caret beside it
  // (core.js skips editor clicks) — and live on the slide, where a tap opens or
  // shuts every collapsible in the same slide.
  function insertXAll(editor, mode) {
    try {
      editor.chain().focus().insertContent({ type: 'xAll', attrs: { mode: mode } }).run();
      _toast(mode === 'close'
        ? 'Collapse-all icon added — on the slide it shuts every collapsible'
        : 'Expand-all icon added — on the slide it opens every collapsible');
    } catch (e) { _toast('That icon can’t go here'); }
  }

  // (dev1261) A plain blue triangle (▶ right, ▼ down) typed at the cursor, the
  // same blue as a collapsible's own marker. Ordinary coloured text, not a
  // control: it does nothing when clicked. The colour is not carried on, so the
  // next letters typed come out in the normal colour.
  function insertBlueTriangle(editor, glyph) {
    try {
      editor.chain().focus()
        .insertContent({ type: 'text', text: glyph, marks: [{ type: 'triColor' }] })
        .unsetMark('triColor').unsetMark('textColor')
        .run();
    } catch (e) { _toast('A triangle can’t go here'); }
  }

  // (dev0902) ─ TICK BOXES ────────────────────────────────────────────────────
  // Every text line the current selection touches. A bare cursor means the one
  // line it sits on — no aiming, no selecting, which is the point: the box goes
  // at the START of the line wherever in it the caret happens to be.
  function _cbTargetBlocks(state) {
    var sel = state.selection, out = [];
    if (sel.empty) {
      var $f = sel.$from, d = $f.depth;
      while (d > 0 && !$f.node(d).isTextblock) d--;
      var n = $f.node(d);
      if (n && n.isTextblock) out.push({ node: n, start: $f.start(d) });
      return out;
    }
    state.doc.nodesBetween(sel.from, sel.to, function (node, pos) {
      if (node.isTextblock) out.push({ node: node, start: pos + 1 });
    });
    return out;
  }

  // Add or remove one colour of box on every target line.
  //
  // ONE BUTTON, BOTH DIRECTIONS: if even one target line is missing this colour
  // the whole pass ADDS, so dragging down ten lines and clicking once boxes all
  // ten; click again on a fully-boxed run and it strips them. That is the shape
  // a bulk pass over a card's notes actually needs.
  //
  // Order is fixed q-then-r no matter which button is pressed first, so two
  // boxes always line up in the same columns down the page — the blue one is
  // always yours, the red one is always the reviewer's, at a glance.
  function insertCheckBox(editor, kind) {
    kind = kind === 'r' ? 'r' : 'q';
    var state = editor.state;
    var type = state.schema.nodes.checkBox;
    if (!type) return;
    var blocks = _cbTargetBlocks(state);
    if (!blocks.length) { _toast('Put the cursor on a text line first'); return; }

    // Read every line before changing any of them: `adding` has to be decided
    // across the whole run, not per line.
    var info = blocks.map(function (b) {
      var off = 0, hit = null;
      for (var i = 0; i < b.node.childCount; i++) {
        var ch = b.node.child(i);
        if (ch.type.name !== 'checkBox') break;   // leading run only
        if (ch.attrs.kind === kind) hit = { node: ch, pos: b.start + off };
        off += ch.nodeSize;
      }
      return { start: b.start, end: b.start + off, hit: hit };
    });
    var adding = info.some(function (x) { return !x.hit; });

    // Descending document order, so an edit never shifts a position still to
    // come. One transaction, so one undo step takes the whole pass back.
    var tr = state.tr, n = 0;
    info.slice().sort(function (a, b) { return b.start - a.start; }).forEach(function (x) {
      try {
        if (adding) {
          if (x.hit) return;
          // q owns the first slot; r goes after whatever leading boxes exist.
          tr.insert(kind === 'q' ? x.start : x.end, type.create({ kind: kind, checked: false }));
        } else {
          tr.delete(x.hit.pos, x.hit.pos + x.hit.node.nodeSize);
        }
        n++;
      } catch (e) { /* a line that can't take one is skipped, not fatal */ }
    });
    if (!n) { editor.commands.focus(); return; }
    try { editor.view.dispatch(tr); }
    catch (e) { _toast('A box can’t go on those lines'); return; }
    var what = kind === 'r' ? 'Review' : 'Quiz';
    _toast(what + ' box ' + (adding ? 'added to ' : 'removed from ')
           + n + ' line' + (n === 1 ? '' : 's'));
    editor.commands.focus();
  }

  // Push a tick made in the Xs PREVIEW back into the live document. The preview
  // renders _api.getFtext(), so the Nth .te-cb on screen is the Nth checkBox
  // node here — no id plumbing, and no way for the two to disagree.
  function setCheckboxByIndex(idx, checked) {
    if (!_api || !_api.editor) return false;
    var ed = _api.editor, hit = null, n = 0;
    ed.state.doc.descendants(function (node, pos) {
      if (node.type.name !== 'checkBox') return;
      if (n === idx) hit = { node: node, pos: pos };
      n++;
    });
    if (!hit) return false;
    try {
      ed.view.dispatch(ed.state.tr.setNodeMarkup(hit.pos, null,
        { kind: hit.node.attrs.kind, checked: !!checked }));
    } catch (e) { return false; }
    return true;
  }

  // (dev0894) PASTE AS PLAIN TEXT. A browser copy of a web page brings avatars,
  // icons and pictures along with the words; the sanitizer keeps images because
  // most pastes want them. This button is the other choice: TEXT ONLY. The
  // clipboard's text/plain flavour is read directly, so no markup ever reaches
  // ProseMirror — blank-line groups become paragraphs, single newlines become
  // hard breaks. A clipboard read can be refused (no permission, or the document
  // isn't focused), so there is a textarea fallback the user pastes into.
  function _insertPlainText(editor, text) {
    if (!text || !text.trim()) { _toast('Clipboard has no text'); return; }
    var blocks = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/);
    var nodes = [];
    blocks.forEach(function (blk) {
      var lines = blk.split('\n').map(function (l) { return l.replace(/[ \t]+$/, ''); });
      if (!lines.join('').trim()) return;
      var content = [];
      lines.forEach(function (line, i) {
        if (i) content.push({ type: 'hardBreak' });
        if (line) content.push({ type: 'text', text: line });
      });
      nodes.push({ type: 'paragraph', content: content });
    });
    if (!nodes.length) { _toast('Clipboard has no text'); return; }
    editor.chain().focus().insertContent(nodes).run();
    _toast('Pasted ' + nodes.length + ' paragraph' + (nodes.length === 1 ? '' : 's') + ' as plain text');
  }

  function _plainTextFallback(editor) {
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:100060;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;';
    var box = document.createElement('div');
    box.style.cssText = 'background:#1b1b32;border:1px solid #456;border-radius:8px;padding:14px;width:min(680px,90vw);color:#cde;font-size:14px;';
    box.innerHTML = '<div style="margin-bottom:8px;">Press Ctrl+V here, then click Insert — the text goes in without pictures or styling.</div>';
    var ta = document.createElement('textarea');
    ta.style.cssText = 'width:100%;height:220px;background:#0f0f1e;color:#eee;border:1px solid #456;border-radius:5px;padding:8px;font-size:14px;';
    var row = document.createElement('div');
    row.style.cssText = 'margin-top:10px;display:flex;gap:8px;justify-content:flex-end;';
    var ok = document.createElement('button'); ok.className = 'xe2-btn'; ok.textContent = 'Insert';
    var no = document.createElement('button'); no.className = 'xe2-btn'; no.textContent = 'Cancel';
    row.appendChild(no); row.appendChild(ok);
    box.appendChild(ta); box.appendChild(row); wrap.appendChild(box);
    document.body.appendChild(wrap);
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    no.onclick = close;
    ok.onclick = function () { var t = ta.value; close(); _insertPlainText(editor, t); };
    wrap.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    }, true);
    setTimeout(function () { ta.focus(); }, 0);
  }

  function pastePlainText(editor) {
    var read = (navigator.clipboard && navigator.clipboard.readText)
      ? navigator.clipboard.readText() : Promise.reject(new Error('no clipboard API'));
    read.then(function (txt) {
      if (txt && txt.trim()) _insertPlainText(editor, txt);
      else _plainTextFallback(editor);
    }).catch(function () { _plainTextFallback(editor); });
  }

  // (dev0770) LINK TARGETS. Besides a web address, a link can now point INTO the
  // collection:
  //
  //     V.709                  → the ml.json row with UID 709, opened in V
  //     C.Octopus Hatchlings   → the c.json grid with that gname, opened in G
  //
  // Both become the app's OWN deep-link URLs — `?i=709` and `?c=Octopus%20…`,
  // which boot.js has understood since dev0253. That matters: the href is a real
  // address, so copy-link and open-in-new-tab still work and the link survives
  // being read outside the app. A delegated click handler (boot.js) intercepts
  // it first and opens the item in place, with the back arrow, instead of
  // reloading. No /unlock suffix — that is the private dev key and does not
  // belong in public page HTML.
  function _salLinkHref(y) {
    y = String(y || '').trim();
    var m = y.match(/^V\s*\.\s*(.+)$/i);
    if (m) return '?i=' + encodeURIComponent(m[1].trim());
    m = y.match(/^C\s*\.\s*(.+)$/i);
    if (m) return '?c=' + encodeURIComponent(m[1].trim());
    if (!/^[a-z]+:\/\//i.test(y) && !/^(mailto:|#|\?|\/)/i.test(y)) y = 'https://' + y;
    return y;
  }
  // Show an existing href back in the shorthand it was written in, so re-opening
  // the prompt on a `V.709` link offers `V.709` rather than `?i=709`.
  // (dev0771) Lower case, per the author: `v.709`, not `V.709`. Reading it back
  // is case-insensitive either way — this is only what we OFFER.
  function _salLinkShorthand(href) {
    href = String(href || '');
    var m = href.match(/^\?i=([^&]+)/); if (m) return 'v.' + decodeURIComponent(m[1]);
    m = href.match(/^\?c=([^&]+)/);     if (m) return 'c.' + decodeURIComponent(m[1]);
    return href;
  }

  function setLink(editor) {
    // (dev0772) Offer the link back in the SAME "text;target" shape it is typed
    // in, not the target alone — otherwise re-opening an existing link showed
    // only half of it and editing the wording meant retyping it from scratch.
    //
    // Selecting the whole link first is what makes the label readable at all
    // (a bare cursor inside it spans no text), and it is also what lets a new
    // label REPLACE the old one rather than land inside it.
    if (editor.isActive('link') && editor.state.selection.empty) {
      editor.chain().focus().extendMarkRange('link').run();
    }
    var prevHref = editor.getAttributes('link').href || '';
    var prevShort = _salLinkShorthand(prevHref);
    var prevText = '';
    if (prevHref) {
      try {
        var s = editor.state.selection;
        prevText = editor.state.doc.textBetween(s.from, s.to, ' ').trim();
      } catch (_) {}
    }
    // "text;target", unless the text IS the target (a link that never had a
    // label of its own) — then there is nothing to put in front of the ";".
    var prev = !prevHref ? ''
             : (prevText && prevText !== prevShort) ? prevText + ';' + prevShort
             : prevShort;
    // (dev0770) `label;target` — the text before the first ";" is what the reader
    // sees, in link blue; everything after it is where the link goes. No ";" and
    // the target is its own label, which is the old behaviour.
    var raw = prompt(
      'Link  —  "text;target"  (text optional)\n\n'
      + '  target can be:\n'
      + '    https://…  or  a bare domain\n'
      + '    v.709                  → open that ml.json row in V\n'
      + '    c.Octopus Hatchlings   → open that c.json grid in G\n\n'
      + '  e.g.  see the hatchlings;c.Octopus Hatchlings\n\n'
      + 'Blank removes the link.', prev);
    if (raw === null) return;
    raw = raw.trim();
    if (!raw) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return; }

    var semi = raw.indexOf(';');
    var label = semi >= 0 ? raw.slice(0, semi).trim() : '';
    var target = semi >= 0 ? raw.slice(semi + 1).trim() : raw;
    if (!target) { _toast('No target after the ";"'); return; }
    var href = _salLinkHref(target);

    // With a label, the link IS the text — insert it (replacing any selection).
    // Without one, mark the selected text; and with nothing selected either, the
    // target doubles as its own label so the click target is never zero-width.
    var selEmpty = editor.state.selection.empty;
    if (label || selEmpty) {
      editor.chain().focus().insertContent({
        type: 'text',
        text: label || target,
        marks: [{ type: 'link', attrs: { href: href } }],
      }).run();
      // Leave the cursor OUTSIDE the mark, or everything typed next joins the
      // link — the usual trailing-mark trap.
      editor.chain().focus().unsetMark('link').run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: href }).run();
  }

  // ── (dev0907) @@@ — a citation at the end of a fact line ────────────────────
  //
  // The ask, with hallucination in mind: every FACT on a page should carry its
  // own source, as specific as the page can make it, and the marker has to be
  // cheap enough — in space and in typing — that it can go on EVERY line rather
  // than being saved for the claims that felt shaky. So: three characters at the
  // end of the line, rendered small and dim, linking straight to the document
  // that backs that one sentence.
  //
  // Deliberately NOT a new ftext tag. An @@@ is an ordinary <a> whose visible
  // text happens to be "@@@", carrying class="te-cite". The link mark and its
  // class attribute are both already in the schema, so the marker round-trips an
  // autosave untouched. A new node type would have been dropped on the way in
  // AND on the way out — the trap dev0620 and dev0851 both hit — and none of
  // that risk would have bought anything here.
  //
  // The target goes through _salLinkHref like every other link, so a citation
  // can point at a URL, at another ml.json row (v.709), or at a grid (c.Name):
  // often enough the source is already in the collection.
  function _citeMarkOf(state, href) {
    return state.schema.marks.link.create({ href: href, class: 'te-cite' });
  }

  // The run of te-cite text sitting at the very END of a block, if there is one.
  // Cites are appended, so re-citing a line REPLACES its marker instead of
  // growing a row of them.
  function _citeTrailing(block) {
    var n = block.node;
    if (!n.childCount) return null;
    var last = n.child(n.childCount - 1);
    if (!last.isText) return null;
    var isCite = last.marks.some(function (m) {
      return m.type.name === 'link' && m.attrs && m.attrs.class === 'te-cite';
    });
    if (!isCite) return null;
    var end = block.start + n.content.size;
    return { from: end - last.nodeSize, to: end };
  }

  function insertCite(editor) {
    // The source is nearly always the page just read, i.e. already on the
    // clipboard. Pre-fill from it rather than pasting it silently: one Enter to
    // accept is as fast as a blind paste, and it cannot cite the wrong thing.
    var go = function (clip) { _citeApply(editor, clip); };
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then(
          function (t) { go(String(t || '').trim()); },
          function () { go(''); });
        return;
      }
    } catch (_) {}
    go('');
  }

  function _citeApply(editor, clip) {
    var state = editor.state;
    var blocks = _cbTargetBlocks(state);
    if (!blocks.length) { _toast('Put the cursor on a fact line first'); return; }
    // Only offer the clipboard when it actually looks like somewhere to go.
    if (!/^(https?:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}(\/|$)|v\.\d|c\..)/i.test(clip)) clip = '';

    var many = blocks.length > 1;
    var raw = prompt(
      'Cite  —  @@@ at the end of ' + (many ? ('these ' + blocks.length + ' lines') : 'this line')
      + '\n\n  where it points:\n'
      + '    https://…  or  a bare domain\n'
      + '    v.709                  → that ml.json row in V\n'
      + '    c.Octopus Hatchlings   → that c.json grid in G\n\n'
      + 'Blank removes the @@@ from ' + (many ? 'those lines' : 'the line') + '.', clip);
    if (raw === null) return;
    raw = raw.trim();
    var href = raw ? _salLinkHref(raw) : '';

    // Descending document order, so an edit never shifts a position still to
    // come. One transaction, so one undo takes the whole pass back.
    var tr = state.tr, added = 0, removed = 0;
    blocks.slice().sort(function (a, b) { return b.start - a.start; }).forEach(function (b) {
      try {
        var old = _citeTrailing(b);
        var end = b.start + b.node.content.size;
        if (old) { tr.delete(old.from, old.to); end = old.from; removed++; }
        if (href) { tr.insert(end, state.schema.text('@@@', [_citeMarkOf(state, href)])); added++; }
      } catch (e) { /* a line that can't take one is skipped, not fatal */ }
    });
    if (!added && !removed) { editor.commands.focus(); return; }
    try { editor.view.dispatch(tr); }
    catch (e) { _toast('A citation can’t go on those lines'); return; }
    _toast(href ? ('@@@ on ' + added + ' line' + (added === 1 ? '' : 's'))
                : ('@@@ removed from ' + removed + ' line' + (removed === 1 ? '' : 's')));
    editor.commands.focus();
  }

  // (dev1358) Every highlight in the document off, folded and parked text
  // included; words and all other formatting stay. One transaction = one undo.
  function stripHighlights(editor) {
    var state = editor.state, type = state.schema.marks.highlight, n = 0, prevEnd = -1;
    state.doc.descendants(function (node, pos) {
      if (!node.isInline || !type.isInSet(node.marks)) return;
      if (pos !== prevEnd) n++;   // neighbouring pieces (a bold word inside) are one highlight
      prevEnd = pos + node.nodeSize;
    });
    if (n) editor.view.dispatch(state.tr.removeMark(0, state.doc.content.size, type).removeStoredMark(type));
    _toast(n ? (n + ' highlight' + (n === 1 ? '' : 's') + ' removed') : 'No highlighting in this text');
    editor.view.focus();   // not commands.focus(): that scrolls to the cursor
  }

  // (dev1455) Tag chip: the SELECTED words become a tag on the row being edited.
  //   - A name the Dictionary has (label, common name, alias, former name): the tag
  //     is added, with a short note at the lower right. Already on the row: the note
  //     says "tag already there" and nothing changes.
  //   - A new name: the tag is made and added, and D opens on it with Check taxonomy
  //     running (WoRMS first, then GBIF, which is the one that knows land plants),
  //     for Phil to review. Nothing of the look-up is applied unasked: Apply All
  //     stays his click, as with d on T.
  // D sits at z-index 29500 and this editor at 35000, so the editor is put aside
  // while D is up (hidden, its keys off, and the marker the hotkey gates and D's own
  // Esc read is renamed). It comes back when D closes (window._dictAfterClose in
  // tags.js), with its cursor, selection and Undo steps as they were.
  var _parked = false;
  function _cornerNote(msg) {
    if (typeof window.toast === 'function') window.toast(msg, 2200, { corner: true });
  }
  function _parkForDict() {
    var ov = document.getElementById('xe2Overlay');
    if (!ov || _parked) return false;
    _parked = true;
    var mark = ov.querySelector('#textEditorOverlay');
    if (mark) mark.id = 'xe2ParkedMark';
    ov.style.display = 'none';
    return true;
  }
  function _unpark() {
    if (!_parked) return;
    _parked = false;
    var ov = document.getElementById('xe2Overlay');
    if (!ov) return;
    var mark = ov.querySelector('#xe2ParkedMark');
    if (mark) mark.id = 'textEditorOverlay';
    ov.style.display = 'flex';
    _dockRefresh();   // a merge or a CHILDREN click in D may have changed the row's tags
    // After core.js has put T's focus back (30 ms after D closes).
    setTimeout(function () {
      try { if (_api && _api.editor && document.getElementById('xe2Overlay')) _api.editor.view.focus(); } catch (e) {}
    }, 80);
  }
  // The Annotate dock beside the editor lists this row's tags: draw it again.
  function _dockRefresh() {
    try {
      var dock = document.getElementById('browseOverlay');
      if (!dock || dock.style.display !== 'flex' || !_row) return;
      if (typeof brShow !== 'function' || typeof _brRows === 'undefined' || typeof _brIdx === 'undefined'
          || typeof data === 'undefined') return;
      if (data[_brRows[_brIdx]] === _row) brShow(_brIdx);
    } catch (e) {}
  }
  function tagFromSelection(editor) {
    var L = window.tagsLib;
    if (!L || typeof L.resolve !== 'function' || typeof L.createTag !== 'function') {
      _cornerNote('The tag dictionary did not load'); return;
    }
    // Only a row of T has tags: not a config cell (c.json), not a tag's own text.
    if (_ext || _field !== 'ftext' || !_row || (_row.UID === undefined && _row.gname !== undefined)) {
      _cornerNote('No tags here: this text is not a row of T'); return;
    }
    var sel = editor.state.selection;
    var text = sel.empty ? '' : editor.state.doc.textBetween(sel.from, sel.to, ' ', ' ');
    var EDGE = '[\\s.,;:!?()\\[\\]{}"\'\\u2018\\u2019\\u201c\\u201d\\u2013\\u2014-]+';
    text = String(text || '').replace(/[\u00a0\u200b]/g, ' ').replace(/\s+/g, ' ')
      .replace(new RegExp('^' + EDGE + '|' + EDGE + '$', 'g'), '');
    if (!text) { _cornerNote('Select the words for the tag first'); return; }
    if (text.length > 60 || text.split(' ').length > 6) { _cornerNote('Too long for a tag: select the name only'); return; }

    if (!Array.isArray(_row.tags)) _row.tags = [];
    var id = L.resolve(text), isNew = false;
    if (!id) {
      var made = null;
      try { made = L.createTag({ label: text }); } catch (e) { made = null; }
      if (made && made.ok) { id = made.id; isNew = true; }
      else {
        // The words spell the id of a tag whose label now reads otherwise.
        var m = /^id exists: (.+)$/.exec((made && made.err) || '');
        if (m && typeof L.has === 'function' && L.has(m[1])) id = m[1];
        else { _cornerNote('Could not make the tag' + (made && made.err ? ': ' + made.err : '')); return; }
      }
    }
    if (_row.tags.indexOf(id) >= 0) {
      _cornerNote('tag already there');
      editor.view.focus();
      return;
    }
    _row.tags.push(id);
    _row.DateModified = nowIso();
    _persistRow();
    _dockRefresh();
    var label = (typeof L.labelFor === 'function' && L.labelFor(id)) || text;

    if (!isNew) {
      _cornerNote('Tag added: ' + label);
      editor.view.focus();
      return;
    }
    // A new entry: D, with the look-up running, for review.
    var openD = window.openDictCheckTag || window.openDictForTag;
    if (typeof openD !== 'function') { _cornerNote('New tag added: ' + label); return; }
    _parkForDict();
    window._dictAfterClose = _unpark;
    window._dictFromRow = { row: _row, tagId: id };   // as d on T: a CHILDREN click in D changes this row's tag
    try { openD(id); } catch (e) { console.warn('[xe2] could not open D', e); }
    if (!document.getElementById('dictOverlay')) {
      window._dictAfterClose = null;
      _unpark();
      _cornerNote('New tag added: ' + label);
    }
  }

  // (dev1358) THE CURSOR. The browser's own bar is 1px with no way to widen it
  // (caret-shape only offers bar / block / underscore, and block sits ON a
  // letter), so this draws a steady 2px one between the letters and hides the
  // browser's. It lies inside the scrolling box, beside ProseMirror's own
  // element, so it scrolls with the text and is never part of it. If a place
  // can't be measured, the browser's cursor shows again.
  function _ownCaret(mount, editor) {
    var bar = document.createElement('div');
    bar.id = 'xe2Caret';
    mount.appendChild(bar);
    var raf = 0, how = '', clickY = 0, lastTop = null;

    // Where a long line wraps, ONE position has two places: the end of the upper
    // row and the start of the lower one. The browser doesn't say which it
    // means, so go by what brought the cursor there.
    function pick(view, pos) {
      var lo = view.coordsAtPos(pos, 1), $p = view.state.doc.resolve(pos);
      if (!$p.parentOffset || $p.parentOffset === $p.parent.content.size) return lo;
      if (!($p.nodeBefore && $p.nodeBefore.isText && $p.nodeAfter && $p.nodeAfter.isText)) return lo;
      var up = view.coordsAtPos(pos, -1);
      if (up.bottom > lo.top + 2) return lo;   // same row: no wrap here
      if (how === 'End') return up;
      if (how === 'click') return clickY < (up.bottom + lo.top) / 2 ? up : lo;
      if (how === 'ArrowDown' && lastTop !== null) return up.top + mount.scrollTop > lastTop + 2 ? up : lo;
      if (how === 'ArrowUp' && lastTop !== null) return lo.top + mount.scrollTop < lastTop - 2 ? lo : up;
      return lo;
    }
    function draw() {
      raf = 0;
      if (editor.isDestroyed || !bar.isConnected) return;
      var view = editor.view, sel = view.state.selection, c = null;
      var on = sel.empty && !!sel.$cursor && view.hasFocus() && document.hasFocus();
      if (on) { try { c = pick(view, sel.head); } catch (_) {} }
      var ok = !!c && c.bottom - c.top > 1;
      mount.classList.toggle('xe2-owncaret', ok || !on);
      bar.style.display = ok ? 'block' : 'none';
      if (!ok) return;
      var box = mount.getBoundingClientRect();
      bar.style.left = (c.left - box.left - mount.clientLeft + mount.scrollLeft - 1) + 'px';
      bar.style.top = (c.top - box.top - mount.clientTop + mount.scrollTop) + 'px';
      bar.style.height = (c.bottom - c.top) + 'px';
    }
    function soon() { if (!raf) raf = requestAnimationFrame(draw); }
    function onKey(e) {
      if (/^(Shift|Control|Alt|Meta)$/.test(e.key)) return;
      how = e.key;
      // the row an up/down arrow starts from, measured in the text, since the key may scroll
      lastTop = bar.style.display === 'block' ? bar.getBoundingClientRect().top + mount.scrollTop : null;
      soon();
    }
    function onMouse(e) { how = 'click'; clickY = e.clientY; soon(); }

    mount.addEventListener('keydown', onKey, true);
    mount.addEventListener('keyup', soon, true);
    mount.addEventListener('mousedown', onMouse, true);
    mount.addEventListener('mouseup', soon, true);
    mount.addEventListener('load', soon, true);             // a picture arriving moves the text
    mount.addEventListener('loadedmetadata', soon, true);   // …and so does a clip
    ['transaction', 'focus', 'blur'].forEach(function (n) { editor.on(n, soon); });
    window.addEventListener('focus', soon);
    window.addEventListener('blur', soon);
    var ro = window.ResizeObserver ? new ResizeObserver(soon) : null;
    if (ro) { ro.observe(mount); ro.observe(editor.view.dom); }
    editor.on('destroy', function () {
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      window.removeEventListener('focus', soon);
      window.removeEventListener('blur', soon);
    });
    soon();
  }

  // ── toolbar spec: [label, title, handler(editor)] ; '|' = divider ────────────
  function toolbarSpec() {
    return [
      ['<b>B</b>', 'Bold (Ctrl+B)', function (e) { e.chain().focus().toggleBold().run(); }],
      ['<i>I</i>', 'Italic (Ctrl+I)', function (e) { e.chain().focus().toggleItalic().run(); }],
      ['<u>U</u>', 'Underline (Ctrl+U)', function (e) { e.chain().focus().toggleUnderline().run(); }],
      ['<small>sm</small>', 'Small text', function (e) { e.chain().focus().toggleMark('small').run(); }],
      // (dev1204)
      ['<s>S</s>', 'Strike through the selected words', function (e) { e.chain().focus().toggleStrike().run(); }],
      ['x<sup>2</sup>', 'Superscript — m², footnote numbers', function (e) { e.chain().focus().unsetMark('sub').toggleMark('sup').run(); }],
      ['x<sub>2</sub>', 'Subscript — CO₂, H₂O', function (e) { e.chain().focus().unsetMark('sup').toggleMark('sub').run(); }],
      ['<span style="background:#ffe066;color:#111;padding:0 3px;border-radius:2px;">H</span>', 'Highlight the selected words (yellow marker)', function (e) { e.chain().focus().toggleMark('highlight').run(); }],
      // (dev1358)
      ['<span style="background:#ffe066;color:#111;padding:0 3px;border-radius:2px;text-decoration:line-through;">H</span>&#10005;', 'Take ALL yellow highlighting out of this whole text, nothing else changes. No selection needed. Ctrl+Z brings it back.', function (e) { stripHighlights(e); }],
      ['<span style="color:#ff8c00;font-weight:bold;">A</span>&#9662;', 'Colour for the SELECTED WORDS only (the A▾ further right colours a whole section). The striped swatch takes the colour off.', function (e, btn) { showColorPicker(btn, 'sel'); }],
      ['|'],
      ['H1', 'Heading 1 — on a collapsible’s title line it sizes the title', function (e) { headingOrSummary(e, 1); }],
      ['H2', 'Heading 2 — on a collapsible’s title line it sizes the title', function (e) { headingOrSummary(e, 2); }],
      ['H3', 'Heading 3 — on a collapsible’s title line it sizes the title', function (e) { headingOrSummary(e, 3); }],
      ['P', 'Paragraph — on a collapsible’s title line it clears the title size', function (e) { paragraphOrSummary(e); }],
      ['A&#8722;', 'With a picture or clip selected: make it narrower. Otherwise smaller text — step the current line(s) down one size: H1 → H2 → H3 → H4 → Normal → 90% → 80% → 70% → 60% → 50%. 60% reads like ordinary screen text in V', function (e) { stepBlockSize(e, -1); }],
      ['A+', 'With a picture or clip selected: make it wider. Otherwise larger text — step the current line(s) up one size, 50% up to H1', function (e) { stepBlockSize(e, 1); }],
      // (dev1061)
      ['Aa&#9662;', 'Text size — pick any of the ten sizes (50% to H1) for the line(s) under the cursor, with how big each comes out in V on this screen', function (e, btn) { showSizePicker(btn); }],
      ['&bull;', 'Bullet list', function (e) { e.chain().focus().toggleBulletList().run(); }],
      ['1.', 'Numbered list', function (e) { e.chain().focus().toggleOrderedList().run(); }],
      ['|'],
      // (dev0902) The two tick boxes. Blue is yours (quiz candidate), red is a
      // reviewer's (questionable). Both sit at the START of the line and both
      // buttons are add-and-remove, so a pass down a card is one click per line.
      ['<span style="color:#6ab6ff;">&#9744;</span>&#8202;Q',
       'BLUE quiz box at the start of the line the cursor is on \u2014 your flag for “this line could be a quiz question”. No selection needed. Click again on the same line to take it off. Highlight several lines to box them all at once. Alt+Q. Click a box to tick it; on a slide the boxes stay hidden until the reader turns them on.',
       function (e) { insertCheckBox(e, 'q'); }],
      ['<span style="color:#ff7b7b;">&#9744;</span>&#8202;R',
       'RED review box at the start of the line the cursor is on \u2014 a reviewer’s flag for “I question this”. No selection needed. Click again on the same line to take it off. Highlight several lines to box them all at once. Alt+R. A line can carry both colours; blue always sits first.',
       function (e) { insertCheckBox(e, 'r'); }],
      ['|'],
      ['&#8676;', 'Align LEFT — selected text lines, or a selected (clicked) image floats left with text wrapping', function (e) { applyAlign(e, 'left'); }],
      ['&#8596;', 'Align CENTER — selected text lines, or a selected image on its own centered line', function (e) { applyAlign(e, 'center'); }],
      ['&#8677;', 'Align RIGHT — selected text lines, or a selected image floats right with text wrapping', function (e) { applyAlign(e, 'right'); }],
      ['|'],
      ['&#9654;&hellip;', 'Insert collapsible section', function (e) { insertCollapsible(e); }],
      ['[&#9654;&hellip;]', 'Wrap the selected lines in a collapsible — type the summary title after', function (e) { wrapSelectionInDetails(e, false); }],
      ['[[2]]', 'Highlight a line plus the lines under it → collapsible: the FIRST highlighted line becomes the summary, the rest becomes the hidden body. Works INSIDE another collapsible — it nests, making a secondary block. Highlight only lines inside the block, never its title line.', function (e) { wrapSelectionInDetails(e, true); }],
      ['Un[&#9654;]', 'Undetail — dissolve the collapsible at the cursor: summary becomes an H3 line, body stays', function (e) { undetail(e); }],
      ['&#10697;', 'Duplicate the collapsible at the cursor — an exact copy appears right below it. Use THIS to clone a block (browser copy/paste of a rendered collapsible mangles it).', function (e) { duplicateCollapsible(e); }],
      ['&para;&#8593;', 'Blank line ABOVE the collapsible at the cursor, outside it (Ctrl+Shift+Enter)', function (e) { lineOutsideDetails(e, -1); }],
      ['&para;&#8595;', 'Blank line BELOW the collapsible at the cursor, outside it (Ctrl+Enter)', function (e) { lineOutsideDetails(e, 1); }],
      ['&#9660; All', 'Expand all collapsibles — HERE, in the editor', function (e) { setAllDetails(e, true); }],
      ['&#9654; All', 'Collapse all collapsibles — HERE, in the editor', function (e) { setAllDetails(e, false); }],
      ['&#9660;&#9660;&#8202;+', 'Insert an EXPAND-ALL icon at the cursor — on the finished slide, a reader taps it to open every collapsible on that slide', function (e) { insertXAll(e, 'open'); }],
      ['&#9654;&#9654;&#8202;+', 'Insert a COLLAPSE-ALL icon at the cursor — on the finished slide, a reader taps it to shut every collapsible on that slide', function (e) { insertXAll(e, 'close'); }],
      // (dev1261)
      ['<span style="color:#66aaff;">&#9654;</span>', 'Type a blue triangle pointing RIGHT at the cursor — just a picture in the text, it does nothing when clicked', function (e) { insertBlueTriangle(e, '▶'); }],
      ['<span style="color:#66aaff;">&#9660;</span>', 'Type a blue triangle pointing DOWN at the cursor — just a picture in the text, it does nothing when clicked', function (e) { insertBlueTriangle(e, '▼'); }],
      ['|'],
      ['&#9552;&#9552;', 'Divider line (Alt+-) — separates sections/slides; inside a colored section it splits the section so both halves keep the color', function (e) { insertSectionBreak(e); }],
      ['&#128444;', 'Insert image OR direct video file — a .mp4/.webm URL (e.g. your Cloudflare one) is detected automatically and plays inline. Or EDIT the selected image/video (click/double-click it first to change size, alignment or caption).', function (e) { insertImage(e); }],
      ['&#128444;&#215;3', 'Row of up to 3 images side by side (3 = left / center / right) — click into a cell to add text under an image', function (e) { insertImageRow(e); }],
      // (dev1044)
      ['&#9647;&#9647;&#9647;', 'Frame — EMPTY slots: choose portrait or landscape, how many across (1-4), how many rows (1-3) and the width (100/80/60/40% of the line). With the caret in a frame, the same button resizes that frame. Fill a slot: click it and Ctrl+V a UID (the row\'s clip goes in, plays when clicked, UID shown on the slot), or Ctrl+V a clip you cut elsewhere, or use 🖼. Enter after a clip, then type, for a caption. Cutting a clip back out leaves the slot empty, not gone.', function (e, btn) { showSlotPicker(btn); }],
      ['&#128279;', 'Link selection', function (e) { setLink(e); }],
      // (dev0907) The citation marker. Small and dim on the page, so a fact line
      // can carry one without the prose turning into a bibliography.
      ['@@@',
       'Cite — put a small @@@ at the END of the line the cursor is on, linking to the source for that one fact. No selection needed. Pre-filled from the clipboard, so copy the URL then click. Highlight several lines to cite them all at once. Blank removes it. Alt+C.',
       function (e) { insertCite(e); }],
      // (dev1308)
      ['&#127916;', 'ControlOverlay command (Alt+V) — for a VIDEO row: pick a command by its number (overlay during the video, overlay at the end, choices at the end, opening popup, named texts, TextArrow), fill in its parts, Enter writes the line (when, type, referent: f321-602 overlay 3272) under the line the cursor is on. With the cursor ON a command line it opens that line to change it.', function (e) { _openVideoCmd(e); }],
      ['&#128203;T', 'Paste as PLAIN TEXT - the words only, no avatars, pictures, colours or web-page styling', function (e) { pastePlainText(e); }],
      // (dev1455)
      ['&#127991; Tag', 'Tag this row with the SELECTED words. A name the Dictionary already has is added at once, with a short note at the lower right ("tag already there" when the row has it). A new name is made a tag, added, and the Dictionary opens on it with Check taxonomy running (WoRMS, then GBIF) for you to review; Esc there brings you back to this text.', function (e) { tagFromSelection(e); }],
      ['&#8856; HideLine', 'Hide just the line the cursor is on — no selection needed. It stays here, faded red, as a note; everything after it still shows. TOGGLE: cursor on a hidden line and click again. Alt+X does the same.', function (e) { hideLine(e); }],
      ['&#8856; HideSection', 'Hide the SELECTED lines from the rendered slide — they stay here, faded red, as notes. Everything after them still shows. TOGGLE: put the cursor inside a hidden block and click again to un-hide it.', function (e) { toggleHide(e); }],
      ['&#8856; HideFromHere', 'Hide everything BELOW this point from the rendered slide — it stays here, red-tinted, as notes. Click on the last line that should still show. TOGGLE: cursor on the red line and click again to remove it.', function (e) { insertCutLine(e); }],
      ['|'],
      ['A&#9662;', 'Text color for the SECTION the cursor is in (whole slide when there are no ══ dividers)', function (e, btn) { showColorPicker(btn, 'text'); }],
      ['&#9635;&#9662;', 'Background color for the section the cursor is in', function (e, btn) { showColorPicker(btn, 'bg'); }],
      ['&#8677;&#8676;&#9662;', 'Side margins for the SECTION the cursor is in — 4 fit levels from full width to wide margins', function (e, btn) { showMarginPicker(btn); }],
      ['|'],
      ['S', 'Preview slide (Xs) — pages at each ══ divider, exactly as G/fullscreen will show it', function () {
        _openXs();   // (dev1266) opens on the cursor's section
      }],
      ['&#9654;&#9654;', 'Slideshow — play this slide\'s embedded images full-window (5s each)', function () {
        if (_api && typeof window.slideshowOpen === 'function') window.slideshowOpen(_api.getFtext());
      }],
      ['|'],
      ['&#8630;', 'Undo (Ctrl+Z)', function (e) { e.chain().focus().undo().run(); }],
      ['&#8631;', 'Redo (Ctrl+Shift+Z)', function (e) { e.chain().focus().redo().run(); }],
    ];
  }

  function injectStyles() {
    if (document.getElementById('xe2Styles')) return;
    var s = document.createElement('style');
    s.id = 'xe2Styles';
    s.textContent = [
      '#xe2Overlay .xe2-btn{background:#242447;color:#cde;border:1px solid #456;border-radius:5px;padding:5px 9px;font-size:13px;cursor:pointer;line-height:1;}',
      '#xe2Overlay .xe2-btn:hover{background:#33335f;border-color:#6af;}',
      '#xe2Editor{flex:1;overflow:auto;padding:22px 26px;color:#eee;font-size:18px;line-height:1.5;outline:none;}',
      '#xe2Editor .ProseMirror{outline:none;min-height:100%;}',
      // (dev1358) The cursor is drawn by _ownCaret: 2px, steady, between letters.
      // The dark edge keeps it visible on a yellow highlight. First rule = the
      // browser's own, for a place _ownCaret can't measure.
      '#xe2Editor{position:relative;}',
      '#xe2Editor .ProseMirror{caret-color:#ffcc33;caret-animation:manual;}',
      '#xe2Editor.xe2-owncaret .ProseMirror{caret-color:transparent;}',
      '#xe2Caret{display:none;position:absolute;width:2px;background:#ffcc33;box-shadow:0 0 0 1px rgba(0,0,0,0.6);pointer-events:none;z-index:5;}',
      // (dev0592) Working, consistent heading ladder so H1/H2/H3 visibly change
      // size (dev0591's flatten made the buttons look like no-ops). Same em values
      // as the Xs/iframe/grid render → an H-level is the same size everywhere.
      '#xe2Editor h1{font-size:2em;} #xe2Editor h2{font-size:1.5em;} #xe2Editor h3{font-size:1.25em;} #xe2Editor h4{font-size:1.1em;} #xe2Editor h5{font-size:1em;} #xe2Editor h6{font-size:0.9em;}',
      '#xe2Editor h1,#xe2Editor h2,#xe2Editor h3,#xe2Editor h4,#xe2Editor h5,#xe2Editor h6{font-weight:bold;}',
      '#xe2Editor details,#xe2Editor .xe2-details{border-left:3px solid #6af;padding:2px 0 2px 12px;margin:8px 0;background:rgba(90,140,220,0.06);}',
      // (dev0732) …and the SAME float rules every render context has had since
      // zip0138 (index.html: `#teSlideContent details {clear:both;overflow:hidden}`).
      // Those selectors name the v1 root #teEditor, which v2 is not — and v2's
      // collapsible is a <div class="xe2-details"> stand-in (dev0714) that no
      // `details` selector matches anyway. Missing them, a collapsible after a
      // float:left video WRAPPED BESIDE the video instead of starting below it:
      // the tinted block ran under the video (its absolutely-positioned ▶ marker
      // landed ON the picture) while Xs put the same block underneath. Editor and
      // slide now agree.
      '#xe2Editor details,#xe2Editor .xe2-details{clear:both;overflow:hidden;}',
      // (dev0714) The editor's collapsible is now a <div class="xe2-details">
      // stand-in (see Details addNodeView) — a div hides nothing natively, so
      // the closed state needs this explicit body-hiding rule.
      '#xe2Editor .xe2-details:not([open]) > :not(summary){display:none;}',
      // (dev0622) Real triangle + real collapse in the editor: ▶/▼ drawn in a
      // left gutter (click IT to toggle — clicking the text still edits), and
      // closed details hide their body (the old always-show-dimmed
      // rule made [[2]] blocks look uneditable and confusing).
      // (dev0623) bigger triangle; whole summary line is click-to-toggle now,
      // so pointer cursor on the whole line.
      '#xe2Editor summary{cursor:pointer;font-weight:bold;color:#9cf;list-style:none;position:relative;padding-left:28px;}',
      '#xe2Editor summary::-webkit-details-marker{display:none;}',
      '#xe2Editor summary::before{content:"\\25B6";position:absolute;left:2px;top:1px;font-size:16px;color:#6af;cursor:pointer;}',
      '#xe2Editor details[open] > summary::before,#xe2Editor .xe2-details[open] > summary::before{content:"\\25BC";}',
      // (dev0620) section wrapper: faint outline so the colored-section extent is
      // visible while editing; an explicit section color must WIN over the
      // element defaults above (same inherit trick as dev0619 in v1/render).
      '#xe2Editor .te-slide{border:1px dashed rgba(120,160,255,0.22);border-radius:6px;padding:4px 10px;margin:6px 0;}',
      '#xe2Editor .te-slide[style*="color:"] :is(p,div,summary,li,span,h1,h2,h3,h4,h5,h6){color:inherit;}',
      // (dev0621) ══ divider — same 2px line as v1/Xs/grid; without this the
      // browser-default thin inset hr made new dividers look like a stray line.
      // (dev0631) clear:both so a floated image before a divider can't spill
      // across the ══ bar into the next section (the "section bars covered by
      // the image" report) — Xs never shows this because it pages at each hr,
      // but the editor is one continuous document so the float must be cleared
      // at the section boundary.
      '#xe2Editor hr{border:none;border-top:2px solid #4a5a7a;margin:16px 0;height:0;clear:both;}',
      // (dev0631) A floated image needs a line-box tall enough to sit in, else a
      // short section lets it overhang; give images a small bottom margin and
      // let the ProseMirror root contain trailing floats.
      '#xe2Editor img{max-width:100%;}',
      // (dev0716) inserted <video> behaves like an image in the editor flow
      '#xe2Editor video{max-width:100%;background:#000;border-radius:4px;}',
      '#xe2Editor .ProseMirror::after{content:"";display:block;clear:both;}',
      // (dev0623) selected image/wrapper highlight — click an image, then 🖼 edits it
      '#xe2Editor img.ProseMirror-selectednode,#xe2Editor .ProseMirror-selectednode{outline:3px solid #4af;outline-offset:2px;border-radius:4px;}',
      // (dev0757) A selected WRAPPER (picture + caption as one unit) also gets a
      // tint. A centered wrapper is full-column-width, so the outline alone sits
      // far from the picture and reads as "did I select the right thing?" — the
      // fill makes the extent of what Ctrl+X will take unmistakable, caption and all.
      '#xe2Editor div.ProseMirror-selectednode{background:rgba(68,170,255,0.13);}',
      // (dev1044) Slot frame: each slot a dashed box, an empty one says what to
      // do with it, and a clip in a slot is never taller than most of the window
      // (a portrait clip at a third of this column would otherwise be ~800px).
      '#xe2Editor .te-fslot{border:2px dashed #3a6a9a;border-radius:6px;min-height:140px;padding:4px;box-sizing:border-box;position:relative;}',
      '#xe2Editor .te-fslot:not(:has(img,video,iframe))::before{content:"empty slot \\2014 click here, then Ctrl+V a UID or a clip";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:8px;color:#6a8aaa;font-size:12px;pointer-events:none;}',
      // (dev1274) A landscape slot keeps its 16:9 shape: a fixed min-height
      // would stop it growing to fit a caption under the clip. The UID a
      // clip was pasted from shows on its slot, top-left (Xe only).
      '#xe2Editor .te-fslot[style*="aspect-ratio"]{min-height:auto;}',
      '#xe2Editor .te-fslot[data-uid]::after{content:"UID " attr(data-uid);position:absolute;top:6px;left:6px;background:rgba(10,20,40,0.8);color:#8ef;font-size:11px;padding:1px 5px;border-radius:3px;pointer-events:none;z-index:1;}',
      '#xe2Editor .te-fslot img,#xe2Editor .te-fslot video{max-height:60vh;object-fit:contain;}',
      // (dev0763) The expand/collapse-all icons, shown here the way the slide
      // will show them (index.html owns the shared rule) plus a dotted outline,
      // because in the editor they are an object you can select and delete.
      '#xe2Editor .te-xall{outline:1px dotted rgba(37,99,235,0.55);outline-offset:1px;border-radius:2px;cursor:default;}',
      // (dev0623) hidden-from-render (te-cut) blocks: global CSS hides them
      // everywhere (display:none!important in index.html); higher-specificity
      // override re-shows them faded here, with a banner (matches v1 #teEditor).
      // (dev0712) red tint, so "this won't render" is readable at a glance and
      // not just a faint dashed outline.
      '#xe2Editor .te-cut{display:block!important;opacity:0.6;background:rgba(200,50,50,0.16);border:1px dashed #a66;border-radius:6px;padding:4px 10px;margin:6px 0;}',
      '#xe2Editor .te-cut::before{content:"\\2298 HideSection \\2014 hidden in the slide; cursor here + \\2298 HideLine shows it again";display:block;font-size:10px;color:#f99;font-weight:bold;}',
      // (dev0712) CUT LINE (te-cut-below): a bar, not a box — and everything
      // AFTER it is red-tinted too, because none of it renders either. The
      // sibling tint is pure CSS (~ combinator over the ProseMirror children),
      // so no class-stamping fights the editor's own DOM management.
      '#xe2Editor .te-cut-below{opacity:1;background:rgba(200,50,50,0.26);border:0;border-top:3px dashed #f66;border-radius:0;padding:0 6px 2px;margin:14px 0 0;}',
      '#xe2Editor .te-cut-below::before{content:"\\2298 HideFromHere \\2014 nothing below this line shows in the slide; cursor here + \\2298 HideFromHere removes it";color:#fbb;}',
      '#xe2Editor .te-cut-below ~ *{background:rgba(200,50,50,0.13);opacity:0.7;}',
      '#xe2Editor .te-slide:has(.te-cut-below) ~ *{background:rgba(200,50,50,0.13);opacity:0.7;}',
      '#xe2Editor table{border-collapse:collapse;} #xe2Editor td,#xe2Editor th{border:1px solid #557;padding:4px 8px;}',
      // (dev0902) Tick boxes. core.js owns the shared .te-cb rules — including
      // the #xe2Editor override that keeps them visible here when every other
      // context hides them, and the lighter blue/red that reads on this dark
      // ground. These are the editor-only extras: a hover cue saying the glyph
      // is a control rather than a character, and a glow on a ticked one.
      '#xe2Editor .te-cb:hover{filter:brightness(1.4);}',
      '#xe2Editor .te-cb[data-checked="1"]{text-shadow:0 0 6px currentColor;}',
      '#xe2Editor a{color:#7cf;}',
      '#xe2Editor mark{background:#ffe066;color:#111;padding:0 2px;border-radius:2px;}',   // (dev1204)
      '#xe2Editor audio{vertical-align:middle;max-width:100%;}',
    ].join('\n');
    document.head.appendChild(s);
  }

  function _onKeydown(e) {
    var ov = document.getElementById('xe2Overlay');
    if (!ov) return;
    // (dev1455) Put aside while D is up (the Tag chip): D owns every key, Esc too.
    if (_parked) return;
    // (dev0626) Xs on top owns the keys (Esc must close Xs, not this editor;
    // Alt+S must not re-open a second preview). This handler registered before
    // Xs's, so without the guard Esc closed BOTH layers at once.
    if (document.getElementById('teSlideOverlay')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    // (dev0626) Alt+S = Slide preview (Xs), same as the S toolbar button —
    // works while typing. e.code so Alt-composition layouts can't hide the S.
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyS') {
      e.preventDefault(); e.stopPropagation();
      _openXs();   // (dev1266) opens on the cursor's section
      return;
    }
    // (dev0882) Alt+X = ⊘ HideLine, same as the toolbar button. A left-hand
    // key, and hiding one note line is frequent enough that reaching for the
    // toolbar was the reason it went unused. e.code so an Alt-composition
    // layout cannot hide the X.
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyX') {
      e.preventDefault(); e.stopPropagation();
      if (_api && _api.editor) hideLine(_api.editor);
      return;
    }
    // (dev0902) Alt+Q / Alt+R = the two tick boxes, same as their toolbar
    // buttons. Both left-hand keys, and boxing a line is the most repeated
    // action there is in a review pass — reaching for the toolbar each time is
    // exactly what would stop it being used.
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyQ' || e.code === 'KeyR')) {
      e.preventDefault(); e.stopPropagation();
      if (_api && _api.editor) insertCheckBox(_api.editor, e.code === 'KeyR' ? 'r' : 'q');
      return;
    }
    // (dev0907) Alt+C = @@@ cite, same as the toolbar button. Left-hand, and
    // citing is meant to happen on every fact line — if it costs a trip to the
    // toolbar each time it will not get done, which is the whole point of it.
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC') {
      e.preventDefault(); e.stopPropagation();
      if (_api && _api.editor) insertCite(_api.editor);
      return;
    }
    // (dev1244) Alt+- = the ══ divider line, same as the toolbar button. Image
    // ftext is moving to "subject line, divider, then the other facts", so the
    // divider goes in on most image rows. Main-row and keypad minus both work.
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'Minus' || e.code === 'NumpadSubtract')) {
      e.preventDefault(); e.stopPropagation();
      if (_api && _api.editor) insertSectionBreak(_api.editor);
      return;
    }
    // (dev1308) Alt+V = video commands, same as the 🎬 toolbar button: the
    // command builder (grid.js COMMAND BUILDER) writes the line at the cursor,
    // or opens the command line the cursor is on.
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyV') {
      e.preventDefault(); e.stopPropagation();
      if (_api && _api.editor) _openVideoCmd(_api.editor);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
      e.preventDefault(); e.stopPropagation(); commitAndClose(); return;
    }
  }

  // (dev1308) The video command builder lives in grid.js (window.salCb), next
  // to the code that reads the commands.
  function _openVideoCmd(editor) {
    if (!window.salCb || typeof window.salCb.openXe !== 'function') { _toast('The command builder did not load'); return; }
    window.salCb.openXe(editor, { row: _field === 'ftext' ? _row : null });
  }

  // Entry point — called from xe.js gridOpenTextEditor when the flag is on.
  // Returns true on success (v1 should not run), false to fall back to v1.
  function open(cellStr, row, opts) {
    opts = opts || {};
    try {
      // (dev0621) Re-entry (e.g. E-scroll to another row) must not stack overlays.
      if (document.getElementById('xe2Overlay')) close();
      _cell = cellStr;
      _field = opts.field || 'ftext';
      if (!row) return false; // v1 handles row creation before delegating
      _row = row;
      _ext = (opts.onSave || opts.onClose) ? { onSave: opts.onSave, onClose: opts.onClose } : null;
      // (dev1328) CO's recent rows (grid.js) keep text rows opened here too
      if (!_ext && _field === 'ftext' && typeof window._salCoRecentAdd === 'function') { try { window._salCoRecentAdd(row); } catch (_) {} }
      // (dev1204) Remember the record as it is now, for ↶ Revert and the no-change skip.
      _openRaw = (typeof row[_field] === 'string') ? row[_field] : '';
      _openMeta = { mod: row.DateModified, vid: row.VidRange, hadVid: Object.prototype.hasOwnProperty.call(row, 'VidRange') };
      _dirty = false; _wrote = false; _lossHold = false;

      injectStyles();

      var ov = document.createElement('div');
      ov.id = 'xe2Overlay';
      ov.style.cssText = 'position:fixed; inset:0; right:340px; z-index:35000;' +
        'background:rgba(0,0,0,0.95); display:flex; padding:20px;';
      var hasMedia = !!(row.link);
      var mediaNote = hasMedia ? '<span style="color:#8f8;font-size:11px;margin-left:10px;">(has ' +
        ((typeof window.isVideoRow === 'function' && window.isVideoRow(row)) ? 'video' : 'image') + ')</span>' : '';

      ov.innerHTML =
        '<div style="background:#161628;border:1px solid #445;border-radius:12px;flex:1;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,0.5);overflow:hidden;">' +
          '<div id="xe2HeaderBar" title="Esc to save and go back" style="display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-bottom:2px solid #6af;background:#2b3a5c;touch-action:none;">' +
            '<span style="color:#ff8;font-weight:bold;">' +
              (opts.title   // (dev1148) e.g. "Facts 1 · Rhinomuraena quaesita" when editing a tag
                ? String(opts.title).replace(/&/g, '&amp;').replace(/</g, '&lt;') + ' <span style="color:#8ef;">v2</span>'
                : 'Text Slide <span style="color:#8ef;">v2</span> · ' + cellStr + mediaNote) +
              ' <span style="color:#89a;font-weight:normal;font-size:11px;">· Esc to go back</span></span>' +
            '<span id="xe2Saved" style="color:#6d8;font-size:11px;font-family:monospace;"></span>' +
            '<div style="display:flex;gap:8px;">' +
              '<button id="xe2Revert" class="xe2-btn" style="border-color:#c96;color:#fc9;margin-right:14px;" title="Revert — throw away everything changed since this editor was opened and put the text back as it was (asks first)">↶ Revert</button>' +
              '<button id="xe2Close" class="xe2-btn" title="Close (Esc). Everything typed is already autosaved — use ↶ Revert to back out of changes">✕ Close</button>' +
              '<button id="xe2Save" class="xe2-btn" style="border-color:#0f0;color:#0f0;" title="Save + close (Ctrl+S)">✓ Save</button>' +
            '</div>' +
          '</div>' +
          '<div id="xe2Toolbar" style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding:8px 14px;background:#0d0d1e;border-bottom:1px solid #333;"></div>' +
          '<div id="xe2Editor"></div>' +
        '</div>' +
        // (dev0621) HOTKEY GUARD: every global-hotkey gate in core.js/boot.js/
        // collection.js/slideshow.js/hotkeys.js tests presence of the v1 id
        // #textEditorOverlay (pure existence checks, verified). Without it, bare
        // letters typed in v2 fired G hotkeys (r = conveyor, ] = ring). This
        // hidden marker makes v2 look like Xe to all of them; v1 and v2 are
        // never open at once (v1 runs only when open() has already failed or
        // was never reached), so the id can't collide.
        '<span id="textEditorOverlay" style="display:none;"></span>';
      document.body.appendChild(ov);

      // Build the TipTap editor (prevent native <details> toggle fighting PM).
      var mount = ov.querySelector('#xe2Editor');
      _api = createEditor(mount, row[_field] || '', {
        editorProps: {
          // (dev0621) Ctrl+Enter / Ctrl+Shift+Enter = blank line below/above the
          // collapsible at the cursor (v1 parity; same as the ¶↓/¶↑ buttons).
          // (dev0622) Plain Enter in a SUMMARY = open the block and jump the
          // caret to the first body line — before this, Enter in a summary did
          // nothing (the schema allows only one summary), so a collapsed [[2]]
          // block had no way in.
          handleKeyDown: function (view, event) {
            // (dev0630) Enter while an IMAGE node is selected (single-click it →
            // blue outline) drops a fresh empty line just below it, image kept —
            // the "highlight image, press Enter, get a new line" request. Without
            // this, Enter on a NodeSelection either did nothing or replaced the
            // image.
            // (dev0757) Now also fires when the selection is a whole media unit —
            // a video, or the styledDiv wrapping a captioned/centered picture,
            // both of which a single click can now select.
            if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
              var nsel = view.state.selection;
              if (_isMediaUnitSelection(nsel)) {
                event.preventDefault();
                if (_api) {
                  _api.editor.chain()
                    .insertContentAt(nsel.to, { type: 'paragraph' })
                    .setTextSelection(nsel.to + 1)
                    .scrollIntoView()
                    .focus()
                    .run();
                }
                return true;
              }
            }
            // (dev0627) Backspace/Delete inside an EMPTY .te-slide section
            // removes the whole section — plus ONE adjacent ══ divider so no
            // double-hr is left behind. A divider inserted at a section edge
            // splits off an empty half (insertSectionBreak), and that empty
            // white box was otherwise un-erasable: slideSection is a defining
            // block+ node, so backspace in its empty paragraph just sat there.
            if ((event.key === 'Backspace' || event.key === 'Delete')
                && !event.ctrlKey && !event.metaKey && !event.altKey
                && view.state.selection.empty) {
              var st = view.state, $f2 = st.selection.$from;
              for (var sd = $f2.depth; sd >= 1; sd--) {
                if ($f2.node(sd).type.name !== 'slideSection') continue;
                var secNode = $f2.node(sd);
                var hasContent = secNode.textContent.trim() !== '';
                if (!hasContent) {
                  secNode.descendants(function (n) {
                    if (n.type.name === 'image' || n.type.name === 'table' || n.isAtom) hasContent = true;
                  });
                }
                if (hasContent) break;
                var delFrom = $f2.before(sd), delTo = $f2.after(sd);
                var parent = $f2.node(sd - 1), idx = $f2.index(sd - 1);
                var prevSib = idx > 0 ? parent.child(idx - 1) : null;
                var nextSib = idx + 1 < parent.childCount ? parent.child(idx + 1) : null;
                if (prevSib && prevSib.type.name === 'horizontalRule') delFrom -= prevSib.nodeSize;
                else if (nextSib && nextSib.type.name === 'horizontalRule') delTo += nextSib.nodeSize;
                try {
                  view.dispatch(st.tr.delete(delFrom, delTo).scrollIntoView());
                  event.preventDefault();
                  return true;
                } catch (err) { /* schema refused — fall through to default */ }
                break;
              }
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              if (_api) lineOutsideDetails(_api.editor, event.shiftKey ? -1 : 1);
              return true;
            }
            // (dev1262) Shift+Enter in a summary = a line break INSIDE the
            // title, for a two-line (or more) title. TipTap's own Shift+Enter
            // (setHardBreak) refuses in an isolating node, which a summary is,
            // so it did nothing there.
            if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
              var hs = view.state, $h = hs.selection.$from, hb = hs.schema.nodes.hardBreak;
              if (hb && $h.parent.type.name === 'detailsSummary') {
                event.preventDefault();
                try { view.dispatch(hs.tr.replaceSelectionWith(hb.create()).scrollIntoView()); } catch (err) {}
                return true;
              }
            }
            // (dev0623) Enter anywhere on a summary TOGGLES the block: closed →
            // open with the caret dropped on the first body line; open → close.
            if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
              var state = view.state, $from = state.selection.$from;
              for (var d = $from.depth; d >= 2; d--) {
                if ($from.node(d).type.name !== 'detailsSummary') continue;
                var det = $from.node(d - 1);
                if (det.type.name !== 'details') break;
                var detPos = $from.before(d - 1);
                var opening = !det.attrs.open;
                view.dispatch(state.tr.setNodeMarkup(detPos, undefined, Object.assign({}, det.attrs, { open: opening })));
                if (opening && _api) {
                  var bodyStart = detPos + 1 + $from.node(d).nodeSize + 1;
                  _api.editor.commands.setTextSelection(bodyStart);
                }
                event.preventDefault();
                return true;
              }
            }
            return false;
          },
          handleDOMEvents: {
            // (dev0623) Click ANYWHERE on a summary line toggles the block via a
            // schema transaction (DOM can never drift from the open attr; native
            // toggle stays suppressed). The caret still lands where clicked
            // (ProseMirror places it on mousedown), so the title stays editable.
            click: function (view, event) {
              // (dev0631) Single click on an IMAGE selects the image node so the
              // blue outline shows (the "click doesn't highlight it" report).
              // Inline images don't auto-select on click — PM drops a text caret
              // beside them — so force a NodeSelection at the image's position.
              // (dev0757) VIDEO too, and the selection is the whole media UNIT
              // (_mediaUnitPos: wrapper + caption when there is one) so Ctrl+X
              // removes the object completely and Ctrl+V pastes it back whole.
              var ct = event.target, ctn = ct && ct.tagName;
              var cmedia = (ctn === 'IMG' || ctn === 'VIDEO') ? ct : null;
              // A <video controls> reports the whole element as event.target even
              // when the click landed on its control strip (the controls live in
              // shadow DOM). Leave the bottom 40px to the browser, or a clip could
              // never be played inside the editor.
              if (cmedia && ctn === 'VIDEO' && cmedia.hasAttribute('controls')) {
                var vr = cmedia.getBoundingClientRect();
                if (event.clientY > vr.bottom - 40) cmedia = null;
              }
              if (cmedia) {
                try {
                  var upos = _mediaUnitPos(view, cmedia);
                  if (upos !== null && _api) {
                    event.preventDefault();
                    // Focus BEFORE selecting: the click is prevented, so without
                    // this the editor can be left without DOM focus and Ctrl+X
                    // would go to the page instead of the selected node. Use
                    // view.focus() — TipTap's focus() command re-reads the OLD
                    // editor.state.selection and would undo the setNodeSelection.
                    view.focus();
                    _api.editor.commands.setNodeSelection(upos);
                    return true;
                  }
                } catch (e2) { /* odd geometry — ignore */ }
              }
              var sum = (event.target && event.target.closest) ? event.target.closest('summary') : null;
              if (!sum) return false;
              event.preventDefault();
              try {
                var $pos = view.state.doc.resolve(view.posAtDOM(sum, 0));
                for (var d = $pos.depth; d >= 1; d--) {
                  if ($pos.node(d).type.name === 'details') {
                    var node = $pos.node(d), pos = $pos.before(d);
                    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined,
                      Object.assign({}, node.attrs, { open: !node.attrs.open })));
                    return true;
                  }
                }
              } catch (err) { /* odd geometry — ignore */ }
              return false;
            },
            // (dev0623) Double-click an image = edit it (size/alignment/caption)
            // in the modal, replacing in place.
            // (dev0716) VIDEO too — a clip's controls eat the single click that
            // would node-select an image, so double-click is the way in to the
            // modal for one (single click still works on the wrapper/caption).
            dblclick: function (view, event) {
              var t = event.target, tn = t && t.tagName;
              var img = (tn === 'IMG' || tn === 'VIDEO') ? t : null;
              if (!img) return false;
              event.preventDefault();
              try {
                var pos = view.posAtDOM(img, 0);
                if (_api) {
                  _api.editor.commands.setNodeSelection(pos);
                  insertImage(_api.editor);
                }
                return true;
              } catch (err) { return false; }
            },
          },
        },
        onUpdate: function () {
          _dirty = true;
          clearTimeout(_saveTimer);
          _saveTimer = setTimeout(function () { doSave(); }, 1000);
        },
      });
      _ownCaret(mount, _api.editor);   // (dev1358)
      // (dev1204) Before a single keystroke can be autosaved: would saving from
      // here lose anything that is in the field now? If so, hold every save
      // until the user has seen exactly what and chosen.
      var _lost = _lossReport(_openRaw, _api.getFtext(), _field);
      if (_lost) { _lossHold = true; _showLossBar(ov, _lost); }

      // Toolbar
      var tb = ov.querySelector('#xe2Toolbar');
      toolbarSpec().forEach(function (item) {
        if (item[0] === '|') {
          var sep = document.createElement('span');
          sep.style.cssText = 'width:1px;height:20px;background:#445;margin:0 5px;';
          tb.appendChild(sep);
          return;
        }
        var b = document.createElement('button');
        b.className = 'xe2-btn';
        b.innerHTML = item[0];
        b.title = item[1];
        b.onmousedown = function (ev) { ev.preventDefault(); }; // keep editor selection
        b.onclick = function () { if (_api) item[2](_api.editor, b); };
        tb.appendChild(b);
      });

      ov.querySelector('#xe2Save').onclick = commitAndClose;
      ov.querySelector('#xe2Close').onclick = close;
      ov.querySelector('#xe2Revert').onclick = revertAndClose;
      document.addEventListener('keydown', _onKeydown, true);

      // (dev1269) The header-bar swipe back is gone: Esc leaves Xe.

      setTimeout(function () { if (_api) _api.editor.commands.focus('start'); }, 30);
      console.log('[xe2] opened cell', cellStr, 'field', _field);
      return true;
    } catch (e) {
      // (dev0756) Stash the message so gridOpenTextEditor's on-screen warning can
      // quote it — previously this was a console-only event and the user just
      // found themselves in a differently-shaped editor with no explanation.
      window.XE2_LAST_OPEN_ERROR = (e && e.message) ? e.message : String(e);
      console.error('[xe2] open() failed — falling back to v1', e);
      try { close(); } catch (_) {}
      return false;
    }
  }

  window.XE2 = {
    // schema/serialize
    buildExtensions: buildExtensions,
    parseFtext: parseFtext,
    serialize: serialize,
    createEditor: createEditor,
    // lifecycle
    isEnabled: isEnabled,
    enable: enable,
    disable: disable,
    open: open,
    close: close,
    currentRow: function () { return _ext ? null : _row; },   // (dev1326) the ml.json row open now, for the row wheel (vp.js)
    // (dev1463) the editor that is open on a row's ftext, for the quiz page beside
    // it (vp.js _vpQuizOpen): it reads the text as it is typed and follows the
    // cursor. It writes nothing: every save stays this file's own.
    _live: function () {
      if (!_api || _ext || !_row || _field !== 'ftext') return null;
      var api = _api;
      return { editor: api.editor, row: _row, html: function () { return api.getFtext(); } };
    },
    _nodes: { Details: Details, DetailsSummary: DetailsSummary, Small: Small, StyledImage: StyledImage, SlideSection: SlideSection },
    _applySectionColor: applySectionColor,
    _insertSectionBreak: insertSectionBreak,
    _wrapSelectionInDetails: wrapSelectionInDetails,
    _insertCutLine: insertCutLine,
    _undetail: undetail,
    _lineOutsideDetails: lineOutsideDetails,
    _toggleHide: toggleHide,
    // (dev0902) tick boxes — _insertCheckBox for the headless suite, and
    // setCheckboxByIndex so a tick made in the Xs PREVIEW lands in the live
    // document (xe.js textEditorPreviewSlide wires it to window._salCbApply).
    _insertCheckBox: insertCheckBox,
    setCheckboxByIndex: setCheckboxByIndex,
    // (dev0773) exported so the in-collection link handler (core.js
    // _salWireLinks) can SAVE-and-close the editor before following a link,
    // instead of refusing. Same call the ✓ Save button makes.
    _commitAndClose: commitAndClose,
    // (dev1308) for the command panel in V (grid.js COMMAND BUILDER): it writes
    // through a hidden editor, and must not if that would lose anything.
    _lossReport: _lossReport,
    // (dev0770) link building — exported so the "label;target" parse and the
    // V./C. → deep-link mapping can be exercised without driving a prompt().
    _setLink: setLink,
    _stripHighlights: stripHighlights,   // (dev1358)
    _tagFromSelection: tagFromSelection,   // (dev1455) for the headless check
    _isParked: function () { return _parked; },
    _insertCite: insertCite,
    _salLinkHref: _salLinkHref,
    _salLinkShorthand: _salLinkShorthand,
    _findImageEditContext: _findImageEditContext,
    // (dev0880) size stepping — exported for the headless jsdom suite, which is
    // the only way to prove a summary tracks its body without driving a toolbar.
    _stepBlockSize: stepBlockSize,
    _summaryPosForBody: summaryPosForBody,
    _applyRung: applyRung,            // (dev1061)
    _currentRung: currentRung,
    _paragraphOrSummary: paragraphOrSummary,
    // (dev0757) media-unit selection — exported for the headless jsdom suite
    _isMediaWrapper: _isMediaWrapper,
    _mediaUnitPos: _mediaUnitPos,
    _isMediaUnitSelection: _isMediaUnitSelection,
    // (dev1044) slot frame — for the headless suite
    _insertSlotFrame: insertSlotFrame,
    _setFrameWidth: setFrameWidth,   // (dev1276)
    _slotCss: _slotCss,
    version: 'xe2-m10',
  };
  console.log('[xe2] ready (' + window.XE2.version + ') — flag ' + (isEnabled() ? 'ON' : 'off'));
})();
