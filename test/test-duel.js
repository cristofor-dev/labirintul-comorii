// Misiunea 9 (Duelul cu Vulpea): urmele spun o singură regulă, cursa se câștigă, iar graba pierde.
// Rulare: node test/test-duel.js
'use strict';
var Engine = require('../js/engine.js');
var Levels = require('../js/levels.js');
var Bugs = require('../js/bugs.js');
var Duel = require('./solve-duel.js');
var errors = 0, MAX = 40, verbose = process.argv[2] === '-v';
function fail(l, m) { errors++; console.log('  ✗ ' + l.id + ' ' + l.name + ': ' + m); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function spots(path) { return path.map(function (p) { return [p.r, p.c]; }); }

function trace(t, rule) {
  return spots(Engine.foxPath(Engine.parseGrid(t.grid, undefined, { fox: { rule: rule, signs: t.signs } }), MAX, t.hero));
}
function foxTime(m, v) { // după câte comenzi ajunge Vulpea la comoară (Infinity = niciodată)
  var map = Engine.parseGrid(m.grid, v, m), p = Engine.foxPath(map, MAX), e = p[p.length - 1];
  return map.cells[e.r][e.c] === 'T' ? p.length - 1 : Infinity;
}

var list = Levels.LEVELS.filter(function (l) { return l.world === 9; });
if (list.length !== 10) { errors++; console.log('  ✗ Misiunea 9 nu are 10 nivele'); }
list.forEach(function (l) {
  var d = l.duel, base = l.maps[0], rule = base.fox.rule;
  if (d.cards.indexOf(rule) < 0) fail(l, 'regula adevărată nu e printre cartonașe');
  d.cards.forEach(function (c) { if (!Engine.FOX_RULES[c]) fail(l, 'regulă necunoscută ' + c); });
  d.traces.forEach(function (t, i) {
    if (t.grid.some(function (r) { return r.length !== t.grid[0].length; })) fail(l, 'harta de probă ' + i + ' are rânduri inegale');
    if (!t.hero && t.grid.join('').indexOf('T') < 0) fail(l, 'harta de probă ' + i + ' fără comoară');
  });
  // o singură regulă se potrivește cu toate urmele
  var fit = d.cards.filter(function (c) { return d.traces.every(function (t) { return same(trace(t, c), trace(t, rule)); }); });
  if (fit.length !== 1) fail(l, 'urmele se potrivesc cu ' + fit.join(', '));
  // la final, niciun recrut nu poate ghici singur
  if (d.traces.length > 1) d.traces.forEach(function (t, i) {
    if (d.cards.filter(function (c) { return same(trace(t, c), trace(t, rule)); }).length < 2) fail(l, 'urma ' + i + ' spune singură regula');
  });
  // fiecare lucru împărțit îl vede cel puțin un recrut, iar niciunul nu le vede pe toate
  if (d.roles) {
    var all = {};
    d.roles.forEach(function (r) { r.forEach(function (k) { all[k] = 1; }); });
    d.traces.forEach(function (t, i) { if (!all['t' + i]) fail(l, 'urma ' + i + ' nu o vede nimeni'); });
    d.roles.forEach(function (r, i) { if (r.length === Object.keys(all).length) fail(l, 'recrutul ' + (i + 1) + ' vede tot'); });
  }
  if (d.predict) {
    var at = d.cards.map(function (c) {
      var p = spots(Engine.foxPath(Engine.parseGrid(base.grid, undefined, { fox: { rule: c } }), MAX));
      return p[Math.min(d.predict, p.length - 1)].join();
    });
    if (at.filter(function (x) { return x === at[d.cards.indexOf(rule)]; }).length !== 1) fail(l, 'prezicerea iese și cu altă regulă');
  }

  var m = Object.assign({}, base);
  if (l.pack) m.pack = l.pack.best;
  if (l.stones) m.grid = Engine.putStones(m.grid, l.stones.best);
  var program = Engine.fromCompact(l.solution), own = l.blocks.filter(function (b) { return b !== 'if' && b !== 'ifElse' && b !== 'repeatUntil'; });
  (m.variants || [undefined]).forEach(function (v) {
    var res = Engine.runToEnd(program, Engine.parseGrid(m.grid, v, m), m.dir), T = rule === 'mirror' ? 12 : foxTime(m, v);
    if (!res.won) fail(l, 'soluția pierde (' + res.failed + ') ' + (v || ''));
    if (T === Infinity) { fail(l, 'Vulpea nu ajunge niciodată la comoară ' + (v || '')); return; }
    var best = Duel.solve(m, v, own, Math.min(T, 15));
    if (!best) { fail(l, 'cursa nu se poate câștiga ' + (v || '')); return; }
    if (!m.variants && best.blocks !== l.optimal) fail(l, 'cel mai scurt program are ' + best.blocks + ' blocuri, optim e ' + l.optimal);
    if (verbose) console.log(l.id, l.name, v || '', '| Vulpea:', T, '| eroul:', best.steps, '| blocuri:', Engine.countBlocks(program), '| drumuri bune:', best.count);
    // există și un drum prea lung: cursa se poate pierde
    if (l.pack || m.variants) return; // acolo graba e oprită de unelte, de energie sau de „?”
    var slow = Duel.solve(Object.assign({}, m, { fox: null }), v, own, Math.min(T, 12) + 4);
    if (slow.count <= best.count) fail(l, 'nu se poate pierde cursa ' + (v || ''));
  });

  if (l.buggy) {
    var bug = Engine.fromCompact(l.buggy);
    if (Bugs.failingVariant(bug, l) === null) fail(l, 'programul stricat merge');
    var ids = Bugs.bugIds(bug, l.bugs);
    if (ids.some(function (x) { return !x.length; })) fail(l, 'gândac fără bloc');
  }
  if (l.stones) {
    if (foxTime(base) >= Duel.solve(Object.assign({}, m, { fox: null }), undefined, own, 14).steps) fail(l, 'cursa se câștigă și fără pietre');
    var good = 0, total = 0, s = l.stones.spots;
    (function pick(from, chosen) {
      if (chosen.length === l.stones.n) {
        total++;
        var g = Object.assign({}, base, { grid: Engine.putStones(base.grid, chosen) });
        if (Duel.solve(g, undefined, own, Math.min(foxTime(g), 14))) good++;
        return;
      }
      for (var i = from; i < s.length; i++) pick(i + 1, chosen.concat([s[i]]));
    })(0, []);
    if (!good || good === total) fail(l, 'pietrele nu contează: ' + good + ' din ' + total);
    if (verbose) console.log('   pietre bune:', good, 'din', total);
  }
  if (l.pack) {
    var ok = l.pack.options.filter(function (t) { return Duel.solve(Object.assign({}, m, { pack: [t] }), undefined, own, foxTime(m)); });
    if (ok.length !== 1) fail(l, 'unelte bune: ' + ok.join(', '));
  }
  if (rule === 'mirror') {
    var free = Duel.solve(Object.assign({}, m, { fox: null }), undefined, own, 12), won = Duel.solve(m, undefined, own, 12);
    if (won.steps <= free.steps) fail(l, 'drumul cel mai scurt câștigă și în oglindă');
  }
});
console.log(errors ? errors + ' probleme.' : 'Misiunea 9: urmele, rolurile și cursele sunt în regulă. ✓');
process.exit(errors ? 1 : 0);
