// Misiunea 9: caută cel mai scurt program câștigător în cursa cu Vulpea. Merge chiar cu motorul jocului.
// Folosit de test-levels.js.
'use strict';
var Engine = require('../js/engine.js');
var ARROWS = ['right', 'down', 'left', 'up'];

// cele mai puține blocuri pentru un șir de comenzi, cu „Repetă” (și bucle în bucle)
function pack(seq, loops, memo) {
  memo = memo || {};
  var key = seq.join();
  if (memo[key]) return memo[key];
  if (!seq.length) return { n: 0, prog: [] };
  var best = { n: seq.length, prog: seq.map(function (t) { return [t]; }) }, i, len = seq.length;
  if (loops) {
    for (var size = 1; size * 2 <= len; size++) {
      if (len % size || len / size > 12) continue;
      var same = true;
      for (i = size; i < len && same; i++) same = seq[i] === seq[i % size];
      if (!same) continue;
      var body = pack(seq.slice(0, size), true, memo);
      if (body.n + 1 < best.n) best = { n: body.n + 1, prog: [['repeat', len / size, body.prog]] };
    }
    for (i = 1; i < len; i++) {
      var a = pack(seq.slice(0, i), true, memo), b = pack(seq.slice(i), true, memo);
      if (a.n + b.n < best.n) best = { n: a.n + b.n, prog: a.prog.concat(b.prog) };
    }
  }
  return (memo[key] = best);
}

function runSeq(m, variant, seq) {
  return Engine.runToEnd(Engine.fromCompact(seq.map(function (t) { return [t]; })), Engine.parseGrid(m.grid, variant, m), m.dir);
}

// toate șirurile câștigătoare de cel mult max comenzi (fără să treacă de două ori prin aceeași stare)
function wins(m, variant, types, max) {
  var map = Engine.parseGrid(m.grid, variant, m), moves = ARROWS.concat(types.indexOf('fix') >= 0 ? ['fix'] : []), out = [];
  function state(st) {
    return [st.r, st.c, Object.keys(st.used).sort(), st.keys, st.bag.join(), st.energy === undefined ? '' : st.energy].join('|') +
      (/^(mirror|copy|contra|flip)$/.test(map.fox && map.fox.rule) ? st.fox.r + ',' + st.fox.c : '');
  }
  function copy(st) {
    var o = Object.assign({}, st, { used: Object.assign({}, st.used), crumbled: Object.assign({}, st.crumbled), bag: st.bag.slice(), letters: st.letters.slice() });
    if (st.fox) o.fox = Object.assign({}, st.fox, { bag: st.fox.bag.slice(), eaten: Object.assign({}, st.fox.eaten), seen: Object.assign({}, st.fox.seen) });
    return o;
  }
  (function go(st, seq, seen) {
    if (out.length > 3000) return;
    moves.forEach(function (t) {
      var n = copy(st), gen = Engine.run(Engine.fromCompact([[t]]), n);
      n.steps = 0;
      while (!gen.next().done) { /* o comandă */ }
      if (n.failed) return;
      var s = seq.concat([t]);
      if (n.won) { out.push(s); return; }
      var k = state(n);
      if (s.length >= max || seen[k]) return;
      var now = Object.assign({}, seen);
      now[k] = 1;
      go(n, s, now);
    });
  })(Engine.newState(map, m.dir), [], {});
  return out;
}

// { steps, blocks, program, count } sau null dacă Vulpea nu poate fi întrecută în max comenzi
function solve(m, variant, types, max) {
  var all = wins(m, variant, types, max), best = null, steps = Infinity, loops = types.indexOf('repeat') >= 0;
  all.forEach(function (s) {
    var p = pack(s, loops);
    steps = Math.min(steps, s.length);
    if (!best || p.n < best.n) best = p;
  });
  return best && { steps: steps, blocks: best.n, program: best.prog, count: all.length };
}

module.exports = { solve: solve, pack: pack, runSeq: runSeq };
