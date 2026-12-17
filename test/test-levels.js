// Verifică faptul că fiecare nivel are soluție în limita de blocuri.
// Rulare: node test/test-levels.js
'use strict';
var Engine = require('../js/engine.js');
var Levels = require('../js/levels.js');
var Workshop = require('../js/workshop.js');
var Solver = require('./solve-energy.js');

// Misiunile 8 și 9: soluția se verifică împreună cu rucsacul și cu pietrele ei
Levels.LEVELS.forEach(function (level) {
  if (level.pack) level.maps = level.maps.map(function (m) { return Object.assign({}, m, { pack: level.pack.best }); });
  if (level.stones) level.maps = level.maps.map(function (m) { return Object.assign({}, m, { grid: Engine.putStones(m.grid, level.stones.best) }); }); // Misiunea 9
});

var failures = 0;
var NPC_CHARS = 'NWGYZJ456'; // căsuțele cu personaje (vezi engine.js)
function fail(level, msg) {
  failures++;
  console.log('  ✗ Nivelul ' + level.id + ' (' + level.name + '): ' + msg);
}

Levels.LEVELS.forEach(function (level) {
  if (level.workshop || level.bugFair || level.cipherFair) return; // Târgul gândăcilor (M5) și atelierele Misiunii 6 n-au hartă și soluție: le verificăm mai jos, prin Workshop
  var program = Engine.fromCompact(level.solution);
  var blocks = Engine.countBlocks(program);
  if (blocks > level.optimal) fail(level, 'soluția are ' + blocks + ' blocuri, optim ' + level.optimal);
  if (level.maxBlocks && level.optimal > level.maxBlocks) fail(level, 'optim > maxBlocks');

  Object.keys(Engine.usedTypes(program)).forEach(function (t) {
    if (level.blocks.indexOf(t) < 0) fail(level, 'soluția folosește blocul nepermis ' + t);
  });

  checkConds(level, program);
  level.maps.forEach(function (m, i) {
    (m.variants || [undefined]).forEach(function (v) { checkMap(level, program, m, i, v); });
    if (m.variants) checkEncounters(level, program, m);
  });
  if (level.npcs) checkNpcs(level);
});

// Misiunea 8: best e chiar cel mai bun rezultat posibil, soluția îl atinge, iar planurile grăbite nu.
var fs = require('fs'), path = require('path');
Levels.LEVELS.filter(function (l) { return l.maps[0] && l.maps[0].energy && l.best; }).forEach(function (level) {
  var m = level.maps[0], vs = m.variants || [undefined], program = Engine.fromCompact(level.solution);
  function worst(f) { return Math.min.apply(null, vs.map(f)); }
  var got = worst(function (v) { return Engine.runToEnd(program, Engine.parseGrid(m.grid, v, m), m.dir).energy; });
  if (got !== level.best) fail(level, 'soluția lasă ' + got + ' energie, best e ' + level.best);
  if (level.best > m.energy) fail(level, 'best e mai mare decât bateria: energia consumată ar fi negativă');
  var results = Solver.packs(level.pack && level.pack.options, level.pack ? level.pack.max : 0).map(function (p) {
    return { pack: p, left: worst(function (v) { var b = Solver.solve(m, p, v, level.blocks); return b ? b.energy : -1; }) };
  });
  var top = Math.max.apply(null, results.map(function (r) { return r.left; }));
  if (top !== level.best) fail(level, 'cel mai bun plan lasă ' + top + ', nu ' + level.best);
  if (level.pack) {
    if (level.pack.best.length > level.pack.max) fail(level, 'rucsacul din soluție e prea plin');
    if (results.filter(function (r) { return r.left >= 0; }).length < 2) fail(level, 'un singur rucsac ajunge la comoară: nu e nimic de ales');
    if (results[0].left >= level.best) fail(level, 'rucsacul gol e la fel de bun');
  }
  if (level.tournament) {
    var sql = fs.readFileSync(path.join(__dirname, '../supabase/schema.sql'), 'utf8');
    if (sql.indexOf('r.level_id = ' + level.id + ' and r.blocks >= ' + (m.energy - level.best)) < 0) fail(level, 'pragul din tournament_record (schema.sql) nu se potrivește cu harta');
  }
});

// Condițiile „Dacă ai …”: valide, cele din soluție sunt în meniu și mereu cel puțin una care nu ajută.
function condsOf(list, acc) {
  list.forEach(function (n) {
    if (n.type === 'if' || n.type === 'ifElse') acc.push(n.cond);
    if (n.body) condsOf(n.body, acc);
    if (n.else) condsOf(n.else, acc);
  });
  return acc;
}
function checkConds(level, program) {
  var hasIf = level.blocks.indexOf('if') >= 0 || level.blocks.indexOf('ifElse') >= 0;
  if (!hasIf) { if (level.conds) fail(level, 'conds fără blocul „Dacă”'); return; }
  if (!level.conds || !level.conds.length) { fail(level, 'blocul „Dacă” fără conds'); return; }
  level.conds.forEach(function (c) { if (!Engine.parseCond(c)) fail(level, 'condiție greșită ' + c); });
  var used = condsOf(program, []);
  used.forEach(function (c) { if (level.conds.indexOf(c) < 0) fail(level, 'soluția folosește condiția ' + c + ', care nu e în meniu'); });
  if (!level.conds.some(function (c) { return used.indexOf(c) < 0; })) fail(level, 'meniul n-are nicio condiție care să nu ajute');
}

function checkMap(level, program, m, i, variant) {
    var map = Engine.parseGrid(m.grid, variant, m);
    map.dictation = !!level.dictation;
    if (level.dictation && !map.drawing) fail(level, 'desenul dictat fără model');
    if (level.round1 && !Engine.VAGUE[level.round1]) fail(level, 'runda 1 fără instrucțiune vagă');
    var width = m.grid[0].length;
    m.grid.forEach(function (row) { if (row.length !== width) fail(level, 'harta ' + (i + 1) + ' are rânduri inegale'); });
    if (!map.start || !(map.treasure || map.drawing)) { fail(level, 'harta ' + (i + 1) + ' fără S sau T/D'); return; }
    if (map.treasure && map.drawing) fail(level, 'harta ' + (i + 1) + ' are și comoară, și desen');
    var res = Engine.runToEnd(program, map, m.dir);
    if (!res.won) fail(level, 'harta ' + (i + 1) + ': soluția nu termină nivelul (' + res.failed + ' la ' + res.r + ',' + res.c + ')');
    else if (res.extra && !level.maps[1]) fail(level, 'soluția are pași în plus după ce câștigă');
}

// programul „doar cu săgeți” copiat după o rulare: pașii unei variante, fără „Dacă”
function trace(program, m, variant) {
  var st = Engine.newState(Engine.parseGrid(m.grid, variant, m), m.dir), out = [], DIRS = ['up', 'right', 'down', 'left'];
  var gen = Engine.run(program, st), step = gen.next();
  while (!step.done) {
    if (step.value.kind === 'move' || step.value.kind === 'win') out.push([DIRS[st.dir]]);
    if (step.value.kind === 'talk' || step.value.kind === 'fix') out.push([step.value.kind]);
    step = gen.next();
  }
  return Engine.fromCompact(out);
}

function checkEncounters(level, program, m) {
  var holes = m.grid.join('').split('?').length - 1;
  m.variants.forEach(function (v) {
    if (v.length !== holes) fail(level, 'varianta ' + v + ' nu are ' + holes + ' căsuțe');
    var map = Engine.parseGrid(m.grid, v, m);
    map.cells.forEach(function (row, r) {
      row.forEach(function (ch, c) {
        if (NPC_CHARS.indexOf(ch) < 0) return;
        var has = (level.npcs || []).some(function (n) { return n.at[0] === r && n.at[1] === c; });
        if (!has) fail(level, 'personaj fără date la ' + r + ',' + c);
      });
    });
    var arrows = trace(program, m, v);
    if (!Engine.runToEnd(arrows, map, m.dir).won) fail(level, 'pașii copiați nu merg nici pe varianta lor (' + v + ')');
    var lucky = m.variants.every(function (o) { return Engine.runToEnd(arrows, Engine.parseGrid(m.grid, o, m), m.dir).won; });
    if (lucky && m.variants.length > 1) fail(level, 'varianta ' + v + ' se poate rezolva fără „Dacă”');
  });
}

function checkNpcs(level) {
  var m = level.maps[0];
  level.npcs.forEach(function (n) {
    var found = (m.variants || [undefined]).some(function (v) {
      return NPC_CHARS.indexOf(Engine.parseGrid(m.grid, v, m).cells[n.at[0]][n.at[1]]) >= 0;
    });
    if (!found) fail(level, n.name + ' nu stă pe o căsuță de personaj');
    if (!n.who || !n.name || !n.say) fail(level, n.name + ': lipsesc textele');
    if (n.dosar) {
      if (m.grid[n.at[0]][n.at[1]] === '?') fail(level, 'dosarul lui ' + n.name + ' e sub „?”');
      if (!Levels.CHALLENGES.some(function (c) { return c.id === n.dosar; })) fail(level, 'dosar inexistent ' + n.dosar);
    } else if (!n.task && !n.suspect) fail(level, n.name + ' n-are nici întrebare, nici dosar');
    var t = n.task;
    if (t && t.type === 'quiz' && !(t.q && t.hint && t.options[t.answer] !== undefined && t.options.length > 1)) fail(level, n.name + ': întrebare incompletă');
    if (t && t.type === 'where') {
      var res = Engine.runToEnd(Engine.fromCompact(t.program), Engine.parseGrid(t.grid), 1);
      if (res.failed !== 'ended') fail(level, n.name + ': programul nu se termină liniștit (' + res.failed + ')');
    }
    if (t && ['quiz', 'where'].indexOf(t.type) < 0) fail(level, n.name + ': tip necunoscut ' + t.type);
  });
}

// Fiecare dosar trebuie să fie dat de un personaj de pe drum, nu ocolit.
Levels.CHALLENGES.forEach(function (ch) {
  var lvl = Levels.LEVELS.filter(function (l) { return (l.npcs || []).some(function (n) { return n.dosar === ch.id; }); })[0];
  if (!lvl) { failures++; console.log('  ✗ ' + ch.name + ': niciun personaj nu-l dă'); return; }
  var n = lvl.npcs.filter(function (x) { return x.dosar === ch.id; })[0], m = lvl.maps[0];
  m.variants.forEach(function (v) {
    var rows = Engine.fillGrid(m.grid, v).map(function (row, r) {
      return row.split('').map(function (c, i) { return r === n.at[0] && i === n.at[1] ? '#' : c; }).join('');
    });
    var map = Engine.parseGrid(rows), seen = {}, todo = [map.start];
    while (todo.length) {
      var p = todo.pop(), k = p.r + ',' + p.c;
      if (seen[k] || map.cells[p.r][p.c] === '#') continue;
      seen[k] = 1;
      [[0, 1], [1, 0], [0, -1], [-1, 0]].forEach(function (d) { todo.push({ r: p.r + d[0], c: p.c + d[1] }); });
    }
    if (seen[map.treasure.r + ',' + map.treasure.c]) { failures++; console.log('  ✗ ' + lvl.name + ': dosarul se poate ocoli (' + v + ')'); }
  });
});

// Blocurile „Vorbește” și „Repară” merg doar lângă ținta lor.
function act(rows, prog) { return Engine.runToEnd(Engine.fromCompact(prog), Engine.parseGrid(rows), 1); }
var actCases = [
  ['Vorbește lângă paznic', ['#####', '#SGT#', '#####'], [['talk'], ['right'], ['right']], null],
  ['Vorbește fără paznic', ['#####', '#S.T#', '#####'], [['talk']], 'noTarget'],
  ['Repară lângă pod, cu ciocan', ['######', '#ShRT#', '######'], [['right'], ['fix'], ['right'], ['right']], null],
  ['Repară fără ciocan', ['#####', '#SRT#', '#####'], [['fix']], 'noTool'],
  ['Paznicul porții vrea insigna', ['#####', '#SYT#', '#####'], [['talk']], 'noTool'],
  ['Paznicul porții, cu insignă', ['######', '#SbYT#', '######'], [['right'], ['talk'], ['right'], ['right']], null],
  ['Paznicul porții oprește eroul', ['######', '#SbYT#', '######'], [['right'], ['right']], 'bump'],
  ['Repară fără pod', ['#####', '#S.T#', '#####'], [['fix']], 'noTarget'],
  ['Paznicul oprește eroul', ['#####', '#SGT#', '#####'], [['right']], 'bump'],
  ['Podul rupt doboară eroul', ['#####', '#SRT#', '#####'], [['right']], 'hazard']
];
actCases.forEach(function (t) {
  var res = act(t[1], t[2]);
  if (t[3] === null ? !res.won : res.failed !== t[3]) { failures++; console.log('  ✗ ' + t[0] + ': ' + res.failed); }
});
// Programe greșite trebuie să eșueze corect.
var lvl1 = Levels.LEVELS.filter(function (l) { return l.id === 1; })[0];
var map1 = Engine.parseGrid(lvl1.maps[0].grid);
var bump = Engine.runToEnd(Engine.fromCompact([['up']]), map1, 1);
if (bump.failed !== 'bump') { failures++; console.log('  ✗ lovirea de zid nu e detectată'); }
var short = Engine.runToEnd(Engine.fromCompact([['right']]), map1, 1);
if (short.failed !== 'ended') { failures++; console.log('  ✗ programul scurt nu e detectat'); }
var loop = Engine.runToEnd(Engine.fromCompact([['repeatUntil', [['if', 'has:key', [['up']]]]]]), map1, 1);
if (loop.failed !== 'limit') { failures++; console.log('  ✗ bucla infinită nu e oprită'); }
var empty = Engine.runToEnd(Engine.fromCompact([['repeatUntil', []]]), map1, 1);
if (empty.failed !== 'limit') { failures++; console.log('  ✗ bucla goală nu e oprită'); }

// Obstacolele: în lavă/apă cazi, de bolovan te lovești, pe pod treci.
var field = Engine.parseGrid(['#####', '#SLT#', '#PB.#', '#####']);
var lava = Engine.runToEnd(Engine.fromCompact([['right']]), field, 1);
if (lava.failed !== 'hazard' || lava.hazard !== 'lava') { failures++; console.log('  ✗ căderea în lavă nu e detectată'); }
var rock = Engine.runToEnd(Engine.fromCompact([['down']]), field, 1);
if (rock.failed !== 'bump' || rock.bumped !== 'P') { failures++; console.log('  ✗ lovirea de bolovan nu e detectată'); }
var bridge = Engine.runToEnd(Engine.fromCompact([['right'], ['down'], ['right'], ['up']]),
  Engine.parseGrid(['#####', '#SAT#', '#.B.#', '#####']), 1);
if (bridge.failed !== 'hazard') { failures++; console.log('  ✗ apa nu e detectată'); }
var cross = Engine.runToEnd(Engine.fromCompact([['down'], ['right'], ['right'], ['up']]),
  Engine.parseGrid(['#####', '#SAT#', '#.B.#', '#####']), 1);
if (!cross.won) { failures++; console.log('  ✗ podul nu se poate traversa'); }

// Desenul: ieșirea din model e greșeală, trecerea din nou pe linie e voie, desenul neterminat nu câștigă.
var art = Engine.parseGrid(['#####', '#SDD#', '#.D.#', '#####']);
var stray = Engine.runToEnd(Engine.fromCompact([['down']]), art, 1);
if (stray.failed !== 'stray') { failures++; console.log('  ✗ ieșirea din desen nu e detectată'); }
var half = Engine.runToEnd(Engine.fromCompact([['right'], ['right']]), art, 1);
if (half.failed !== 'ended') { failures++; console.log('  ✗ desenul neterminat nu e detectat'); }
var redo = Engine.runToEnd(Engine.fromCompact([['right'], ['down'], ['up'], ['right']]), art, 1);
if (!redo.won) { failures++; console.log('  ✗ trecerea din nou pe desen nu e permisă'); }

// Repetările sau blocurile în plus după comoară sunt observate (nu mai iei 3 stele pe ele).
var line = Engine.parseGrid(['#####', '#S.T#', '#####']);
var exact = Engine.runToEnd(Engine.fromCompact([['repeat', 2, [['right']]]]), line, 1);
if (!exact.won || exact.extra) { failures++; console.log('  ✗ bucla exactă e marcată ca având pași în plus'); }
var tooMany = Engine.runToEnd(Engine.fromCompact([['repeat', 9, [['right']]]]), line, 1);
if (!tooMany.won || !tooMany.extra) { failures++; console.log('  ✗ repetările în plus nu sunt observate'); }
var tail = Engine.runToEnd(Engine.fromCompact([['right'], ['right'], ['up']]), line, 1);
if (!tail.won || !tail.extra) { failures++; console.log('  ✗ blocul în plus de după comoară nu e observat'); }
var nested = Engine.runToEnd(Engine.fromCompact([['repeat', 2, [['repeat', 1, [['right']]]]]]), line, 1);
if (!nested.won || nested.extra) { failures++; console.log('  ✗ buclele una în alta exacte sunt marcate greșit'); }

// Instrucțiunile vagi strică desenul; la desenul dictat contează doar desenul de la final.
var vague = Engine.runToEnd(Engine.fromCompact([['right'], ['vSquare']]), art, 1);
if (vague.failed !== 'vague' || vague.vague !== 'vSquare') { failures++; console.log('  ✗ instrucțiunea vagă nu e detectată'); }
var secret = Engine.parseGrid(['######', '#SDD.#', '#....#', '######']);
secret.dictation = true;
var good = Engine.runToEnd(Engine.fromCompact([['right'], ['right']]), secret, 1);
if (!good.won) { failures++; console.log('  ✗ desenul dictat corect nu câștigă'); }
var off = Engine.runToEnd(Engine.fromCompact([['down'], ['up'], ['right'], ['right']]), secret, 1);
if (off.won || off.extraCells !== 1 || off.failed !== 'ended') { failures++; console.log('  ✗ pătrățelul în plus din desenul dictat nu e găsit'); }
var shortDraw = Engine.runToEnd(Engine.fromCompact([['right']]), secret, 1);
if (shortDraw.won || shortDraw.missing !== 1) { failures++; console.log('  ✗ pătrățelul lipsă din desenul dictat nu e găsit'); }

// Surprizele: poartă, monede, portal, gheață, pod șubred, săgeți magice, comoara falsă, culori.
function check(name, grid, prog, want) {
  var res = Engine.runToEnd(Engine.fromCompact(prog), Engine.parseGrid(grid), 1);
  var ok = Object.keys(want).every(function (k) { return res[k] === want[k]; });
  if (!ok) { failures++; console.log('  ✗ ' + name + ': ' + JSON.stringify(res)); }
}
check('poarta fără cheie', ['#####', '#SUT#', '#####'], [['right']], { failed: 'bump', bumped: 'U' });
check('poarta cu cheie', ['######', '#SKUT#', '######'], [['repeat', 3, [['right']]]], { won: true });
check('cheia se consumă', ['#######', '#SKUUT#', '#######'], [['repeat', 4, [['right']]]], { failed: 'bump' });
check('comoara încuiată', ['#######', '#.STM.#', '#######'], [['right']], { won: false, coinsLeft: 1 });
check('monedele descuie comoara', ['#######', '#.MST.#', '#######'], [['left'], ['right'], ['right']], { won: true });
check('portalul', ['########', '#S.O#OT#', '########'], [['right'], ['right'], ['right']], { won: true });
check('gheața', ['#######', '#SIIIT#', '#######'], [['right']], { won: true });
check('gheața se oprește la zid', ['#######', '#SIII.#', '#.####T'.slice(0, 7), '#######'], [['right']], { r: 1, c: 5 });
check('podul șubred', ['######', '#SC.T#', '######'], [['right'], ['right'], ['left'], ['left']], { failed: 'hazard', hazard: 'hole' });
check('săgeata magică', ['######', '#S>.T#', '######'], [['right']], { r: 1, c: 3 });
check('comoara falsă', ['#####', '#SFT#', '#####'], [['right']], { failed: 'hazard', hazard: 'mimic' });
check('culoarea greșită', ['######', '#SDE.#', '######'], [['right'], ['right']], { failed: 'stray' });
check('găleata de vopsea', ['######', '#SQE.#', '######'], [['right'], ['right']], { won: true });

// Rucsacul detectivului: obiectele intră singure în rucsac, ușile cer ce trebuie, „Dacă ai” se uită în rucsac.
check('ușa fără cheie', ['#####', '#SXT#', '#####'], [['right']], { failed: 'bump', bumped: 'X' });
check('ușa cu cheie', ['######', '#SkXT#', '######'], [['repeat', 3, [['right']]]], { won: true });
check('cheia nu se consumă la ușă', ['#######', '#SkXXT#', '#######'], [['repeat', 4, [['right']]]], { won: true });
check('arhiva doar cu cheie', ['#######', '#SkHT.#', '#######'], [['repeat', 3, [['right']]]], { failed: 'bump', bumped: 'H' });
check('arhiva cu cheie și lanternă', ['#######', '#SklHT#', '#######'], [['repeat', 4, [['right']]]], { won: true });
check('întunericul fără lanternă', ['#####', '#SdT#', '#####'], [['right']], { failed: 'bump', bumped: 'd' });
check('întunericul cu lanternă', ['######', '#SldT#', '######'], [['repeat', 3, [['right']]]], { won: true });
check('ușa roșie cu cheia albastră', ['######', '#Su1T#', '######'], [['repeat', 3, [['right']]]], { failed: 'bump', bumped: '1' });
check('poarta cu 2 bilete', ['#######', '#Snn3T#', '#######'], [['repeat', 4, [['right']]]], { failed: 'bump', bumped: '3' });
check('poarta cu 3 bilete', ['########', '#Snnn3T#', '########'], [['repeat', 5, [['right']]]], { won: true });
check('martorul miop fără lupă', ['#####', '#SZT#', '#####'], [['right']], { failed: 'bump', bumped: 'Z' });
check('veverița schimbă ghinda pe hartă', ['########', '#ScJ%.T#', '########'], [['repeat', 5, [['right']]]], { won: true });
check('fără ghindă, nici hartă', ['#######', '#SJ%.T#', '#######'], [['repeat', 4, [['right']]]], { failed: 'bump', bumped: '%' });
check('suspectul fără dovadă', ['#####', '#S4T#', '#####'], [['right']], { failed: 'bump', bumped: '4' });
check('suspectul cu dovadă', ['######', '#Sf4T#', '######'], [['repeat', 3, [['right']]]], { won: true });
check('Dacă ai 🔑 (fără cheie)', ['#####', '#S.T#', '#####'], [['if', 'has:key', [['right']]], ['right'], ['right']], { won: true });
check('Dacă ai 🔑 (cu cheie)', ['######', '#Sk.T#', '######'], [['right'], ['if', 'has:key', [['right']]], ['right']], { won: true });
check('Dacă nu ai 🔨 … altfel', ['######', '#S..T#', '#.####', '######'], [['ifElse', 'not:hammer', [['repeat', 3, [['right']]]], [['down']]]], { won: true });
check('Dacă ai 🔑 și 🔦, cu o singură', ['######', '#Sk.T#', '#.####', '######'], [['right'], ['ifElse', 'and:key+lamp', [['down']], [['right'], ['right']]]], { won: true });
check('ghinda dată nu mai e în rucsac', ['#######', '#ScJ.T#', '#######'], [['right'], ['right'], ['if', 'has:acorn', [['up']]], ['right'], ['right']], { won: true });
[['has:key', true], ['not:key', false], ['has:lamp', false], ['not:lamp', true], ['and:key+lamp', false], ['has:note2', true], ['has:note3', false],
  ['not:note3', true], ['right', false], ['', false], ['has:dragon', false]].forEach(function (t) {
  var st = Engine.newState(Engine.parseGrid(['#####', '#S.T#', '#####']), 1);
  st.bag = ['key', 'note', 'note'];
  if (Engine.testCond(st, t[0]) !== t[1]) { failures++; console.log('  ✗ condiția ' + t[0] + ' ≠ ' + t[1]); }
});

// Dosarele detectivului: fiecare sarcină are exact răspunsul pe care îl așteaptă jocul.
function nodeAt(list, path) {
  var node = list[path[0]];
  for (var i = 1; i < path.length; i += 2) node = node[path[i]][path[i + 1]];
  return node;
}
// prog: în format compact sau deja ca blocuri
function wins(prog, grid, dictation) {
  var map = Engine.parseGrid(grid);
  map.dictation = !!dictation;
  return Engine.runToEnd(Array.isArray(prog[0]) ? Engine.fromCompact(prog) : prog, map, 1);
}
function frame(rows) {
  var w = rows[0].length + 2, edge = new Array(w + 1).join('#');
  return [edge].concat(rows.map(function (r) { return '#' + r + '#'; }), [edge]);
}
var levelIds = Levels.LEVELS.map(function (l) { return l.id; });
Levels.CHALLENGES.forEach(function (ch) {
  function bad(i, msg) { failures++; console.log('  ✗ ' + ch.name + ', sarcina ' + (i + 1) + ': ' + msg); }
  if (levelIds.indexOf(ch.id) >= 0) bad(-1, 'id-ul e folosit și de un nivel');
  ch.tasks.forEach(function (t, i) {
    if (t.type === 'pick') {
      t.options.forEach(function (o, k) {
        var won = wins(t.program, frame(o), true).won;
        if (won !== (k === t.answer)) bad(i, 'desenul ' + (k + 1) + (won ? ' iese și el' : ' nu iese'));
      });
    } else if (t.type === 'bug') {
      if (wins(t.program, t.grid).won) bad(i, 'programul cu bug ajunge la comoară');
      t.fix.options.forEach(function (v) {
        var p = Engine.fromCompact(t.program);
        nodeAt(p, t.wrong)[t.fix.field] = v;
        var won = wins(p, t.grid).won;
        if (won !== (v === t.fix.answer)) bad(i, 'reparația ' + v + (won ? ' merge și ea' : ' nu merge'));
      });
    } else if (t.type === 'order') {
      if (!wins(t.solution, t.grid).won) bad(i, 'ordinea bună nu ajunge la comoară');
      if (wins(t.cards, t.grid).won) bad(i, 'cartonașele sunt deja în ordine');
      if (JSON.stringify(t.cards.map(String).sort()) !== JSON.stringify(t.solution.map(String).sort())) bad(i, 'alte cartonașe decât soluția');
    } else if (t.type === 'where') {
      var res = wins(t.program, t.grid);
      if (res.failed !== 'ended') bad(i, 'programul nu se termină liniștit (' + res.failed + ')');
    } else if (t.type === 'build') {
      var sol = Engine.fromCompact(t.solution);
      if (!wins(t.solution, t.grid, t.dictation).won) bad(i, 'soluția nu merge');
      if (Engine.countBlocks(sol) > t.maxBlocks) bad(i, 'soluția are prea multe blocuri');
      Object.keys(Engine.usedTypes(sol)).forEach(function (x) { if (t.blocks.indexOf(x) < 0) bad(i, 'bloc nepermis ' + x); });
      if (t.show && !wins(t.show, t.grid).won) bad(i, 'programul lung nu merge');
      if (t.show && t.show.length <= t.maxBlocks) bad(i, 'programul lung încape deja');
    } else bad(i, 'tip necunoscut ' + t.type);
  });
});

// ---------------- Misiunea 6: atelierele inventatorului ----------------
// Pentru fiecare atelier: o invenție bună (trece verificarea, programul câștigă pe toate variantele și
// îndeplinește condiția) și una greșită (oprită fie de verificare, fie de condiție).
var W7 = '#######'; // rând de zid, ca harta să aibă cel puțin 4 rânduri
var WS_CASES = {
  1: { good: { grid: [W7, '#S..P.#', '#...T.#', W7] }, prog: [['right'], ['right'], ['down'], ['right']],
       bad: { grid: [W7, '#ST...#', '#.....#', W7] } },
  2: { good: { grid: [W7, '#SMMMT#', '#.....#', W7] }, prog: [['repeat', 4, [['right']]]],
       bad: { grid: [W7, '#SMM.T#', '#.....#', W7] } },
  3: { good: { grid: [W7, '#S...T#', '#LLAAA#', W7] }, prog: [['repeatUntil', [['right']]]],
       bad: { grid: [W7, '#S...T#', '#.....#', '#..L..#', W7] }, badProg: [['repeatUntil', [['right']]]] },
  4: { good: { grid: [W7, '#SK.UT#', W7, W7] }, prog: [['repeat', 4, [['right']]]],
       bad: { grid: [W7, '#SK.UT#', '#.....#', W7] } },
  5: { good: { grid: [W7, '#SO#OT#', W7, W7] }, prog: [['right'], ['right']],
       bad: { grid: [W7, '#SOOOT#', W7, W7] } },
  6: { good: { grid: [W7, '#SIIIT#', W7, W7] }, prog: [['right']],
       bad: { grid: [W7, '#S...T#', '#..I..#', W7] }, badProg: [['repeatUntil', [['right']]]] },
  7: { good: { grid: [W7, '#SN..T#', W7, W7], npc: { who: '🦊', name: 'Vulpea', q: 'Câte picioare are o vulpe?', options: ['2', '4'], answer: 1 } },
       prog: [['repeat', 4, [['right']]]],
       bad: { grid: [W7, '#SN..T#', W7, W7], npc: { who: '<b>', name: 'Vulpea', q: 'Câte?', options: ['2', '4'], answer: 1 } } },
  8: { good: { grid: ['########', '#S?.X.T#', '##k#####', '########'], hide: ['k'] },
       prog: [['right'], ['if', 'not:key', [['down'], ['up']]], ['repeat', 4, [['right']]]],
       bad: { grid: ['########', '#S?.X.T#', '##k#####', '########'], hide: ['k'] }, badProg: [['repeat', 5, [['right']]]] },
  9: { good: { grid: [W7, '#S..###', '###..T#', W7], limit: 5 }, prog: [['repeat', 2, [['right']]], ['down'], ['repeat', 2, [['right']]]],
       bad: { grid: [W7, '#S...T#', W7, W7], limit: 31 } },
  10: { good: { grid: ['########', '#S.M.O.#', '#...O.T#', '########'] }, prog: [['repeatUntil', [['right']]]],
        bad: { grid: ['########', '#S.M.O.#', '#..OO.T#', '########'] } }
};
Object.keys(WS_CASES).forEach(function (k) {
  var n = +k, t = WS_CASES[k];
  var level = Levels.LEVELS.filter(function (l) { return l.workshop === n; })[0];
  function bad(msg) { failures++; console.log('  ✗ Atelierul ' + n + ': ' + msg); }
  if (!level) { bad('lipsește din levels.js'); return; }
  if (level.id !== Workshop.idOf(n) || level.world !== 6) bad('id sau misiune greșită');
  var w = Workshop.info(n);
  if (level.name !== w.name || level.icon !== w.icon) bad('numele sau iconița diferă între levels.js și workshop.js');
  if (level.blocks.join() !== Workshop.blocksFor(n).join()) bad('blocurile diferă între levels.js și workshop.js');
  if ((level.conds || []).join() !== Workshop.condsFor(n).join()) bad('condițiile diferă între levels.js și workshop.js');
  if (level.solution || level.optimal || level.maps.length) bad('atelierul nu trebuie să aibă hartă, optim sau soluție');

  var good = Object.assign({ workshop: n, title: 'Invenția ' + n }, t.good);
  var errs = Workshop.validate(n, good);
  if (errs.length) bad('invenția bună e respinsă: ' + errs.join(' | '));
  var prog = Engine.fromCompact(t.prog);
  if (Workshop.losingVariant(good, prog) !== null) bad('programul nu câștigă pe invenția bună');
  var cond = Workshop.condition(n, good, prog);
  if (cond) bad('condiția nu e îndeplinită pe invenția bună: ' + cond);
  var built = Workshop.buildLevel(Workshop.pack(n, good, prog));
  if (built.maps[0].grid.join() !== good.grid.join()) bad('nivelul construit are altă hartă');
  if (JSON.stringify(Workshop.pack(n, good, prog).solution) !== JSON.stringify(t.prog)) bad('soluția compactă nu iese la fel');
  if (n === 10 && !Workshop.sanitize(Workshop.pack(n, good, prog))) bad('invenția bună nu trece de sanitize');

  var badInv = Object.assign({ workshop: n, title: 'Invenția ' + n }, t.bad);
  var badErrs = Workshop.validate(n, badInv);
  if (!badErrs.length) {
    var bp = Engine.fromCompact(t.badProg || t.prog);
    var lost = Workshop.losingVariant(badInv, bp) !== null;
    if (!lost && !Workshop.condition(n, badInv, bp)) bad('invenția greșită trece de verificare și de condiție');
  }
});
// verificări generale: nume, mărime, ramă, un singur start, lungimile textelor
(function () {
  function bad(msg) { failures++; console.log('  ✗ Atelier: ' + msg); }
  var g = ['#######', '#S...T#', '#.....#', '#######'];
  if (Workshop.validate(1, { title: 'x', grid: g }).length) bad('respinge o hartă bună');
  if (!Workshop.validate(1, { title: '', grid: g }).length) bad('acceptă o invenție fără nume');
  if (!Workshop.validate(1, { title: new Array(42).join('a'), grid: g }).length) bad('acceptă un nume prea lung');
  if (!Workshop.validate(1, { title: 'x', grid: ['####', '#ST#', '####', '####'] }).length) bad('acceptă o hartă prea mică');
  if (!Workshop.validate(1, { title: 'x', grid: ['#######', '.S...T#', '#.....#', '#######'] }).length) bad('acceptă o hartă fără ramă');
  if (!Workshop.validate(1, { title: 'x', grid: ['#######', '#SS..T#', '#.....#', '#######'] }).length) bad('acceptă două starturi');
  if (!Workshop.validate(1, { title: 'x', grid: ['#######', '#S.M.T#', '#.....#', '#######'] }).length) bad('acceptă o piesă din alt atelier');
  var npc = { who: '🦊', name: 'V', q: new Array(122).join('q'), options: ['a', 'b'], answer: 0 };
  if (!Workshop.validate(7, { title: 'x', grid: ['#######', '#SN..T#', '#.....#', '#######'], npc: npc }).length) bad('acceptă o întrebare prea lungă');
  if (Workshop.sanitize({ title: 'x', grid: ['#######', '#S.#.T#', '#######', '<img>'] })) bad('sanitize acceptă o hartă stricată');
  if (JSON.stringify(Workshop.variants({ grid: ['#?#?#'], hide: ['k', 'l'] })) !== '["kl","k.",".l",".."]') bad('variantele „?” sunt greșite');
  var big = Workshop.resize(Workshop.emptyGrid(5, 4), 10, 8);
  if (big.length !== 8 || big[0].length !== 10 || Workshop.validate(1, { title: 'x', grid: big }).join().indexOf('ramă') >= 0) bad('resize strică rama');
})();

if (failures) {
  console.log('\n' + failures + ' probleme.');
  process.exit(1);
}
var plain = Levels.LEVELS.filter(function (l) { return !l.workshop; }).length;
console.log('Toate cele ' + plain + ' nivele și ' + Levels.CHALLENGES.length + ' dosare au soluție validă, iar cele ' +
  (Levels.LEVELS.length - plain) + ' ateliere ale inventatorului își verifică bine invențiile. ✓');
