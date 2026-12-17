// Caută cel mai bun plan pentru hărțile cu energie (Misiunea 8): câtă energie poate rămâne cel mult la comoară.
// Merge chiar cu motorul jocului, pas cu pas, deci regulile sunt mereu aceleași. Folosit de test-levels.js.
'use strict';
var Engine = require('../js/engine.js');
var ARROWS = ['up', 'right', 'down', 'left'];

function copy(st) {
  var o = Object.assign({}, st);
  o.used = Object.assign({}, st.used);
  o.crumbled = Object.assign({}, st.crumbled);
  o.bag = st.bag.slice();
  o.letters = st.letters.slice();
  o.steps = 0;
  return o;
}
function key(st) {
  return [st.r, st.c, Object.keys(st.used).sort().join(' '), Object.keys(st.crumbled).sort().join(' '), st.keys, st.bag.slice().sort().join()].join('|');
}

// Întoarce { energy, program } pentru drumul cel mai bun sau null dacă nu se poate ajunge.
// short = true: caută drumul cu cele mai puține comenzi, ca să-l putem compara cu cel ieftin.
function solve(m, pack, variant, types, short) {
  var map = Engine.parseGrid(m.grid, variant, m);
  map.pack = pack || [];
  var moves = ARROWS.concat((types || []).indexOf('fix') >= 0 ? ['fix'] : []);
  var seen = {}, todo = [{ st: Engine.newState(map, m.dir), path: [] }], best = null;
  seen[key(todo[0].st)] = todo[0].st.energy;
  while (todo.length) {
    var next = [];
    todo.forEach(function (x) {
      moves.forEach(function (t) {
        var st = copy(x.st), gen = Engine.run(Engine.fromCompact([[t]]), st);
        while (!gen.next().done) { /* un singur pas */ }
        if (st.failed) return;
        var path = x.path.concat([[t]]);
        if (st.won) {
          if (!best || (!short && st.energy > best.energy)) best = { energy: st.energy, program: path };
          return;
        }
        var k = key(st);
        if (seen[k] !== undefined && seen[k] >= st.energy) return;
        seen[k] = st.energy;
        next.push({ st: st, path: path });
      });
    });
    if (short && best) return best;
    todo = next;
  }
  return best;
}

// toate rucsacurile posibile (cel mult max unelte)
function packs(options, max) {
  return (options || []).reduce(function (all, it) {
    return all.concat(all.filter(function (p) { return p.length < max; }).map(function (p) { return p.concat([it]); }));
  }, [[]]);
}

module.exports = { solve: solve, packs: packs };
