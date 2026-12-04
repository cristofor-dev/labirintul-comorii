// Misiunea 5 · Vânătorii de bug-uri: gândacul care strică programe și verificarea vânătorii.
// Un „bug” = lista id-urilor de blocuri unde copilul îl poate prinde (atinge oricare dintre ele).
//   arrow  = o săgeată schimbată (bug-ul e chiar blocul)
//   delete = un cartonaș șters (bug-ul e locul gol: blocul dinainte sau cel de după)
//   swap   = două cartonașe vecine inversate (oricare dintre ele)
//   loop   = alt număr la „Repetă” (bucla)
(function (root) {
  'use strict';

  var Engine = root.Engine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  var ARROWS = ['up', 'down', 'left', 'right'];
  var KINDS = ['arrow', 'delete', 'swap', 'loop'];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  // drumul unui bloc: '2' = al treilea bloc din program, '1.0' = primul bloc din corpul celui de-al doilea
  function nodeAtPath(list, path) {
    var parts = String(path).split('.').map(Number), node = null;
    for (var i = 0; i < parts.length; i++) {
      node = list[parts[i]];
      if (!node) return null;
      list = node.body || [];
    }
    return node;
  }

  // bugs din levels.js (liste de drumuri) → liste de id-uri în programul încărcat
  function bugIds(program, bugs) {
    return (bugs || []).map(function (alts) {
      return alts.map(function (p) { var n = nodeAtPath(program, p); return n && n.id; }).filter(Boolean);
    });
  }

  function variantsOf(level) {
    var m = level.maps[0];
    return m.variants || [undefined];
  }

  // prima variantă a hărții pe care programul NU ajunge la comoară (null = merge peste tot)
  function failingVariant(program, level) {
    var m = level.maps[0], list = variantsOf(level);
    for (var i = 0; i < list.length; i++) {
      if (!Engine.runToEnd(program, Engine.parseGrid(m.grid, list[i], m), m.dir).won) return list[i] === undefined ? '' : list[i];
    }
    return null;
  }

  function solves(program, level) { return failingVariant(program, level) === null; }

  // toate listele de blocuri (programul și corpurile buclelor / ale lui „Dacă”)
  function lists(program, out, parent) {
    out = out || [];
    out.push({ arr: program, parent: parent || null });
    program.forEach(function (n) {
      if (n.body) lists(n.body, out, n);
      if (n.else) lists(n.else, out, n);
    });
    return out;
  }

  function findIn(program, id) {
    var all = lists(program);
    for (var i = 0; i < all.length; i++) {
      for (var j = 0; j < all[i].arr.length; j++) {
        if (all[i].arr[j].id === id) return { arr: all[i].arr, index: j, parent: all[i].parent, node: all[i].arr[j] };
      }
    }
    return null;
  }

  // O mușcătură pe programul dat (îl modifică pe loc). Întoarce bug-ul (id-urile) sau null dacă nu se poate.
  function apply(program, id, kind, arg) {
    var at = findIn(program, id);
    if (!at) return null;
    var node = at.node;
    if (kind === 'arrow') {
      if (ARROWS.indexOf(node.type) < 0 || ARROWS.indexOf(arg) < 0 || arg === node.type) return null;
      node.type = arg;
      return [id];
    }
    if (kind === 'loop') {
      if (node.type !== 'repeat' || !(arg >= 1 && arg <= 12) || arg === node.n) return null;
      node.n = arg;
      return [id];
    }
    if (kind === 'swap') {
      var next = at.arr[at.index + 1];
      if (!next || JSON.stringify(stripIds(next)) === JSON.stringify(stripIds(node))) return null;
      at.arr[at.index] = next;
      at.arr[at.index + 1] = node;
      return [id, next.id];
    }
    if (kind === 'delete') {
      if (node.body) return null; // gândacul fură doar cartonașe simple
      var near = [at.arr[at.index - 1], at.arr[at.index + 1]].filter(Boolean).map(function (n) { return n.id; });
      if (!near.length && at.parent) near = [at.parent.id];
      if (!near.length) return null; // programul ar rămâne gol
      at.arr.splice(at.index, 1);
      return near;
    }
    return null;
  }

  function stripIds(n) {
    var o = { type: n.type };
    if (n.n !== undefined) o.n = n.n;
    if (n.cond !== undefined) o.cond = n.cond;
    if (n.body) o.body = n.body.map(stripIds);
    if (n.else) o.else = n.else.map(stripIds);
    return o;
  }

  // toate mușcăturile posibile de tipurile date: { id, kind, arg }
  function candidates(program, kinds) {
    var out = [];
    lists(program).forEach(function (l) {
      l.arr.forEach(function (n) {
        if (kinds.indexOf('arrow') >= 0 && ARROWS.indexOf(n.type) >= 0) {
          ARROWS.forEach(function (a) { if (a !== n.type) out.push({ id: n.id, kind: 'arrow', arg: a }); });
        }
        if (kinds.indexOf('loop') >= 0 && n.type === 'repeat') {
          [n.n - 1, n.n + 1].forEach(function (k) { if (k >= 1 && k <= 12) out.push({ id: n.id, kind: 'loop', arg: k }); });
        }
        if (kinds.indexOf('swap') >= 0) out.push({ id: n.id, kind: 'swap' });
        if (kinds.indexOf('delete') >= 0 && !n.body) out.push({ id: n.id, kind: 'delete' });
      });
    });
    return out;
  }

  function shuffle(a, rand) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1)), t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  // Gândacul strică pe ascuns `count` cartonașe din programul copilului (care merge), cu mușcături de
  // tipurile `kinds`, așa încât programul să nu mai ajungă la comoară. Nu mușcă de două ori în același loc.
  // Întoarce { program, bugs } sau null (program prea mic).
  function bite(program, level, kinds, count, rand) {
    rand = rand || Math.random;
    kinds = kinds && kinds.length ? kinds : KINDS;
    for (var attempt = 0; attempt < 40; attempt++) {
      var prog = clone(program), bugs = [], taken = {};
      for (var b = 0; b < count; b++) {
        var last = b === count - 1;
        var list = shuffle(candidates(prog, kinds), rand).filter(function (c) { return !taken[c.id]; });
        var done = false;
        for (var i = 0; i < list.length && !done; i++) {
          var trial = clone(prog), ids = apply(trial, list[i].id, list[i].kind, list[i].arg);
          if (!ids || ids.some(function (x) { return taken[x]; })) continue;
          if (last && solves(trial, level)) continue; // la final, programul trebuie chiar să greșească
          prog = trial;
          bugs.push(ids);
          ids.concat([list[i].id]).forEach(function (x) { taken[x] = 1; });
          done = true;
        }
        if (!done) break;
      }
      if (bugs.length === count && !solves(prog, level)) return { program: prog, bugs: bugs };
    }
    return null;
  }

  // ---------- Târgul gândăcilor ----------
  // program (cu id-uri) → format compact (ca soluțiile din levels.js), ca să-l trimitem colegilor
  function toCompact(list) {
    return list.map(function (n) {
      if (n.type === 'repeat') return ['repeat', n.n, toCompact(n.body)];
      if (n.type === 'repeatUntil') return ['repeatUntil', toCompact(n.body)];
      if (n.type === 'if') return ['if', n.cond, toCompact(n.body)];
      if (n.type === 'ifElse') return ['ifElse', n.cond, toCompact(n.body), toCompact(n.else)];
      return [n.type];
    });
  }

  // drumul unui bloc ('2', '0.1'), pentru gândacii trimiși la târg; blocurile din „altfel” nu au drum
  function pathOf(list, id, prefix) {
    for (var i = 0; i < list.length; i++) {
      var here = prefix === undefined ? String(i) : prefix + '.' + i;
      if (list[i].id === id) return here;
      var inner = list[i].body && pathOf(list[i].body, id, here);
      if (inner) return inner;
    }
    return null;
  }

  // gândacul unui coleg, venit de pe server: îl primim doar dacă e întreg și se joacă pe un nivel al misiunii
  function sanitizeFair(data, levels) {
    if (!data || typeof data !== 'object') return null;
    var title = String(data.title || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    var level = (levels || []).filter(function (l) { return l.id === data.level && l.world === 5 && !l.bugFair; })[0];
    if (!title || !level || !Array.isArray(data.program) || !Array.isArray(data.bugs)) return null;
    var program;
    try { program = Engine.fromCompact(data.program); } catch (e) { return null; }
    var okType = function (list) {
      return list.every(function (n) {
        if (level.blocks.indexOf(n.type) < 0) return false;
        if (n.type === 'repeat' && !(n.n >= 1 && n.n <= 12)) return false;
        if ((n.type === 'if' || n.type === 'ifElse') && (level.conds || []).indexOf(n.cond) < 0) return false;
        return (!n.body || okType(n.body)) && (!n.else || okType(n.else));
      });
    };
    if (!program.length || !okType(program)) return null;
    var bugs = data.bugs.slice(0, 2).map(function (alts) {
      return Array.isArray(alts) ? alts.slice(0, 3).filter(function (p) { return /^\d{1,2}(\.\d{1,2}){0,3}$/.test(p) && nodeAtPath(program, p); }) : [];
    });
    if (!bugs.length || bugs.some(function (b) { return !b.length; })) return null;
    return { title: title, level: level, program: data.program, bugs: bugs };
  }

  var api = { KINDS: KINDS, toCompact: toCompact, pathOf: pathOf, sanitizeFair: sanitizeFair, nodeAtPath: nodeAtPath, bugIds: bugIds, failingVariant: failingVariant, solves: solves,
    apply: apply, candidates: candidates, bite: bite, findIn: findIn };
  root.Bugs = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
