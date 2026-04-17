/* ═══════════════════════════════════════════════════════════════════
   CFG SIMPLIFICATION TOOL — script.js  (Upgraded Professional Edition)
   ───────────────────────────────────────────────────────────────────
   All original CFG algorithms preserved 100%.
   New additions:
     A. Theme (dark / light) toggle
     B. Teaching mode toggle
     C. Step-by-step navigation & pipeline view toggle
     D. Flow diagram with progress indicators
     E. Enhanced grammar renderer with added/removed highlighting
     F. Change summary chip builder
   ───────────────────────────────────────────────────────────────────
   SECTIONS:
     1. State variables
     2. Theme & UI toggles
     3. Example grammars & helpers
     4. Error helpers
     5. CFG Parser
     6. Algorithm 1 — Remove Useless Symbols
     7. Algorithm 2 — Remove Null Productions
     8. Algorithm 3 — Remove Unit Productions
     9. Grammar renderer (enhanced diff highlighting)
    10. Step navigation & view mode
    11. Flow diagram updater
    12. Main entry — runSimplification()
    13. Copy & reset helpers
═══════════════════════════════════════════════════════════════════ */


/* ═══════════════════════════════════════════════════════════════════
   1. STATE VARIABLES
═══════════════════════════════════════════════════════════════════ */

// Current step index (0–4) in step-by-step mode
var currentStep = 0;
var TOTAL_STEPS = 5;

// Current view mode: 'step' or 'pipeline'
var currentMode = 'step';

// Teaching mode on/off
var teachingMode = false;

// Computed results stored after running simplification
var computedResults = null;


/* ═══════════════════════════════════════════════════════════════════
   2. THEME & UI TOGGLES
═══════════════════════════════════════════════════════════════════ */

/**
 * toggleTheme()
 * Switches between dark and light mode by toggling
 * the data-theme attribute on <html>.
 */
function toggleTheme() {
  var html = document.documentElement;
  var isDark = html.getAttribute('data-theme') === 'dark';
  html.setAttribute('data-theme', isDark ? 'light' : 'dark');
}

/**
 * toggleTeachingMode()
 * Shows or hides the beginner-friendly explanation panels
 * inside each step card.
 */
function toggleTeachingMode() {
  teachingMode = !teachingMode;

  // Update button appearance
  var btn = document.getElementById('teaching-toggle');
  var indicator = document.getElementById('teaching-indicator');
  if (teachingMode) {
    btn.classList.add('active');
    indicator.textContent = 'ON';
    indicator.classList.add('on');
  } else {
    btn.classList.remove('active');
    indicator.textContent = 'OFF';
    indicator.classList.remove('on');
  }

  // Show or hide all teaching panels
  var panels = document.querySelectorAll('.teaching-panel');
  panels.forEach(function(panel) {
    if (teachingMode) {
      panel.classList.remove('hidden');
    } else {
      panel.classList.add('hidden');
    }
  });
}

/**
 * setMode(mode)
 * Switches between 'step' (one card at a time) and
 * 'pipeline' (all cards visible, stacked) view modes.
 */
function setMode(mode) {
  currentMode = mode;
  var results = document.getElementById('results-section');

  // Update tab active state
  document.getElementById('tab-step').classList.toggle('active', mode === 'step');
  document.getElementById('tab-pipeline').classList.toggle('active', mode === 'pipeline');

  if (mode === 'step') {
    results.classList.remove('mode-pipeline');
    results.classList.add('mode-step');
    // Show only the current step card
    showStepCard(currentStep);
  } else {
    results.classList.remove('mode-step');
    results.classList.add('mode-pipeline');
    // In pipeline mode all cards are visible — add active-step to all
    for (var i = 0; i < TOTAL_STEPS; i++) {
      var card = document.getElementById('step-card-' + i);
      if (card) card.classList.add('active-step');
    }
  }
}


/* ═══════════════════════════════════════════════════════════════════
   3. EXAMPLE GRAMMARS & HELPERS
═══════════════════════════════════════════════════════════════════ */

var EXAMPLES = {
  1: "S → AB | ε\nA → aA | a\nB → bB | b\nC → cC",
  2: "S → A\nA → B\nB → C\nC → ab | ba",
  3: "S → ABA\nA → aA | ε\nB → bB | ε"
};

/** Load a preset grammar into the textarea */
function loadExample(num) {
  document.getElementById('grammar-input').value = EXAMPLES[num];
  hideError();
  // Hide previous results
  document.getElementById('results-section').classList.add('hidden');
  document.getElementById('flow-diagram').classList.add('hidden');
  document.getElementById('legend-bar').classList.add('hidden');
}

/** Clear everything back to initial state */
function clearAll() {
  document.getElementById('grammar-input').value = '';
  hideError();
  document.getElementById('results-section').classList.add('hidden');
  document.getElementById('flow-diagram').classList.add('hidden');
  document.getElementById('legend-bar').classList.add('hidden');
  computedResults = null;
}

/** Scroll to results after simplification */
function scrollToResults() {
  var target = document.getElementById('flow-diagram');
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}


/* ═══════════════════════════════════════════════════════════════════
   4. ERROR HELPERS
═══════════════════════════════════════════════════════════════════ */

function showError(msg) {
  var box = document.getElementById('error-box');
  document.getElementById('error-msg').textContent = msg;
  box.classList.remove('hidden');
}

function hideError() {
  document.getElementById('error-box').classList.add('hidden');
}


/* ═══════════════════════════════════════════════════════════════════
   5. CFG PARSER — parseGrammar(input)
   ───────────────────────────────────────────────────────────────────
   Converts the raw textarea text into a grammar object:
   {
     variables: ["S","A","B"],
     terminals: ["a","b"],
     start: "S",
     rules: {
       "S": [["A","B"],["ε"]],
       "A": [["a","A"],["a"]],
       ...
     }
   }
   Each production is stored as an array of symbol strings.
   Accepts → or -> as arrow; accepts ε or e as epsilon.
═══════════════════════════════════════════════════════════════════ */

function parseGrammar(input) {
  // Normalise different arrow and epsilon notations
  input = input.replace(/→/g, '->').replace(/ε/g, 'e');

  var lines = input.split('\n');
  var grammar = {
    variables: [],
    terminals: [],
    start: null,
    rules: {}
  };

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (line === '') continue; // skip blank lines

    if (line.indexOf('->') === -1) {
      throw new Error(
        'Line ' + (i + 1) + ': missing arrow "->". Got: "' + line + '"'
      );
    }

    var parts = line.split('->');
    var lhs = parts[0].trim();

    // LHS must be exactly one uppercase letter (non-terminal variable)
    if (!/^[A-Z]$/.test(lhs)) {
      throw new Error(
        'Line ' + (i + 1) + ': left-hand side must be a single uppercase letter. Got: "' + lhs + '"'
      );
    }

    // First variable encountered becomes the start symbol
    if (grammar.start === null) grammar.start = lhs;

    if (grammar.variables.indexOf(lhs) === -1) grammar.variables.push(lhs);
    if (!grammar.rules[lhs]) grammar.rules[lhs] = [];

    // RHS: split by | to get alternatives
    var rhs = parts.slice(1).join('->'); // rejoin in case of extra ->
    var alts = rhs.split('|');

    for (var j = 0; j < alts.length; j++) {
      var prod = alts[j].trim();
      if (prod === '') {
        throw new Error('Line ' + (i + 1) + ': empty alternative found (use "e" for epsilon).');
      }

      // Epsilon production
      if (prod === 'e') {
        if (!productionExists(grammar.rules[lhs], ['ε'])) {
          grammar.rules[lhs].push(['ε']);
        }
        continue;
      }

      // Parse character by character
      // Uppercase = variable (non-terminal), anything else = terminal
      var symbols = [];
      for (var k = 0; k < prod.length; k++) {
        var ch = prod[k];
        if (ch === ' ') continue;
        symbols.push(ch);
        if (/[A-Z]/.test(ch)) {
          if (grammar.variables.indexOf(ch) === -1) grammar.variables.push(ch);
        } else {
          if (grammar.terminals.indexOf(ch) === -1) grammar.terminals.push(ch);
        }
      }

      if (symbols.length === 0) {
        throw new Error('Line ' + (i + 1) + ': could not parse production "' + prod + '".');
      }

      if (!productionExists(grammar.rules[lhs], symbols)) {
        grammar.rules[lhs].push(symbols);
      }
    }
  }

  if (!grammar.start) {
    throw new Error('No rules found. Please check your input format.');
  }

  return grammar;
}


/* ═══════════════════════════════════════════════════════════════════
   SHARED HELPERS (used by all three algorithms)
═══════════════════════════════════════════════════════════════════ */

/** Deep-compare two symbol arrays */
function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Check if a production (symbol array) already exists in a list */
function productionExists(list, prod) {
  for (var i = 0; i < list.length; i++) {
    if (arraysEqual(list[i], prod)) return true;
  }
  return false;
}

/** Deep-clone a grammar object to prevent mutation */
function cloneGrammar(g) {
  var c = {
    variables: g.variables.slice(),
    terminals: g.terminals.slice(),
    start: g.start,
    rules: {}
  };
  for (var v in g.rules) {
    c.rules[v] = g.rules[v].map(function(p) { return p.slice(); });
  }
  return c;
}

/** Count total productions across all variables */
function countProductions(g) {
  var total = 0;
  for (var v in g.rules) total += g.rules[v].length;
  return total;
}


/* ═══════════════════════════════════════════════════════════════════
   6. ALGORITHM 1 — removeUselessSymbols(grammar)
   ───────────────────────────────────────────────────────────────────
   PASS 1 — Find GENERATING variables (fixed-point):
     A variable is generating if it has a production where every
     symbol is a terminal or a known generating variable.

   PASS 2 — Find REACHABLE variables (fixed-point):
     Starting from the start symbol, follow every production and
     mark each symbol encountered as reachable.

   Keep only variables that are BOTH generating AND reachable.
   Remove productions that contain any useless variable.

   Returns: { result, removedVars, explanation }
═══════════════════════════════════════════════════════════════════ */

function removeUselessSymbols(grammar) {
  var g = cloneGrammar(grammar);

  // ── Pass 1: generating ────────────────────────────────────────
  var generating = {};
  var changed = true;
  while (changed) {
    changed = false;
    for (var v in g.rules) {
      if (generating[v]) continue;
      for (var i = 0; i < g.rules[v].length; i++) {
        var prod = g.rules[v][i];
        var allOk = true;
        for (var j = 0; j < prod.length; j++) {
          var sym = prod[j];
          if (sym === 'ε') continue;
          if (!generating[sym] && g.terminals.indexOf(sym) === -1) {
            allOk = false; break;
          }
        }
        if (allOk) { generating[v] = true; changed = true; break; }
      }
    }
  }

  // ── Pass 2: reachable ─────────────────────────────────────────
  var reachable = {};
  reachable[g.start] = true;
  changed = true;
  while (changed) {
    changed = false;
    for (var v in g.rules) {
      if (!reachable[v]) continue;
      for (var i = 0; i < g.rules[v].length; i++) {
        var prod = g.rules[v][i];
        for (var j = 0; j < prod.length; j++) {
          var sym = prod[j];
          if (sym !== 'ε' && !reachable[sym]) { reachable[sym] = true; changed = true; }
        }
      }
    }
  }

  // ── Collect useless variables ─────────────────────────────────
  var useless = [];
  for (var i = 0; i < g.variables.length; i++) {
    var v = g.variables[i];
    if (!generating[v] || !reachable[v]) useless.push(v);
  }

  // ── Build clean result ────────────────────────────────────────
  var result = cloneGrammar(g);
  result.variables = [];
  result.rules = {};
  for (var i = 0; i < g.variables.length; i++) {
    var v = g.variables[i];
    if (generating[v] && reachable[v]) {
      result.variables.push(v);
      result.rules[v] = g.rules[v].filter(function(prod) {
        for (var k = 0; k < prod.length; k++) {
          if (useless.indexOf(prod[k]) !== -1) return false;
        }
        return true;
      });
    }
  }

  // ── Explanation text ──────────────────────────────────────────
  var genList  = g.variables.filter(function(v) { return generating[v]; });
  var explanation;
  if (useless.length === 0) {
    explanation = '✅ All variables are generating and reachable — nothing removed.';
  } else {
    var notGen = g.variables.filter(function(v) { return !generating[v]; });
    var notRch = g.variables.filter(function(v) { return !reachable[v]; });
    var parts = [];
    if (notGen.length) parts.push('Non-generating: ' + notGen.join(', '));
    if (notRch.length) parts.push('Non-reachable: '  + notRch.join(', '));
    explanation = parts.join('  ·  ') + '  →  Removed: ' + useless.join(', ');
  }

  return { result: result, removedVars: useless, explanation: explanation };
}


/* ═══════════════════════════════════════════════════════════════════
   7. ALGORITHM 2 — removeNullProductions(grammar)
   ───────────────────────────────────────────────────────────────────
   STEP A: Find nullable variables via fixed-point.
   STEP B: For each production, enumerate all 2^n subsets of nullable
           positions and generate every non-empty variant.
   STEP C: Remove all X → ε rules; re-add S → ε if start was nullable.

   Returns: { result, nullableVars, explanation }
═══════════════════════════════════════════════════════════════════ */

function removeNullProductions(grammar) {
  var g = cloneGrammar(grammar);

  // ── Step A: find nullable variables ───────────────────────────
  var nullable = {};

  // Direct ε-productions
  for (var v in g.rules) {
    for (var i = 0; i < g.rules[v].length; i++) {
      var p = g.rules[v][i];
      if (p.length === 1 && p[0] === 'ε') {
        nullable[v] = true;
        break;
      }
    }
  }

  // Fixed-point propagation
  var changed = true;
  while (changed) {
    changed = false;
    for (var v in g.rules) {
      if (nullable[v]) continue;

      for (var i = 0; i < g.rules[v].length; i++) {
        var prod = g.rules[v][i];
        var allNullable = true;

        for (var j = 0; j < prod.length; j++) {
          if (!nullable[prod[j]]) {
            allNullable = false;
            break;
          }
        }

        if (allNullable && prod.length > 0) {
          nullable[v] = true;
          changed = true;
          break;
        }
      }
    }
  }

  var nullableList = Object.keys(nullable).filter(function(v) {
    return nullable[v];
  });

  // ── Step B: generate productions without ε-rules ──────────────
  var result = cloneGrammar(g);

  for (var v in g.rules) {
    var newProds = [];

    for (var i = 0; i < g.rules[v].length; i++) {
      var prod = g.rules[v][i];

      // Skip original ε-production
      if (prod.length === 1 && prod[0] === 'ε') continue;

      // Find nullable positions
      var nullPos = [];
      for (var j = 0; j < prod.length; j++) {
        if (nullable[prod[j]]) nullPos.push(j);
      }

      var total = Math.pow(2, nullPos.length);

      for (var mask = 0; mask < total; mask++) {
        var newProd = [];

        for (var j = 0; j < prod.length; j++) {
          var ni = nullPos.indexOf(j);

          if (ni === -1) {
            newProd.push(prod[j]);
          } else {
            // keep nullable symbol only if its bit is 1
            if ((mask >> ni) & 1) {
              newProd.push(prod[j]);
            }
          }
        }

        // Do not allow empty production in final result
        if (newProd.length === 0) continue;

        if (!productionExists(newProds, newProd)) {
          newProds.push(newProd);
        }
      }
    }

    result.rules[v] = newProds;
  }

  // Remove variables that ended up with no productions
  result.variables = result.variables.filter(function(v) {
    return result.rules[v] && result.rules[v].length > 0;
  });

  var explanation;
  if (nullableList.length === 0) {
    explanation = '✅ No nullable variables — no ε-productions to remove.';
  } else {
    explanation =
      'Nullable: ' + nullableList.join(', ') +
      '  →  Generated all valid subsets and removed ε-productions.';
  }

  return {
    result: result,
    nullableVars: nullableList,
    explanation: explanation
  };
}


/* ═══════════════════════════════════════════════════════════════════
   8. ALGORITHM 3 — removeUnitProductions(grammar)
   ───────────────────────────────────────────────────────────────────
   STEP A: Find all unit pairs (A,B) via fixed-point closure.
     (A,A) is trivial. If A → B is a rule, add (A,B). If (A,B) exists
     and B → C is a unit rule, add (A,C). Repeat until stable.

   STEP B: For every unit pair (A,B), copy B's non-unit productions to A.

   STEP C: Remove all unit rules.

   Returns: { result, unitPairs, explanation }
═══════════════════════════════════════════════════════════════════ */

function removeUnitProductions(grammar) {
  var g = cloneGrammar(grammar);

  // A production is a unit production if it is exactly one uppercase variable
  function isUnit(prod) {
    return prod.length === 1 && /^[A-Z]$/.test(prod[0]);
  }

  function pairIn(pairs, A, B) {
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i][0] === A && pairs[i][1] === B) return true;
    }
    return false;
  }

  // ── Step A: unit pairs ────────────────────────────────────────
  var pairs = [];

  // Seed with self-pairs
  for (var i = 0; i < g.variables.length; i++) {
    pairs.push([g.variables[i], g.variables[i]]);
  }
  // Seed with direct unit productions
  for (var v in g.rules) {
    for (var i = 0; i < g.rules[v].length; i++) {
      if (isUnit(g.rules[v][i])) {
        var B = g.rules[v][i][0];
        if (!pairIn(pairs, v, B)) pairs.push([v, B]);
      }
    }
  }

  // Propagate
  var changed = true;
  while (changed) {
    changed = false;
    for (var pi = 0; pi < pairs.length; pi++) {
      var A = pairs[pi][0], B = pairs[pi][1];
      if (!g.rules[B]) continue;
      for (var i = 0; i < g.rules[B].length; i++) {
        if (isUnit(g.rules[B][i])) {
          var C = g.rules[B][i][0];
          if (!pairIn(pairs, A, C)) { pairs.push([A, C]); changed = true; }
        }
      }
    }
  }

  // ── Step B: copy non-unit productions through pairs ───────────
  var result = cloneGrammar(g);
  for (var v in result.rules) result.rules[v] = [];

  for (var pi = 0; pi < pairs.length; pi++) {
    var A = pairs[pi][0], B = pairs[pi][1];
    if (!g.rules[B]) continue;
    for (var i = 0; i < g.rules[B].length; i++) {
      var prod = g.rules[B][i];
      if (!isUnit(prod) && !productionExists(result.rules[A], prod)) {
        result.rules[A].push(prod);
      }
    }
  }

  // Clean up variables that now have no rules
  result.variables = g.variables.filter(function(v) {
    return result.rules[v] && result.rules[v].length > 0;
  });

  // Real pairs (exclude trivial self-pairs)
  var realPairs = pairs.filter(function(p) { return p[0] !== p[1]; });

  // ── Explanation ───────────────────────────────────────────────
  var explanation;
  if (realPairs.length === 0) {
    explanation = '✅ No unit productions — nothing to remove.';
  } else {
    var ps = realPairs.map(function(p) { return '(' + p[0] + '→' + p[1] + ')'; }).join(', ');
    explanation = 'Unit pairs: ' + ps +
      '  →  Non-unit rules copied; unit rules deleted.';
  }

  return { result: result, unitPairs: realPairs, explanation: explanation };
}


/* ═══════════════════════════════════════════════════════════════════
   9. GRAMMAR RENDERER — renderGrammar(grammar, container, before)
   ───────────────────────────────────────────────────────────────────
   Renders a grammar object into a DOM element as colour-coded HTML.

   Parameters:
     grammar   — the grammar to display
     container — DOM element to render into
     before    — (optional) the previous grammar; productions NOT in
                 "before" are highlighted as ADDED (green)
                 Variables removed since "before" are shown struck out

   Token CSS classes used:
     .tok-var      — uppercase variable (blue)
     .tok-terminal — terminal character (teal)
     .tok-epsilon  — ε (amber)
     .tok-arrow    — → separator (dim)
     .tok-pipe     — | separator (dim)
     .tok-added    — new production (green, animated pop-in)
     .tok-removed  — deleted production (red, strikethrough)
═══════════════════════════════════════════════════════════════════ */

function renderGrammar(grammar, container, before) {
  container.innerHTML = '';

  if (!grammar || !grammar.variables || grammar.variables.length === 0) {
    container.innerHTML = '<span style="color:var(--text-dim);font-style:italic;">— empty —</span>';
    return;
  }

  var addDelay = 0; // stagger animation delay for added tokens

  // Render each variable's rules
  grammar.variables.forEach(function(v) {
    var prods = grammar.rules[v];
    if (!prods || prods.length === 0) return;

    var ruleEl = document.createElement('span');
    ruleEl.className = 'grammar-rule';

    // Variable name
    var varEl = document.createElement('span');
    varEl.className = 'tok-var';
    varEl.textContent = v;
    ruleEl.appendChild(varEl);

    // Arrow
    var arrowEl = document.createElement('span');
    arrowEl.className = 'tok-arrow';
    arrowEl.textContent = '→';
    ruleEl.appendChild(arrowEl);

    // Each production
    prods.forEach(function(prod, pi) {
      // Is this production new compared to the "before" grammar?
      var isAdded = false;
      if (before) {
        if (!before.rules[v]) {
          isAdded = true; // entire variable is new
        } else {
          isAdded = !productionExists(before.rules[v], prod);
        }
      }

      // Wrapper element for this production
      var wrap = document.createElement('span');
      if (isAdded) {
        wrap.className = 'tok-added';
        addDelay += 50;
        wrap.style.animationDelay = addDelay + 'ms';
      }

      // Each symbol
      prod.forEach(function(sym, si) {
        var symEl = document.createElement('span');
        if (sym === 'ε') {
          symEl.className = 'tok-epsilon';
          symEl.textContent = 'ε';
        } else if (/^[A-Z]$/.test(sym)) {
          symEl.className = 'tok-var';
          symEl.textContent = sym;
        } else {
          symEl.className = 'tok-terminal';
          symEl.textContent = sym;
        }
        wrap.appendChild(symEl);

        // Space between symbols
        if (si < prod.length - 1) {
          wrap.appendChild(document.createTextNode(' '));
        }
      });

      ruleEl.appendChild(wrap);

      // Pipe separator between productions
      if (pi < prods.length - 1) {
        var pipeEl = document.createElement('span');
        pipeEl.className = 'tok-pipe';
        pipeEl.textContent = ' | ';
        ruleEl.appendChild(pipeEl);
      }
    });

    container.appendChild(ruleEl);
  });

  // If a "before" grammar is provided, also show REMOVED productions
  if (before) {
    before.variables.forEach(function(v) {
      var oldProds = before.rules[v];
      if (!oldProds) return;

      oldProds.forEach(function(prod) {
        var stillThere = grammar.rules[v] && productionExists(grammar.rules[v], prod);
        if (stillThere) return; // not removed

        // Find existing rule span for this variable to append the struck-out production
        var existingRule = null;
        var ruleSpans = container.querySelectorAll('.grammar-rule');
        ruleSpans.forEach(function(span) {
          var firstVar = span.querySelector('.tok-var');
          if (firstVar && firstVar.textContent === v) existingRule = span;
        });

        if (!existingRule) {
          // Variable itself was removed — create a struck-out line for it
          existingRule = document.createElement('span');
          existingRule.className = 'grammar-rule';
          var rvEl = document.createElement('span');
          rvEl.className = 'tok-var tok-removed';
          rvEl.textContent = v;
          existingRule.appendChild(rvEl);
          var raEl = document.createElement('span');
          raEl.className = 'tok-arrow';
          raEl.textContent = '→';
          existingRule.appendChild(raEl);
          container.appendChild(existingRule);
        } else {
          // Append a pipe before the struck-out production
          var sep = document.createElement('span');
          sep.className = 'tok-pipe';
          sep.textContent = ' | ';
          existingRule.appendChild(sep);
        }

        // Struck-through production
        var removedWrap = document.createElement('span');
        removedWrap.className = 'tok-removed';
        prod.forEach(function(sym, si) {
          var symEl = document.createElement('span');
          symEl.textContent = sym === 'ε' ? 'ε' : sym;
          removedWrap.appendChild(symEl);
          if (si < prod.length - 1) removedWrap.appendChild(document.createTextNode(' '));
        });
        existingRule.appendChild(removedWrap);
      });
    });
  }
}


/* ═══════════════════════════════════════════════════════════════════
   10. STEP NAVIGATION & VIEW MODE
═══════════════════════════════════════════════════════════════════ */

/**
 * showStepCard(n)
 * Hides all step cards and shows card n in step-by-step mode.
 */
function showStepCard(n) {
  for (var i = 0; i < TOTAL_STEPS; i++) {
    var card = document.getElementById('step-card-' + i);
    if (card) card.classList.remove('active-step');
  }
  var target = document.getElementById('step-card-' + n);
  if (target) {
    target.classList.add('active-step');
    // Force re-trigger entry animation
    target.style.animation = 'none';
    target.offsetHeight; // reflow
    target.style.animation = '';
  }
}

/** Navigate forward one step */
function nextStep() {
  if (currentStep < TOTAL_STEPS - 1) {
    goToStep(currentStep + 1);
  }
}

/** Navigate backward one step */
function prevStep() {
  if (currentStep > 0) {
    goToStep(currentStep - 1);
  }
}

/** Jump directly to step n (called by flow diagram nodes and nextStep/prevStep) */
function jumpToStep(n) {
  if (n < 0 || n >= TOTAL_STEPS) return;
  // If in pipeline mode, switch to step mode first for clarity
  if (currentMode !== 'step') {
    setMode('step');
  }
  goToStep(n);
}

/** Core step change: update card, nav buttons, counter, flow diagram */
function goToStep(n) {
  currentStep = n;
  showStepCard(n);
  updateNavButtons();
  updateFlowDiagram(n);
}

/** Enable/disable prev/next and update the counter text */
function updateNavButtons() {
  var prev = document.getElementById('btn-prev');
  var next = document.getElementById('btn-next');
  var counter = document.getElementById('step-counter');

  if (prev) prev.disabled = (currentStep === 0);
  if (next) next.disabled = (currentStep === TOTAL_STEPS - 1);

  // Update next button style on final step
  if (next) {
    next.classList.toggle('btn-nav-next', currentStep < TOTAL_STEPS - 1);
  }

  var labels = ['Original', 'Step 1 — Useless', 'Step 2 — Null ε', 'Step 3 — Unit', 'Final'];
  if (counter) {
    counter.textContent = labels[currentStep] + '  (' + (currentStep + 1) + ' / ' + TOTAL_STEPS + ')';
  }
}


/* ═══════════════════════════════════════════════════════════════════
   11. FLOW DIAGRAM UPDATER
═══════════════════════════════════════════════════════════════════ */

/**
 * updateFlowDiagram(activeStep)
 * Marks nodes as visited/active and animates connector fill lines.
 */
function updateFlowDiagram(activeStep) {
  for (var i = 0; i < TOTAL_STEPS; i++) {
    var node = document.getElementById('fnode-' + i);
    if (!node) continue;
    node.classList.remove('active', 'visited');
    if (i < activeStep) node.classList.add('visited');
    if (i === activeStep) node.classList.add('active');
  }

  // Animate connector fill lines
  for (var i = 0; i < 4; i++) {
    var fill = document.querySelector('#fconn-' + i + ' .conn-fill');
    if (fill) {
      fill.style.width = i < activeStep ? '100%' : '0%';
    }
  }

  // Mobile progress bar
  var mobileFill = document.getElementById('mobile-fill');
  if (mobileFill) {
    var pct = (activeStep / (TOTAL_STEPS - 1)) * 100;
    mobileFill.style.width = pct + '%';
  }
}

/**
 * buildChangeSummary(containerId, items, chipClass, labelText, emptyMsg)
 * Populates a change-summary strip with coloured chip tags.
 */
function buildChangeSummary(containerId, items, chipClass, labelText, emptyMsg) {
  var el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = '';

  if (!items || items.length === 0) {
    var none = document.createElement('span');
    none.className = 'tag-chip chip-d';
    none.textContent = emptyMsg;
    el.appendChild(none);
    return;
  }

  var lbl = document.createElement('span');
  lbl.className = 'cs-label';
  lbl.textContent = labelText;
  el.appendChild(lbl);

  items.forEach(function(txt, idx) {
    var chip = document.createElement('span');
    chip.className = 'tag-chip ' + chipClass;
    chip.textContent = txt;
    chip.style.animationDelay = (idx * 55) + 'ms';
    el.appendChild(chip);
  });
}


/* ═══════════════════════════════════════════════════════════════════
   12. MAIN ENTRY — runSimplification()
   ───────────────────────────────────────────────────────────────────
   Called when the user clicks "Simplify Grammar".
   1. Parse the input grammar.
   2. Run all three algorithms.
   3. Render all step cards.
   4. Show the flow diagram, legend, and results.
   5. Start navigation at step 0.
═══════════════════════════════════════════════════════════════════ */

function runSimplification() {
  hideError();

  var input = document.getElementById('grammar-input').value.trim();
  if (!input) {
    showError('Please enter a grammar, or click one of the example buttons to load one.');
    return;
  }

  // ── 1. Parse ──────────────────────────────────────────────────
  var original;
  try {
    original = parseGrammar(input);
  } catch (e) {
    showError(e.message);
    return;
  }

  // ── 2. Run all algorithms ─────────────────────────────────────
  var step1 = removeUselessSymbols(original);
  var step2 = removeNullProductions(step1.result);
  var step3 = removeUnitProductions(step2.result);

  // FINAL CLEANUP:
  // remove any leftover ε and then remove newly useless symbols
  var finalGrammar = cloneGrammar(step3.result);

  for (var v in finalGrammar.rules) {
    finalGrammar.rules[v] = finalGrammar.rules[v].filter(function(prod) {
      return !(prod.length === 1 && prod[0] === 'ε');
    });
  }

  finalGrammar.variables = finalGrammar.variables.filter(function(v) {
    return finalGrammar.rules[v] && finalGrammar.rules[v].length > 0;
  });

  var step4 = removeUselessSymbols(finalGrammar);

  computedResults = {
    original: original,
    step1: step1,
    step2: step2,
    step3: step3,
    step4: step4
  };

  // ── 3. Render step 0: Original ────────────────────────────────
  renderGrammar(original, document.getElementById('display-original'), null);

  // ── 4. Render step 1: Useless Symbols ─────────────────────────
  document.getElementById('explanation-useless').textContent = step1.explanation;
  renderGrammar(original, document.getElementById('before-useless'), null);
  renderGrammar(step1.result, document.getElementById('after-useless'), original);
  buildChangeSummary(
    'removed-useless',
    step1.removedVars,
    'chip-r',
    'Removed: ',
    'No variables removed'
  );

  // ── 5. Render step 2: Null Productions ────────────────────────
  document.getElementById('explanation-null').textContent = step2.explanation;
  renderGrammar(step1.result, document.getElementById('before-null'), null);
  renderGrammar(step2.result, document.getElementById('after-null'), step1.result);
  buildChangeSummary(
    'removed-null',
    step2.nullableVars.map(function(v) { return v + ' → ε'; }),
    'chip-a',
    'Nullable: ',
    'No nullable variables'
  );

  // ── 6. Render step 3: Unit Productions ────────────────────────
  document.getElementById('explanation-unit').textContent = step3.explanation;
  renderGrammar(step2.result, document.getElementById('before-unit'), null);
  renderGrammar(step3.result, document.getElementById('after-unit'), step2.result);
  buildChangeSummary(
    'removed-unit',
    step3.unitPairs.map(function(p) { return p[0] + '→' + p[1]; }),
    'chip-i',
    'Unit pairs: ',
    'No unit productions'
  );

  // ── 7. Render final simplified grammar ────────────────────────
  renderGrammar(step4.result, document.getElementById('display-final'), null);

  var statsPill = document.getElementById('stats-pill');
  if (statsPill) {
    var origCount = countProductions(original);
    var finalCount = countProductions(step4.result);
    statsPill.textContent =
      original.variables.length + ' vars, ' + origCount + ' rules → ' +
      step4.result.variables.length + ' vars, ' + finalCount + ' rules';
  }

  // ── 8. Re-apply teaching mode panels ──────────────────────────
  var panels = document.querySelectorAll('.teaching-panel');
  panels.forEach(function(panel) {
    if (teachingMode) panel.classList.remove('hidden');
    else panel.classList.add('hidden');
  });

  // ── 9. Show UI sections ───────────────────────────────────────
  var flowDiagram = document.getElementById('flow-diagram');
  var resultsSection = document.getElementById('results-section');
  var legendBar = document.getElementById('legend-bar');

  flowDiagram.classList.remove('hidden');
  resultsSection.classList.remove('hidden');
  legendBar.classList.remove('hidden');

  // ── 10. Initialise navigation ─────────────────────────────────
  currentStep = 0;
  setMode('step');
  updateNavButtons();
  updateFlowDiagram(0);

  setTimeout(function() {
    scrollToResults();
  }, 80);
}


/* ═══════════════════════════════════════════════════════════════════
   13. COPY & RESET HELPERS
═══════════════════════════════════════════════════════════════════ */

/** Copy the final grammar text to the clipboard */
function copyFinal() {
  var el = document.getElementById('display-final');
  var text = (el.innerText || el.textContent).trim();
  if (!text) {
    alert('Nothing to copy. Please run simplification first.');
    return;
  }

  var btn = document.querySelector('.btn-copy');

  navigator.clipboard.writeText(text).then(function() {
    btn.textContent = '✅ Copied!';
    setTimeout(function() {
      btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy Final Grammar';
    }, 2200);
  }).catch(function() {
    // Fallback for older browsers
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    btn.textContent = '✅ Copied!';
    setTimeout(function() {
      btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy Final Grammar';
    }, 2200);
  });
}
