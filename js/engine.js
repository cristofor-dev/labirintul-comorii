// Interpretorul programelor: rulează blocurile pas cu pas pe o hartă.
(function (root) {
  'use strict';

  // 0 = sus (N), 1 = dreapta (E), 2 = jos (S), 3 = stânga (W)
  var DR = [-1, 0, 1, 0];
  var DC = [0, 1, 0, -1];
  var STEP_LIMIT = 600;

  var ABS_DIR = { up: 0, right: 1, down: 2, left: 3 };
  var CONTAINERS = { repeat: 1, repeatUntil: 1, if: 1, ifElse: 1 };
  // Instrucțiunile vagi ale robotului desenator (Misiunea 1): robotul le ia ad literam și strică desenul.
  var VAGUE = { vSquare: 1, vRoof: 1, vDoor: 1, vHouse: 1, vOwl: 1 };

  // Hartă: '#' zid, 'P' bolovan (te lovești de ele); 'L' lavă, 'A' apă, 'F' comoară falsă (cazi / te mușcă);
  // 'B' pod. Surprizele nivelelor:
  //   'K' cheie și 'U' poartă (poarta se deschide doar cu o cheie, iar cheia se consumă),
  //   'M' monedă (comoara 'T' rămâne încuiată până aduni toate monedele),
  //   'O' portal (două pe hartă: intri într-unul, ieși din celălalt),
  //   'I' gheață (aluneci în aceeași direcție până dai de altceva),
  //   'C' pod șubred (se prăbușește după ce treci de el; a doua oară cazi),
  //   '>' '<' '^' 'v' săgeți magice (te împing un pătrățel în direcția lor).
  // Întâlnirile din Misiunea 4:
  //   'N' martor (eroul calcă la el și primește o întrebare; 'W' e un martor care dă și o cheie),
  //   'G' paznic (blochează drumul până îi vorbești cu blocul „Vorbește”, de pe un pătrățel alăturat),
  //   'R' pod rupt (cazi dacă pășești pe el, până îl repari cu blocul „Repară”, de pe un pătrățel alăturat),
  //   '?' căsuță ascunsă: fiecare variantă a hărții are alt conținut acolo (vezi fillGrid).
  // Rucsacul detectivului (Misiunea 4): literele mici din ITEMS sunt obiecte, luate singure când eroul calcă
  // pe ele. Pătrățelele din REQ cer ceva din rucsac ca să treci (altfel te lovești de ele):
  //   'X' ușă (🔑), 'H' ușa arhivei (🔑 și 🔦), '1' ușă roșie, '2' ușă albastră, '3' poarta grădinii (3 📜),
  //   'd' pivniță întunecată (🔦), '%' scurtătură prin tufișuri (🗺️), 'Z' martorul miop (🔍),
  //   'J' veverița negustor (dacă ai 🌰, ți-o ia și îți dă 🗺️; treci pe la ea oricum), '4' '5' '6' suspecții (Cioara 🪶, Pisica 🧶, Veverița 🌰).
  //   'Y' paznicul porții: îl treci cu „Vorbește”, dar te ascultă doar dacă ai insigna 🪪.
  //   „Repară” are nevoie de ciocan 🔨.
  // Desen (Misiunea 1, fără comoară): 'D' linia modelului, 'E' linia de a doua culoare, 'Q' găleată de
  // vopsea (după ea creionul desenează cu a doua culoare). Eroul desenează pe unde trece, iar desenul e
  // gata când a trecut pe toate pătrățelele modelului, cu culoarea bună. La desenul dictat
  // (map.dictation = true), modelul e ascuns: robotul desenează oriunde, iar la final se compară (judge).
  // Criptograful (Misiunea 7): '*' literă (care literă e: map.letters, în ordinea citirii; intră în
  // „rucsacul cu litere” st.letters, în ordinea în care calci), '=' poarta cu cuvânt (cuvântul: map.words,
  // în ordinea citirii). Poarta se deschide doar dacă literele adunate sunt exact cuvântul, apoi le ia.
  // Strategul (Misiunea 8): harta cu map.energy are baterie. Fiecare pas costă (vezi stepCost): iarba 1,
  //   's' nisip 2, 'm' mlaștină 3, portalul 3; pe gheață și pe săgețile magice aluneci gratis.
  //   '+' stație de încărcare (map.charge, o singură dată). Fără destulă energie, eroul se oprește.
  //   map.pack = uneltele alese de copil înainte de start; cu barca 🛶 apa 'A' se trece ca iarba.
  var ALPHABET = 'AĂÂBCDEFGHIÎJKLMNOPQRSȘTȚUVWXYZ';
  var BLOCKED = { '#': 1, P: 1, G: 1, Y: 1 };
  var HAZARDS = { L: 'lava', A: 'water', F: 'mimic', R: 'broken' };
  var PUSH = { '^': 0, '>': 1, v: 2, '<': 3 };
  // Obiectele din rucsac: litera de pe hartă → numele obiectului.
  var ITEMS = { k: 'key', l: 'lamp', b: 'badge', h: 'hammer', r: 'red', u: 'blue', g: 'lens', c: 'acorn', n: 'note', f: 'feather', y: 'yarn' };
  // icon = emoji; py = numele din Python; ro = cum îl numim în mesaje
  var ITEM_INFO = {
    key: { icon: '🔑', py: 'cheie', ro: 'cheia' }, lamp: { icon: '🔦', py: 'lanterna', ro: 'lanterna' },
    badge: { icon: '🪪', py: 'insigna', ro: 'insigna' }, hammer: { icon: '🔨', py: 'ciocan', ro: 'ciocanul' },
    red: { icon: '🔴', py: 'cheie rosie', ro: 'cheia roșie' }, blue: { icon: '🔵', py: 'cheie albastra', ro: 'cheia albastră' },
    lens: { icon: '🔍', py: 'lupa', ro: 'lupa' }, acorn: { icon: '🌰', py: 'ghinda', ro: 'ghinda' },
    map: { icon: '🗺️', py: 'harta', ro: 'harta' }, note: { icon: '📜', py: 'bilet', ro: 'biletul' },
    boat: { icon: '🛶', py: 'barca', ro: 'barca' },
    feather: { icon: '🪶', py: 'pana', ro: 'pana' }, yarn: { icon: '🧶', py: 'ghem', ro: 'ghemul' }
  };
  var REQ = { X: 'has:key', H: 'and:key+lamp', '1': 'has:red', '2': 'has:blue', '3': 'has:note3', d: 'has:lamp',
    '%': 'has:map', Z: 'has:lens', '4': 'has:feather', '5': 'has:yarn', '6': 'has:acorn' };
  var OPENS = { X: 1, H: 1, '1': 1, '2': 1, '3': 1, '%': 1 }; // uși care rămân deschise după ce treci
  var MEETS = { Z: 1, J: 1, '4': 1, '5': 1, '6': 1 }; // personaje la care calci (ca martorii 'N')
  var KEEP = { Y: 1, X: 1, H: 1, '1': 1, '2': 1, '3': 1, d: 1, '%': 1, Z: 1, J: 1, '4': 1, '5': 1, '6': 1, '#': 1, T: 1, P: 1, L: 1, A: 1, B: 1, D: 1, E: 1, Q: 1, K: 1, U: 1, M: 1, O: 1, I: 1, C: 1, F: 1, N: 1, W: 1, G: 1, R: 1, '>': 1, '<': 1, '^': 1, v: 1, '*': 1, '=': 1, s: 1, m: 1, '+': 1 };
  var COSTS = { s: 2, m: 3, O: 3 }; // restul pătrățelelor costă 1
  var CHARGE = 5; // cât încarcă o stație, dacă harta nu spune altceva
  var INK = { D: 1, E: 2 }; // culoarea cerută de fiecare linie a modelului

  // Harta unei variante: fiecare '?' primește, în ordinea citirii, câte un caracter din „variant”.
  function fillGrid(rows, variant) {
    var n = 0;
    return rows.map(function (line) {
      return line.replace(/\?/g, function () { return variant[n++]; });
    });
  }

  // variant (opțional) = ce se află sub căsuțele '?'; map.hidden ține minte care sunt ele
  // def (opțional) = harta din levels.js: letters (șir sau { varianta: șir }) și words pentru Misiunea 7
  function parseGrid(rows, variant, def) {
    var start = null, treasure = null, ink = 0, coins = 0, portals = [], hidden = {}, letterAt = {}, wordAt = {};
    var letters = def && def.letters ? (typeof def.letters === 'string' ? def.letters : def.letters[variant] || '') : '';
    var words = (def && def.words) || [], nl = 0, nw = 0;
    rows.forEach(function (line, r) {
      line.split('').forEach(function (ch, c) { if (ch === '?') hidden[r + ',' + c] = 1; });
    });
    var filled = variant ? fillGrid(rows, variant) : rows;
    var cells = filled.map(function (line, r) {
      return line.split('').map(function (ch, c) {
        if (ch === 'S') start = { r: r, c: c };
        if (ch === 'T') treasure = { r: r, c: c };
        if (INK[ch]) ink++;
        if (ch === 'M') coins++;
        if (ch === 'O') portals.push({ r: r, c: c });
        // la nivelele cu variante de litere, '?' ascunde o literă mică (de ex. 'a' = litera A)
        if (def && def.variantLetters && hidden[r + ',' + c] && /[a-zăâîșț]/.test(ch)) { letterAt[r + ',' + c] = ch.toUpperCase(); return '*'; }
        if (ch === '*') letterAt[r + ',' + c] = letters.charAt(nl++) || '?';
        if (ch === '=') wordAt[r + ',' + c] = words[nw++] || '';
        return KEEP[ch] || ITEMS[ch] ? ch : '.';
      });
    });
    // la desen, startul face parte din model: eroul pune creionul pe hârtie acolo
    if (ink && start) { cells[start.r][start.c] = 'D'; ink++; }
    return { cells: cells, rows: cells.length, cols: cells[0].length, start: start, treasure: treasure,
      drawing: ink, coins: coins, portals: portals, hidden: hidden,
      energy: (def && def.energy) || 0, charge: (def && def.charge) || CHARGE, pack: (def && def.pack) || [],
      letterAt: letterAt, wordAt: wordAt, fog: !!(def && def.fog), clear: (def && def.clear) || [] };
  }

  function inside(map, r, c) {
    return r >= 0 && c >= 0 && r < map.rows && c < map.cols;
  }

  // ce e acum într-o celulă, după ce eroul a luat chei/monede și a deschis porți în rularea curentă
  function cellAt(st, r, c) {
    if (!inside(st.map, r, c)) return '#';
    var ch = st.map.cells[r][c], k = r + ',' + c;
    if (st.used && st.used[k]) return '.';
    if (ch === 'C' && st.crumbled && st.crumbled[k]) return 'hole';
    return ch;
  }

  function isOpen(map, r, c) {
    return inside(map, r, c) && !BLOCKED[map.cells[r][c]] && map.cells[r][c] !== 'U';
  }

  function hazardAt(map, r, c) {
    return inside(map, r, c) ? HAZARDS[map.cells[r][c]] || null : null;
  }

  function newState(map, dir) {
    var st = { map: map, r: map.start.r, c: map.start.c, dir: dir || 0, won: false, failed: null, steps: 0,
      keys: 0, used: {}, crumbled: {}, coinsLeft: map.coins || 0, color: 1, bag: (map.pack || []).slice(), letters: [] };
    if (map.energy) st.energy = map.energy;
    if (map.drawing) { st.drawn = {}; st.drawn[st.r + ',' + st.c] = 1; st.drawnCount = 1; }
    return st;
  }

  // Condițiile blocului „Dacă”: 'has:key' (ai 🔑), 'not:hammer' (nu ai 🔨), 'and:key+lamp' (ai 🔑 și 🔦).
  // Un număr după nume cere atâtea bucăți: 'has:note3' = ai 3 📜.
  function parseCond(cond) {
    var m = /^(has|not|and|ltr):(.+)$/.exec(cond || '');
    if (!m) return null;
    if (m[1] === 'ltr') return ALPHABET.indexOf(m[2]) >= 0 && m[2].length === 1 ? { op: 'ltr', letter: m[2] } : null;
    var items = m[2].split('+').map(function (part) {
      var p = /^([a-z]+?)(\d*)$/.exec(part);
      return p && ITEM_INFO[p[1]] ? { item: p[1], n: p[2] ? +p[2] : 1 } : null;
    });
    if (items.some(function (x) { return !x; })) return null;
    return { op: m[1], items: items };
  }

  function countItem(st, item) {
    return (st.bag || []).filter(function (x) { return x === item; }).length;
  }

  function testCond(st, cond) {
    var p = parseCond(cond);
    if (!p) return false;
    if (p.op === 'ltr') return (st.letters || []).indexOf(p.letter) >= 0;
    var all = p.items.every(function (x) { return countItem(st, x.item) >= x.n; });
    return p.op === 'not' ? !all : all;
  }

  // cât costă să intri pe un pătrățel; alunecările (forced) sunt gratis, portalul nu
  function stepCost(ch, forced) {
    if (forced && ch !== 'O') return 0;
    return COSTS[ch] || 1;
  }

  function tick(st) {
    st.steps++;
    if (st.steps > STEP_LIMIT) {
      st.failed = 'limit';
      return false;
    }
    return true;
  }

  // Un pas în direcția st.dir, cu tot ce urmează singur: alunecare pe gheață, săgeți magice, portal.
  // Produce un eveniment pentru fiecare pătrățel (kind: move, slide, win, bump, fall, stray, teleport...).
  function* move(st, node) {
    var d = st.dir, forced = false;
    for (;;) {
      var fr = st.r, fc = st.c;
      var nr = fr + DR[d], nc = fc + DC[d], k = nr + ',' + nc;
      var ch = cellAt(st, nr, nc);
      var wordOk = ch !== '=' || st.letters.join('') === st.map.wordAt[k];
      if (BLOCKED[ch] || !wordOk || (ch === 'U' && !st.keys) || (REQ[ch] && !testCond(st, REQ[ch]))) {
        if (forced) return; // alunecarea / împingerea se oprește la obstacol
        st.failed = 'bump';
        st.bumped = ch; // '#' zid, 'P' bolovan, 'U' poartă încuiată, 'G' paznic
        yield { id: node.id, kind: 'bump', r: nr, c: nc };
        return;
      }
      var ev = { id: node.id, kind: forced ? 'slide' : 'move', r: nr, c: nc };
      if (st.energy !== undefined) {
        var cost = stepCost(ch, forced);
        if (cost > st.energy) { // nu mai are putere pentru pasul ăsta
          st.failed = 'energy';
          yield { id: node.id, kind: 'tired', r: nr, c: nc, cost: cost };
          return;
        }
        st.energy -= cost;
        ev.cost = cost;
        if (ch === '+') { st.energy += st.map.charge; st.used[k] = 1; ev.charge = st.map.charge; }
      }
      if (ch === 'U') { st.keys--; st.used[k] = 1; ev.gate = true; } // cheia descuie poarta
      if (ch === '=') { st.used[k] = 1; ev.wordGate = st.letters.join(''); st.letters = []; } // cuvântul deschide poarta
      if (st.map.cells[fr][fc] === 'C') { st.crumbled[fr + ',' + fc] = 1; ev.crumble = { r: fr, c: fc }; }
      st.r = nr;
      st.c = nc;
      var hazard = ch === 'hole' ? 'hole' : HAZARDS[ch];
      if (ch === 'A' && countItem(st, 'boat')) { hazard = null; ev.boat = true; } // cu barca treci apa
      if (hazard) {
        st.failed = 'hazard';
        st.hazard = hazard;
        ev.kind = 'fall';
        ev.hazard = hazard;
        yield ev;
        return;
      }
      if (st.map.drawing) {
        if (ch === 'Q') { st.color = 2; ev.paint = 2; }
        if (st.map.dictation) {
          if (!st.drawn[k]) st.drawnCount++;
          st.drawn[k] = st.color;
        } else if (INK[ch]) {
          if (INK[ch] !== st.color) {
            st.failed = 'stray'; // linia asta trebuia desenată cu cealaltă culoare
            st.wrongColor = true;
            ev.kind = 'stray';
            yield ev;
            return;
          }
          if (!st.drawn[k]) { st.drawn[k] = st.color; st.drawnCount++; }
          if (st.drawnCount === st.map.drawing) st.won = true;
        } else if (ch !== 'Q') {
          st.failed = 'stray'; // a desenat în afara modelului
          ev.kind = 'stray';
          yield ev;
          return;
        }
      }
      if (ch === '*') { st.letters.push(st.map.letterAt[k]); st.used[k] = 1; ev.letter = st.map.letterAt[k]; }
      if (ch === 'K') { st.keys++; st.used[k] = 1; ev.key = true; }
      if (ITEMS[ch]) { st.bag.push(ITEMS[ch]); st.used[k] = 1; ev.item = ITEMS[ch]; } // intră singur în rucsac
      if (OPENS[ch]) { st.used[k] = 1; ev.door = ch; }
      if (MEETS[ch]) {
        st.used[k] = 1;
        ev.meet = true;
        if (ch === 'J' && countItem(st, 'acorn')) { // veverița ia ghinda și dă harta
          st.bag.splice(st.bag.indexOf('acorn'), 1);
          st.bag.push('map');
          ev.trade = { give: 'acorn', get: 'map' };
        }
      }
      if (ch === 'N' || ch === 'W') { // darul martorului se dă aici, ca rularea să meargă și fără ferestre
        st.used[k] = 1;
        ev.meet = true;
        if (ch === 'W') { st.keys++; ev.gift = 'key'; }
      }
      if (ch === 'M') { st.coinsLeft--; st.used[k] = 1; ev.coin = true; }
      if (ch === 'T') {
        if (st.coinsLeft > 0) ev.locked = true; // comoara e încuiată până aduni toate monedele
        else st.won = true;
      }
      if (st.won) ev.kind = 'win';
      yield ev;
      if (st.won) return;
      if (ch === 'O' && st.map.portals.length === 2) {
        var other = st.map.portals[0].r === nr && st.map.portals[0].c === nc ? st.map.portals[1] : st.map.portals[0];
        st.r = other.r;
        st.c = other.c;
        yield { id: node.id, kind: 'teleport', from: { r: nr, c: nc }, r: other.r, c: other.c };
        return;
      }
      if (ch === 'I') { forced = true; } // pe gheață aluneci mai departe, în aceeași direcție
      else if (PUSH[ch] !== undefined) { forced = true; d = PUSH[ch]; st.dir = d; } // săgeata magică te împinge
      else return;
      if (!tick(st)) { yield { id: node.id, kind: 'limit' }; return; }
    }
  }

  // „Vorbește” (paznic) și „Repară” (pod rupt) lucrează pe un pătrățel alăturat.
  // Fără țintă sunt o greșeală: altfel copilul le-ar putea pune peste tot, fără să se uite în jur.
  function* act(st, node, target) {
    for (var d = 0; d < 4; d++) {
      var r = st.r + DR[d], c = st.c + DC[d], ch = cellAt(st, r, c);
      if (ch === target || (target === 'G' && ch === 'Y')) {
        var need = ch === 'Y' ? 'badge' : ch === 'R' ? 'hammer' : null;
        if (need && countItem(st, need) < 1) { // paznicul vrea insigna, podul vrea ciocanul
          st.failed = 'noTool';
          st.noTool = need;
          yield { id: node.id, kind: 'noTool', what: node.type, need: need, r: r, c: c };
          return;
        }
        st.used[r + ',' + c] = 1;
        yield { id: node.id, kind: node.type, r: r, c: c };
        return;
      }
    }
    st.failed = 'noTarget';
    st.noTarget = node.type;
    yield { id: node.id, kind: 'noTarget', what: node.type };
  }

  // Generator: produce câte un eveniment pentru fiecare pas (mișcare, rotire, verificare).
  // st.extra = programul mai avea ceva de făcut când eroul a câștigat (blocuri sau repetări în plus)
  function* runList(list, st) {
    for (var i = 0; i < list.length; i++) {
      if (st.won) st.extra = true;
      if (st.won || st.failed) return;
      yield* runNode(list[i], st);
    }
  }

  function* runNode(node, st) {
    if (!tick(st)) { yield { id: node.id, kind: 'limit' }; return; }
    if (VAGUE[node.type]) {
      st.failed = 'vague';
      st.vague = node.type;
      yield { id: node.id, kind: 'vague', what: node.type };
      return;
    }
    switch (node.type) {
      case 'forward':
        yield* move(st, node);
        break;
      case 'up': case 'down': case 'left': case 'right':
        st.dir = ABS_DIR[node.type];
        yield* move(st, node);
        break;
      case 'turnLeft':
        st.dir = (st.dir + 3) % 4;
        yield { id: node.id, kind: 'turn' };
        break;
      case 'turnRight':
        st.dir = (st.dir + 1) % 4;
        yield { id: node.id, kind: 'turn' };
        break;
      case 'talk':
        yield* act(st, node, 'G');
        break;
      case 'fix':
        yield* act(st, node, 'R');
        break;
      case 'repeat':
        for (var k = 0; k < node.n; k++) {
          if (st.won) st.extra = true;
          if (st.won || st.failed) return;
          if (k > 0 && !tick(st)) { yield { id: node.id, kind: 'limit' }; return; }
          yield { id: node.id, kind: 'check', left: node.n - k }; // câte repetări mai sunt, cu aceasta
          yield* runList(node.body, st);
        }
        break;
      case 'repeatUntil':
        while (!st.won && !st.failed) {
          yield { id: node.id, kind: 'check' };
          yield* runList(node.body, st);
          if (!st.won && !st.failed && !tick(st)) { yield { id: node.id, kind: 'limit' }; return; }
        }
        break;
      case 'if':
        var yes = testCond(st, node.cond);
        yield { id: node.id, kind: 'check', result: yes };
        if (yes) yield* runList(node.body, st);
        break;
      case 'ifElse':
        var ok = testCond(st, node.cond);
        yield { id: node.id, kind: 'check', result: ok };
        yield* runList(ok ? node.body : node.else, st);
        break;
    }
  }

  function countBlocks(list) {
    var n = 0;
    list.forEach(function (node) {
      n++;
      if (node.body) n += countBlocks(node.body);
      if (node.else) n += countBlocks(node.else);
    });
    return n;
  }

  function usedTypes(list, acc) {
    acc = acc || {};
    list.forEach(function (node) {
      acc[node.type] = true;
      if (node.body) usedTypes(node.body, acc);
      if (node.else) usedTypes(node.else, acc);
    });
    return acc;
  }

  var idSeq = 0;
  function newId() {
    idSeq++;
    return 'b' + Date.now().toString(36) + idSeq;
  }

  function makeNode(type) {
    var node = { id: newId(), type: type };
    if (type === 'repeat') { node.n = 3; node.body = []; }
    if (type === 'repeatUntil') node.body = [];
    if (type === 'if') { node.cond = ''; node.body = []; }
    if (type === 'ifElse') { node.cond = ''; node.body = []; node.else = []; }
    return node;
  }

  // Format compact folosit pentru soluțiile de referință din levels.js:
  // ['forward'], ['repeat', 3, [...]], ['repeatUntil', [...]], ['if', 'has:key', [...]], ['ifElse', 'not:hammer', [...], [...]]
  function fromCompact(list) {
    return list.map(function (item) {
      var node = makeNode(item[0]);
      if (item[0] === 'repeat') { node.n = item[1]; node.body = fromCompact(item[2]); }
      if (item[0] === 'repeatUntil') node.body = fromCompact(item[1]);
      if (item[0] === 'if') { node.cond = item[1]; node.body = fromCompact(item[2]); }
      if (item[0] === 'ifElse') { node.cond = item[1]; node.body = fromCompact(item[2]); node.else = fromCompact(item[3]); }
      return node;
    });
  }

  // Desenul dictat, la final: ce pătrățele ale modelului lipsesc și ce e desenat în plus.
  // Dacă desenul e identic, nivelul e câștigat.
  function judge(st) {
    var map = st.map, missing = [], extra = [];
    for (var r = 0; r < map.rows; r++) {
      for (var c = 0; c < map.cols; c++) {
        var want = INK[map.cells[r][c]] || 0, got = st.drawn[r + ',' + c] || 0;
        if (want && got !== want) missing.push({ r: r, c: c }); // lipsă sau cu altă culoare
        if (got && !want && map.cells[r][c] !== 'Q') extra.push({ r: r, c: c });
      }
    }
    if (!st.failed && !missing.length && !extra.length) st.won = true;
    st.missing = missing;
    st.extraCells = extra;
    return { missing: missing, extra: extra };
  }

  // Rulează programul complet (fără animație) și întoarce rezultatul.
  function runToEnd(program, map, dir) {
    var st = newState(map, dir);
    var gen = runList(program, st);
    while (!gen.next().done) { /* consumă pașii */ }
    if (map.dictation && !st.failed) judge(st);
    return { won: st.won, extra: !!st.extra, energy: st.energy, vague: st.vague || null, coinsLeft: st.coinsLeft,
      missing: st.missing ? st.missing.length : 0, extraCells: st.extraCells ? st.extraCells.length : 0, failed: st.failed || (st.won ? null : 'ended'), hazard: st.hazard || null, bumped: st.bumped || null, noTarget: st.noTarget || null, noTool: st.noTool || null, bag: st.bag.slice(), letters: st.letters.slice(), r: st.r, c: st.c, steps: st.steps };
  }

  // Cifrul lui Cezar pe alfabetul românesc (31 de litere): fiecare literă „fuge” n pași înainte.
  function caesar(word, n) {
    return String(word).toUpperCase().split('').map(function (ch) {
      var i = ALPHABET.indexOf(ch);
      return i < 0 ? ch : ALPHABET.charAt(((i + n) % 31 + 31) % 31);
    }).join('');
  }

  var api = {
    COSTS: COSTS, stepCost: stepCost, ALPHABET: ALPHABET, caesar: caesar, DR: DR, DC: DC, CONTAINERS: CONTAINERS, VAGUE: VAGUE, STEP_LIMIT: STEP_LIMIT, judge: judge,
    ITEMS: ITEMS, ITEM_INFO: ITEM_INFO, REQ: REQ, parseCond: parseCond, testCond: testCond, countItem: countItem, parseGrid: parseGrid, fillGrid: fillGrid, isOpen: isOpen, cellAt: cellAt, INK: INK, hazardAt: hazardAt, newState: newState, run: runList,
    countBlocks: countBlocks, usedTypes: usedTypes, makeNode: makeNode,
    fromCompact: fromCompact, runToEnd: runToEnd
  };
  root.Engine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
