// Traduce programul din blocuri în cod Python „adevărat”: fiecare bloc devine instrucțiunea
// care mută personajul pe coordonate (x = coloana, y = rândul; y crește în jos).
(function (root) {
  'use strict';

  var LABELS = {
    up: 'Sus', down: 'Jos', left: 'Stânga', right: 'Dreapta',
    forward: 'Înainte', turnLeft: 'Rotește stânga', turnRight: 'Rotește dreapta',
    repeatUntil: 'Repetă până la comoară', talk: 'Vorbește', fix: 'Repară'
  };
  var VAGUE = { vSquare: 'un pătrat', vRoof: 'un acoperiș', vDoor: 'o ușă', vHouse: 'o casă cu ușă și soare', vOwl: 'o bufniță' };
  // Misiunea 4: pașii trec prin pas(dx, dy), care pune obiectele în rucsac
  var STEP = { right: '1, 0', left: '-1, 0', down: '0, 1', up: '0, -1' };
  var DIRS = [
    { v: '0, -1', name: 'în sus' }, { v: '1, 0', name: 'spre dreapta' },
    { v: '0, 1', name: 'în jos' }, { v: '-1, 0', name: 'spre stânga' }
  ];
  var LOOP_VARS = ['i', 'j', 'k', 'm', 'n'];
  var INDENT = '    ';

  // Bucăți de linie: [tip, text] — tip: kw (cuvânt cheie), num, str, com (comentariu), txt
  function T(s) { return ['txt', s]; }
  function K(s) { return ['kw', s]; }
  function N(s) { return ['num', String(s)]; }
  function C(s) { return ['com', '# ' + s]; }

  function add(out, depth, parts, id) { out.push({ indent: depth, parts: parts, id: id || null }); }

  function assign(out, depth, v, expr, id) {
    // „x = x + 1” cu numerele colorate
    var m = expr.match(/^(.*?)([+-]) (\d+)$/);
    if (m) add(out, depth, [T(v + ' = ' + m[1] + m[2] + ' '), N(m[3])], id);
    else add(out, depth, [T(v + ' = ' + expr)], id);
  }

  function body(list, depth, loopDepth, out, bag) {
    if (!list.length) { add(out, depth, [K('pass'), T('  '), C('aici nu e încă nimic')]); return; }
    list.forEach(function (node) { stmt(node, depth, loopDepth, out, bag); });
  }

  function S(s) { return ['str', '"' + s + '"']; }

  // „Dacă ai 🔑” → if "cheie" in rucsac:  (Engine.parseCond)
  function condParts(cond) {
    var p = Engine.parseCond(cond);
    if (!p) return [K('False')];
    if (p.op === 'ltr') return [S(p.letter), T(' '), K('in'), T(' litere')];
    var parts = [];
    p.items.forEach(function (x, i) {
      var name = Engine.ITEM_INFO[x.item].py;
      if (i) parts.push(T(' '), K('and'), T(' '));
      if (x.n > 1) parts.push(T('rucsac.count('), S(name), T(') ' + (p.op === 'not' ? '<' : '>=') + ' '), N(x.n));
      else parts.push(S(name), T(' '), K(p.op === 'not' ? 'not in' : 'in'), T(' rucsac'));
    });
    return parts;
  }

  function condText(cond) {
    var p = Engine.parseCond(cond);
    if (!p) return 'alege ce cauți în rucsac';
    if (p.op === 'ltr') return 'ai litera ' + p.letter;
    return (p.op === 'not' ? 'nu ai ' : 'ai ') + p.items.map(function (x) {
      return (x.n > 1 ? x.n + ' ' : '') + Engine.ITEM_INFO[x.item].icon;
    }).join(' și ');
  }

  function stmt(node, depth, loopDepth, out, bag) {
    var id = node.id;
    if (bag && STEP[node.type]) {
      add(out, depth, [C(LABELS[node.type])], id);
      add(out, depth, [T('pas(' + STEP[node.type] + ')')], id);
      return;
    }
    switch (node.type) {
      case 'right': add(out, depth, [C(LABELS.right)], id); assign(out, depth, 'x', 'x + 1', id); break;
      case 'left': add(out, depth, [C(LABELS.left)], id); assign(out, depth, 'x', 'x - 1', id); break;
      case 'down': add(out, depth, [C(LABELS.down)], id); assign(out, depth, 'y', 'y + 1', id); break;
      case 'up': add(out, depth, [C(LABELS.up)], id); assign(out, depth, 'y', 'y - 1', id); break;
      case 'forward':
        add(out, depth, [C(LABELS.forward)], id);
        add(out, depth, [T('x = x + dx')], id);
        add(out, depth, [T('y = y + dy')], id);
        break;
      case 'turnLeft':
        add(out, depth, [C(LABELS.turnLeft)], id);
        add(out, depth, [T('dx, dy = dy, -dx')], id);
        break;
      case 'turnRight':
        add(out, depth, [C(LABELS.turnRight)], id);
        add(out, depth, [T('dx, dy = -dy, dx')], id);
        break;
      case 'talk': add(out, depth, [C(LABELS.talk)], id); add(out, depth, [T('vorbeste()')], id); break;
      case 'fix': add(out, depth, [C(LABELS.fix)], id); add(out, depth, [T('repara()')], id); break;
      case 'repeat':
        var v = LOOP_VARS[loopDepth] || 'x' + loopDepth;
        add(out, depth, [C('Repetă ' + node.n + ' ori')], id);
        add(out, depth, [K('for'), T(' ' + v + ' '), K('in'), T(' '), K('range'), T('('), N(node.n), T('):')], id);
        body(node.body, depth + 1, loopDepth + 1, out, bag);
        break;
      case 'repeatUntil':
        add(out, depth, [C(LABELS.repeatUntil)], id);
        add(out, depth, [K('while'), T(' (x, y) != comoara:')], id);
        body(node.body, depth + 1, loopDepth, out, bag);
        break;
      case 'vSquare': case 'vRoof': case 'vDoor': case 'vHouse': case 'vOwl':
        add(out, depth, [C(VAGUE[node.type] + ': robotul nu știe ce înseamnă!')], id);
        add(out, depth, [T('deseneaza('), ['str', '"' + VAGUE[node.type] + '"'], T(')')], id);
        break;
      case 'if':
      case 'ifElse':
        add(out, depth, [C('Dacă ' + condText(node.cond))], id);
        add(out, depth, [K('if'), T(' ')].concat(condParts(node.cond), [T(':')]), id);
        body(node.body, depth + 1, loopDepth, out, bag);
        if (node.type === 'ifElse') {
          add(out, depth, [K('else'), T(':')], id);
          body(node.else, depth + 1, loopDepth, out, bag);
        }
        break;
    }
  }

  // ctx: { map: rezultatul Engine.parseGrid, grid: rândurile hărții, dir: direcția de start, blocks: blocurile nivelului }
  function generate(program, ctx) {
    var used = Engine.usedTypes(program);
    // direcția (dx, dy) apare dacă nivelul folosește „Înainte” / rotiri, chiar înainte de primul bloc
    var levelBlocks = (ctx && ctx.blocks) || [];
    var relative = used.forward || used.turnLeft || used.turnRight || levelBlocks.indexOf('forward') >= 0;
    var out = [];
    if (ctx && ctx.map) {
      var s = ctx.map.start, t = ctx.map.treasure;
      add(out, 0, [C('Start: coloana ' + s.c + ', rândul ' + s.r)]);
      if (ctx.grid && /[IO<>^v]/.test(ctx.grid.join(''))) {
        add(out, 0, [C('Atenție: gheața, portalurile și săgețile magice mută eroul singure;')]);
        add(out, 0, [C('codul de mai jos arată doar pașii pe care îi faci tu.')]);
      }
      if (ctx.grid && /\?/.test(ctx.grid.join(''))) add(out, 0, [C('? = căsuță ascunsă: aflăm ce e acolo abia când ajungem lângă ea')]);
      add(out, 0, [T('x, y = '), N(s.c), T(', '), N(s.r)]);
      if (relative) {
        var d = DIRS[ctx.dir || 0];
        add(out, 0, [T('dx, dy = ' + d.v + '  '), C('privește ' + d.name)]);
      }
      if (used.repeatUntil) add(out, 0, [T('comoara = ('), N(t.c), T(', '), N(t.r), T(')')]);
      // rucsacul detectivului (Misiunea 4): obiectele de pe hartă și de sub căsuțele „?”
      var letters = (ctx.grid || []).join('') + ((ctx.variants || []).join(''));
      var found = {};
      letters.split('').forEach(function (ch) { if (Engine.ITEMS[ch]) found[ch] = Engine.ITEMS[ch]; });
      var bag = used.if || used.ifElse || Object.keys(found).length > 0 || /[XHYZJ%d1-6*=]/.test((ctx.grid || []).join(''));
      if (ctx.pack) bag = true; // Misiunea 8: rucsacul pregătit înainte de start
      if (ctx.map.energy) add(out, 0, [C('Energia o socotește jocul; codul de mai jos arată doar pașii.')]);
      if (ctx.map.fox) add(out, 0, [C('Pe Vulpe o mișcă jocul; codul de mai jos arată doar pașii tăi.')]);
      if (bag) bagDefs(out, ctx.grid, found, ctx);
      if (used.talk) actionDef(out, 'vorbeste', bag ? 'paznicul te lasă să treci (dacă ai insigna)' : 'paznicul de alături se dă la o parte');
      if (used.fix) actionDef(out, 'repara', bag ? 'cu ciocanul, podul rupt de alături devine drum' : 'podul rupt de alături devine drum');
      add(out, 0, []);
    }
    if (!program.length) {
      add(out, 0, [C('Programul tău e gol: adaugă comenzi!')]);
      return out;
    }
    program.forEach(function (node) { stmt(node, 0, 0, out, bag); });
    return out;
  }

  function bagDefs(out, grid, found, ctx) {
    var packed = [T('rucsac = [')];
    (ctx.pack || []).forEach(function (it, i) { if (i) packed.push(T(', ')); packed.push(S(Engine.ITEM_INFO[it].py)); });
    add(out, 0, packed.concat([T(']')]));
    // Misiunea 7: literele de pe hartă ('*'), cele de sub „?” (litere mici) și porțile cu parolă ('=')
    var spots = [];
    grid.forEach(function (row, r) {
      row.split('').forEach(function (ch, c) { if (ch === '*') spots.push([c, r, (ctx.map.letterAt || {})[r + ',' + c] || '?']); });
    });
    var lettersOn = spots.length > 0 || /=/.test(grid.join(''));
    if (lettersOn) {
      add(out, 0, [T('litere = []')]);
      add(out, 0, [T('pe_harta = {' + (spots.length ? '' : '}'))]);
      spots.forEach(function (x) { add(out, 1, [T('(' + x[0] + ', ' + x[1] + '): '), S(x[2]), T(',')]); });
      if (spots.length) add(out, 0, [T('}')]);
    }
    add(out, 0, [T('teren = [')]);
    grid.forEach(function (row) { add(out, 1, [S(row), T(',')]); });
    add(out, 0, [T(']')]);
    var keys = Object.keys(found);
    add(out, 0, [T('obiecte = {' + (keys.length ? '' : '}'))]);
    keys.forEach(function (ch) { add(out, 1, [S(ch), T(': '), S(Engine.ITEM_INFO[found[ch]].py), T(',')]); });
    if (keys.length) add(out, 0, [T('}')]);
    add(out, 0, [T('luate = set()')]);
    add(out, 0, []);
    add(out, 0, [C('un pas; ce găsești acolo intră singur în rucsac')]);
    add(out, 0, [K('def'), T(' pas(dx, dy):')]);
    add(out, 1, [K('global'), T(' x, y')]);
    add(out, 1, [T('x = x + dx')]);
    add(out, 1, [T('y = y + dy')]);
    add(out, 1, [T('ce = teren[y][x]')]);
    add(out, 1, [K('if'), T(' ce '), K('in'), T(' obiecte '), K('and'), T(' (x, y) '), K('not in'), T(' luate:')]);
    add(out, 2, [T('luate.add((x, y))')]);
    add(out, 2, [T('rucsac.append(obiecte[ce])')]);
    if (lettersOn) {
      add(out, 1, [K('if'), T(' (x, y) '), K('in'), T(' pe_harta '), K('and'), T(' (x, y) '), K('not in'), T(' luate:')]);
      add(out, 2, [T('luate.add((x, y))')]);
      add(out, 2, [T('litere.append(pe_harta[(x, y)])')]);
      add(out, 1, [K('if'), T(' ce.islower() '), K('and'), T(' ce '), K('not in'), T(' obiecte '), K('and'), T(' (x, y) '), K('not in'), T(' luate:  '), C('litera de sub „?”')]);
      add(out, 2, [T('luate.add((x, y))')]);
      add(out, 2, [T('litere.append(ce.upper())')]);
      add(out, 1, [K('if'), T(' ce == '), S('='), T(':  '), C('poarta ia parola din rucsac')]);
      add(out, 2, [T('litere.clear()')]);
    }
    if (grid.join('').indexOf('J') >= 0) {
      add(out, 1, [K('if'), T(' ce == '), S('J'), T(' '), K('and'), T(' '), S('ghinda'), T(' '), K('in'), T(' rucsac:  '), C('veverița face schimb')]);
      add(out, 2, [T('rucsac.remove('), S('ghinda'), T(')')]);
      add(out, 2, [T('rucsac.append('), S('harta'), T(')')]);
    }
  }

  function actionDef(out, name, note) {
    add(out, 0, []);
    add(out, 0, [K('def'), T(' ' + name + '():')]);
    add(out, 1, [C(note)]);
    add(out, 1, [K('pass')]);
  }

  function repeat(s, n) { var r = ''; for (var i = 0; i < n; i++) r += s; return r; }
  function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function toText(program, ctx) {
    return generate(program, ctx).map(function (l) {
      return repeat(INDENT, l.indent) + l.parts.map(function (p) { return p[1]; }).join('');
    }).join('\n');
  }

  function toHtml(program, ctx) {
    return generate(program, ctx).map(function (l) {
      var code = l.parts.map(function (p) {
        return p[0] === 'txt' ? esc(p[1]) : '<span class="py-' + p[0] + '">' + esc(p[1]) + '</span>';
      }).join('');
      return '<span class="py-line"' + (l.id ? ' data-id="' + l.id + '"' : '') + '>' + repeat(INDENT, l.indent) + code + '</span>';
    }).join('');
  }

  var Engine = root.Engine;
  var api = { toText: toText, toHtml: toHtml };
  root.Python = api;
  if (typeof module !== 'undefined' && module.exports) {
    Engine = require('./engine.js');
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
