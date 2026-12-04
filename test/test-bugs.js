// Misiunea 5: soluțiile merg, programele cu gândaci greșesc, gândacii se găsesc, iar gândacul poate mușca.
var Engine = require('../js/engine.js');
var Levels = require('../js/levels.js');
var Bugs = require('../js/bugs.js');
var errors = 0;
function fail(l, m) { errors++; console.log('✗ ' + l.id + ' ' + l.name + ': ' + m); }
Levels.LEVELS.filter(function (l) { return l.world === 5 && !l.bugFair; }).forEach(function (l) {
  var sol = Engine.fromCompact(l.solution);
  if (!Bugs.solves(sol, l)) fail(l, 'soluția nu merge');
  if (l.buggy) {
    var bug = Engine.fromCompact(l.buggy);
    if (Bugs.failingVariant(bug, l) === null) fail(l, 'programul cu gândaci merge');
    Bugs.bugIds(bug, l.bugs).forEach(function (ids, i) { if (!ids.length) fail(l, 'gândacul ' + (i + 1) + ' nu e pe niciun bloc'); });
  }
  if (l.beetle) {
    for (var s = 0; s < 30; s++) {
      var r = Bugs.bite(sol, l, l.beetle.kinds, l.beetle.n);
      if (!r) { fail(l, 'gândacul nu poate mușca soluția'); break; }
      if (r.bugs.length !== l.beetle.n) fail(l, 'mușcături greșite');
    }
  }
});
// Târgul: un gândac trimis de un copil se primește întreg, iar unul cu blocuri străine e respins
var fairBug = { title: ' Bâzâilă ', level: 43, program: [['right'], ['right'], ['down'], ['right']], bugs: [['3']] };
var got = Bugs.sanitizeFair(fairBug, Levels.LEVELS);
if (!got || got.title !== 'Bâzâilă' || Bugs.failingVariant(Engine.fromCompact(got.program), got.level) === null) { errors++; console.log('✗ Târgul: gândacul bun nu trece'); }
[{ title: 'x', level: 43, program: [['talk']], bugs: [['0']] }, { title: 'x', level: 60, program: [['right']], bugs: [['0']] },
 { title: 'x', level: 43, program: [['right']], bugs: [['5']] }, { title: '', level: 43, program: [['right']], bugs: [['0']] }]
  .forEach(function (d, i) { if (Bugs.sanitizeFair(d, Levels.LEVELS)) { errors++; console.log('✗ Târgul: gândacul greșit ' + i + ' trece'); } });
var orig = Engine.fromCompact([['repeat', 2, [['right']]], ['right']]);
if (Bugs.pathOf(orig, orig[0].body[0].id) !== '0.0' || JSON.stringify(Bugs.toCompact(orig)) !== JSON.stringify([['repeat', 2, [['right']]], ['right']])) { errors++; console.log('✗ pathOf / toCompact'); }
console.log(errors ? errors + ' greșeli' : 'Misiunea 5: totul e în regulă.');
process.exit(errors ? 1 : 0);
