// Misiunea 6 · Inventatorul: atelierele în care copiii își fac singuri nivelul.
// Aici e doar logica (fără pagină), ca s-o putem verifica și cu node (test/test-levels.js):
// piesele trusei, verificarea hărții, variantele căsuțelor „?”, condiția fiecărui atelier
// și nivelul construit din invenție. Ecranul atelierului e în app.js.
//
// O invenție (așa se salvează în browser și online):
//   { workshop: 1..10, title, grid: [rânduri, cu ramă de zid], npc: { who, name, q, options, answer } | null,
//     hide: ['k' | 'l', ...] (ce poate fi sub fiecare '?', în ordinea citirii), limit: număr | null,
//     solution: program în format compact (vezi Engine.fromCompact) }
(function (root) {
  'use strict';

  var Engine = root.Engine || (typeof require !== 'undefined' ? require('./engine.js') : null);

  var FIRST_ID = 51; // atelierul 1 = nivelul 51, ..., atelierul 10 = nivelul 60
  var COUNT = 10;
  var LIMITS = { title: 40, npcName: 24, question: 120, option: 40, minCols: 5, maxCols: 10, minRows: 4, maxRows: 8,
    minBlocks: 3, maxBlocks: 30, maxHidden: 2 };

  // Trusa inventatorului: fiecare piesă apare în atelierul n și rămâne în toate atelierele de după.
  // ch = litera de pe hartă (vezi engine.js / levels.js).
  var PIECES = [
    { ch: '.', n: 1, icon: '🧽', name: 'Radiera' },
    { ch: '#', n: 1, icon: '🧱', name: 'Zid' },
    { ch: 'S', n: 1, icon: '🏁', name: 'Startul' },
    { ch: 'T', n: 1, icon: '💰', name: 'Comoara' },
    { ch: 'P', n: 1, icon: '🪨', name: 'Bolovan' },
    { ch: 'M', n: 2, icon: '🪙', name: 'Monedă' },
    { ch: 'L', n: 3, icon: '🌋', name: 'Lavă' },
    { ch: 'A', n: 3, icon: '💧', name: 'Apă' },
    { ch: 'B', n: 3, icon: '🌉', name: 'Pod' },
    { ch: 'K', n: 4, icon: '🔑', name: 'Cheia porții (deschide poarta)' },
    { ch: 'U', n: 4, icon: '🚪', name: 'Poartă (cere cheia porții)' },
    { ch: 'O', n: 5, icon: '🌀', name: 'Portal' },
    { ch: 'I', n: 6, icon: '🧊', name: 'Gheață' },
    { ch: '>', n: 6, icon: '➡️', name: 'Săgeată spre dreapta' },
    { ch: '<', n: 6, icon: '⬅️', name: 'Săgeată spre stânga' },
    { ch: '^', n: 6, icon: '⬆️', name: 'Săgeată în sus' },
    { ch: 'v', n: 6, icon: '⬇️', name: 'Săgeată în jos' },
    { ch: 'C', n: 6, icon: '🪵', name: 'Pod șubred' },
    { ch: 'N', n: 7, icon: '🧑', name: 'Personaj' },
    { ch: '?', n: 8, icon: '❓', name: 'Căsuță ascunsă' },
    { ch: 'k', n: 8, icon: '🔑', name: 'Cheia ușii (merge în rucsac)' },
    { ch: 'X', n: 8, icon: '🚪', name: 'Ușă (cere cheia ușii din rucsac)' },
    { ch: 'l', n: 8, icon: '🔦', name: 'Lanternă' },
    { ch: 'd', n: 8, icon: '🌑', name: 'Pivniță întunecată (cere lanterna)' }
  ];

  // Atelierele: icon = piesa nouă; need = ce cere atelierul (spus copilului, fără pașii soluției).
  var WORKSHOPS = [
    null,
    { name: 'Bolovanul', icon: '🪨', need: 'Comoara să fie la cel puțin 3 pași de start, iar programul să meargă în cel puțin două direcții.' },
    { name: 'Monedele', icon: '🪙', need: 'Cel puțin 3 monede. Comoara se deschide abia după ce le aduni pe toate.' },
    { name: 'Lava și apa', icon: '🌋', need: 'Eroul să treacă pe lângă lavă sau apă, fără să cadă.' },
    { name: 'Cheia și poarta', icon: '🔑', need: 'O cheie și o poartă, iar fără cheie comoara să nu se poată atinge.' },
    { name: 'Portalurile', icon: '🌀', need: 'Exact 2 portaluri, iar eroul să treacă prin ele.' },
    { name: 'Capcanele', icon: '🧊', need: 'Eroul să treacă peste cel puțin o capcană: gheață, săgeată sau pod șubred.' },
    { name: 'Personajul', icon: '🧑', need: 'Un personaj cu o întrebare, iar eroul să treacă pe la el.' },
    { name: 'Căsuțele ascunse', icon: '❓', need: 'Una sau două căsuțe „?”, iar programul să meargă orice ar fi sub ele.' },
    { name: 'Limita de blocuri', icon: '🧰', need: 'Alegi tu câte blocuri are voie programul (între 3 și 30) și rezolvi în limita aleasă. Drumul nu are voie să meargă drept la comoară.' },
    { name: 'Târgul invențiilor', icon: '🎪', need: 'Folosește ce vrei din toată trusa, dar drumul să fie o provocare, nu drept la comoară. Invenția merge la profesor, apoi la târgul clasei.' }
  ];

  // Personajele pe care le poate alege copilul (aceleași ca în joc).
  var NPC_WHO = [
    { who: '🌻', name: 'Grădinarul' }, { who: '🎣', name: 'Pescarul' }, { who: '🐦‍⬛', name: 'Cioara' },
    { who: '🐱', name: 'Pisica' }, { who: '🐿️', name: 'Veverița' }, { who: '👴', name: 'Martorul miop' },
    { who: '💂', name: 'Paznicul' }, { who: '📚', name: 'Arhivara' }, { who: '🦊', name: 'Vulpea' },
    { who: '🧹', name: 'Îngrijitorul' }
  ];

  // ce poate fi sub o căsuță „?” și ușa care are nevoie de el
  var HIDE_ITEMS = { k: { door: 'X', icon: '🔑', name: 'cheia ușii', doorName: 'o ușă 🚪' },
    l: { door: 'd', icon: '🔦', name: 'lanterna', doorName: 'o pivniță întunecată 🌑' } };
  var CONDS = ['has:key', 'not:key', 'has:lamp', 'not:lamp'];
  var MOVES = ['up', 'down', 'left', 'right'];
  var TRAPS = { I: 1, C: 1, '>': 1, '<': 1, '^': 1, v: 1 };

  function idOf(n) { return FIRST_ID + n - 1; }
  function numberOf(id) { var n = id - FIRST_ID + 1; return n >= 1 && n <= COUNT ? n : 0; }
  function info(n) { return WORKSHOPS[n] || null; }

  function kit(n) { return PIECES.filter(function (p) { return p.n <= n; }); }
  function kitChars(n) { return kit(n).map(function (p) { return p.ch; }); }
  function piece(ch) { return PIECES.filter(function (p) { return p.ch === ch; })[0] || null; }

  // blocurile din atelier: săgeți și „Repetă”; de la atelierul 8, și „Dacă”
  function blocksFor(n) {
    var b = MOVES.concat(['repeat', 'repeatUntil']);
    return n >= 8 ? b.concat(['if', 'ifElse']) : b;
  }
  function condsFor(n) { return n >= 8 ? CONDS.slice() : []; }
  // limita de blocuri: aleasă de copil la atelierele 9 și 10 (la 10 poate rămâne fără limită)
  function usesLimit(n) { return n >= 9; }

  // textul scris de copil: fără caractere de control, fără spații în plus, tăiat la lungimea maximă
  function clean(s, max) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  // ---------- Harta ----------
  // Rama de zid se pune singură: copilul desenează doar înăuntru.
  function frame(grid) {
    var rows = grid.length, cols = grid[0].length;
    return grid.map(function (line, r) {
      return line.split('').map(function (ch, c) {
        return r === 0 || c === 0 || r === rows - 1 || c === cols - 1 ? '#' : ch;
      }).join('');
    });
  }

  function emptyGrid(cols, rows) {
    var g = [];
    for (var r = 0; r < rows; r++) g.push(new Array(cols + 1).join('.'));
    return frame(g);
  }

  // altă mărime: păstrăm ce încape din desenul de până acum
  function resize(grid, cols, rows) {
    var g = emptyGrid(cols, rows).map(function (line, r) {
      return line.split('').map(function (ch, c) {
        // doar interiorul hărții vechi (fără ramă) trece în cea nouă
        var inner = grid && r < grid.length - 1 && grid[r] && c < grid[r].length - 1;
        return inner ? grid[r][c] : ch;
      }).join('');
    });
    return frame(g);
  }

  function setCell(grid, r, c, ch) {
    var rows = grid.length, cols = grid[0].length;
    if (r <= 0 || c <= 0 || r >= rows - 1 || c >= cols - 1) return grid; // rama rămâne zid
    var out = grid.map(function (line) { return line.split(''); });
    // un singur start și o singură comoară: le mutăm, nu le dublăm
    if (ch === 'S' || ch === 'T') out.forEach(function (line) { line.forEach(function (x, i) { if (x === ch) line[i] = '.'; }); });
    out[r][c] = ch;
    return out.map(function (line) { return line.join(''); });
  }

  function find(grid, ch) {
    var out = [];
    grid.forEach(function (line, r) {
      for (var c = 0; c < line.length; c++) if (line[c] === ch) out.push({ r: r, c: c });
    });
    return out;
  }
  function count(grid, ch) { return find(grid, ch).length; }

  // Se poate ajunge de la start la comoară fără să treci prin porți (U)? Căutare în lățime (BFS),
  // cu portalurile legate între ele. Ușile cu cerință și capcanele le socotim deschise: așa,
  // dacă nici atunci nu se ajunge, sigur poarta e cea care oprește drumul.
  function reachableWithoutGate(grid) {
    var s = find(grid, 'S')[0], t = find(grid, 'T')[0];
    if (!s || !t) return false;
    var portals = find(grid, 'O');
    var closed = { '#': 1, P: 1, U: 1, L: 1, A: 1 };
    var seen = {}, queue = [s];
    seen[s.r + ',' + s.c] = 1;
    while (queue.length) {
      var p = queue.shift();
      if (p.r === t.r && p.c === t.c) return true;
      var next = [[p.r - 1, p.c], [p.r + 1, p.c], [p.r, p.c - 1], [p.r, p.c + 1]];
      if (grid[p.r][p.c] === 'O' && portals.length === 2) {
        var o = portals[0].r === p.r && portals[0].c === p.c ? portals[1] : portals[0];
        next.push([o.r, o.c]);
      }
      next.forEach(function (x) {
        var r = x[0], c = x[1], k = r + ',' + c;
        if (r < 0 || c < 0 || r >= grid.length || c >= grid[r].length || seen[k] || closed[grid[r][c]]) return;
        seen[k] = 1;
        queue.push({ r: r, c: c });
      });
    }
    return false;
  }

  // Variantele hărții: sub fiecare „?” e obiectul ales de copil sau nimic. Fără „?”, null.
  function variants(inv) {
    var n = count(inv.grid || [], '?');
    if (!n) return null;
    var list = [''];
    for (var i = 0; i < n; i++) {
      var opts = [(inv.hide || [])[i] || '.', '.'];
      if (opts[0] === '.') opts = ['.'];
      var next = [];
      list.forEach(function (v) { opts.forEach(function (o) { next.push(v + o); }); });
      list = next;
    }
    return list;
  }

  // ---------- Verificarea înainte de test ----------
  // Întoarce lista de lucruri care lipsesc, spuse prietenos (goală = invenția se poate testa).
  function validate(n, inv) {
    var errs = [];
    inv = inv || {};
    var title = clean(inv.title, 1000);
    if (!title) errs.push('Dă-i un nume invenției tale.');
    else if (title.length > LIMITS.title) errs.push('Numele e prea lung: cel mult ' + LIMITS.title + ' de litere.');

    var grid = inv.grid;
    if (!Array.isArray(grid) || grid.length < LIMITS.minRows || grid.length > LIMITS.maxRows ||
        grid.some(function (l) { return typeof l !== 'string' || l.length !== grid[0].length; }) ||
        grid[0].length < LIMITS.minCols || grid[0].length > LIMITS.maxCols) {
      errs.push('Harta trebuie să aibă între ' + LIMITS.minCols + ' și ' + LIMITS.maxCols + ' coloane și între ' +
        LIMITS.minRows + ' și ' + LIMITS.maxRows + ' rânduri.');
      return errs;
    }
    if (frame(grid).join() !== grid.join()) errs.push('Marginea hărții trebuie să fie zid.');
    var allowed = kitChars(n);
    var bad = grid.join('').split('').filter(function (ch) { return allowed.indexOf(ch) < 0; });
    if (bad.length) errs.push('Pe hartă sunt piese care nu sunt încă în trusa acestui atelier.');

    var starts = count(grid, 'S'), treasures = count(grid, 'T');
    if (starts !== 1) errs.push(starts ? 'Pune un singur start 🏁.' : 'Pune startul 🏁 pe hartă.');
    if (treasures !== 1) errs.push(treasures ? 'Pune o singură comoară.' : 'Pune comoara pe hartă.');

    var portals = count(grid, 'O');
    if (portals && portals !== 2) errs.push('Portalurile 🌀 merg doar în pereche: pune exact 2.');

    var npcs = count(grid, 'N');
    if (npcs > 1) errs.push('Pune un singur personaj 🧑.');
    if (npcs === 1) errs = errs.concat(validateNpc(inv.npc));

    var hidden = count(grid, '?');
    if (hidden > LIMITS.maxHidden) errs.push('Pune cel mult ' + LIMITS.maxHidden + ' căsuțe „?”.');
    else if (hidden) {
      var hide = inv.hide || [];
      for (var i = 0; i < hidden; i++) {
        var it = HIDE_ITEMS[hide[i]];
        if (!it) errs.push('Alege ce se poate ascunde sub căsuța „?” numărul ' + (i + 1) + '.');
        else if (!count(grid, it.door)) errs.push('Sub o căsuță „?” poate fi ' + it.name + ' ' + it.icon + ', dar pe hartă lipsește ' + it.doorName + '.');
      }
    }

    if (usesLimit(n) && (inv.limit != null || n === 9)) {
      var lim = inv.limit;
      if (typeof lim !== 'number' || lim % 1 || lim < LIMITS.minBlocks || lim > LIMITS.maxBlocks) {
        errs.push('Alege limita de blocuri: un număr între ' + LIMITS.minBlocks + ' și ' + LIMITS.maxBlocks + '.');
      }
    }

    if (starts !== 1 || treasures !== 1) return errs;
    var s = find(grid, 'S')[0], t = find(grid, 'T')[0];
    if (n === 1 && Math.abs(s.r - t.r) + Math.abs(s.c - t.c) < 3) errs.push('Comoara e prea aproape: mut-o la cel puțin 3 pași de start.');
    if (n === 2 && count(grid, 'M') < 3) errs.push('Pune cel puțin 3 monede 🪙.');
    if (n === 3 && !count(grid, 'L') && !count(grid, 'A')) errs.push('Pune pe hartă lavă 🌋 sau apă 💧.');
    if (n === 4) {
      if (!count(grid, 'K') || !count(grid, 'U')) errs.push('Pune o cheie 🔑 și o poartă încuiată 🚪.');
      else if (reachableWithoutGate(grid)) errs.push('Comoara se poate atinge și fără cheie. Pune poarta așa încât să păzească drumul.');
    }
    if (n === 5 && portals !== 2) errs.push('Pune exact 2 portaluri 🌀.');
    if (n === 6 && !grid.join('').split('').some(function (ch) { return TRAPS[ch]; })) errs.push('Pune o capcană: gheață 🧊, o săgeată sau un pod șubred 🪵.');
    if (n === 7 && npcs !== 1) errs.push('Pune un personaj 🧑 pe hartă.');
    if (n === 8 && !hidden) errs.push('Pune una sau două căsuțe „?”.');
    return errs;
  }

  function validateNpc(npc) {
    var errs = [];
    if (!npc || !NPC_WHO.some(function (x) { return x.who === npc.who; })) errs.push('Alege cine e personajul.');
    if (!npc) return errs;
    var name = clean(npc.name, 1000), q = clean(npc.q, 1000);
    if (!name) errs.push('Dă-i un nume personajului.');
    else if (name.length > LIMITS.npcName) errs.push('Numele personajului e prea lung: cel mult ' + LIMITS.npcName + ' de litere.');
    if (!q) errs.push('Scrie întrebarea personajului.');
    else if (q.length > LIMITS.question) errs.push('Întrebarea e prea lungă: cel mult ' + LIMITS.question + ' de litere.');
    var opts = (Array.isArray(npc.options) ? npc.options : []).map(function (o) { return clean(o, 1000); });
    var filled = opts.filter(function (o) { return o; });
    if (filled.length < 2 || filled.length > 3 || filled.length !== opts.length) errs.push('Scrie 2 sau 3 răspunsuri.');
    if (opts.some(function (o) { return o.length > LIMITS.option; })) errs.push('Un răspuns e prea lung: cel mult ' + LIMITS.option + ' de litere.');
    if (typeof npc.answer !== 'number' || npc.answer < 0 || npc.answer >= opts.length || !opts[npc.answer]) errs.push('Bifează răspunsul corect.');
    return errs;
  }

  // ---------- Verificarea după test ----------
  // Rulează programul pe o variantă și ține minte drumul eroului și ce s-a întâmplat.
  function trace(program, grid, variant) {
    var map = Engine.parseGrid(grid, variant);
    var st = Engine.newState(map, 1);
    var path = [{ r: st.r, c: st.c }], events = [];
    var gen = Engine.run(program, st);
    for (var step = gen.next(); !step.done; step = gen.next()) {
      var ev = step.value;
      events.push(ev);
      if (/^(move|slide|win|teleport)$/.test(ev.kind)) path.push({ r: ev.r, c: ev.c });
    }
    return { st: st, map: map, path: path, events: events, won: st.won };
  }

  // Prima variantă pe care programul nu câștigă (sau '' pentru harta fără „?”); null = câștigă peste tot.
  function losingVariant(inv, program) {
    var list = variants(inv) || [undefined];
    for (var i = 0; i < list.length; i++) {
      if (!trace(program, inv.grid, list[i]).won) return list[i] || '';
    }
    return null;
  }

  // Condiția atelierului, după ce programul a câștigat: null = îndeplinită, altfel ce lipsește.
  function condition(n, inv, program) {
    var runs = (variants(inv) || [undefined]).map(function (v) { return trace(program, inv.grid, v); });
    function every(fn) { return runs.every(fn); }
    if (n === 1) {
      var used = Engine.usedTypes(program);
      if (MOVES.filter(function (m) { return used[m]; }).length < 2) return 'Programul tău merge într-o singură direcție. Fă un drum în care eroul să meargă în cel puțin două direcții.';
    }
    if (n === 3 && !every(function (run) {
      return run.path.some(function (p) {
        return [[-1, 0], [1, 0], [0, -1], [0, 1]].some(function (d) {
          var ch = (run.map.cells[p.r + d[0]] || [])[p.c + d[1]];
          return ch === 'L' || ch === 'A';
        });
      });
    })) return 'Eroul a ajuns, dar n-a trecut pe lângă lavă sau apă. Pune obstacolele lângă drumul lui.';
    if (n === 5 && !every(function (run) { return run.events.some(function (e) { return e.kind === 'teleport'; }); })) {
      return 'Eroul a ajuns, dar n-a trecut prin portal 🌀. Fă harta așa încât portalul să fie pe drum.';
    }
    if (n === 6 && !every(function (run) {
      return run.events.some(function (e) { return e.kind === 'slide' || e.crumble; }) ||
        run.path.some(function (p) { return TRAPS[run.map.cells[p.r][p.c]]; });
    })) return 'Eroul a ajuns, dar n-a trecut peste nicio capcană. Pune capcana pe drumul lui.';
    if (n === 7 && !every(function (run) {
      return run.events.some(function (e) { return e.meet && run.map.cells[e.r][e.c] === 'N'; });
    })) return 'Eroul a ajuns, dar n-a trecut pe la personaj. Pune personajul pe drumul lui.';
    // atelierele 9–10: un drum drept, fără nicio piesă, nu e o invenție
    if (n >= 9) {
      var usedN = Engine.usedTypes(program);
      var dirs = MOVES.filter(function (m) { return usedN[m]; }).length;
      if (dirs < 2 && every(function (run) {
        return !run.events.some(function (e) { return e.kind === 'teleport' || e.kind === 'slide'; }) &&
          run.path.every(function (p) { return '.ST'.indexOf(run.map.cells[p.r][p.c]) >= 0; });
      })) return 'Drumul e prea simplu: eroul merge drept la comoară. Pune ziduri sau piese din trusă pe drum, ca invenția să fie o provocare.';
    }
    if (usesLimit(n) && inv.limit != null && Engine.countBlocks(program) > inv.limit) {
      return 'Programul are mai multe blocuri decât limita aleasă (' + inv.limit + ').';
    }
    return null;
  }

  // ---------- Program în format compact (pentru salvare) ----------
  function toCompact(list) {
    return (list || []).map(function (node) {
      if (node.type === 'repeat') return ['repeat', node.n, toCompact(node.body)];
      if (node.type === 'repeatUntil') return ['repeatUntil', toCompact(node.body)];
      if (node.type === 'if') return ['if', node.cond, toCompact(node.body)];
      if (node.type === 'ifElse') return ['ifElse', node.cond, toCompact(node.body), toCompact(node.else)];
      return [node.type];
    });
  }

  // ---------- Nivelul jucat ----------
  // opts: { id, fair: true pentru invențiile colegilor de la târg, author }
  function buildLevel(inv, opts) {
    opts = opts || {};
    var n = inv.workshop || COUNT;
    var w = info(n);
    var grid = inv.grid.slice();
    var level = {
      id: opts.id != null ? opts.id : idOf(n), world: 6, workshop: n, name: clean(inv.title, LIMITS.title),
      icon: w.icon, blocks: blocksFor(n), conds: condsFor(n), optimal: null,
      maxBlocks: usesLimit(n) && inv.limit != null ? inv.limit : null,
      hint: opts.fair ? 'Invenția lui ' + clean(opts.author, 40) + '. Găsește drumul spre comoară!' : 'Testează-ți invenția: scrie programul care duce eroul la comoară. ' + w.need,
      maps: [{ dir: 1, grid: grid, variants: variants(inv) }],
      npcs: [],
      invention: inv, fair: !!opts.fair, fairId: opts.fairId || null, author: opts.author || null
    };
    var at = find(grid, 'N')[0];
    if (at && inv.npc) {
      var npc = inv.npc;
      level.npcs.push({ at: [at.r, at.c], who: npc.who, name: clean(npc.name, LIMITS.npcName),
        say: 'Stai puțin! Răspunde-mi la o întrebare:', clue: 'Mulțumesc! Drum bun spre comoară!',
        task: { type: 'quiz', q: clean(npc.q, LIMITS.question),
          options: npc.options.map(function (o) { return clean(o, LIMITS.option); }), answer: npc.answer,
          hint: 'Mai citește o dată întrebarea și încearcă din nou.' } });
    }
    return level;
  }

  // Ce se salvează (în browser și online): doar câmpurile cunoscute, cu lungimile tăiate.
  function pack(n, inv, program) {
    var out = { workshop: n, title: clean(inv.title, LIMITS.title), grid: inv.grid.slice(), npc: null, hide: [], limit: null,
      solution: program ? toCompact(program) : (inv.solution || null) };
    if (count(inv.grid, 'N') && inv.npc) {
      out.npc = { who: inv.npc.who, name: clean(inv.npc.name, LIMITS.npcName), q: clean(inv.npc.q, LIMITS.question),
        options: inv.npc.options.map(function (o) { return clean(o, LIMITS.option); }), answer: inv.npc.answer };
    }
    var hidden = count(inv.grid, '?');
    for (var i = 0; i < hidden; i++) out.hide.push((inv.hide || [])[i] || '.');
    if (usesLimit(n) && inv.limit != null) out.limit = inv.limit;
    return out;
  }

  // O invenție venită de pe server (de la alt copil): o refacem doar din câmpuri cunoscute și o verificăm.
  // null = nu e bună de jucat.
  function sanitize(data, n) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.grid)) return null;
    n = n || COUNT;
    var inv = {
      workshop: n, title: clean(data.title, LIMITS.title),
      grid: data.grid.map(function (l) { return String(l).slice(0, LIMITS.maxCols); }).slice(0, LIMITS.maxRows),
      npc: null, hide: Array.isArray(data.hide) ? data.hide.slice(0, LIMITS.maxHidden).map(String) : [],
      limit: typeof data.limit === 'number' ? data.limit : null, solution: null
    };
    var npc = data.npc;
    if (npc && typeof npc === 'object') {
      inv.npc = { who: String(npc.who || ''), name: clean(npc.name, LIMITS.npcName), q: clean(npc.q, LIMITS.question),
        options: (Array.isArray(npc.options) ? npc.options : []).slice(0, 3).map(function (o) { return clean(o, LIMITS.option); }),
        answer: typeof npc.answer === 'number' ? npc.answer : -1 };
    }
    return validate(n, inv).length ? null : inv;
  }

  var api = {
    FIRST_ID: FIRST_ID, COUNT: COUNT, LIMITS: LIMITS, PIECES: PIECES, WORKSHOPS: WORKSHOPS, NPC_WHO: NPC_WHO,
    HIDE_ITEMS: HIDE_ITEMS, idOf: idOf, numberOf: numberOf, info: info, kit: kit, piece: piece,
    blocksFor: blocksFor, condsFor: condsFor, usesLimit: usesLimit, clean: clean,
    emptyGrid: emptyGrid, resize: resize, setCell: setCell, count: count, find: find,
    reachableWithoutGate: reachableWithoutGate, variants: variants, validate: validate,
    trace: trace, losingVariant: losingVariant, condition: condition, toCompact: toCompact,
    buildLevel: buildLevel, pack: pack, sanitize: sanitize
  };
  root.Workshop = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
