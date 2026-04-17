/* ══════════════════════════════════════════════════════════════════
   CFG SIMPLIFIER — app.js
   ──────────────────────────────────────────────────────────────────
   SECTIONS
     A. Symbol toolbar
     B. Grammar parsing & helpers
     C. Algorithm 1 — Remove Null (ε) Productions   ← BUG FIXED
     D. Algorithm 2 — Remove Unit Productions
     E. Algorithm 3 — Remove Useless Symbols
     F. Rendering (grammar display, stats, info pills)
     G. SVG graph engine
     H. Step visualisers (nullable, unit-chain, reachability)
     I. Progress & step reveal helpers
     J. Main — simplify() / reset() / copyFinal()
══════════════════════════════════════════════════════════════════ */


/* ══════════════════════════════════════════════════════════════════
   A. SYMBOL TOOLBAR
══════════════════════════════════════════════════════════════════ */

const SYMBOLS = [
  { label: 'ε',   hint: 'Epsilon',        insert: 'ε' },
  { label: '→',   hint: 'Arrow',          insert: ' → ' },
  { label: '|',   hint: 'Alternation',    insert: ' | ' },
  null,
  { label: 'S',   hint: 'Start symbol',   insert: 'S' },
  { label: 'A',   hint: 'Non-terminal A', insert: 'A' },
  { label: 'B',   hint: 'Non-terminal B', insert: 'B' },
  { label: 'C',   hint: 'Non-terminal C', insert: 'C' },
  null,
  { label: 'a',   hint: 'Terminal a',     insert: 'a' },
  { label: 'b',   hint: 'Terminal b',     insert: 'b' },
  { label: 'c',   hint: 'Terminal c',     insert: 'c' },
  { label: '0',   hint: 'Terminal 0',     insert: '0' },
  { label: '1',   hint: 'Terminal 1',     insert: '1' },
  null,
  { label: '↵',   hint: 'New line',       insert: '\n' },
  { label: 'CLR', hint: 'Clear all',      insert: null, action: 'clear' },
];

function buildToolbar() {
  const bar = document.getElementById('symToolbar');
  const ta  = document.getElementById('productions');
  SYMBOLS.forEach(sym => {
    if (!sym) {
      const d = document.createElement('div');
      d.className = 'toolbar-divider';
      bar.appendChild(d);
      return;
    }
    const btn = document.createElement('button');
    btn.className = 'sym-btn';
    btn.type = 'button';
    btn.innerHTML = sym.label + `<span class="sym-hint">${sym.hint}</span>`;
    btn.onclick = () => {
      if (sym.action === 'clear') { ta.value = ''; ta.focus(); return; }
      const s = ta.selectionStart, e = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + sym.insert + ta.value.slice(e);
      ta.selectionStart = ta.selectionEnd = s + sym.insert.length;
      ta.focus();
    };
    bar.appendChild(btn);
  });
}


/* ══════════════════════════════════════════════════════════════════
   B. GRAMMAR PARSING & HELPERS
══════════════════════════════════════════════════════════════════ */

/** Load a built-in example grammar */
function loadExample() {
  document.getElementById('startSymbol').value = 'S';
  document.getElementById('productions').value =
    'S → AB | ε\nA → aA | a | B\nB → bB | b | C\nC → c';
}

/**
 * parseGrammar(text)
 * Converts the textarea text into a grammar map:
 *   { "S": ["AB","ε"], "A": ["aA","a","B"], ... }
 * Each production is stored as a plain string; ε is normalised to 'ε'.
 */
function parseGrammar(text) {
  const g = {};
  for (const rawLine of text.trim().split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    // Split on any arrow style
    const parts = line.split(/→|->|=>|:=/).map(s => s.trim());
    if (parts.length < 2) continue;

    const lhs = parts[0].trim();
    if (!lhs) continue;
    if (!g[lhs]) g[lhs] = [];

    // Right-hand side — split on | then normalise epsilon spellings
    const rhs = parts.slice(1).join('→'); // re-join in case user typed extra arrows
    for (const alt of rhs.split('|').map(s => s.trim()).filter(Boolean)) {
      // Normalise all epsilon spellings → 'ε'
      const norm = ['e', 'eps', 'epsilon', 'ε'].includes(alt.toLowerCase()) ? 'ε' : alt;
      if (!g[lhs].includes(norm)) g[lhs].push(norm);
    }
  }
  return g;
}

/** Deep-clone a grammar map */
function clone(g) {
  const c = {};
  for (const k in g) c[k] = [...g[k]];
  return c;
}

/** Is sym a non-terminal? (uppercase letter optionally followed by digits/primes) */
function isNT(sym) {
  return /^[A-Z][0-9']*$/.test(sym);
}

/**
 * symsOf(prod)
 * Splits a production string into an ordered array of symbols.
 * Handles:
 *   - 'ε'         → ['ε']
 *   - 'AB'        → ['A', 'B']
 *   - 'aA'        → ['a', 'A']
 *   - 'aAb'       → ['a', 'A', 'b']
 *   - 'A1' (primed NT) → ['A1']
 */
function symsOf(prod) {
  if (prod === 'ε') return ['ε'];
  const out = [];
  let i = 0;
  while (i < prod.length) {
    const ch = prod[i];
    if (ch === ' ') { i++; continue; }          // skip spaces
    if (ch === 'ε') { out.push('ε'); i++; continue; }
    if (/[A-Z]/.test(ch)) {
      // Non-terminal: grab the letter plus any trailing digits/primes
      let s = ch; i++;
      while (i < prod.length && /[0-9']/.test(prod[i])) s += prod[i++];
      out.push(s);
    } else {
      out.push(ch); i++;                         // terminal character
    }
  }
  return out;
}

/**
 * joinSyms(symsArray)
 * Rebuilds a production string from an array of symbols.
 * Non-terminals are written as-is (no spaces needed for parsing).
 * Terminals are written as-is.
 * NOTE: we join without spaces to keep strings consistent with
 * how productions are stored.
 */
function joinSyms(arr) {
  return arr.join('');
}


/* ══════════════════════════════════════════════════════════════════
   C. ALGORITHM 1 — REMOVE NULL (ε) PRODUCTIONS
   ──────────────────────────────────────────────────────────────────
   STEP 1 — Find NULLABLE variables (fixed-point):
     • A variable V is nullable if V → ε is a rule.
     • A variable V is nullable if V → α where every symbol in α
       is already known to be nullable.
     • Repeat until no new variable is added.

   STEP 2 — For each variable, for each production, generate every
     combination of including or omitting nullable symbols (2^k subsets
     where k = number of nullable symbols in that production).
     Discard the all-omit case (empty string) unless we handle S→ε.

   STEP 3 — Remove all X → ε rules from the result.
     Re-add S → ε only if the original start symbol was nullable
     (meaning ε is in the original language).

   FIX applied vs. original code:
     The original code set ng[lhs] = ['ε'] when a variable's expansion
     produced zero productions — which is wrong.  If a variable has NO
     non-ε rules left after expansion it means it was only ever ε, so
     we simply leave it out (it will be caught by useless-symbol removal).
     Also fixed: the original mask-logic used `!((mask >> p) & 1)` which
     is inverted — a set bit should KEEP the symbol, not remove it.
══════════════════════════════════════════════════════════════════ */

function removeNull(grammar, startSymbol) {
  // ── STEP 1: collect nullable variables ─────────────────────────
  const nullable = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [lhs, prods] of Object.entries(grammar)) {
      if (nullable.has(lhs)) continue;
      for (const p of prods) {
        // Direct epsilon rule
        if (p === 'ε') { nullable.add(lhs); changed = true; break; }
        // All symbols in production are nullable
        const syms = symsOf(p);
        if (syms.length > 0 && syms.every(s => nullable.has(s))) {
          nullable.add(lhs); changed = true; break;
        }
      }
    }
  }

  // ── STEP 2: generate expanded productions ──────────────────────
  const ng = {};
  for (const lhs in grammar) ng[lhs] = [];

  for (const lhs in grammar) {
    const expanded = new Set();

    for (const prod of grammar[lhs]) {
      if (prod === 'ε') continue; // skip original ε rules; handled in step 3

      const syms = symsOf(prod);
      // Positions of nullable symbols in this production
      const nullPos = syms.reduce((acc, s, i) => { if (nullable.has(s)) acc.push(i); return acc; }, []);

      // Enumerate all 2^k subsets of nullable positions
      const total = 1 << nullPos.length;
      for (let mask = 0; mask < total; mask++) {
        // Build new production by keeping symbols not in nullPos,
        // or in nullPos only when the corresponding bit is SET (keep it).
        const kept = syms.filter((_, idx) => {
          const ni = nullPos.indexOf(idx);
          if (ni === -1) return true;            // not nullable → always keep
          return ((mask >> ni) & 1) === 1;       // nullable → keep only when bit is 1
        });

        if (kept.length === 0) continue;         // skip empty (would become ε)
        expanded.add(joinSyms(kept));
      }
    }

    ng[lhs] = [...expanded];
    // Do NOT inject 'ε' here — that was the original bug.
    // If ng[lhs] is empty it means the variable only had ε rules;
    // useless-symbol removal will clean it up.
  }

  // ── STEP 3: re-add S → ε only if start was nullable ───────────
  if (nullable.has(startSymbol)) {
    if (!ng[startSymbol]) ng[startSymbol] = [];
    if (!ng[startSymbol].includes('ε')) ng[startSymbol].push('ε');
  }

  // Remove variables that ended up with zero productions
  for (const lhs in ng) {
    if (ng[lhs].length === 0) delete ng[lhs];
  }

  return { grammar: ng, nullable: [...nullable] };
}


/* ══════════════════════════════════════════════════════════════════
   D. ALGORITHM 2 — REMOVE UNIT PRODUCTIONS
   ──────────────────────────────────────────────────────────────────
   A unit production is A → B where B is a single non-terminal.

   Algorithm (Unit Pair Closure):
     • (A,A) is always a unit pair.
     • If A → B is a unit rule, add (A,B).
     • If (A,B) is a pair and B → C is a unit rule, add (A,C).
     • Repeat until stable.
   Then for each pair (A,B), copy B's non-unit productions to A.
   Finally remove all unit rules.
══════════════════════════════════════════════════════════════════ */

function removeUnit(grammar) {
  const units = [];          // all discovered unit pairs (excluding self-pairs)
  const ng = {};
  for (const lhs in grammar) ng[lhs] = [];

  for (const lhs in grammar) {
    // BFS from lhs following unit edges
    const reached = new Set([lhs]);
    const queue   = [lhs];

    while (queue.length) {
      const cur = queue.shift();
      for (const p of (grammar[cur] || [])) {
        const s = symsOf(p);
        if (s.length === 1 && isNT(s[0]) && !reached.has(s[0])) {
          reached.add(s[0]);
          queue.push(s[0]);
          units.push([lhs, s[0]]);
        }
      }
    }

    // Copy all non-unit productions from every reached variable
    for (const B of reached) {
      for (const p of (grammar[B] || [])) {
        const s = symsOf(p);
        const isUnit = s.length === 1 && isNT(s[0]);
        if (!isUnit && !ng[lhs].includes(p)) ng[lhs].push(p);
      }
    }
  }

  // Remove variables left with no productions
  for (const lhs in ng) {
    if (ng[lhs].length === 0) delete ng[lhs];
  }

  return { grammar: ng, units };
}


/* ══════════════════════════════════════════════════════════════════
   E. ALGORITHM 3 — REMOVE USELESS SYMBOLS
   ──────────────────────────────────────────────────────────────────
   Pass 1 — NON-GENERATING:
     A variable is generating if it has at least one production
     where every symbol is a terminal or a known-generating variable.
     Repeat until stable.  Remove non-generating variables.

   Pass 2 — NON-REACHABLE:
     BFS from start symbol.  Remove any variable not visited.
══════════════════════════════════════════════════════════════════ */

function removeUseless(grammar, start) {
  // ── Pass 1: generating ───────────────────────────────────────────
  const gen = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [lhs, prods] of Object.entries(grammar)) {
      if (gen.has(lhs)) continue;
      for (const p of prods) {
        if (p === 'ε') { gen.add(lhs); changed = true; break; }
        const s = symsOf(p);
        if (s.every(sym => !isNT(sym) || gen.has(sym))) {
          gen.add(lhs); changed = true; break;
        }
      }
    }
  }

  const nonGenerating = Object.keys(grammar).filter(k => !gen.has(k));

  // Build g1: keep only generating variables and their valid productions
  const g1 = {};
  for (const lhs in grammar) {
    if (!gen.has(lhs)) continue;
    g1[lhs] = grammar[lhs].filter(p =>
      p === 'ε' || symsOf(p).every(s => !isNT(s) || gen.has(s))
    );
  }

  // ── Pass 2: reachable ────────────────────────────────────────────
  const reach = new Set([start]);
  const q = [start];
  while (q.length) {
    const cur = q.shift();
    for (const p of (g1[cur] || [])) {
      for (const s of symsOf(p)) {
        if (isNT(s) && !reach.has(s)) { reach.add(s); q.push(s); }
      }
    }
  }

  const nonReachable = Object.keys(g1).filter(k => !reach.has(k));

  const g2 = {};
  for (const lhs in g1) {
    if (reach.has(lhs)) g2[lhs] = g1[lhs];
  }

  return { grammar: g2, nonGenerating, nonReachable };
}


/* ══════════════════════════════════════════════════════════════════
   F. RENDERING
══════════════════════════════════════════════════════════════════ */

/**
 * renderGrammar(grammar, id, nullableSet, prevGrammar)
 * Renders colour-coded production lines into element #id.
 *
 * Colour key:
 *   .nonterminal  — blue  (non-terminal variable)
 *   .terminal     — teal  (terminal symbol)
 *   .epsilon      — amber (ε)
 *   .new-prod     — green highlight (production changed vs prevGrammar)
 *   sup.nullable-mark — small ε superscript on nullable LHS
 */
function renderGrammar(grammar, id, nullableSet = new Set(), prevGrammar = null) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = '';

  const entries = Object.entries(grammar);
  if (!entries.length) {
    el.innerHTML = '<span style="color:var(--text-dim);font-style:italic">— empty grammar —</span>';
    return;
  }

  entries.forEach(([lhs, prods], lineIdx) => {
    const line = document.createElement('div');
    line.className = 'prod-line';
    line.style.animationDelay = `${lineIdx * 60}ms`;

    // Highlight if this variable's productions changed
    if (prevGrammar) {
      const prev = prevGrammar[lhs];
      if (!prev) {
        line.classList.add('new-prod');
      } else {
        const sortedNew  = [...prods].sort().join('|');
        const sortedPrev = [...prev].sort().join('|');
        if (sortedNew !== sortedPrev) line.classList.add('new-prod');
      }
    }

    // LHS
    const lhsEl = document.createElement('span');
    lhsEl.className = 'prod-lhs';
    lhsEl.textContent = lhs;
    if (nullableSet.has(lhs)) {
      const mark = document.createElement('sup');
      mark.className = 'nullable-mark';
      mark.textContent = 'ε';
      lhsEl.appendChild(mark);
    }

    // Arrow
    const arrEl = document.createElement('span');
    arrEl.className = 'prod-arrow';
    arrEl.textContent = '→';

    // RHS
    const rhsEl = document.createElement('span');
    rhsEl.className = 'prod-rhs';

    prods.forEach((prod, idx) => {
      // Pipe separator between alternatives
      if (idx > 0) {
        const pipe = document.createElement('span');
        pipe.className = 'alt';
        pipe.textContent = '|';
        rhsEl.appendChild(pipe);
      }

      // Render each symbol in the production
      symsOf(prod).forEach(sym => {
        const s = document.createElement('span');
        if (sym === 'ε') {
          s.className = 'epsilon';
        } else if (isNT(sym)) {
          s.className = 'nonterminal';
        } else {
          s.className = 'terminal';
        }
        s.textContent = sym;
        rhsEl.appendChild(s);
      });
    });

    line.appendChild(lhsEl);
    line.appendChild(arrEl);
    line.appendChild(rhsEl);
    el.appendChild(line);
  });
}

/** Render a stats bar (non-terminals / terminals / productions count) */
function renderStats(grammar, id) {
  const el = document.getElementById(id);
  if (!el) return;

  const ntCount = Object.keys(grammar).length;
  let   prodCount = 0;
  const terms = new Set();

  for (const [, prods] of Object.entries(grammar)) {
    prodCount += prods.length;
    for (const p of prods) {
      for (const s of symsOf(p)) {
        if (!isNT(s) && s !== 'ε') terms.add(s);
      }
    }
  }

  el.innerHTML = `
    <div class="stat-chip">
      <div class="stat-num">${ntCount}</div>
      <div class="stat-label">Non-terminals</div>
    </div>
    <div class="stat-chip">
      <div class="stat-num">${terms.size}</div>
      <div class="stat-label">Terminals</div>
    </div>
    <div class="stat-chip">
      <div class="stat-num">${prodCount}</div>
      <div class="stat-label">Productions</div>
    </div>`;
}

/** Render info pill badges (used for nullable vars, unit pairs, useless vars) */
function renderInfoPills(id, items) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!items || !items.length) {
    el.innerHTML = '<span class="info-empty">None found — nothing to remove.</span>';
    return;
  }
  el.innerHTML = items
    .map(([k, v]) => `<span class="info-pill"><span class="pill-key">${k}</span><span class="pill-val">${v}</span></span>`)
    .join('');
}


/* ══════════════════════════════════════════════════════════════════
   G. SVG GRAPH ENGINE
══════════════════════════════════════════════════════════════════ */

const NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/**
 * layoutNodes(grammar, start)
 * BFS from start to assign hierarchical (level, position) coordinates.
 * Unreached nodes go on an extra bottom level.
 */
function layoutNodes(grammar, start) {
  const nts     = Object.keys(grammar);
  const visited = new Set();
  const levels  = {};

  // BFS
  const q = [[start, 0]];
  while (q.length) {
    const [n, lvl] = q.shift();
    if (visited.has(n)) continue;
    visited.add(n);
    if (!levels[lvl]) levels[lvl] = [];
    levels[lvl].push(n);
    for (const p of (grammar[n] || [])) {
      for (const s of symsOf(p)) {
        if (isNT(s) && !visited.has(s)) q.push([s, lvl + 1]);
      }
    }
  }

  // Unreachable NTs on the bottom level
  const unreached = nts.filter(n => !visited.has(n));
  if (unreached.length) {
    const maxLvl = Math.max(0, ...Object.keys(levels).map(Number)) + 1;
    levels[maxLvl] = unreached;
  }

  const W = 560, YGAP = 90, XPAD = 60;
  const totalLevels = Object.keys(levels).length;
  const H = Math.max(200, totalLevels * YGAP + 80);
  const pos = {};

  for (const [lvl, nodes] of Object.entries(levels)) {
    const y     = 50 + Number(lvl) * YGAP;
    const xStep = nodes.length > 1 ? (W - 2 * XPAD) / (nodes.length - 1) : 0;
    nodes.forEach((n, i) => {
      pos[n] = { x: nodes.length === 1 ? W / 2 : XPAD + i * xStep, y };
    });
  }

  return { pos, W, H };
}

/**
 * drawProductionGraph(grammar, start, panelId, opts)
 * Renders an SVG dependency graph into the panel element.
 * opts:
 *   unitPairs    — [[A,B], …]  (highlight these edges in amber)
 *   removed      — [V, …]     (strike-through red nodes)
 *   nonReachable — [V, …]     (grey nodes)
 */
function drawProductionGraph(grammar, start, panelId, opts = {}) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.innerHTML = '';

  const nts = Object.keys(grammar);
  if (!nts.length) {
    panel.innerHTML = '<div style="padding:1rem;color:var(--text-dim);font-size:0.8rem">Empty grammar</div>';
    return;
  }

  const { pos, W, H } = layoutNodes(grammar, start);
  const R = 22;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H });

  // ── Arrowhead markers ──
  const defs = svgEl('defs', {});
  const COLORS = {
    normal:   '#5b8af5',
    unit:     '#ffb347',
    nullable: '#ff5f87',
    reach:    '#00e5b0',
  };
  for (const [key, col] of Object.entries(COLORS)) {
    const marker = svgEl('marker', {
      id: `arrow-${key}-${panelId}`,
      markerWidth: '8', markerHeight: '8',
      refX: '6', refY: '3', orient: 'auto',
    });
    marker.appendChild(svgEl('path', { d: 'M0,0 L0,6 L8,3 z', fill: col, opacity: '0.85' }));
    defs.appendChild(marker);
  }
  svg.appendChild(defs);

  const edgeLayer = svgEl('g', { class: 'edges' });
  const nodeLayer = svgEl('g', { class: 'nodes' });

  // Tooltip div
  const tooltip = document.createElement('div');
  tooltip.className = 'graph-tooltip';
  panel.appendChild(tooltip);

  // ── Edges ──
  const drawn  = new Set();
  let edgeIdx  = 0;

  for (const [lhs, prods] of Object.entries(grammar)) {
    if (!pos[lhs]) continue;
    for (const prod of prods) {
      const ntSyms = [...new Set(symsOf(prod).filter(s => isNT(s) && pos[s]))];
      for (const sym of ntSyms) {
        const key = `${lhs}->${sym}`;
        if (drawn.has(key)) continue;
        drawn.add(key);

        const from = pos[lhs], to = pos[sym];
        const isUnitEdge = opts.unitPairs && opts.unitPairs.some(([a, b]) => a === lhs && b === sym);
        const col = isUnitEdge ? COLORS.unit : COLORS.normal;
        const markerKey = isUnitEdge ? 'unit' : 'normal';

        let pathD;
        if (lhs === sym) {
          // Self-loop
          pathD = `M${from.x + R},${from.y} C${from.x + R + 35},${from.y - 40} ${from.x - R - 35},${from.y - 40} ${from.x - R},${from.y}`;
        } else {
          const dx = to.x - from.x, dy = to.y - from.y;
          const len = Math.sqrt(dx * dx + dy * dy);
          const ux = dx / len, uy = dy / len;
          const sx = from.x + ux * R, sy = from.y + uy * R;
          const ex = to.x  - ux * R, ey = to.y  - uy * R;
          const cx = sx + (ex - sx) * 0.5 + uy * 30;
          const cy = sy + (ey - sy) * 0.5 - ux * 30;
          pathD = `M${sx},${sy} Q${cx},${cy} ${ex},${ey}`;
        }

        const path = svgEl('path', {
          d: pathD,
          class: 'graph-edge edge-animated',
          stroke: col,
          opacity: '0.7',
          'marker-end': `url(#arrow-${markerKey}-${panelId})`,
          'stroke-dasharray': '1',
          pathLength: '1',
          style: `animation-delay:${edgeIdx * 80}ms`,
        });
        edgeLayer.appendChild(path);
        edgeIdx++;
      }
    }
  }
  svg.appendChild(edgeLayer);

  // ── Nodes ──
  let nodeIdx = 0;
  for (const nt of nts) {
    if (!pos[nt]) continue;
    const { x, y }  = pos[nt];
    const isStart      = nt === start;
    const isNullable   = opts.nullable      && opts.nullable.includes(nt);
    const isRemoved    = opts.removed       && opts.removed.includes(nt);
    const isUnreachable= opts.nonReachable  && opts.nonReachable.includes(nt);

    const g = svgEl('g', { class: 'graph-node', style: `animation-delay:${nodeIdx * 60}ms` });

    // Pulse ring on start symbol
    if (isStart) {
      g.appendChild(svgEl('circle', {
        cx: x, cy: y, r: R,
        fill: 'none', stroke: '#5b8af5', 'stroke-width': '1.5',
        class: 'pulse-ring', opacity: '0',
      }));
    }

    // Nullable glow
    if (isNullable) {
      g.appendChild(svgEl('circle', {
        cx: x, cy: y, r: R + 7,
        fill: 'rgba(255,95,135,0.12)',
        stroke: 'rgba(255,95,135,0.35)',
        'stroke-width': '1',
        class: 'nullable-bubble',
      }));
    }

    // Node circle
    const fillColor   = (isRemoved || isUnreachable) ? '#2a2a3a'
                      : isStart    ? '#1e2d5a'
                      : isNullable ? '#2d1a22'
                      : '#1c2235';
    const strokeColor = (isRemoved || isUnreachable) ? '#444'
                      : isStart    ? '#5b8af5'
                      : isNullable ? '#ff5f87'
                      : '#3a4470';

    g.appendChild(svgEl('circle', {
      cx: x, cy: y, r: R,
      fill: fillColor, stroke: strokeColor,
      'stroke-width': isStart ? '2.5' : '1.8',
    }));

    // Label
    const label = svgEl('text', {
      x, y: y + 1,
      'text-anchor': 'middle', 'dominant-baseline': 'middle',
      fill: (isRemoved || isUnreachable) ? '#555' : isStart ? '#7eb3ff' : '#e2e8f8',
      'font-size': '12',
    });
    label.textContent = nt;
    g.appendChild(label);

    // Nullable ε badge
    if (isNullable) {
      const badge = svgEl('text', {
        x: x + R - 2, y: y - R + 4,
        'text-anchor': 'middle', 'dominant-baseline': 'middle',
        fill: '#ff5f87', 'font-size': '9', 'font-style': 'italic',
      });
      badge.textContent = 'ε';
      g.appendChild(badge);
    }

    // Removed ✕ badge
    if (isRemoved || isUnreachable) {
      const cross = svgEl('text', {
        x: x + R - 3, y: y - R + 5,
        'text-anchor': 'middle',
        fill: '#ff5f87', 'font-size': '10',
      });
      cross.textContent = '✕';
      g.appendChild(cross);
    }

    // Hover tooltip showing productions
    const prods  = grammar[nt] || [];
    const tipTxt = `${nt} → ${prods.join(' | ')}`;
    g.addEventListener('mouseenter', e => {
      tooltip.textContent    = tipTxt;
      tooltip.style.opacity  = '1';
      tooltip.style.left     = (e.offsetX + 12) + 'px';
      tooltip.style.top      = (e.offsetY - 10) + 'px';
    });
    g.addEventListener('mousemove', e => {
      tooltip.style.left = (e.offsetX + 12) + 'px';
      tooltip.style.top  = (e.offsetY - 10) + 'px';
    });
    g.addEventListener('mouseleave', () => { tooltip.style.opacity = '0'; });

    nodeLayer.appendChild(g);
    nodeIdx++;
  }
  svg.appendChild(nodeLayer);
  panel.appendChild(svg);

  // ── Legend ──
  const legend = document.createElement('div');
  legend.className = 'viz-legend';
  const items = [
    ['#5b8af5', 'Non-terminal'],
    ['#7eb3ff', 'Start symbol'],
  ];
  if (opts.nullable    && opts.nullable.length)    items.push(['#ff5f87', 'Nullable (ε)']);
  if (opts.unitPairs   && opts.unitPairs.length)   items.push(['#ffb347', 'Unit chain']);
  if (opts.removed     && opts.removed.length)     items.push(['#555',    'Non-generating (removed)']);
  if (opts.nonReachable&& opts.nonReachable.length) items.push(['#555',   'Non-reachable (removed)']);

  items.forEach(([col, lbl]) => {
    legend.innerHTML += `<span class="legend-item"><span class="legend-dot" style="background:${col}"></span>${lbl}</span>`;
  });
  panel.appendChild(legend);
}


/* ══════════════════════════════════════════════════════════════════
   H. STEP VISUALISERS
══════════════════════════════════════════════════════════════════ */

/** Step 1 — Nullable chain diagram */
function drawNullableViz(grammar, nullable, panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.innerHTML = '';

  if (!nullable.length) {
    panel.innerHTML = '<div style="padding:1.2rem;color:var(--text-dim);font-size:0.8rem;text-align:center">No nullable variables found</div>';
    return;
  }

  const W = 560, H = Math.max(160, nullable.length * 72 + 40);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H });

  const defs = svgEl('defs', {});
  const marker = svgEl('marker', {
    id: `arr-null-${panelId}`,
    markerWidth: '8', markerHeight: '8',
    refX: '6', refY: '3', orient: 'auto',
  });
  marker.appendChild(svgEl('path', { d: 'M0,0 L0,6 L8,3 z', fill: '#ff5f87', opacity: '0.8' }));
  defs.appendChild(marker);
  svg.appendChild(defs);

  nullable.forEach((nt, i) => {
    const y = 40 + i * 72, cx = 80;

    // Bubble
    const grp = svgEl('g', { class: 'nullable-bubble', style: `animation-delay:${i * 120}ms` });
    grp.appendChild(svgEl('circle', { cx, cy: y, r: 24, fill: '#2d1a22', stroke: '#ff5f87', 'stroke-width': '2' }));
    const t = svgEl('text', { x: cx, y: y + 1, 'text-anchor': 'middle', 'dominant-baseline': 'middle', fill: '#ff9ab5', 'font-size': '13', 'font-weight': '600' });
    t.textContent = nt;
    grp.appendChild(t);
    svg.appendChild(grp);

    // Why nullable
    const prods = grammar[nt] || [];
    const reasons = [];
    for (const p of prods) {
      if (p === 'ε') reasons.push('has direct ε rule');
      else if (symsOf(p).every(s => nullable.includes(s))) reasons.push(`"${p}" (all symbols nullable)`);
    }

    // Arrow
    const lineEl = svgEl('line', {
      x1: cx + 24, y1: y, x2: cx + 60, y2: y,
      stroke: '#ff5f87', 'stroke-width': '1.5',
      'marker-end': `url(#arr-null-${panelId})`,
      class: 'edge-animated',
      style: `animation-delay:${i * 120 + 100}ms`,
    });
    svg.appendChild(lineEl);

    // Reason text
    const rt = svgEl('text', {
      x: cx + 70, y: y + 1,
      'dominant-baseline': 'middle',
      fill: '#e2e8f8', 'font-size': '11',
    });
    rt.textContent = `${nt} is nullable — ${reasons.join('; ') || 'transitively nullable'}`;
    svg.appendChild(rt);

    // Example expansion
    const expandable = prods.find(p => p !== 'ε' && symsOf(p).some(s => nullable.includes(s)));
    if (expandable) {
      const exY = y + 18;
      const exLabel = svgEl('text', { x: cx + 70, y: exY, fill: '#7a85aa', 'font-size': '9.5' });
      exLabel.textContent = `e.g. ${nt} → `;
      svg.appendChild(exLabel);
      let xOff = cx + 70 + 55;
      symsOf(expandable).forEach(s => {
        const st = svgEl('text', {
          x: xOff, y: exY,
          fill: nullable.includes(s) ? '#ff5f87' : isNT(s) ? '#fbbf24' : '#34d399',
          'font-size': '9.5', 'font-weight': '600',
        });
        st.textContent = s;
        svg.appendChild(st);
        xOff += 14;
      });
    }
  });

  panel.appendChild(svg);

  const legend = document.createElement('div');
  legend.className = 'viz-legend';
  legend.innerHTML = '<span class="legend-item"><span class="legend-dot" style="background:#ff5f87"></span>Nullable variable</span>';
  panel.appendChild(legend);
}

/** Step 2 — Delegate to production graph with unit pairs highlighted */
function drawUnitViz(grammar, units, panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.innerHTML = '';
  if (!units.length) {
    panel.innerHTML = '<div style="padding:1.2rem;color:var(--text-dim);font-size:0.8rem;text-align:center">No unit productions found</div>';
    return;
  }
  drawProductionGraph(grammar, Object.keys(grammar)[0], panelId, { unitPairs: units });
}

/** Step 3 — Reachability graph showing removed nodes */
function drawReachabilityViz(grammar, start, nonGenerating, nonReachable, panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  panel.innerHTML = '';

  const fullGrammar = clone(grammar);
  for (const nt of [...nonGenerating, ...nonReachable]) {
    if (!fullGrammar[nt]) fullGrammar[nt] = [];
  }

  drawProductionGraph(fullGrammar, start, panelId, {
    removed:      nonGenerating,
    nonReachable: nonReachable,
  });
}


/* ══════════════════════════════════════════════════════════════════
   I. PROGRESS & STEP REVEAL HELPERS
══════════════════════════════════════════════════════════════════ */

function setProgress(step) {
  for (let i = 0; i <= 4; i++) {
    const el = document.getElementById(`prog${i}`);
    if (!el) continue;
    el.classList.remove('active', 'done');
    if (i < step)  el.classList.add('done');
    if (i === step) el.classList.add('active');
  }
}

function showStep(id, ms) {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('step-reveal');
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, ms);
}

function reset() {
  document.getElementById('stepsSection').classList.add('hidden');
  document.getElementById('inputSection').classList.remove('hidden');
  ['step0','step1','step2','step3','stepFinal'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    el.classList.remove('step-reveal');
  });
  setProgress(0);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Copy the final grammar text to the clipboard */
function copyFinal() {
  const el = document.getElementById('finalGrammar');
  const text = (el.innerText || el.textContent).trim();
  if (!text) return;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.querySelector('[onclick="copyFinal()"]');
    if (!btn) return;
    const orig = btn.textContent;
    btn.textContent = '✅ Copied!';
    setTimeout(() => { btn.textContent = orig; }, 2200);
  }).catch(() => {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  });
}


/* ══════════════════════════════════════════════════════════════════
   J. MAIN — simplify()
   ──────────────────────────────────────────────────────────────────
   Order of simplification (standard TAFL order):
     Step 1 — Remove null (ε) productions
     Step 2 — Remove unit productions
     Step 3 — Remove useless symbols
   This matches the index.html labels.
══════════════════════════════════════════════════════════════════ */

function simplify() {
  const startRaw = document.getElementById('startSymbol').value.trim();
  const text     = document.getElementById('productions').value.trim();

  if (!startRaw || !text) {
    alert('Please enter a start symbol and at least one production rule.');
    return;
  }

  const start    = startRaw.toUpperCase();
  const original = parseGrammar(text);

  if (!original[start]) {
    alert(`Start symbol "${start}" not found in the productions. Please check your input.`);
    return;
  }

  // Hide input, show steps section
  document.getElementById('inputSection').classList.add('hidden');
  document.getElementById('stepsSection').classList.remove('hidden');
  setProgress(0);

  // ── Step 0: Original ───────────────────────────────────────────
  renderGrammar(original, 'originalGrammar');
  renderStats(original, 'stats0');
  showStep('step0', 200);
  setTimeout(() => drawProductionGraph(original, start, 'viz0'), 350);

  // ── Step 1: Remove Null Productions ───────────────────────────
  const { grammar: g1, nullable } = removeNull(original, start);
  setProgress(1);
  showStep('step1', 750);
  setTimeout(() => {
    renderInfoPills(
      'nullableInfo',
      nullable.length ? [['Nullable variables', nullable.join(', ')]] : null
    );
    renderGrammar(g1, 'step1Grammar', new Set(nullable), original);
    drawNullableViz(original, nullable, 'viz1');
  }, 800);

  // ── Step 2: Remove Unit Productions ───────────────────────────
  const { grammar: g2, units } = removeUnit(g1);
  setProgress(2);
  showStep('step2', 1500);
  setTimeout(() => {
    const pills = units.length
      ? units.map(([a, b]) => [`${a} → ${b}`, 'unit pair'])
      : null;
    renderInfoPills('unitInfo', pills);
    renderGrammar(g2, 'step2Grammar', new Set(), g1);
    drawUnitViz(g1, units, 'viz2');
  }, 1550);

  // ── Step 3: Remove Useless Symbols ────────────────────────────
  const { grammar: g3, nonGenerating, nonReachable } = removeUseless(g2, start);
  setProgress(3);
  showStep('step3', 2250);
  setTimeout(() => {
    const pills = [];
    if (nonGenerating.length) pills.push(['Non-generating', nonGenerating.join(', ')]);
    if (nonReachable.length)  pills.push(['Non-reachable',  nonReachable.join(', ')]);
    renderInfoPills('uselessInfo', pills.length ? pills : null);
    renderGrammar(g3, 'step3Grammar', new Set(), g2);
    drawReachabilityViz(g2, start, nonGenerating, nonReachable, 'viz3');
  }, 2300);

  // ── Final ──────────────────────────────────────────────────────
  setProgress(4);
  showStep('stepFinal', 3000);
  setTimeout(() => {
    renderGrammar(g3, 'finalGrammar');
    renderStats(g3, 'statsFinal');
    drawProductionGraph(g3, start, 'vizFinal');
  }, 3050);
}

// Boot the toolbar when the page loads
buildToolbar();
