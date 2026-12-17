// Navigarea între ecrane și legătura dintre editor, motor și salvare.
(function () {
  'use strict';

  var LEVELS = Levels.LEVELS;
  var WORLDS = Levels.WORLDS;
  var CHALLENGES = Levels.CHALLENGES;

  var PRESETS = [
    { id: 'bufnita', name: 'Bufnița Eroică', src: 'assets/personaje/bufnita.png' },
    { id: 'robot', name: 'Robotul Bip', src: 'assets/personaje/robot.svg' },
    { id: 'pisica', name: 'Pisica Mia', src: 'assets/personaje/pisica.svg' },
    { id: 'dino', name: 'Dino', src: 'assets/personaje/dino.svg' },
    { id: 'albina', name: 'Albinuța Zumzi', src: 'assets/personaje/albina.svg' }
  ];
  var AVATAR_PX = 192;

  var profile = null;
  var game = null; // { level, mapIndex, map, editor, run }
  var preview = null; // { world } cât timp profesorul previzualizează o misiune

  function missionLabel(w) { return 'Misiunea ' + w.number; }
  function worldById(id) { return WORLDS.filter(function (w) { return w.id === id; })[0]; }
  // numărul afișat al nivelului = poziția lui pe hartă (id-ul rămâne fix pentru progresul salvat)
  function levelNo(l) { return LEVELS.indexOf(l) + 1; }
  // nivelele terminate care mai există în joc
  function doneCount(p) { return LEVELS.filter(function (l) { return p.progress[l.id]; }).length; }

  function $(id) { return document.getElementById(id); }
  function qsa(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  // ================= Utilitare =================
  function show(screenId) {
    qsa('.screen').forEach(function (s) { s.hidden = s.id !== screenId; });
    window.scrollTo(0, 0);
  }

  function avatarSrc(p) {
    var a = p && p.avatar;
    if (!a) return PRESETS[0].src;
    if (a.type === 'upload') return a.data || PRESETS[0].src; // pozele nu se trimit online
    var preset = PRESETS.filter(function (x) { return x.id === a.id; })[0];
    return (preset || PRESETS[0]).src;
  }

  function heroName(p) {
    var a = p && p.avatar;
    if (a && a.type === 'preset') {
      var preset = PRESETS.filter(function (x) { return x.id === a.id; })[0];
      if (preset) return preset.name;
    }
    return 'Eroul tău';
  }

  function fillKid() {
    qsa('.kid-name').forEach(function (el) { el.textContent = profile.name; });
    qsa('.kid-avatar').forEach(function (el) { el.src = avatarSrc(profile); });
  }

  function save() {
    if (preview) return; // previzualizarea profesorului nu se salvează
    if (!Store.saveProfile(profile)) {
      setGuide('Atenție: memoria browserului e plină, progresul nu s-a putut salva. Anunță profesorul.');
    }
  }

  // trimite progresul copilului online; dacă nu e internet, Cloud reîncearcă singur
  function syncProfile() {
    if (preview) return;
    Cloud.queue(profile.name).catch(function () {});
  }

  function starsHtml(n, total) {
    var s = '';
    for (var i = 0; i < (total || 3); i++) s += '<span class="star' + (i < n ? ' on' : '') + '">★</span>';
    return s;
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function formatDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return d.toLocaleDateString('ro-RO', { day: '2-digit', month: 'short' }) + ', ' +
      d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  }

  // ================= Fereastră mesaje =================
  function showModal(o) {
    $('modal').querySelector('.modal-card').className = 'modal-card' + (o.cls ? ' ' + o.cls : '');
    $('modal-art').innerHTML = o.art || '';
    $('modal-title').textContent = o.title || '';
    $('modal-body').innerHTML = o.body || '';
    var actions = $('modal-actions');
    actions.innerHTML = '';
    (o.actions || [{ label: 'Bine' }]).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.cls || 'btn-primary');
      b.textContent = a.label;
      b.addEventListener('click', function () {
        $('modal').hidden = true;
        if (a.onClick) a.onClick();
      });
      actions.appendChild(b);
    });
    $('modal').hidden = false;
    actions.lastChild.focus();
  }

  // ================= Autentificare =================
  function showLogin() {
    stopRun();
    leaveTeacher();
    profile = null;
    Store.setCurrent(null);
    $('login-name').value = '';
    $('login-error').textContent = '';
    var all = Store.loadAll();
    var names = Object.keys(all).sort(function (a, b) {
      return (all[b].lastSeen || '').localeCompare(all[a].lastSeen || '');
    });
    var list = $('known-list');
    list.innerHTML = '';
    names.forEach(function (n) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'known';
      var img = document.createElement('img');
      img.src = avatarSrc(all[n]);
      img.alt = '';
      var span = document.createElement('span');
      span.textContent = n;
      b.appendChild(img);
      b.appendChild(span);
      b.addEventListener('click', function () { login(n); });
      list.appendChild(b);
    });
    $('known-wrap').hidden = !names.length;
    show('screen-login');
  }

  var loggingIn = false;

  function login(name) {
    if (loggingIn) return;
    profile = Store.getOrCreate(name);
    if (!Cloud.enabled) { enterGame(); return; }
    // aducem și progresul de pe alte calculatoare
    setLoggingIn(true);
    Cloud.pull(name).then(function (remote) {
      setLoggingIn(false);
      if (remote) {
        Store.mergeProfile(profile, remote);
        if (remote.worlds && remote.worlds.length) profile.worlds = remote.worlds.slice(); // lumile le deschide profesorul
      }
      enterGame();
    });
  }

  function setLoggingIn(on) {
    loggingIn = on;
    var btn = $('login-form').querySelector('button[type="submit"]');
    btn.disabled = on;
    btn.textContent = on ? 'Se încarcă…' : 'Intră în joc ▶';
  }

  function enterGame() {
    mapWorld = null;
    save();
    Store.setCurrent(profile.name);
    syncProfile();
    fillKid();
    if (!profile.avatar) showAvatar(); else showMap();
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = Store.normalizeName($('login-name').value);
    if (!name) {
      $('login-error').textContent = 'Scrie prenumele, un punct și prima literă a numelui de familie, de exemplu Ana.P';
      return;
    }
    login(name);
  });

  // ================= Alege personajul =================
  var pendingAvatar = null;

  function showAvatar() {
    pendingAvatar = profile.avatar;
    $('avatar-error').textContent = '';
    renderAvatarGrid();
    show('screen-avatar');
  }

  function renderAvatarGrid() {
    var grid = $('avatar-grid');
    grid.innerHTML = '';
    PRESETS.forEach(function (p) {
      grid.appendChild(avatarTile(p.src, p.name, pendingAvatar && pendingAvatar.type === 'preset' && pendingAvatar.id === p.id, function () {
        pendingAvatar = { type: 'preset', id: p.id };
        renderAvatarGrid();
      }));
    });
    var hasUpload = pendingAvatar && pendingAvatar.type === 'upload';
    var up = avatarTile(hasUpload ? pendingAvatar.data : null, hasUpload ? 'Poza mea (schimbă)' : 'Încarcă o poză', hasUpload, function () {
      $('avatar-file').click();
    });
    up.classList.add('upload');
    grid.appendChild(up);
    $('avatar-done').disabled = !pendingAvatar;
  }

  function avatarTile(src, label, selected, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'avatar-tile' + (selected ? ' selected' : '');
    var pic = document.createElement('div');
    pic.className = 'pic';
    if (src) {
      var img = document.createElement('img');
      img.src = src;
      img.alt = '';
      pic.appendChild(img);
    } else {
      pic.textContent = '📷';
    }
    var cap = document.createElement('span');
    cap.textContent = label;
    b.appendChild(pic);
    b.appendChild(cap);
    b.addEventListener('click', onClick);
    return b;
  }

  // Micșorează imaginea în browser ca să încapă în localStorage.
  function resizeImage(file, done, fail) {
    var reader = new FileReader();
    reader.onerror = fail;
    reader.onload = function () {
      var img = new Image();
      img.onerror = fail;
      img.onload = function () {
        var scale = Math.min(AVATAR_PX / img.width, AVATAR_PX / img.height, 1);
        var w = Math.round(img.width * scale), hgt = Math.round(img.height * scale);
        var c = document.createElement('canvas');
        c.width = w;
        c.height = hgt;
        c.getContext('2d').drawImage(img, 0, 0, w, hgt);
        var data = c.toDataURL('image/webp', 0.85);
        if (data.indexOf('data:image/webp') !== 0) data = c.toDataURL('image/png');
        done(data);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  $('avatar-file').addEventListener('change', function (e) {
    var file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      $('avatar-error').textContent = 'Alege o imagine (poză sau desen).';
      return;
    }
    $('avatar-error').textContent = '';
    resizeImage(file, function (data) {
      pendingAvatar = { type: 'upload', data: data };
      renderAvatarGrid();
    }, function () {
      $('avatar-error').textContent = 'Imaginea nu s-a putut deschide. Încearcă alta.';
    });
  });

  $('avatar-done').addEventListener('click', function () {
    profile.avatar = pendingAvatar;
    save();
    syncProfile();
    fillKid();
    showMap();
  });

  // ================= Harta nivelelor =================
  function worldAvailable(id) { return !!worldById(id).available; }

  function levelUnlocked(level) {
    if (!worldAvailable(level.world)) return false;
    if (preview) return true; // profesorul vede toate nivelele
    if (!Store.isWorldUnlocked(profile, level.world)) return false;
    var idx = LEVELS.indexOf(level);
    var prev = LEVELS[idx - 1];
    if (!prev || prev.world !== level.world) return true;
    return !!profile.progress[prev.id];
  }

  // Harta Academiei: Academia sus, apoi un drum prin toate misiunile din carnet (insignele).
  // Misiunile deschise se pot apăsa; cele închise sau încă nefăcute stau în ceață, cu lacăt.
  var COURSE_MISSIONS = 9;
  var STOP_X = [50, 27, 71, 30, 69, 29, 70, 33, 66, 50]; // poziția pe orizontală (%), Academia prima
  var STOP_Y0 = 105, STOP_STEP = 158, FOG_STEP = 112; // misiunile din ceață stau mai strâns
  var DECOR = ['🌳', '⛰️', '🌲', '🌸', '🏡', '🌲', '🌊', '🌻', '⛰️', '🌳'];
  var mapWorld = null; // misiunea deschisă de pe hartă (null = harta Academiei)

  function worldOpen(w) { return !!w && w.available && (!!preview || Store.isWorldUnlocked(profile, w.id)); }
  function worldLevels(w) { return LEVELS.filter(function (l) { return l.world === w.id; }); }

  // Misiunile deschise de profesor între timp: le aducem de pe server cât timp copilul e pe hartă,
  // ca să nu trebuiască să iasă și să intre din nou.
  var WORLDS_REFRESH_MS = 20000;
  var refreshingWorlds = false;
  function refreshWorlds() {
    if (!Cloud.enabled || !profile || preview || refreshingWorlds) return;
    var p = profile;
    refreshingWorlds = true;
    Cloud.pull(p.name).then(function (remote) {
      refreshingWorlds = false;
      if (p !== profile || !remote || !remote.worlds || !remote.worlds.length) return;
      if (remote.worlds.slice().sort().join() === p.worlds.slice().sort().join()) return;
      p.worlds = remote.worlds.slice();
      save();
      if (!$('screen-map').hidden) renderMap();
    }, function () { refreshingWorlds = false; });
  }
  setInterval(function () {
    if (!document.hidden && !$('screen-map').hidden) refreshWorlds();
  }, WORLDS_REFRESH_MS);

  function showMap() {
    renderMap();
    refreshWorlds();
  }

  function renderMap() {
    stopRun();
    fillKid();
    $('map-stars').textContent = Store.totalStars(profile);
    $('preview-bar').hidden = !preview;
    $('map-change-avatar').hidden = !!preview;
    $('map-logout').textContent = preview ? '← Panoul profesorului' : 'Ieșire';
    var box = $('worlds');
    box.innerHTML = '';
    var w = preview ? worldById(preview.world) : (mapWorld ? worldById(mapWorld) : null);
    if (w && !worldOpen(w)) w = null;
    box.classList.toggle('on-map', !w);
    if (w) renderMission(box, w); else renderAcademyMap(box);
    show('screen-map');
  }

  function openMission(id) {
    mapWorld = id;
    showMap();
    window.scrollTo(0, 0);
  }

  function renderAcademyMap(box) {
    var stops = [{ academy: true }];
    var current = null;
    for (var n = 1; n <= COURSE_MISSIONS; n++) {
      var w = WORLDS.filter(function (x) { return x.number === n; })[0];
      var stop = { number: n, world: worldOpen(w) ? w : null };
      if (stop.world) {
        var levels = worldLevels(w);
        stop.done = levels.filter(function (l) { return profile.progress[l.id]; }).length;
        stop.total = levels.length;
        stop.stars = levels.reduce(function (s, l) { return s + ((profile.progress[l.id] || {}).stars || 0); }, 0);
        if (!current && stop.done < stop.total) current = stop;
      }
      stops.push(stop);
    }
    var open = stops.filter(function (x) { return x.world; });
    if (!current) current = open[open.length - 1] || null;
    var lastOpen = stops.indexOf(open[open.length - 1]);
    var reached = current ? stops.indexOf(current) : 0;

    var y = STOP_Y0 - STOP_STEP;
    var pts = stops.map(function (x, i) {
      y += x.academy || x.world ? STOP_STEP + (i === 1 ? 24 : 0) : FOG_STEP; // după Academie, puțin mai mult loc
      return { x: STOP_X[i], y: y };
    });
    var height = y + 110;
    function curve(from, to) {
      var d = 'M' + pts[from].x + ' ' + pts[from].y;
      for (var i = from + 1; i <= to; i++) {
        var a = pts[i - 1], b = pts[i], my = (a.y + b.y) / 2;
        d += ' C' + a.x + ' ' + my + ' ' + b.x + ' ' + my + ' ' + b.x + ' ' + b.y;
      }
      return d;
    }

    var map = document.createElement('div');
    map.className = 'adv-map';
    map.style.height = height + 'px';
    var fogTop = lastOpen >= 0 ? pts[lastOpen].y + 90 : STOP_Y0;
    map.innerHTML =
      '<svg class="adv-path" viewBox="0 0 100 ' + height + '" preserveAspectRatio="none" aria-hidden="true">' +
        '<path class="road" d="' + curve(0, stops.length - 1) + '"/>' +
        '<path class="road-line" d="' + curve(0, stops.length - 1) + '"/>' +
        (reached ? '<path class="road-done" d="' + curve(0, reached) + '"/>' : '') +
      '</svg>' +
      '<div class="adv-fog" style="top:' + fogTop + 'px" aria-hidden="true"></div>';

    stops.forEach(function (x, i) {
      var p = pts[i];
      // decor pe partea cealaltă a drumului
      var deco = document.createElement('span');
      deco.className = 'adv-deco';
      deco.setAttribute('aria-hidden', 'true');
      deco.textContent = DECOR[i % DECOR.length];
      deco.style.left = (p.x < 50 ? Math.min(p.x + 42, 90) : Math.max(p.x - 42, 10)) + '%';
      deco.style.top = (p.y - 30 + (i % 3) * 22) + 'px';
      map.appendChild(deco);

      var el;
      if (x.academy) {
        el = document.createElement('div');
        el.className = 'stop academy';
        el.innerHTML = '<span class="stop-icon"><img src="assets/personaje/bufnita.png" alt=""></span>' +
          '<span class="stop-label"><b>Academia Eroilor Isteți</b><small>Gândește, încearcă, învață!</small></span>';
      } else if (x.world) {
        var w = x.world;
        var complete = x.done === x.total;
        el = document.createElement('button');
        el.type = 'button';
        el.className = 'stop mission' + (complete ? ' complete' : '') + (x === current ? ' current' : '');
        el.style.setProperty('--world', w.color);
        el.innerHTML = '<span class="stop-icon">' + w.icon + (complete ? '<i class="stop-badge" title="Misiune terminată">✓</i>' : '') + '</span>' +
          '<span class="stop-label"><small>' + missionLabel(w) + '</small><b>' + w.name + '</b>' +
          '<span class="stop-stars">★ ' + x.stars + '/' + x.total * 3 + ' · ' + x.done + ' din ' + x.total + '</span></span>';
        if (x === current) {
          var me = document.createElement('img');
          me.className = 'stop-me';
          me.alt = '';
          me.src = avatarSrc(profile);
          el.querySelector('.stop-icon').appendChild(me);
        }
        el.addEventListener('click', function () { openMission(w.id); });
      } else {
        el = document.createElement('div');
        el.className = 'stop fog';
        el.innerHTML = '<span class="stop-icon">🔒</span><span class="stop-label"><small>Misiunea ' + x.number + '</small><b>În curând…</b></span>';
      }
      el.style.left = p.x + '%';
      el.style.top = p.y + 'px';
      map.appendChild(el);
    });
    box.appendChild(map);
  }

  function renderMission(box, w) {
    if (!preview) {
      var back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn btn-ghost mission-back';
      back.textContent = '← Harta Academiei';
      back.addEventListener('click', function () { mapWorld = null; showMap(); });
      box.appendChild(back);
    }
    var levels = worldLevels(w);
    var done = levels.filter(function (l) { return profile.progress[l.id]; }).length;
    var stars = levels.reduce(function (s, l) { return s + ((profile.progress[l.id] || {}).stars || 0); }, 0);
    var sec = document.createElement('section');
    sec.className = 'world';
    sec.style.setProperty('--world', w.color);
    sec.innerHTML =
      '<div class="world-head"><span class="world-icon">' + w.icon + '</span>' +
      '<div class="world-title"><span class="eyebrow">' + missionLabel(w) + '</span><h2>' + w.name + '</h2><p>' + w.intro + '</p></div>' +
      '<div class="world-progress"><div class="wp-top"><span>' + done + ' din ' + levels.length + ' nivele</span>' +
      '<span class="wp-stars">★ ' + stars + '/' + levels.length * 3 + '</span></div>' +
      '<div class="bar"><span style="width:' + Math.round(done / levels.length * 100) + '%"></span></div></div></div>' +
      '<div class="level-grid"></div>';
    var grid = sec.querySelector('.level-grid');
    var current = true;
    levels.forEach(function (l) {
      var unlocked = levelUnlocked(l);
      var prog = profile.progress[l.id];
      var isNext = unlocked && !prog && current;
      if (isNext) current = false;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'level-btn' + (prog ? ' done' : '') + (unlocked ? '' : ' locked') + (isNext ? ' next' : '');
      b.disabled = !unlocked;
      // atelierele inventatorului au numărul lor (1–10), nu poziția din lista nivelelor
      b.innerHTML = '<span class="lvl-num">' + (unlocked ? (l.workshop || levelNo(l)) : '🔒') + '</span>' +
        '<span class="lvl-name">' + l.name + '</span>' +
        (l.icon ? '<span class="lvl-icon" title="Surpriza nivelului">' + l.icon + '</span>' : '') +
        '<span class="lvl-stars">' + starsHtml(prog ? prog.stars : 0) + '</span>' +
        (isNext ? '<span class="lvl-tag">Joacă</span>' : '');
      b.addEventListener('click', function () { if (l.workshop) openAtelier(l.workshop); else if (l.bugFair) openBugFair(); else if (l.cipherFair) openCipherFair(); else openLevel(l); });
      grid.appendChild(b);
    });
    box.appendChild(sec);
    if (w.id === INVENTOR_WORLD) renderInventor(sec);
    if (w.id === BUG_WORLD) renderBugFair(sec);
    if (w.id === CIPHER_WORLD) renderCipherFair(sec);
    if (w.id === STRATEGY_WORLD) renderTournament(sec);
    if (w.id === DUEL_WORLD) renderDuelBadge(sec);
  }

  $('map-change-avatar').addEventListener('click', showAvatar);
  $('map-logout').addEventListener('click', function () {
    if (preview) exitPreview(); else showLogin();
  });

  // ================= Sunete =================
  // Generate direct în browser (Web Audio), fără fișiere audio.
  var audio = null;
  function audioCtx() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audio) audio = new AC();
    if (audio.state === 'suspended') audio.resume();
    return audio;
  }

  // „Bonk” scurt: un ton grav care coboară, plus un mic zgomot de impact.
  function playBump() {
    var ctx = audioCtx();
    if (!ctx) return;
    var t = ctx.currentTime;

    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.22);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.32);

    var len = Math.floor(ctx.sampleRate * 0.08);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var noise = ctx.createBufferSource();
    var lp = ctx.createBiquadFilter();
    var ng = ctx.createGain();
    noise.buffer = buf;
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    ng.gain.value = 0.35;
    noise.connect(lp).connect(ng).connect(ctx.destination);
    noise.start(t);
  }

  function noiseBurst(ctx, t, dur, type, from, to, vol) {
    var len = Math.floor(ctx.sampleRate * dur);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource();
    var f = ctx.createBiquadFilter();
    var g = ctx.createGain();
    src.buffer = buf;
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t);
  }

  // „Ssss” de lavă: zgomot înalt care se stinge încet.
  function playSizzle() {
    var ctx = audioCtx();
    if (!ctx) return;
    noiseBurst(ctx, ctx.currentTime, 0.9, 'highpass', 2500, 5000, 0.25);
  }

  // „Pleosc” în apă: un bloop care urcă, plus stropi.
  function playSplash() {
    var ctx = audioCtx();
    if (!ctx) return;
    var t = ctx.currentTime;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(700, t + 0.15);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.22);
    noiseBurst(ctx, t + 0.05, 0.5, 'bandpass', 1800, 600, 0.3);
  }

  // Sirenă scurtă „ni-no, ni-no” pentru BUG DETECTAT.
  function playSiren() {
    var ctx = audioCtx();
    if (!ctx) return;
    var t = ctx.currentTime;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = 'square';
    for (var i = 0; i < 4; i++) osc.frequency.setValueAtTime(i % 2 ? 660 : 880, t + i * 0.28);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
    g.gain.setValueAtTime(0.12, t + 1.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.12);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 1.15);
  }

  // ================= Joc =================
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function setGuide(text, mood) {
    var g = $('guide-text');
    g.textContent = text;
    g.className = 'bubble' + (mood ? ' ' + mood : '');
  }

  function openLevel(level) {
    stopRun();
    stopTraces();
    var saved = profile.drafts[level.id] || (profile.progress[level.id] || {}).program || [];
    // programele salvate cu blocuri care nu mai sunt în nivel (de ex. rotirile scoase) nu se mai încarcă
    if (Object.keys(Engine.usedTypes(saved)).some(function (t) { return level.blocks.indexOf(t) < 0; })) saved = [];
    // la fel și cele cu întrebări „Dacă” vechi (de ex. „Dacă e drum”), care nu mai sunt în nivel
    if (badConds(saved, level.conds || [])) saved = [];
    // Misiunea 5: programul cu gândaci îl primește copilul de fiecare dată de la capăt
    if (level.buggy) saved = Engine.fromCompact(level.buggy);
    // desenul dictat cu runda 1: întâi o singură instrucțiune vagă (până când nivelul e terminat o dată)
    var round = level.round1 && !profile.progress[level.id] && !(profile.round1Done || {})[level.id] && !preview ? 1 : 2;
    game = { level: level, mapIndex: 0, map: null, editor: null, run: null, round: round, solved: {}, lastVariant: null, forceVariant: null, pack: savedPack(level),
      stones: savedStones(level), duel: newDuel(level) };
    mapWorld = level.world; // „← Hartă” din joc te duce înapoi la misiunea nivelului
    var world = worldById(level.world);
    // invențiile (Misiunea 6): numele le-a scris un copil, așa că merg doar prin textContent
    $('game-title').textContent = level.titleText ? level.titleText : level.invention
      ? (level.fair ? 'Târgul clasei · ' : 'Atelierul ' + level.workshop + ' · ') + level.name
      : 'Nivelul ' + levelNo(level) + ' · ' + level.name;
    $('game-back').textContent = level.invention && !level.fair ? '← Atelier' : '← Nivele';
    document.documentElement.style.setProperty('--world', world.color);
    var first = LEVELS.filter(function (l) { return l.world === level.world; })[0] === level;
    setGuide((first ? world.intro + ' ' : '') + levelHint());
    $('btn-solution').hidden = !preview || !level.solution; // invențiile nu au soluție gata făcută

    setPythonVisible(false); // la fiecare nivel codul Python pornește ascuns
    makeEditor(round === 1 ? [level.round1] : level.blocks, round === 1 ? 1 : level.maxBlocks, round === 1 ? [] : saved);
    show('screen-game'); // întâi afișăm ecranul, ca tabla să-și poată măsura lățimea
    loadMap(0);
    document.querySelector('.game').classList.remove('hunting', 'planting', 'duel-prep');
    $('duel').hidden = true;
    $('duel-strip').hidden = true;
    if (level.buggy) startHunt(Bugs.bugIds(game.editor.getProgram(), level.bugs));
    if (level.duel) showDuelPrep(); // Misiunea 9: întâi urmele Vulpii, apoi cursa
  }

  function badConds(list, conds) {
    return (list || []).some(function (n) {
      if ((n.type === 'if' || n.type === 'ifElse') && conds.indexOf(n.cond) < 0) return true;
      return badConds(n.body, conds) || badConds(n.else, conds);
    });
  }

  function levelHint() {
    return game.round === 1 || !game.level.hint2 ? game.level.hint : game.level.hint2;
  }

  function makeEditor(blocks, maxBlocks, program) {
    var level = game.level;
    // elemente noi la fiecare nivel, ca să nu se adune ascultătorii editorului anterior
    ['workspace', 'palette'].forEach(function (id) {
      var old = $(id);
      var fresh = old.cloneNode(false);
      fresh.classList.remove('locked'); // editorul nou pornește deblocat, chiar dacă cel vechi era blocat (vânătoare, rulare)
      old.parentNode.replaceChild(fresh, old);
    });
    game.editor = Editor.create({
      workspace: $('workspace'),
      palette: $('palette'),
      blocks: blocks,
      maxBlocks: maxBlocks,
      conds: level.conds || [],
      program: clone(program),
      onChange: function (prog) {
        if (game.round !== 1) {
          profile.drafts[level.id] = clone(prog);
          save();
        }
        if (!game.run) resetHero();
      },
      onRender: function (n, max, prog) {
        game.bugId = null; // programul s-a schimbat, marcajul greșelii nu mai e valabil
        updateCount(n, max);
        renderPython(prog);
      },
      onSelect: function (id) {
        game.selId = id;
        markPython('sel', id, true);
      },
      onLimit: function () {
        setGuide('Ai folosit toate blocurile. Poți scrie programul mai scurt?', 'warn');
        var c = $('block-count');
        c.classList.remove('shake');
        void c.offsetWidth;
        c.classList.add('shake');
      }
    });
    $('workspace').addEventListener('click', huntTap, true); // Misiunea 5: copilul arată gândacul
  }

  // ---------- Codul Python ----------
  function setPythonVisible(on) {
    $('py-panel').hidden = !on;
    $('btn-python').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('btn-python').classList.toggle('on', on);
    document.querySelector('.game').classList.toggle('with-py', on);
    if (on && game && game.editor) renderPython(game.editor.getProgram());
  }

  // harta curentă: de unde pornește personajul, încotro privește, unde e comoara
  function pythonContext() {
    if (!game || !game.map) return null;
    var m = mapDef();
    return { map: game.map, grid: m.grid, variants: m.variants, dir: game.dir, blocks: game.level.blocks, pack: game.level.pack ? game.pack : null };
  }

  function renderPython(prog) {
    if ($('py-panel').hidden || !game || !game.map) return;
    $('py-code').innerHTML = Python.toHtml(prog, pythonContext());
    markPythonError(game.bugId);
    markPython('sel', game.selId, false);
  }

  // blocul cu id-ul dat, căutat și în interiorul buclelor
  function findBlock(list, id) {
    for (var i = 0; i < (list || []).length; i++) {
      var n = list[i];
      if (n.id === id) return n;
      var inner = findBlock(n.body, id) || findBlock(n.else, id);
      if (inner) return inner;
    }
    return null;
  }

  // cea mai apropiată buclă care conține blocul dat; blocul însuși dacă nu e într-o buclă
  function innerLoop(list, id, loopId) {
    for (var i = 0; i < (list || []).length; i++) {
      var n = list[i];
      if (n.id === id) return loopId || id;
      if (!n.body) continue;
      var found = innerLoop(n.body, id, n.id) || innerLoop(n.else, id, n.id);
      if (found) return found;
    }
    return null;
  }

  function blockIds(node, out) {
    out.push(node.id);
    (node.body || []).concat(node.else || []).forEach(function (n) { blockIds(n, out); });
    return out;
  }

  function markPythonError(id) { markPython('err', id, true); }

  // marchează în Python liniile unui bloc; o buclă se marchează cu tot cu liniile din interiorul ei
  function markPython(cls, id, scroll) {
    if ($('py-panel').hidden) return;
    qsa('#py-code .py-line.' + cls).forEach(function (l) { l.classList.remove(cls); });
    var node = id && findBlock(game.editor.getProgram(), id);
    if (!node) return;
    var lines = [];
    blockIds(node, []).forEach(function (bid) {
      lines = lines.concat(qsa('#py-code .py-line[data-id="' + bid + '"]'));
    });
    lines.forEach(function (l) { l.classList.add(cls); });
    if (scroll && lines[0]) scrollInside($('py-code').parentNode, lines[0]);
  }

  // derulează doar caseta de cod, nu toată pagina, ca tabla să rămână la vedere
  function scrollInside(box, el) {
    var top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    var bottom = top + el.offsetHeight;
    if (top < box.scrollTop + 8) box.scrollTo({ top: top - 8, behavior: 'smooth' });
    else if (bottom > box.scrollTop + box.clientHeight - 8) box.scrollTo({ top: bottom - box.clientHeight + 8, behavior: 'smooth' });
  }

  // pe ecran lat, cu Python deschis: aducem programul și codul în fereastră când pornește rularea
  function showCodeWhileRunning() {
    if ($('py-panel').hidden || window.innerWidth <= 960) return;
    var panel = $('py-panel').getBoundingClientRect();
    if (panel.bottom <= window.innerHeight) return;
    var head = document.querySelector('.program-box').getBoundingClientRect();
    window.scrollBy({ top: head.top - 78, behavior: 'smooth' });
  }

  function highlightPython(id) {
    if ($('py-panel').hidden) return;
    qsa('#py-code .py-line.running').forEach(function (l) { l.classList.remove('running'); });
    if (!id) return;
    var lines = qsa('#py-code .py-line[data-id="' + id + '"]');
    lines.forEach(function (l) { l.classList.add('running'); });
    if (lines[0]) scrollInside($('py-code').parentNode, lines[0]);
  }

  $('btn-python').addEventListener('click', function () { setPythonVisible($('py-panel').hidden); });

  $('py-copy').addEventListener('click', function () {
    var btn = $('py-copy');
    var text = Python.toText(game.editor.getProgram(), pythonContext());
    var done = function () { btn.textContent = 'Copiat ✓'; setTimeout(function () { btn.textContent = 'Copiază'; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { btn.textContent = 'Nu s-a putut copia'; });
    }
  });

  // arătăm doar câte blocuri are programul, fără limită sau țintă, ca să nu dăm soluția
  // câte blocuri a folosit copilul și, dacă nivelul are o limită, câte mai are
  function updateCount(n, max) {
    var c = $('block-count');
    c.classList.toggle('almost', !!max && n === max - 1);
    c.classList.toggle('full', !!max && n >= max);
    if (!max) {
      c.innerHTML = 'Blocuri: <b>' + n + '</b>';
      c.title = '';
      return;
    }
    var pips = '';
    for (var i = 0; i < max; i++) pips += '<i' + (i < n ? ' class="used"' : '') + '></i>';
    c.innerHTML = 'Blocuri: <b>' + n + '</b> din ' + max + '<span class="pips" aria-hidden="true">' + pips + '</span>';
    var left = Math.max(max - n, 0);
    c.title = left ? 'Mai poți pune ' + left + (left === 1 ? ' bloc' : ' blocuri') : 'Ai folosit toate blocurile';
  }

  function renderMapTabs() {
    var tabs = $('map-tabs');
    var maps = game.level.maps;
    tabs.hidden = maps.length < 2;
    tabs.innerHTML = maps.map(function (m, i) {
      return '<span class="map-tab' + (i === game.mapIndex ? ' on' : '') + '">Harta ' + (i + 1) + '</span>';
    }).join('');
  }

  function loadMap(i) {
    game.mapIndex = i;
    var m = game.level.maps[i];
    useVariant(m.variants ? m.variants[0] : undefined);
    game.dir = m.dir;
    renderMapTabs();
    renderBoard();
    if (game.editor) renderPython(game.editor.getProgram());
  }

  // aceeași hartă, cu altceva sub căsuțele „?” (fără variante, harta e cea din levels.js)
  function useVariant(v) {
    var m = mapDef();
    game.map = Engine.parseGrid(m.grid, v, m);
    game.map.dictation = !!game.level.dictation;
  }

  // La fiecare rulare se alege altă variantă, ca programul să aibă nevoie de „Dacă”.
  function pickVariant() {
    var list = game.level.maps[game.mapIndex].variants;
    if (!list) return;
    var v = game.forceVariant;
    game.forceVariant = null;
    if (!v) {
      var rest = list.filter(function (x) { return x !== game.lastVariant; });
      v = rest[Math.floor(Math.random() * rest.length)];
    }
    game.lastVariant = v;
    useVariant(v);
    game.tilesDirty = true; // tabla se redesenează cu noua variantă
  }

  // o variantă pe care programul ar ajunge la comoară (deci a picat doar din cauza a ce era sub „?”)
  function luckyVariant(prog) {
    var m = mapDef();
    if (!m.variants || game.map.dictation || game.map.drawing) return null;
    return m.variants.filter(function (v) {
      return Engine.runToEnd(prog, Engine.parseGrid(m.grid, v, m), m.dir).won;
    })[0] || null;
  }

  // prima variantă pe care programul n-ar ajunge la comoară; așa nu se câștigă din noroc
  function unluckyVariant(prog) {
    var m = mapDef();
    return (m.variants || []).filter(function (v) {
      return !Engine.runToEnd(prog, Engine.parseGrid(m.grid, v, m), m.dir).won;
    })[0] || null;
  }

  function cellSize() {
    var wrap = $('board-wrap');
    var w = wrap.clientWidth - 20; // minus marginea interioară a tablei
    var maxH = Math.max(220, window.innerHeight * 0.52);
    return Math.max(24, Math.floor(Math.min(w / game.map.cols, maxH / game.map.rows, 68)));
  }

  // obstacolele de pe hartă (vezi levels.js)
  var CELL_CLASS = { P: ' rock', L: ' lava', A: ' water', B: ' bridge', D: ' ink', E: ' ink ink2', Q: ' pot',
    K: ' key', U: ' gate', M: ' coin', O: ' portal', I: ' ice', C: ' crumbly', F: ' treasure fake',
    N: ' npc', W: ' npc', G: ' npc guard', R: ' broken',
    Y: ' npc guard', Z: ' npc', J: ' npc', '4': ' npc', '5': ' npc', '6': ' npc',
    X: ' door', H: ' door archive', '1': ' door red', '2': ' door blue', '3': ' door notes', d: ' dark', '%': ' bushes',
    '>': ' push', '<': ' push', '^': ' push', v: ' push', '*': ' letter', '=': ' wordgate', s: ' sand', m: ' mud', '+': ' charger', e: ' grape' };
  // ce se vede pe pătrățelele cu surprize
  var TILE_HTML = {
    K: '<span class="tile">🔑</span>', M: '<span class="tile">🪙</span>', O: '<span class="tile">🌀</span>',
    Q: '<span class="tile">🪣</span>', U: '<span class="tile">🔒</span>', R: '<span class="tile">🕳️</span>',
    F: '<img src="assets/comoara.svg" alt="Comoara?"><span class="eyes">👀</span>',
    '>': '<span class="tile arrow" style="--rot:0deg">➜</span>', v: '<span class="tile arrow" style="--rot:90deg">➜</span>',
    '<': '<span class="tile arrow" style="--rot:180deg">➜</span>', '^': '<span class="tile arrow" style="--rot:-90deg">➜</span>',
    X: '<span class="tile">🚪</span>', H: '<span class="tile">🗄️</span>', '1': '<span class="tile">🚪</span>',
    '2': '<span class="tile">🚪</span>', '3': '<span class="tile">🏡</span>', '%': '<span class="tile">🌿</span>',
    '+': '<span class="tile">🔋</span>', e: '<span class="tile">🍇</span>'
  };
  // obiectele pe care detectivul le pune în rucsac (Misiunea 4)
  Object.keys(Engine.ITEMS).forEach(function (ch) {
    CELL_CLASS[ch] = ' item';
    TILE_HTML[ch] = '<span class="tile">' + Engine.ITEM_INFO[Engine.ITEMS[ch]].icon + '</span>';
  });

  function renderBoard() {
    var map = game.map;
    var size = cellSize();
    game.cell = size;
    var board = $('board');
    board.innerHTML = '';
    fillBoard(board, map, size, game.level.colors).id = 'hero';
    drawNpcs();
    drawFox();
    renderEnvelope();
    renderCipher();
    renderPacker();
    resetHero();
  }

  function npcAt(r, c) {
    return (game.level.npcs || []).filter(function (n) { return n.at[0] === r && n.at[1] === c; })[0] || null;
  }

  // personajele nivelului stau pe căsuțele lor de pe hartă
  function drawNpcs() {
    qsa('#board .cell.npc').forEach(function (cell) {
      var rc = cell.dataset.rc.split(',').map(Number);
      var n = npcAt(rc[0], rc[1]);
      // la invenții, personajul vine de la un copil: doar figurile din listă, puse ca text
      var who = n ? n.who : '🧑';
      if (game.level.invention && !Workshop.NPC_WHO.some(function (x) { return x.who === who; })) who = '🧑';
      var tile = document.createElement('span');
      tile.className = 'tile';
      tile.textContent = who;
      cell.innerHTML = '';
      cell.appendChild(tile);
      if (n) cell.title = n.name;
    });
  }

  // „ceața”: căsuțele „?” se văd abia când eroul ajunge lângă ele
  function fogBoard() {
    qsa('#board .fog').forEach(function (f) { f.remove(); });
    if (game.map.fog) { // Misiunea 7: ceață peste toată harta; se vede doar startul, comoara, literele și porțile
      for (var r = 0; r < game.map.rows; r++) {
        for (var c = 0; c < game.map.cols; c++) {
          var ch = game.map.cells[r][c], k = r + ',' + c;
          if (ch === 'T' || ch === '*' || ch === '=' || (r === game.map.start.r && c === game.map.start.c)) continue;
          if (game.map.clear.indexOf(k) >= 0) continue; // căsuțe pe care nivelul le lasă la vedere prin ceață
          var mist = document.createElement('span');
          mist.className = 'fog mist';
          mist.setAttribute('aria-hidden', 'true');
          if (!game.map.hidden[k]) cellEl(r, c).appendChild(mist);
        }
      }
    }
    Object.keys(game.map.hidden || {}).forEach(function (k) {
      var rc = k.split(',').map(Number);
      var cell = cellEl(rc[0], rc[1]);
      if (!cell) return;
      var f = document.createElement('span');
      f.className = 'fog';
      f.textContent = '?';
      cell.appendChild(f);
    });
  }

  function revealAround(r, c) {
    [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d, i) {
      var cell = cellEl(r + d[0], c + d[1]);
      var f = cell && cell.querySelector(i ? '.fog:not(.mist)' : '.fog');
      if (!f) return;
      f.classList.add('gone');
      setTimeout(function () { f.remove(); }, 300);
    });
  }

  // pătrățelele hărții și eroul; folosită și de tabla mică din dosarele detectivului
  function fillBoard(board, map, size, colors) {
    board.style.setProperty('--cell', size + 'px');
    board.style.gridTemplateColumns = 'repeat(' + map.cols + ', var(--cell))';
    board.classList.toggle('drawing', !!map.drawing);
    board.classList.toggle('terrain', !!map.energy);
    colors = colors || [];
    board.style.setProperty('--ink1', colors[0] || 'var(--world)');
    board.style.setProperty('--ink2', colors[1] || '#3b82f6');
    for (var r = 0; r < map.rows; r++) {
      for (var c = 0; c < map.cols; c++) {
        var ch = map.cells[r][c];
        var cell = document.createElement('div');
        // la desenul dictat modelul nu se vede pe foaie, doar în plic
        var cls = (ch === 'D' || ch === 'E') && map.dictation ? '' : CELL_CLASS[ch] || '';
        cell.className = 'cell ' + (ch === '#' ? 'wall w' + ((r * 7 + c * 3) % 3) : 'path' + cls);
        cell.dataset.rc = r + ',' + c;
        if (ch === 'L' || ch === 'A') cell.style.setProperty('--d', -((r * 5 + c * 3) % 7) * 0.3 + 's');
        if (ch === 'T') {
          cell.classList.add('treasure');
          cell.innerHTML = '<img src="assets/comoara.svg" alt="Comoara">';
        }
        if (TILE_HTML[ch]) cell.innerHTML = TILE_HTML[ch];
        if (ch === '*') cell.innerHTML = '<span class="tile ltr">' + esc(map.letterAt[r + ',' + c] || '?') + '</span>';
        if (ch === '=') cell.innerHTML = '<span class="tile">🚪</span>';
        if (map.start && r === map.start.r && c === map.start.c) cell.classList.add('start');
        board.appendChild(cell);
      }
    }
    if (!map.start) return null; // hărțile de probă ale Vulpii n-au erou
    var hero = document.createElement('div');
    hero.className = 'hero';
    hero.innerHTML = '<div class="hero-arrow"></div><div class="hero-body"><img alt=""></div>';
    hero.querySelector('img').src = avatarSrc(profile);
    board.appendChild(hero);
    return hero;
  }

  function placeHero(r, c, dir, instant) {
    var hero = $('hero');
    if (!hero) return;
    if (instant) hero.style.transition = 'none';
    hero.style.transform = 'translate(' + c * game.cell + 'px,' + r * game.cell + 'px)';
    hero.querySelector('.hero-arrow').style.transform = 'rotate(' + dir * 90 + 'deg)';
    hero.classList.toggle('face-left', dir === 3);
    if (instant) { void hero.offsetWidth; hero.style.transition = ''; }
    game.heroDir = dir;
  }

  function resetHero() {
    // cheile, monedele, porțile și podurile își revin la începutul fiecărei rulări
    if (game.tilesDirty) { game.tilesDirty = false; renderBoard(); return; }
    clearTimeout(game.fallTimer);
    qsa('#board .trail, #board .bumped, #board .splash, #board .stray, #board .orig, #board .missing, #board .extra').forEach(function (c) {
      c.classList.remove('trail', 'c2', 'bumped', 'splash', 'stray', 'orig', 'missing', 'extra');
    });
    qsa('#board .doodle, #board .robot-say').forEach(function (d) { d.remove(); });
    $('envelope').classList.remove('opened');
    var hero = $('hero');
    if (hero) hero.classList.remove('tired', 'bump', 'happy', 'fall', 'fall-lava', 'fall-water', 'fall-hole', 'fall-mimic', 'fall-broken', 'pen2');
    placeHero(game.map.start.r, game.map.start.c, game.dir, true);
    markTrail(game.map.start.r, game.map.start.c);
    resetFox();
    fogBoard();
    renderBackpack(game.map.pack); // rucsacul se golește la fiecare rulare (la Misiunea 8 rămân uneltele alese)
    renderBattery(game.map.energy);
  }

  // ---------- Rucsacul detectivului (Misiunea 4) ----------
  function hasBackpack() {
    return !!(game && ((game.level.conds && game.level.conds.length) || Object.keys(game.map.letterAt || {}).length));
  }

  function renderBackpack(bag, fresh, letters) {
    var el = $('backpack');
    if (!el) return;
    el.hidden = !hasBackpack();
    if (el.hidden) return;
    letters = letters || [];
    var html = '<span class="bp-title"><span aria-hidden="true">🎒</span> Rucsac</span><span class="bp-items">';
    if (!bag.length && !letters.length) html += '<span class="bp-empty">gol</span>';
    letters.forEach(function (ch, i) {
      html += '<span class="bp-item bp-letter' + (fresh && i === letters.length - 1 ? ' pop' : '') + '">' + esc(ch) + '</span>';
    });
    bag.forEach(function (it, i) {
      var info = Engine.ITEM_INFO[it] || { icon: '❔', ro: it };
      html += '<span class="bp-item' + (fresh && i === bag.length - 1 ? ' pop' : '') + '" title="' + info.ro + '">' + info.icon + '</span>';
    });
    el.innerHTML = html + '</span>';
  }

  function shakeBackpack() {
    var el = $('backpack');
    if (!el || el.hidden) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  function markTrail(r, c, color) {
    var cell = document.querySelector('#board [data-rc="' + r + ',' + c + '"]');
    if (!cell) return;
    cell.classList.add('trail');
    cell.classList.toggle('c2', color === 2); // desenat după găleata de vopsea
  }

  function speed() {
    var on = document.querySelector('#speed .on');
    return Number(on ? on.dataset.ms : 380);
  }

  function setRunning(on) {
    game.editor.setEnabled(!on);
    $('btn-clear').disabled = on;
    document.querySelector('.game').classList.toggle('running', on);
    qsa('#packer button').forEach(function (b) { b.disabled = on; });
  }

  function startRun() {
    var prog = game.editor.getProgram();
    if (!prog.length) {
      setGuide('Programul e gol. Atinge comenzile din stânga ca să le pui în program.', 'warn');
      return false;
    }
    pickVariant();
    resetHero();
    revealAround(game.map.start.r, game.map.start.c);
    game.bugId = null;
    game.selId = null;
    game.editor.select(null);
    markPython('sel', null);
    game.editor.markError(null);
    markPythonError(null);
    var st = Engine.newState(game.map, game.dir);
    game.run = { st: st, gen: Engine.run(prog, st), timer: null, auto: false };
    $('hero').style.setProperty('--speed', Math.min(speed() * 0.85, 420) + 'ms');
    setRunning(true);
    showCodeWhileRunning();
    setGuide('Urmărește blocul evidențiat: asta face ' + heroName(profile) + ' acum.');
    return true;
  }

  function stopRun() {
    if (game && game.run) {
      clearTimeout(game.run.timer);
      game.run = null;
      game.editor.highlight(null);
      game.editor.loopLeft(null);
      highlightPython(null);
      setRunning(false);
    }
  }

  function stepOnce() {
    var run = game.run;
    if (!run) return;
    var res = run.gen.next();
    if (res.done) { finishRun(); return; }
    var ev = res.value;
    var st = run.st;
    if (ev.cost) renderBattery(st.energy, ev.charge ? 'up' : ev.kind === 'tired' ? 'empty' : '');
    run.lastId = ev.id;
    game.editor.highlight(ev.id);
    highlightPython(ev.id);
    if (ev.kind === 'move' || ev.kind === 'win' || ev.kind === 'slide') {
      placeHero(st.r, st.c, st.dir);
      markTrail(st.r, st.c, st.color);
      tileEffects(ev);
      if (ev.item || ev.trade || ev.letter || ev.wordGate !== undefined) renderBackpack(st.bag, !!(ev.item || ev.trade || ev.letter), st.letters);
      revealAround(st.r, st.c);
    } else if (ev.kind === 'teleport') {
      teleportHero(ev, st);
      revealAround(st.r, st.c);
    } else if (ev.kind === 'fix') {
      repairBridge(ev);
    } else if (ev.kind === 'noTarget') {
      playBump();
    } else if (ev.kind === 'noTool') {
      playBump();
      shakeBackpack();
      shakeEl($('packer'));
      var who = cellEl(ev.r, ev.c);
      if (who) { who.classList.remove('shake'); void who.offsetWidth; who.classList.add('shake'); }
    } else if (ev.kind === 'turn') {
      placeHero(st.r, st.c, st.dir);
    } else if (ev.kind === 'check' && ev.left !== undefined) {
      game.editor.loopLeft(ev.id, ev.left); // numărul buclei scade la fiecare repetare
    } else if (ev.kind === 'check' && ev.result !== undefined) {
      game.editor.flash(ev.id, ev.result ? 'check-yes' : 'check-no');
    } else if (ev.kind === 'bump') {
      placeHero(st.r, st.c, st.dir);
      bumpHero(ev);
      revealAround(ev.r, ev.c); // în ceață afli că acolo e zid
      if (Engine.REQ[st.bumped] || st.bumped === '=') shakeBackpack();
      if (Engine.REQ[st.bumped]) shakeEl($('packer'));
    } else if (ev.kind === 'fall') {
      placeHero(st.r, st.c, st.dir);
      tileEffects(ev);
      fallHero(ev.hazard, st.r, st.c);
    } else if (ev.kind === 'stray') {
      placeHero(st.r, st.c, st.dir);
      strayHero(st.r, st.c);
    } else if (ev.kind === 'fox') {
      foxMoved(ev);
    } else if (ev.kind === 'tired') {
      playBump();
      $('hero').classList.add('tired');
    } else if (ev.kind === 'vague') {
      vagueRobot(ev.what);
    }
    if (st.won || st.failed) {
      clearTimeout(run.timer);
      run.timer = setTimeout(finishRun, ev.kind === 'win' ? speed() + 150 : speed());
      return;
    }
    // un personaj: programul așteaptă până când copilul răspunde
    if (ev.meet || ev.kind === 'talk') {
      var at = ev.kind === 'talk' ? ev : st;
      run.paused = true;
      clearTimeout(run.timer);
      run.timer = setTimeout(function () { meet(at.r, at.c, run); }, speed());
      return;
    }
    // verificările buclelor trec mai repede decât pașii, ca să nu plictisească; alunecarea e mai rapidă
    var wait = ev.kind === 'slide' ? speed() * 0.6 : ev.kind !== 'check' ? speed() : speed() * (ev.result === undefined ? 0.3 : 0.7);
    // Misiunea 9: Vulpea mută imediat după erou, și la „Pas cu pas”
    var foxNext = game.map.fox && ev.kind !== 'fox' && ev.kind !== 'check';
    if (game.map.fox && ev.kind !== 'check') wait = speed() * (foxNext ? 0.4 : 0.75);
    if (run.auto || foxNext) run.timer = setTimeout(stepOnce, wait);
  }

  function repairBridge(ev) {
    var el = cellEl(ev.r, ev.c);
    game.tilesDirty = true;
    playDing(660);
    if (!el) return;
    el.classList.remove('broken');
    el.classList.add('bridge');
    el.innerHTML = '';
  }

  // Eroul a ajuns la un personaj: întrebare sau dosar, apoi programul continuă de unde a rămas.
  function meet(r, c, run) {
    if (!game || game.run !== run) return;
    var key = r + ',' + c;
    var npc = npcAt(r, c) || {};
    function goOn() {
      if (!game || game.run !== run) return;
      game.solved[key] = true;
      show('screen-game');
      window.dispatchEvent(new Event('resize')); // tabla n-a putut măsura cât timp era ascunsă
      var el = cellEl(r, c);
      if (el) el.classList.add('taken');
      game.tilesDirty = true;
      playDing(880);
      if (npc.suspect) setGuide(npc.who + ' ' + npc.say + ' ' + npc.clue, 'good');
      else if (npc.clue) setGuide(npc.who + ' ' + npc.clue, 'good');
      run.paused = false;
      if (run.auto || game.map.fox) run.timer = setTimeout(stepOnce, speed());
    }
    var dosar = npc.dosar && CHALLENGES.filter(function (x) { return x.id === npc.dosar; })[0];
    if (game.solved[key] || (dosar && profile.progress[dosar.id])) goOn();
    else if (dosar) openChallenge(dosar, npc, goOn);
    else if (npc.task) openQuestion(npc, goOn);
    else goOn();
  }

  function bumpHero(ev) {
    playBump();
    var hero = $('hero');
    hero.style.setProperty('--bx', Engine.DC[game.run.st.dir] * game.cell * 0.28 + 'px');
    hero.style.setProperty('--by', Engine.DR[game.run.st.dir] * game.cell * 0.28 + 'px');
    hero.classList.remove('bump');
    void hero.offsetWidth;
    hero.classList.add('bump');
    var cell = document.querySelector('#board [data-rc="' + ev.r + ',' + ev.c + '"]');
    if (cell) cell.classList.add('bumped');
  }

  // eroul calcă în lavă sau în apă: se scufundă, cu sfârâit sau plescăit
  // surprizele de pe hartă: cheia și moneda dispar, poarta se deschide, podul se prăbușește...
  function tileEffects(ev) {
    var el = cellEl(ev.r, ev.c);
    if (ev.key || ev.coin) {
      game.tilesDirty = true;
      if (el) { el.classList.add('taken'); }
      playDing(ev.coin ? 1320 : 880);
    }
    if (ev.wordGate !== undefined) playDing(1100);
    if (ev.gate || ev.door) {
      game.tilesDirty = true;
      if (el) el.classList.add('open');
      playDing(660);
    }
    if (ev.item) {
      game.tilesDirty = true;
      if (el) el.classList.add('taken');
      playDing(990);
    }
    if (ev.crumble) {
      game.tilesDirty = true;
      var old = cellEl(ev.crumble.r, ev.crumble.c);
      if (old) old.classList.add('crumbled');
    }
    if (ev.charge) {
      game.tilesDirty = true;
      if (el) el.classList.add('taken');
      playDing(1200);
    }
    if (ev.paint) $('hero').classList.add('pen2');
    if (ev.locked) {
      if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
      setGuide('Comoara e încuiată! 🔒 Mai sunt monede de adunat.', 'warn');
    }
  }

  function teleportHero(ev, st) {
    [cellEl(ev.from.r, ev.from.c), cellEl(ev.r, ev.c)].forEach(function (el) {
      if (!el) return;
      el.classList.remove('zap');
      void el.offsetWidth;
      el.classList.add('zap');
    });
    playDing(990);
    placeHero(st.r, st.c, st.dir, true);
    markTrail(st.r, st.c, st.color);
  }

  function playDing(freq) {
    var ctx = audioCtx();
    if (!ctx) return;
    var t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.32);
  }

  function fallHero(hazard, r, c) {
    var hero = $('hero');
    clearTimeout(game.fallTimer);
    game.fallTimer = setTimeout(function () {
      if (hazard === 'lava') playSizzle(); else if (hazard === 'water' || hazard === 'broken') playSplash(); else playBump();
      hero.classList.add('fall', 'fall-' + hazard);
      var cell = document.querySelector('#board [data-rc="' + r + ',' + c + '"]');
      if (cell) cell.classList.add('splash');
    }, speed() * 0.6);
  }

  // robotul desenator a ieșit din model: mâzgălește hârtia
  function strayHero(r, c) {
    playBump();
    var cell = document.querySelector('#board [data-rc="' + r + ',' + c + '"]');
    if (cell) cell.classList.add('stray');
  }

  // ---------- Robotul desenator (Misiunea 1) ----------
  function cellEl(r, c) { return document.querySelector('#board [data-rc="' + r + ',' + c + '"]'); }

  // pătrățelele modelului (inclusiv startul), ca listă
  function modelCells() {
    var out = [];
    game.map.cells.forEach(function (row, r) { row.forEach(function (ch, c) { if (Engine.INK[ch]) out.push({ r: r, c: c }); }); });
    return out;
  }

  // un desen făcut de robot peste foaie, la (r, c), de mărimea a w × h pătrățele
  function doodle(cls, r, c, html, w, h) {
    var d = document.createElement('div');
    d.className = 'doodle ' + cls;
    d.style.left = 'calc(var(--pad) + ' + c * game.cell + 'px)';
    d.style.top = 'calc(var(--pad) + ' + r * game.cell + 'px)';
    d.style.width = (w || 1) * game.cell + 'px';
    d.style.height = (h || 1) * game.cell + 'px';
    if (html) d.innerHTML = html;
    $('board').appendChild(d);
    return d;
  }

  function robotSay(text, below) {
    var say = doodle('robot-say', game.run ? game.run.st.r : game.map.start.r, game.run ? game.run.st.c : game.map.start.c);
    say.className = 'robot-say' + (below ? ' below' : '');
    say.style.width = say.style.height = '';
    say.textContent = text;
  }

  var VAGUE_OWLS = [ // „o bufniță”: alt mâzgălit de fiecare dată
    ['D...D', 'DDDDD', 'D.D.D', 'DDDDD'],
    ['.DDD.', 'D...D', '.DDD.'],
    ['DD', 'D.', 'DD']
  ];
  var VAGUE_HOUSES = [ // „o casă cu ușă și soare”: de fiecare dată robotul desenează alta
    ['.D.', 'DDD', 'D.D', 'D.D', 'DDD'],
    ['DDDDD', 'D...D', 'DDDDD'],
    ['DD', 'DD'],
    ['..D..', '.DDD.', 'DDDDD', 'D...D', 'D...D', 'DDDDD']
  ];

  // robotul execută ad literam instrucțiunea vagă
  function vagueRobot(what) {
    playBump();
    var cells = modelCells();
    var top = cells.reduce(function (a, b) { return b.r < a.r ? b : a; });
    if (what === 'vSquare') {
      doodle('tiny-square', 1, 1); // un pătrat minuscul, într-un colț
      robotSay('AM DESENAT UN PĂTRAT.');
    } else if (what === 'vRoof') {
      robotSay('CE ESTE UN ACOPERIȘ?');
    } else if (what === 'vDoor') {
      doodle('door', Math.max(top.r - 1, 1), top.c, '🚪'); // ușa... deasupra casei
      robotSay('AM PUS O UȘĂ.', true); // sub robot, ca să se vadă ușa de deasupra
    } else if (what === 'vHouse' || what === 'vOwl') {
      var shapes = what === 'vOwl' ? VAGUE_OWLS : VAGUE_HOUSES;
      var house = shapes[Math.floor(Math.random() * shapes.length)];
      var maxR = game.map.rows - 1 - house.length, maxC = game.map.cols - 1 - house[0].length;
      var r0 = 1 + Math.floor(Math.random() * Math.max(maxR, 1)), c0 = 1 + Math.floor(Math.random() * Math.max(maxC, 1));
      house.forEach(function (row, i) {
        row.split('').forEach(function (ch, j) {
          var el = ch === 'D' && cellEl(r0 + i, c0 + j);
          if (el) el.classList.add('trail');
        });
      });
      if (what === 'vHouse') doodle('sun', 1, game.map.cols - 2, '☀️');
      robotSay(what === 'vOwl' ? 'AM DESENAT O BUFNIȚĂ.' : 'AM DESENAT O CASĂ CU UȘĂ ȘI SOARE.', true);
    }
  }

  function vagueResult(what) {
    if (what === 'vHouse' || what === 'vOwl') {
      var thing = what === 'vOwl' ? 'o bufniță' : 'o casă';
      // runda 1 a desenului dictat: comparăm cu originalul, apoi trecem la runda 2
      setTimeout(function () {
        if (!game || game.run) return;
        modelCells().forEach(function (p) { var el = cellEl(p.r, p.c); if (el) el.classList.add('orig'); });
        $('envelope').classList.add('opened');
        setGuide('Am scos desenul din plic: robotul a desenat ' + thing + ', dar nu pe cea din plic!', 'bad');
        showModal({
          art: '<div class="modal-chest modal-emoji" aria-hidden="true">🤖</div>',
          title: 'Runda 1: alt desen!',
          body: '<p>Ai dat o instrucțiune vagă, iar robotul a desenat ' + thing + ' oarecare. Data viitoare ar desena alta! ' +
            'Ca să iasă exact desenul din plic, trebuie să-i spui pas cu pas.</p>',
          actions: [{ label: 'Runda 2: pas cu pas ▶', cls: 'btn-primary', onClick: startRound2 }]
        });
      }, 900);
      return;
    }
    var why = {
      vSquare: 'Robotul a desenat un pătrat minuscul, într-un colț. Nu i-ai spus cât de mare e pătratul și unde să-l deseneze!',
      vRoof: 'Robotul nu știe ce e un acoperiș. El înțelege doar săgețile.',
      vDoor: 'Robotul a pus ușa... deasupra casei! Nu i-ai spus unde.'
    }[what];
    setGuide('🤖 Robotul face exact ce îi spui, nu ce ai vrut să spui. Folosește instrucțiuni precise!', 'bad');
    var level = game.level;
    setTimeout(function () {
      if (!game || game.run || game.level !== level) return;
      var p = document.createElement('p');
      p.textContent = why;
      showModal({
        art: '<div class="modal-chest modal-emoji" aria-hidden="true">🤖</div>',
        title: 'Exact ce i-ai spus!',
        body: p.outerHTML + '<p class="bug-hint">Dă-i robotului instrucțiuni precise, pas cu pas.</p>',
        actions: [{ label: 'Bine', cls: 'btn-primary' }]
      });
    }, 1200);
  }

  function startRound2() {
    if (!game) return;
    game.round = 2;
    // Runda 1 (instrucțiunea vagă) se joacă o singură dată: la revenire copilul primește direct săgețile
    if (!profile.round1Done) profile.round1Done = {};
    profile.round1Done[game.level.id] = true;
    save();
    var saved = profile.drafts[game.level.id] || [];
    makeEditor(game.level.blocks, game.level.maxBlocks, saved);
    resetHero();
    setGuide(levelHint());
  }

  // desenul dictat: originalul din plic peste desenul robotului (ce lipsește și ce e în plus)
  function revealOriginal(st) {
    $('envelope').classList.add('opened');
    modelCells().forEach(function (p) { var el = cellEl(p.r, p.c); if (el) el.classList.add('orig'); });
    (st.missing || []).forEach(function (p) { var el = cellEl(p.r, p.c); if (el) el.classList.add('missing'); });
    (st.extraCells || []).forEach(function (p) { var el = cellEl(p.r, p.c); if (el) el.classList.add('extra'); });
  }

  function mismatchText(st) {
    var parts = [];
    var m = (st.missing || []).length, x = (st.extraCells || []).length;
    if (m) parts.push(m === 1 ? 'lipsește un pătrățel' : 'lipsesc ' + m + ' pătrățele');
    if (x) parts.push(x === 1 ? 'un pătrățel e în plus' : m ? x + ' sunt în plus' : x + ' pătrățele sunt în plus');
    return parts.join(', iar ');
  }

  // plicul cu desenul secret (doar la desenul dictat)
  function renderEnvelope() {
    var env = $('envelope');
    env.hidden = !game.map.dictation;
    var colors = game.level.colors || [];
    env.style.setProperty('--ink1', colors[0] || 'var(--world)');
    env.style.setProperty('--ink2', colors[1] || '#3b82f6');
    if (env.hidden) return;
    var map = game.map;
    var mini = env.querySelector('.env-grid');
    mini.style.gridTemplateColumns = 'repeat(' + (map.cols - 2) + ', 1fr)';
    mini.innerHTML = '';
    for (var r = 1; r < map.rows - 1; r++) {
      for (var c = 1; c < map.cols - 1; c++) {
        var i = document.createElement('i');
        if (map.cells[r][c] === 'D') i.className = 'on';
        if (map.cells[r][c] === 'E') i.className = 'on on2';
        if (map.cells[r][c] === 'Q') i.className = 'pot';
        if (map.cells[r][c] === 'P') i.className = 'blot';
        if (r === map.start.r && c === map.start.c) i.className = 'on start';
        mini.appendChild(i);
      }
    }
  }

  // ---------- Misiunea 7 · Scrisoarea cifrată și roata criptografului ----------
  var ARROW_ICON = { up: '⬆️', down: '⬇️', left: '⬅️', right: '➡️' };
  var OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
  function renderCipher() {
    var box = $('cipher'), c = game.level.cipher;
    box.hidden = !c;
    if (!c) return;
    var hasWords = !!(c.words && c.words.length); // roata ajută doar la parolele cu Cifrul lui Cezar
    var html = '<div class="ci-head"><b>📜 Scrisoarea Bufniței</b>' +
      (hasWords ? '<button type="button" class="btn btn-soft ci-wheel">🎡 Roata</button>' : '') + '</div>';
    if (c.message) {
      html += '<div class="ci-msg" aria-label="Drumul cifrat">' + c.message.map(function (t) {
        return '<span class="ci-tok' + (t === '🌀' ? ' portal' : '') + '">' + esc(t) + '</span>';
      }).join('') + '</div>';
    }
    if (c.key) {
      html += '<div class="ci-key"><small>Cheia' + (c.mirror ? ' (după 🌀 fiecare simbol înseamnă direcția opusă)' : '') + ':</small>' +
        Object.keys(c.key).map(function (sym) {
          var hidden = (c.hide || []).indexOf(sym) >= 0;
          return '<span class="ci-pair' + (hidden ? ' torn' : '') + '">' + sym + ' = ' + (hidden ? '❔' : ARROW_ICON[c.key[sym]]) + '</span>';
        }).join('') +
        (c.message && c.message.indexOf('🌀') >= 0 ? '<span class="ci-pair">🌀 = aici treci prin portal (nu e o comandă)</span>' : '') +
        (c.message && c.message.indexOf('❓') >= 0 ? '<span class="ci-pair">❓ = aici calci pe o literă ascunsă (A sau E). De aici, drumul trece prin una dintre porți, până la comoară.</span>' : '') + '</div>';
    }
    (c.words || []).forEach(function (w) {
      html += '<div class="ci-word"><small>' + esc(w.label || 'Parola porții') + ':</small> <b>' + esc(w.text) + '</b> <small>' +
        (w.shift === null ? 'Câți pași au fugit literele? Întreabă martorul.' : 'Fiecare literă a fugit ' + (w.shift === 1 ? 'un pas' : w.shift + ' pași') + '.') + '</small></div>';
    });
    box.innerHTML = html;
    if (hasWords) box.querySelector('.ci-wheel').addEventListener('click', openWheel);
  }

  // Roata: cercul mare (literele scrisorii) stă pe loc, cercul mic se rotește cu săgețile.
  // Roata nu descifrează singură: copilul caută litera pe cercul mare și citește ce e dedesubt.
  function openWheel() {
    var A = Engine.ALPHABET, n = A.length, shift = 0;
    function ring(radius, cls) {
      var out = '';
      for (var i = 0; i < n; i++) {
        var ang = i * 360 / n;
        out += '<text class="' + cls + '" transform="rotate(' + ang + ') translate(0,' + (-radius) + ')" text-anchor="middle" dominant-baseline="middle">' + A.charAt(i) + '</text>';
      }
      return out;
    }
    var svg = '<svg class="wheel" viewBox="-160 -160 320 320" aria-label="Roata criptografului">' +
      '<circle r="155" class="w-outer"/><circle r="112" class="w-inner"/>' +
      '<g>' + ring(134, 'w-big') + '</g><g class="w-turn">' + ring(92, 'w-small') + '</g>' +
      '<circle r="62" class="w-hub"/><text class="w-steps" text-anchor="middle" dominant-baseline="middle">0</text></svg>';
    showModal({ cls: 'modal-wheel', title: 'Roata criptografului 🎡',
      body: '<p>Rotește cercul mic. Caută litera din scrisoare pe cercul mare și citește ce e sub ea.</p>' +
        ((game.level.cipher || {}).words || []).map(function (w) {
          return '<p class="w-word"><small>' + esc(w.label || 'Parola porții') + ':</small> <b>' + esc(w.text) + '</b></p>';
        }).join('') + svg +
        '<div class="w-ctrl"><button type="button" class="btn btn-soft w-left" aria-label="Un pas mai puțin">⟲ −1</button><span class="w-label">Literele se întorc <b class="w-n">0</b> pași</span><button type="button" class="btn btn-soft w-right" aria-label="Un pas mai mult">+1 ⟳</button></div>',
      actions: [{ label: 'Gata', cls: 'btn-primary' }] });
    var body = $('modal-body'), turn = body.querySelector('.w-turn'), steps = body.querySelector('.w-steps');
    function draw() {
      turn.setAttribute('transform', 'rotate(' + (shift * 360 / n) + ')');
      steps.textContent = shift;
      body.querySelector('.w-n').textContent = shift;
    }
    // rotit spre dreapta cu k pași: sub fiecare literă a scrisorii stă litera cu k pași înaintea ei în alfabet
    body.querySelector('.w-left').addEventListener('click', function () { shift = (shift + n - 1) % n; draw(); });
    body.querySelector('.w-right').addEventListener('click', function () { shift = (shift + 1) % n; draw(); });
    draw();
  }

  // cum îi spune Bufnița eroului, după misiunea nivelului (detectiv, vânător, criptograf)
  function heroTitle() {
    var w = game && game.level ? game.level.world : null;
    if (w === 5) return { call: 'vânătorule', noun: 'Un vânător de bug-uri', icon: '🐞', like: 'un adevărat vânător de bug-uri' };
    if (w === 7) return { call: 'criptografule', noun: 'Un criptograf', icon: '🔐', like: 'un adevărat criptograf' };
    if (w === DUEL_WORLD) return { call: 'recrutule', noun: 'Un erou al minții', icon: '🦊', like: 'un adevărat erou al minții' };
    if (w === STRATEGY_WORLD) return { call: 'strategule', noun: 'Un strateg', icon: '♟️', like: 'un adevărat strateg' };
    return { call: 'detective', noun: 'Un detectiv', icon: '🔍', like: 'un adevărat detectiv' };
  }

  function finishRun() {
    var run = game.run;
    if (!run) return;
    var st = run.st;
    game.run = null;
    setRunning(false);
    if (game.map.dictation && !st.failed && !st.won) {
      Engine.judge(st);
      revealOriginal(st); // scoatem originalul din plic și îl punem peste desenul robotului
    }
    game.editor.highlight(null);
    game.editor.loopLeft(null);
    highlightPython(null);

    if (st.won) {
      // lăsăm programul să se încheie (fără alți pași), ca să aflăm dacă mai avea ceva de făcut
      while (!run.gen.next().done) { /* doar marchează st.extra */ }
      $('hero').classList.add('happy');
      var prog = game.editor.getProgram();
      var unlucky = unluckyVariant(prog);
      if (unlucky) {
        var luck = game.level.invention
          ? 'Un inventator nu se bazează pe noroc! 💡 Căsuțele „?” pot ascunde și altceva, iar programul trebuie să meargă oricum.'
          : heroTitle().noun + ' nu se bazează pe noroc! ' + heroTitle().icon + ' Căsuțele „?” pot ascunde și altceva.';
        setGuide(luck, 'warn');
        game.forceVariant = unlucky;
        setTimeout(function () {
          if (!game || game.run) return;
          if (startRun()) { setGuide(luck, 'warn'); game.run.auto = true; game.run.luck = true; stepOnce(); }
        }, 1800);
        return;
      }
      if (game.mapIndex < game.level.maps.length - 1) {
        setGuide('Bravo! Acum încercăm același program pe harta ' + (game.mapIndex + 2) + '...', 'good');
        setTimeout(function () {
          if (!game || game.run) return;
          loadMap(game.mapIndex + 1);
          if (startRun()) { game.run.auto = true; stepOnce(); }
        }, 1100);
        return;
      }
      if (game.level.bugPlant) { plantStart(); return; }
      if (game.level.fairBug) { bugFairWon(game.level); return; }
      if (game.level.cipherPlant) { cipherPlantDone(); return; }
      if (game.level.fairCipher) { cipherAskWord(game.level); return; }
      if (game.level.beetle && !game.bitten) { beetleBites(st); return; }
      if (game.level.invention) inventionWon(); else levelWon(st);
      return;
    }
    // în Misiunea 2 copilul urmărește personajul și își dă seama singur unde a greșit;
    // de la Misiunea 3 încolo, programele sunt mai lungi, așa că „Caut greșeala” îl duce la bloc.
    // În Misiunea 3 arătăm doar bucla în care e greșeala; pasul exact îl găsește copilul.
    var mission = worldById(game.level.world).number;
    var bugId = mission >= 3 ? run.lastId : null;
    if (mission === 3 && bugId) bugId = innerLoop(game.editor.getProgram(), bugId) || bugId;
    var why;
    if (st.failed === 'vague') {
      vagueResult(st.vague);
      return;
    }
    if (st.failed === 'fox') {
      why = 'Vulpea a ajuns prima la comoară.';
      setGuide(why + ' Numerele arată pașii ei. Găsești un plan mai rapid?', 'bad');
    } else if (st.failed === 'energy') {
      why = 'Bateria lui ' + heroName(profile) + ' s-a golit înainte de comoară.';
      setGuide(why + ' Compară încă o dată drumurile.', 'bad');
    } else if (st.failed === 'noTarget') {
      why = st.noTarget === 'talk' ? 'Nu e nimeni aici cu care să vorbești.' : 'Nu e nimic de reparat aici.';
      setGuide(why + ' Privește ce e lângă erou.', 'bad');
    } else if (st.failed === 'noTool') {
      var tool = Engine.ITEM_INFO[st.noTool] || { icon: '', ro: '' };
      why = st.noTool === 'badge' ? 'Paznicul a vrut să vadă insigna, dar ' + heroName(profile) + ' n-o avea în rucsac.'
        : heroName(profile) + ' nu avea ' + tool.ro + ' în rucsac.';
      setGuide((st.noTool === 'badge' ? 'Paznicul vrea să vadă insigna 🪪, dar nu e în rucsac!'
        : 'Fără ' + tool.ro + ' ' + tool.icon + ' nu poți repara podul!') + ' Uită-te ce ai în rucsac și la blocurile tale.', 'bad');
    } else if (st.failed === 'bump' && BAG_BUMP[st.bumped]) {
      why = heroName(profile) + ' nu a putut trece: ' + BAG_BUMP[st.bumped][0] + '.';
      setGuide('Stai! ' + BAG_BUMP[st.bumped][1] + ' Uită-te ce ai în rucsac și la blocurile tale.', 'bad');
    } else if (st.failed === 'bump' && st.bumped === '=') {
      var have = st.letters.length ? st.letters.join(' ') : 'nicio literă';
      why = 'În rucsac ai: ' + have + '. Poarta nu se deschide.';
      setGuide('În rucsac ai: ' + have + '. Poarta nu se deschide. 🚪 Folosește roata 🎡 și „Pas cu pas”.', 'bad');
    } else if (st.failed === 'bump' && st.bumped === 'G') {
      why = 'Paznicul nu l-a lăsat pe ' + heroName(profile) + ' să treacă.';
      setGuide('Stai! Paznicul nu te lasă să treci așa. Uită-te la blocurile pe care le ai.', 'bad');
    } else if (st.failed === 'hazard' && st.hazard === 'broken') {
      why = heroName(profile) + ' a căzut prin podul rupt.';
      setGuide('Pleosc! Podul e rupt. Uită-te la blocurile pe care le ai.', 'bad');
    } else if (st.failed === 'bump') {
      var what = st.bumped === 'P' ? (game.map.drawing ? 'o pată de cerneală' : 'un bolovan') : st.bumped === 'U' ? 'poarta încuiată' : 'zid';
      why = heroName(profile) + ' s-a lovit de ' + what + '.';
      setGuide('Au! ' + heroName(profile) + ' s-a lovit de ' + what + '. Schimbă programul și încearcă din nou.', 'bad');
    } else if (st.failed === 'hazard' && st.hazard === 'mimic') {
      why = 'Comoara falsă l-a mușcat pe ' + heroName(profile) + '!';
      setGuide('Hap! Comoara era falsă! 👀 Cea adevărată nu are ochi. Încearcă din nou.', 'bad');
    } else if (st.failed === 'hazard' && st.hazard === 'hole') {
      why = heroName(profile) + ' a călcat pe un pod prăbușit.';
      setGuide('Trosc! Podul se prăbușise deja. Pe un pod șubred poți trece o singură dată.', 'bad');
    } else if (st.failed === 'hazard' && st.hazard === 'water' && game.level.pack) {
      why = heroName(profile) + ' a căzut în apă: nu avea barca în rucsac.';
      setGuide('Pleosc! Fără barcă 🛶 nu poți trece apa.', 'bad');
    } else if (st.failed === 'hazard') {
      var where = st.hazard === 'lava' ? 'în lavă' : 'în apă';
      why = heroName(profile) + ' a călcat ' + where + '.';
      setGuide((st.hazard === 'lava' ? 'Au, frige! ' : 'Pleosc! ') + heroName(profile) + ' a călcat ' + where +
        '. Găsește un drum care ocolește obstacolele.', 'bad');
    } else if (st.failed === 'stray' && st.wrongColor) {
      why = heroName(profile) + ' a desenat linia cu altă culoare.';
      setGuide('Hopa! Linia asta trebuia desenată cu cealaltă culoare. Gândește-te când trece robotul prin găleata de vopsea.', 'bad');
    } else if (st.failed === 'stray') {
      why = heroName(profile) + ' a desenat în afara modelului.';
      setGuide('Hopa! ' + heroName(profile) + ' a ieșit din linia punctată și a stricat desenul. Robotul face exact ce îi spui!', 'bad');
    } else if (st.failed === 'limit') {
      why = 'Programul nu se mai termina, așa că l-am oprit.';
      setGuide('Programul pare că nu se mai termină, așa că l-am oprit. Verifică ce se întâmplă în bucle.', 'bad');
    } else if (game.map.dictation) {
      why = 'Desenul robotului nu seamănă cu cel din plic: ' + mismatchText(st) + '.';
      setGuide('Am scos desenul din plic și l-am pus peste desenul robotului. Uite unde diferă! Schimbă programul și încearcă din nou.', 'bad');
    } else if (game.map.drawing) {
      why = 'Programul s-a terminat, dar desenul nu e gata.';
      setGuide('Programul s-a terminat, dar desenul nu e gata. Mai adaugă comenzi!', 'warn');
    } else if (st.coinsLeft > 0 && st.r === game.map.treasure.r && st.c === game.map.treasure.c) {
      why = 'Comoara e încuiată: mai sunt monede de adunat.';
      setGuide('Comoara e încuiată! 🔒 Adună toate monedele, apoi vino înapoi.', 'warn');
    } else {
      why = 'Programul s-a terminat, dar ' + heroName(profile) + ' n-a ajuns la comoară.';
      setGuide('Programul s-a terminat, dar comoara e încă departe. Mai adaugă comenzi!', 'warn');
    }
    // lăsăm întâi copilul să vadă unde s-a oprit personajul, apoi pornește girofarul
    var level = game.level;
    // programul merge doar pentru unele variante ale „?”: îi spunem asta, nu „BUG DETECTAT”
    if (!run.luck && luckyVariant(game.editor.getProgram())) run.luck = true;
    if (run.luck) setGuide('Sub căsuțele „?” a fost altceva de data asta, iar programul nu a mers. ' + why, 'bad');
    setTimeout(function () {
      if (!game || game.run || game.level !== level) return;
      if (run.luck) showLuck(why, bugId); else if (st.failed === 'fox') showFoxWon(st.fox.n); else if (st.failed === 'energy') showTired(why); else showBug(why, bugId);
    }, st.failed === 'hazard' ? 1100 : 500);
  }

  // ce oprește detectivul (Misiunea 4): [motivul scurt, explicația pentru copil]; numesc unealta, nu pașii
  var BAG_BUMP = {
    X: ['ușa e încuiată', 'Ușa e încuiată 🔒 și se deschide doar cu cheia 🔑.'],
    H: ['arhiva e încuiată', 'Arhiva e încuiată 🔒. Ai nevoie de cheie 🔑 și de lanternă 🔦.'],
    '1': ['ușa roșie e încuiată', 'Ușa roșie se deschide doar cu cheia roșie 🔴.'],
    '2': ['ușa albastră e încuiată', 'Ușa albastră se deschide doar cu cheia albastră 🔵.'],
    '3': ['poarta grădinii e încuiată', 'Poarta grădinii se deschide doar cu 3 bilete 📜.'],
    d: ['e prea întuneric', 'E prea întuneric aici! Fără lanternă 🔦 nu vezi pe unde mergi.'],
    '%': ['tufișurile sunt prea dese', 'Tufișurile sunt prea dese. Fără hartă 🗺️ nu găsești cărarea.'],
    Z: ['martorul nu l-a lăsat', 'Martorul nu vede fără lupă 🔍, așa că nu te lasă să treci.'],
    '4': ['Cioara nu l-a lăsat', 'Suspectul nu te lasă să treci fără o dovadă.'],
    '5': ['Pisica nu l-a lăsat', 'Suspectul nu te lasă să treci fără o dovadă.'],
    '6': ['Veverița nu l-a lăsat', 'Suspectul nu te lasă să treci fără o dovadă.'],
    Y: ['paznicul nu l-a lăsat', 'Paznicul nu te lasă să treci așa, pe lângă el.']
  };

  // programul a mers prima dată doar din noroc: la reluare, „?” a ascuns altceva
  function showLuck(why, bugId) {
    var p = document.createElement('p');
    p.textContent = why;
    showModal({
      art: '<div class="modal-chest modal-emoji" aria-hidden="true">❓</div>',
      title: 'Căsuța „?” a ascuns altceva!',
      body: '<p>Programul tău merge doar uneori: depinde ce e sub căsuțele „?”. De data asta sub „?” era altceva:</p>' + p.outerHTML +
        '<p class="bug-hint">Un program bun merge orice ar fi sub „?”. Uită-te pe hartă ce s-a schimbat și folosește blocurile „Dacă”.</p>',
      actions: [{ label: 'Mă uit pe hartă 🔍', cls: 'btn-primary', onClick: function () {
        if (!bugId || !game) return;
        game.bugId = bugId;
        game.editor.markError(bugId);
        markPythonError(bugId);
      } }]
    });
  }

  // Misiunea 8: programul e corect, dar planul e prea scump; nu e un bug, deci nu pornim girofarul
  function showTired(why) {
    var p = document.createElement('p');
    p.textContent = why;
    showModal({
      art: '<div class="modal-chest modal-emoji" aria-hidden="true">🪫</div>',
      title: 'Bateria s-a golit!',
      body: p.outerHTML + '<p class="bug-hint">Nu e un bug: planul consumă prea multă energie. Uită-te cât costă fiecare pătrățel' +
        (game.level.pack ? ' și ce ai pus în rucsac' : '') + '.</p>',
      actions: [{ label: 'Schimb planul ♟️', cls: 'btn-primary' }]
    });
  }

  function showBug(why, bugId) {
    playSiren();
    var p = document.createElement('p');
    p.textContent = why;
    showModal({
      cls: 'modal-bug',
      art: '<div class="beacon" aria-hidden="true"><div class="beacon-beam"></div>' +
        '<div class="beacon-dome"></div><div class="beacon-base"></div></div>',
      title: 'BUG DETECTAT!',
      body: p.outerHTML + '<p class="bug-hint">' + (game.level.pack ? 'Uită-te în program și la ce ai pus în rucsac!' : 'Caută greșeala în program și repar-o!') + '</p>',
      actions: [{ label: 'Caut greșeala 🔍', cls: 'btn-danger', onClick: function () {
        if (!bugId || !game) return;
        game.bugId = bugId;
        game.editor.markError(bugId);
        markPythonError(bugId);
      } }]
    });
  }

  function levelWon(st) {
    var level = game.level;
    var prog = game.editor.getProgram();
    var blocks = Engine.countBlocks(prog);
    var stars = blocks <= level.optimal ? 3 : (blocks <= level.optimal + 2 ? 2 : 1);
    // Misiunea 5: stelele vin din vânătoare (3 = gândacul prins din prima, 2 = cu Lanterna)
    var hunted = !!(level.buggy || level.beetle);
    if (hunted) stars = game.lantern ? 2 : 3;
    // programul mai avea pași după final (repetări sau blocuri în plus): nu e perfect
    // Misiunea 8: stelele vin doar din energia rămasă, iar în „blocks” salvăm energia consumată (mai puțin = mai bine)
    var start = level.best ? game.map.energy : 0, left = start ? energyLeft(prog) : 0;
    if (start) {
      stars = left >= level.best ? 3 : left >= level.best - 2 ? 2 : 1;
      blocks = start - left;
    }
    var extra = !hunted && !start && !!(st && st.extra);
    if (extra) stars = Math.min(stars, 2);
    var wasDone = !!profile.progress[level.id];
    var before = wasDone ? start - profile.progress[level.id].blocks : null;
    Store.recordWin(profile, level.id, stars, blocks, clone(prog));
    save();
    syncProfile();
    var drawing = !!game.map.drawing;
    setGuide(game.map.dictation ? 'Desenul robotului e identic cu cel din plic! 🎨' : drawing ? 'Desenul e gata! 🎨' : 'Ai găsit comoara! 🎉', 'good');
    if (game.map.dictation) revealOriginal(st);

    var idx = LEVELS.indexOf(level);
    var next = LEVELS[idx + 1];
    var body = '<div class="big-stars">' + starsHtml(stars) + '</div>';
    var finale = level.finale;
    if (finale && typeof finale === 'object') { // Marele caz: finalul depinde de indiciul din rucsac
      var bag = (st && st.bag) || [];
      var clue = Object.keys(finale).filter(function (k) { return bag.indexOf(k) >= 0; })[0];
      finale = clue ? finale[clue] : 'Cazul e închis, detectivule! Perna Bufniței se întoarce acasă.';
    }
    if (finale) body += '<p class="world-done">' + finale + '</p>';
    if (game.duel) body += duelResult(level);
    if (hunted) {
      body += game.lantern
        ? '<p>Ai prins gândacul cu ajutorul Lanternei 🔦. Data viitoare încearcă să-l găsești din prima, doar urmărind programul cu degetul!</p>'
        : '<p>Vânătoare perfectă: ai prins gândacul din prima! 🐞</p>';
    } else if (start) {
      body += energyResult(level, left, before, stars);
    } else if (extra) {
      body += '<p>Ai ajuns, dar programul mai avea pași de făcut după aceea (repetări sau blocuri în plus). ' +
        'Poți lua 3 stele cu un program care se oprește exact la final. Încerci?</p>';
    } else if (stars < 3) {
      body += '<p>Ai folosit ' + blocks + ' blocuri. Poți lua 3 stele cu un program mai scurt. Încerci?</p>';
    } else {
      body += '<p>Program perfect, cu doar ' + blocks + ' blocuri!</p>';
    }
    var actions = [{ label: 'Mai încerc', cls: 'btn-ghost', onClick: resetHero },
      { label: 'Nivele', cls: 'btn-ghost', onClick: showMap }];

    var mission = missionLabel(worldById(level.world));
    if (next && next.world !== level.world &&
        (preview || !worldAvailable(next.world) || !Store.isWorldUnlocked(profile, next.world))) {
      body += '<p class="world-done">Ai terminat ' + mission + '! Ești un adevărat Erou Isteț! 🏆</p>';
    } else if (next) {
      actions.push({ label: 'Nivelul următor ▶', cls: 'btn-primary', onClick: function () { openLevel(next); } });
    } else {
      body += '<p class="world-done">Ai terminat toate nivelele! Ești un adevărat Erou Isteț! 🏆</p>';
    }
    showModal({
      art: drawing ? '<div class="modal-chest modal-emoji" aria-hidden="true">🎨</div>' : '<img src="assets/comoara.svg" alt="" class="modal-chest">',
      title: wasDone ? 'Bravo, din nou!' : (drawing ? 'Desenul e gata!' : 'Comoara e a ta!'),
      body: body,
      actions: actions
    });
  }

  // ================= Misiunea 5 · Vânătorii de bug-uri =================
  // game.hunt = { bugs: [[id, ...], ...], found: [...] } cât timp copilul caută gândacii: editorul e blocat,
  // „Pornește” nu merge, iar atingerea unui bloc îl verifică. O greșeală aprinde Lanterna (2 stele).
  function startHunt(bugs, text) {
    if (!bugs.length) return;
    game.hunt = { bugs: bugs, found: bugs.map(function () { return false; }) };
    game.editor.setEnabled(false);
    document.querySelector('.game').classList.add('hunting');
    // indiciul nivelului (ce fel de gândac e) rămâne în față, apoi regula vânătorii
    var hint = !text && game.level.buggy && game.level.hint ? game.level.hint + ' ' : '';
    setGuide(text || ('🐞 ' + hint + (bugs.length > 1 ? 'Sunt ' + bugs.length + ' gândăcei' : 'E un gândăcel') +
      ' în program: atinge cartonașul unde robotul o ia razna. ' +
      '„Pornește” merge abia după ce ' + (bugs.length > 1 ? 'îi prinzi' : 'îl prinzi') + '!'), 'warn');
  }

  function endHunt() {
    game.hunt = null;
    game.editor.setEnabled(true);
    document.querySelector('.game').classList.remove('hunting');
  }

  function huntBlocked() {
    setGuide('Stai! Un vânător nu pornește robotul la noroc. 🔍 Întâi atinge cartonașul unde stă gândacul.', 'warn');
    var w = $('workspace');
    w.classList.remove('shake');
    void w.offsetWidth;
    w.classList.add('shake');
  }

  function huntTap(e) {
    if (game && game.plant && !game.run) { // Târgul gândăcilor: copilul alege unde mușcă gândacul lui
      var pb = e.target.closest('.blk[data-id]');
      if (!pb) return;
      e.stopPropagation();
      e.preventDefault();
      plantMenu(pb.dataset.id);
      return;
    }
    var h = game && game.hunt;
    if (!h || game.run) return;
    var blk = e.target.closest('.blk[data-id]');
    if (!blk) return;
    e.stopPropagation();
    e.preventDefault();
    var id = blk.dataset.id;
    var i = h.bugs.findIndex(function (ids, k) { return !h.found[k] && ids.indexOf(id) >= 0; });
    if (i >= 0) {
      h.found[i] = true;
      playDing(880);
      blk.classList.add('caught');
      var left = h.found.filter(function (x) { return !x; }).length;
      if (left) {
        setGuide('Prins! 🐞 Mai ' + (left === 1 ? 'e un gândăcel' : 'sunt ' + left + ' gândăcei') + ' în program. Caută mai departe!', 'good');
        return;
      }
      endHunt();
      setGuide('Ai prins ' + (h.bugs.length > 1 ? 'toți gândăceii' : 'gândacul') + '! 🎉 Acum pune cartonașele bune ' +
        'în locul lor și pornește programul, ca să vezi dacă a mers.', 'good');
      return;
    }
    // greșit: Lanterna rulează programul pas cu pas, pe o hartă unde chiar greșește
    game.lantern = true;
    game.editor.flash(id, 'check-no');
    playBump();
    endHunt();
    setGuide('Nu acolo! Aprind Lanterna 🔦: urmărește robotul pas cu pas, până o ia razna.', 'warn');
    game.forceVariant = Bugs.failingVariant(game.editor.getProgram(), game.level) || null;
    var level = game.level;
    setTimeout(function () {
      if (!game || game.run || game.level !== level) return;
      if (startRun()) {
        setGuide('Lanterna 🔦: urmărește blocul evidențiat. Unde o ia robotul razna?', 'warn');
        game.run.auto = true;
        stepOnce();
      }
    }, 1200);
  }

  // după prima victorie, gândacul (sau Regina) strică pe ascuns programul copilului
  function beetleBites(st) {
    var level = game.level, b = level.beetle;
    game.bitten = true;
    var r = Bugs.bite(game.editor.getProgram(), level, b.kinds, b.n);
    if (!r) { levelWon(st); return; } // programul e prea mic ca să aibă unde se ascunde
    var who = b.queen ? 'Regina gândăcilor' : 'Un gândac';
    showModal({
      cls: 'modal-bug',
      art: '<div class="modal-chest modal-emoji beetle-in" aria-hidden="true">' + (b.queen ? '👑' : '🐞') + '</div>',
      title: who + ' a intrat în program!',
      body: '<p>Ai ajuns la comoară, dar ' + (b.queen ? 'Regina' : 'gândacul') + ' s-a strecurat în programul tău și a stricat pe ascuns ' +
        (b.n > 1 ? b.n + ' cartonașe' : 'un cartonaș') + '.</p><p class="bug-hint">Găsește-' + (b.n > 1 ? 'i' : 'l') +
        ' fără să pornești robotul!</p>',
      actions: [{ label: 'La vânătoare! 🔍', cls: 'btn-danger', onClick: function () {
        if (!game || game.level !== level) return;
        resetHero();
        game.editor.setProgram(r.program);
        startHunt(r.bugs);
      } }]
    });
  }

  // ---------- Târgul gândăcilor (nivelul 50) ----------
  // Copilul alege o hartă dintre nivelele rezolvate ale misiunii, scrie un program care merge, apoi îl
  // strică el, ca un gândac (1–2 mușcături alese din meniu). Îl trimite profesorului (Cloud.inventions,
  // workshop 50); după aprobare, colegii îl vânează pe ecranul misiunii. Numele e scris liber: de aceea aprobarea.
  var BUG_WORLD = 5, BUG_FAIR_ID = 50, BUG_MAX = 2;
  var BUG_STATUS = {
    pending: 'Gândacul tău așteaptă aprobarea profesorului ⏳',
    approved: 'Aprobat! Gândacul tău e la târgul clasei 🎪',
    rejected: 'Profesorul te roagă să mai faci un gândac. Intră din nou la Târgul gândăcilor.',
    unsent: 'Gândacul n-a ajuns la profesor: e nevoie de internet. Fă-l din nou când ești conectat.'
  };
  var ARROW_TEXT = { up: '⬆️ Sus', down: '⬇️ Jos', left: '⬅️ Stânga', right: '➡️ Dreapta' };

  function bugState() {
    if (!profile.bugFairSolved) profile.bugFairSolved = []; // gândacii colegilor prinși (id-uri)
  }

  function bugBaseLevel(id) {
    return LEVELS.filter(function (l) { return l.id === id && l.world === BUG_WORLD && !l.bugFair; })[0] || null;
  }

  // un nivel făcut din harta altui nivel al misiunii (pentru gândacul copilului sau al unui coleg)
  function bugLevel(base, extra) {
    var lvl = { world: BUG_WORLD, name: base.name, icon: '🎪', blocks: base.blocks, conds: base.conds,
      maps: base.maps, npcs: base.npcs, optimal: null, maxBlocks: null };
    Object.keys(extra).forEach(function (k) { lvl[k] = extra[k]; });
    return lvl;
  }

  function openBugFair() {
    var done = LEVELS.filter(function (l) { return l.world === BUG_WORLD && !l.bugFair && (preview || profile.progress[l.id]); });
    if (!done.length) {
      showModal({ title: 'Târgul gândăcilor 🎪', body: '<p>Întâi termină măcar un nivel al misiunii: harta gândacului tău o alegi dintre ele.</p>' });
      return;
    }
    showModal({ title: 'Târgul gândăcilor 🎪', body: '<p>Alege harta pe care se ascunde gândacul tău.</p><div class="bugfair-pick"></div>',
      actions: [{ label: 'Anulează', cls: 'btn-ghost' }] });
    var box = $('modal-body').querySelector('.bugfair-pick');
    done.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-soft';
      b.textContent = l.icon + ' ' + l.name;
      b.addEventListener('click', function () {
        $('modal').hidden = true;
        openLevel(bugLevel(l, { id: 'bugfair-' + l.id, bugPlant: l.id, titleText: 'Târgul gândăcilor · ' + l.name,
          hint: 'Scrie un program care duce eroul la comoară. Apoi te faci gândac și îl strici, pentru colegi! 🐞' }));
      });
      box.appendChild(b);
    });
  }

  // programul copilului merge: acum el e gândacul
  function plantStart() {
    game.plant = { orig: clone(game.editor.getProgram()), bugs: [], taken: {} };
    game.editor.setEnabled(false);
    document.querySelector('.game').classList.add('hunting', 'planting');
    setGuide('Programul merge! 🎉 Acum fă-te gândac 🐞: atinge un cartonaș ca să-l strici. Poți ascunde unul sau doi gândăcei.', 'good');
  }

  function plantEnd() {
    game.plant = null;
    game.editor.setEnabled(true);
    document.querySelector('.game').classList.remove('hunting', 'planting');
  }

  function plantMenu(id) {
    var at = Bugs.findIn(game.editor.getProgram(), id);
    if (!at) return;
    if (game.plant.taken[id]) { setGuide('Aici stă deja un gândac. Alege alt cartonaș.', 'warn'); return; }
    if (game.plant.bugs.length >= BUG_MAX) { afterBite(); return; }
    var opts = [];
    if (ARROW_TEXT[at.node.type]) {
      Object.keys(ARROW_TEXT).forEach(function (a) { if (a !== at.node.type) opts.push({ label: 'Fă-l ' + ARROW_TEXT[a], kind: 'arrow', arg: a }); });
    }
    if (at.node.type === 'repeat') {
      [at.node.n - 1, at.node.n + 1].forEach(function (k) { if (k >= 1 && k <= 12) opts.push({ label: '🔁 Repetă de ' + k + ' ori', kind: 'loop', arg: k }); });
    }
    if (!at.node.body) opts.push({ label: '🗑️ Mănâncă-l', kind: 'delete' });
    if (at.arr[at.index + 1]) opts.push({ label: '🔀 Schimbă-l cu cel de după', kind: 'swap' });
    showModal({ title: 'Ce face gândacul aici? 🐞', body: '<p>Alege cum strici cartonașul.</p>',
      actions: opts.map(function (o) {
        return { label: o.label, cls: 'btn-soft', onClick: function () { plantBite(id, o); } };
      }).concat([{ label: 'Anulează', cls: 'btn-ghost' }]) });
  }

  function plantBite(id, o) {
    if (!game || !game.plant) return;
    var prog = clone(game.editor.getProgram()), ids = Bugs.apply(prog, id, o.kind, o.arg);
    if (!ids || ids.some(function (x) { return game.plant.taken[x] || !Bugs.pathOf(prog, x); })) {
      setGuide('Gândacul nu se poate ascunde aici. Alege alt cartonaș.', 'warn');
      return;
    }
    ids.concat([id]).forEach(function (x) { game.plant.taken[x] = 1; });
    game.plant.bugs.push(ids);
    game.editor.setProgram(prog);
    afterBite();
  }

  function afterBite() {
    var n = game.plant.bugs.length;
    var actions = [{ label: 'Iau de la capăt', cls: 'btn-ghost', onClick: plantReset }];
    if (n < BUG_MAX) {
      actions.push({ label: 'Mai ascund unul', cls: 'btn-ghost', onClick: function () {
        setGuide('Atinge alt cartonaș ca să mai ascunzi un gândac.', 'good');
      } });
    }
    actions.push({ label: 'Gata, îi dau un nume', cls: 'btn-primary', onClick: plantDone });
    showModal({ title: n === 1 ? 'Un gândac ascuns! 🐞' : 'Doi gândăcei ascunși! 🐞🐞',
      body: '<p>Colegii tăi vor trebui să-' + (n === 1 ? 'l' : 'i') + ' găsească fără să pornească robotul.</p>', actions: actions });
  }

  function plantReset() {
    if (!game || !game.plant) return;
    game.editor.setProgram(clone(game.plant.orig));
    game.plant.bugs = [];
    game.plant.taken = {};
    setGuide('Programul e iar cel bun. Atinge un cartonaș ca să-l strici. 🐞', 'good');
  }

  function plantDone() {
    if (!game || !game.plant) return;
    if (Bugs.failingVariant(game.editor.getProgram(), game.level) === null) {
      showModal({ title: 'Programul tot merge!', body: '<p>Gândacul tău nu strică nimic: robotul ajunge oricum la comoară. ' +
        'Ia-o de la capăt și alege alt cartonaș.</p>', actions: [{ label: 'Bine', onClick: plantReset }] });
      return;
    }
    formModal({
      title: 'Cum îl cheamă pe gândacul tău? 🐞',
      body: '<label class="field"><span>Numele gândacului</span><input id="bug-name" type="text" maxlength="40" autocomplete="off"></label>' +
        '<p class="fair-note">Profesorul îl citește înainte să ajungă la colegi.</p>',
      submit: 'Trimite la târg 🎪',
      onSubmit: function (body) {
        var name = body.querySelector('#bug-name').value.replace(/\s+/g, ' ').trim();
        if (!name) return 'Scrie un nume pentru gândac.';
        setTimeout(function () { sendBug(name); }, 0); // după ce se închide fereastra cu numele
      }
    });
  }

  function sendBug(name) {
    var prog = game.editor.getProgram(), lvl = game.level;
    var data = { title: name, level: lvl.bugPlant, program: Bugs.toCompact(prog),
      bugs: game.plant.bugs.map(function (ids) { return ids.map(function (id) { return Bugs.pathOf(prog, id); }).filter(Boolean); }) };
    plantEnd();
    var title = document.createElement('b');
    title.textContent = name;
    var msg;
    if (preview) {
      msg = '<p>În previzualizare gândacul nu se trimite.</p>';
    } else {
      bugState();
      var p = profile;
      Store.recordWin(p, BUG_FAIR_ID, 3, Engine.countBlocks(prog), clone(prog));
      p.bugFairStatus = Cloud.enabled ? 'pending' : 'unsent';
      save();
      syncProfile();
      if (Cloud.enabled) {
        Cloud.inventions.save(p.name, BUG_FAIR_ID, data).then(function (r) {
          if (r && r.status) { p.bugFairStatus = r.status; Store.saveProfile(p); }
        }, function () { p.bugFairStatus = 'unsent'; Store.saveProfile(p); });
      }
      msg = Cloud.enabled
        ? '<p>Gândacul ' + title.outerHTML + ' a plecat la profesor. După ce îl aprobă, colegii tăi îl vor vâna! 🔍</p>'
        : '<p>Gândacul ' + title.outerHTML + ' e gata, dar târgul are nevoie de internet ca să ajungă la profesor.</p>';
    }
    showModal({ art: '<div class="modal-chest modal-emoji" aria-hidden="true">🎪</div>', title: 'Gândacul tău merge la târg!',
      body: msg, actions: [{ label: 'La misiune', cls: 'btn-primary', onClick: function () { mapWorld = BUG_WORLD; showMap(); } }] });
  }

  // pe ecranul misiunii: insigna Vânător de bug-uri și gândacii colegilor
  function renderBugFair(sec) {
    bugState();
    var p = profile;
    var badge = document.createElement('div');
    badge.className = 'badge-box';
    badge.innerHTML = '<h3>🏅 Insigna Vânător de bug-uri</h3><ul class="badge-steps"></ul>';
    sec.appendChild(badge);
    var fair = document.createElement('div');
    fair.className = 'fair';
    fair.innerHTML = '<h3>🎪 Târgul gândăcilor</h3><p class="fair-status"></p><p class="fair-note"></p><div class="fair-list"></div>';
    sec.appendChild(fair);
    var status = fair.querySelector('.fair-status'), note = fair.querySelector('.fair-note'), list = fair.querySelector('.fair-list');
    function drawStatus() { status.textContent = BUG_STATUS[p.bugFairStatus] || ''; status.hidden = !status.textContent; }
    drawStatus();
    drawBugBadge(badge.querySelector('ul'));
    if (preview) { note.textContent = 'Aici copiii văd gândacii aprobați ai colegilor de clasă. În previzualizare, târgul nu se încarcă.'; return; }
    if (!Cloud.enabled) { note.textContent = 'Târgul are nevoie de internet. Când ești conectat, aici apar gândacii colegilor.'; return; }
    note.textContent = 'Se încarcă gândacii colegilor…';

    Cloud.inventions.mine(p.name).then(function (mine) {
      if (p !== profile || !mine) return;
      (mine.inventions || []).forEach(function (it) {
        if (it.workshop !== BUG_FAIR_ID) return;
        p.bugFairStatus = it.status;
        p.bugFairSolvers = Number(it.solvers) || 0;
      });
      p.bugFairSolvedOnline = Number(mine.solvedBugs) || 0;
      save();
      if (sec.isConnected) { drawStatus(); drawBugBadge(badge.querySelector('ul')); }
    }, function () { /* fără internet rămân datele din browser */ });

    Cloud.inventions.fair(p.name).then(function (items) {
      if (p !== profile || !sec.isConnected) return;
      var shown = 0;
      (Array.isArray(items) ? items : []).forEach(function (it) {
        if (it.workshop !== undefined && it.workshop !== BUG_FAIR_ID) return;
        var bug = Bugs.sanitizeFair(it.data, LEVELS);
        if (!bug) return;
        list.appendChild(bugCard(it, bug));
        shown++;
      });
      note.textContent = shown ? 'Gândacii colegilor, aprobați de profesor. Alege unul și prinde-l!'
        : 'Încă nu e niciun gândac al colegilor la târg. Revino mai târziu!';
    }, function () {
      if (sec.isConnected) note.textContent = 'Târgul are nevoie de internet. Când ești conectat, aici apar gândacii colegilor.';
    });
  }

  function bugCard(it, bug) {
    var caught = !!it.solved || profile.bugFairSolved.indexOf(it.id) >= 0;
    var author = Workshop.clean(it.author, 40);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'fair-card' + (caught ? ' solved' : '');
    var t = document.createElement('b');
    t.textContent = '🐞 ' + bug.title;
    var who = document.createElement('small');
    who.textContent = 'de ' + author + ' · ' + bug.level.name + (caught ? ' · prins ✓' : '');
    var icons = document.createElement('span');
    icons.className = 'fair-icons';
    icons.setAttribute('aria-hidden', 'true');
    icons.textContent = bug.bugs.length > 1 ? '🐞🐞' : '🐞';
    b.appendChild(t);
    b.appendChild(who);
    b.appendChild(icons);
    b.addEventListener('click', function () {
      openLevel(bugLevel(bug.level, { id: 'bugfair-play-' + it.id, buggy: bug.program, bugs: bug.bugs,
        titleText: 'Târgul gândăcilor · ' + bug.title, fairBug: { id: it.id, author: author, title: bug.title },
        hint: 'Gândacul lui ' + author + ' s-a ascuns în program. Urmărește programul cu degetul și prinde-l!' }));
    });
    return b;
  }

  // gândacul unui coleg, prins și reparat
  function bugFairWon(level) {
    var stars = game.lantern ? 2 : 3;
    var t = document.createElement('b');
    t.textContent = level.fairBug.title;
    var a = document.createElement('b');
    a.textContent = level.fairBug.author;
    var body = '<div class="big-stars">' + starsHtml(stars) + '</div><p>Ai prins gândacul ' + t.outerHTML + ' al lui ' + a.outerHTML + '! 🐞</p>';
    if (preview) {
      body += '<p>În previzualizare nu se salvează nimic.</p>';
    } else {
      bugState();
      if (profile.bugFairSolved.indexOf(level.fairBug.id) < 0) { profile.bugFairSolved.push(level.fairBug.id); save(); }
      if (Cloud.enabled) Cloud.inventions.solve(profile.name, level.fairBug.id).catch(function () { /* rămâne în browser */ });
    }
    showModal({ art: '<img src="assets/comoara.svg" alt="" class="modal-chest">', title: 'Comoara e a ta!', body: body,
      actions: [{ label: 'Înapoi la târg', cls: 'btn-primary', onClick: function () { mapWorld = BUG_WORLD; showMap(); } }] });
  }

  // Insigna: Târgul terminat, gândacul tău prins de un coleg, un gândac al unui coleg prins de tine.
  function drawBugBadge(ul) {
    var steps = [
      { ok: !!profile.progress[BUG_FAIR_ID], text: 'Ascunzi un gândac la Târgul gândăcilor.' },
      { ok: (profile.bugFairSolvers || 0) > 0, text: 'Un coleg îți prinde gândacul.' },
      { ok: profile.bugFairSolved.length > 0 || (profile.bugFairSolvedOnline || 0) > 0, text: 'Prinzi gândacul unui coleg.' }
    ];
    ul.innerHTML = '';
    steps.forEach(function (s) {
      var li = document.createElement('li');
      li.className = s.ok ? 'ok' : '';
      var mark = document.createElement('i');
      mark.textContent = s.ok ? '✅' : '⬜';
      li.appendChild(mark);
      li.appendChild(document.createTextNode(s.text));
      ul.appendChild(li);
    });
    if (steps.every(function (s) { return s.ok; }) && !profile.bugBadge && !preview) {
      profile.bugBadge = new Date().toISOString();
      save();
      showModal({ art: '<div class="modal-chest modal-emoji" aria-hidden="true">🏅</div>', title: 'Insigna Vânător de bug-uri e a ta!',
        body: '<p>Ai ascuns un gândac, colegii l-au prins, iar tu l-ai prins pe al lor. Ești un adevărat vânător de bug-uri! 🐞</p>',
        actions: [{ label: 'Super!' }] });
    }
  }

  // ================= Misiunea 7 · Târgul cifrurilor (nivelul 70) =================
  // Copilul alege o hartă cu drum cifrat (61–64), o vede fără ceață și scrie programul. Programul devine drumul
  // cifrat, cu simbolurile alese de copil; apoi scrie o parolă și câți pași fug literele. Totul merge la profesor
  // (Cloud.inventions, workshop 70); după aprobare, colegii descifrează drumul în ceață și, la comoară, parola.
  // Numele și parola sunt scrise liber: se afișează doar prin textContent / esc.
  var CIPHER_WORLD = 7, CIPHER_FAIR_ID = 70;
  var CIPHER_SYMBOLS = ['⭐', '🍄', '🐟', '🌙', '🍎', '🐸', '🔥', '❄️', '🌈', '🎈', '🐝', '🍀', '⚡', '🦋', '🍩', '🚀'];
  var DIR_NAMES = { up: '⬆️ Sus', down: '⬇️ Jos', left: '⬅️ Stânga', right: '➡️ Dreapta' };
  var CIPHER_STATUS = {
    pending: 'Cifrul tău așteaptă aprobarea profesorului ⏳',
    approved: 'Aprobat! Cifrul tău e la târgul clasei 🎪',
    rejected: 'Profesorul te roagă să mai faci un cifru. Intră din nou la Târgul cifrurilor.',
    unsent: 'Cifrul n-a ajuns la profesor: e nevoie de internet. Fă-l din nou când ești conectat.'
  };

  function cipherBases() {
    return LEVELS.filter(function (l) { return l.world === CIPHER_WORLD && l.id >= 61 && l.id <= 64; });
  }

  function cipherLevel(base, extra, fog) {
    var lvl = { world: CIPHER_WORLD, name: base.name, icon: '🎪', blocks: base.blocks, optimal: null, maxBlocks: null,
      maps: base.maps.map(function (m) { var c = clone(m); c.fog = fog; return c; }) };
    Object.keys(extra).forEach(function (k) { lvl[k] = extra[k]; });
    return lvl;
  }

  function openCipherFair() {
    var done = cipherBases().filter(function (l) { return preview || profile.progress[l.id]; });
    if (!done.length) {
      showModal({ title: 'Târgul cifrurilor 🎪', body: '<p>Întâi termină măcar unul dintre primele patru nivele: harta cifrului tău o alegi dintre ele.</p>' });
      return;
    }
    showModal({ title: 'Târgul cifrurilor 🎪', body: '<p>Alege harta pentru care scrii drumul secret.</p><div class="bugfair-pick"></div>',
      actions: [{ label: 'Anulează', cls: 'btn-ghost' }] });
    var box = $('modal-body').querySelector('.bugfair-pick');
    done.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-soft';
      b.textContent = l.icon + ' ' + l.name;
      b.addEventListener('click', function () {
        $('modal').hidden = true;
        openLevel(cipherLevel(l, { id: 'cfair-' + l.id, cipherPlant: l.id, titleText: 'Târgul cifrurilor · ' + l.name,
          hint: 'Aici nu e ceață: tu ești Bufnița care știe drumul. Scrie un program care duce eroul la comoară. Programul tău devine scrisoarea cifrată!' }, false));
      });
      box.appendChild(b);
    });
  }

  // programul → drumul cifrat: săgeată = simbol, „Repetă n” cu o singură săgeată = „n” + simbol
  function cipherTokens(list, sym, out) {
    out = out || [];
    list.forEach(function (n) {
      if (sym[n.type]) out.push(sym[n.type]);
      else if (n.type === 'repeat' && n.body.length === 1 && sym[n.body[0].type]) out.push(n.n + sym[n.body[0].type]);
      else if (n.type === 'repeat') for (var i = 0; i < n.n; i++) cipherTokens(n.body, sym, out);
    });
    return out;
  }

  function cleanWord(t) { return String(t || '').toUpperCase().replace(/\s+/g, ''); }

  function cipherPlantDone() {
    var lvl = game.level, prog = clone(game.editor.getProgram());
    var pick = function (dir, i) {
      return '<label class="field"><span>' + DIR_NAMES[dir] + '</span><select data-dir="' + dir + '">' + CIPHER_SYMBOLS.map(function (x, j) {
        return '<option' + (j === i ? ' selected' : '') + '>' + x + '</option>';
      }).join('') + '</select></label>';
    };
    formModal({
      title: 'Programul merge! Acum cifrează-l 🔐',
      body: '<p>Alege câte un simbol pentru fiecare săgeată, apoi o parolă pentru comoară.</p><div class="cf-syms">' +
        ['up', 'down', 'left', 'right'].map(pick).join('') + '</div>' +
        '<label class="field"><span>Parola secretă (doar litere, fără spații)</span><input id="cf-word" type="text" maxlength="12" autocomplete="off"></label>' +
        '<label class="field"><span>Câți pași fug literele? (1–30)</span><input id="cf-shift" type="number" min="1" max="30" value="1"></label>' +
        '<label class="field"><span>Numele cifrului</span><input id="cf-name" type="text" maxlength="40" autocomplete="off"></label>' +
        '<p class="fair-note">Profesorul citește parola și numele înainte să ajungă la colegi.</p>',
      submit: 'Trimite la târg 🎪',
      onSubmit: function (body) {
        var key = {}, sym = {}, dup = false;
        Array.prototype.forEach.call(body.querySelectorAll('.cf-syms select'), function (s) {
          if (key[s.value]) dup = true;
          key[s.value] = s.dataset.dir;
          sym[s.dataset.dir] = s.value;
        });
        if (dup) return 'Fiecare săgeată are nevoie de alt simbol.';
        var word = cleanWord(body.querySelector('#cf-word').value);
        if (!word || word.split('').some(function (ch) { return Engine.ALPHABET.indexOf(ch) < 0; })) return 'Parola are doar litere (poate avea și Ă, Â, Î, Ș, Ț).';
        var shift = Number(body.querySelector('#cf-shift').value);
        if (!(shift >= 1 && shift <= 30)) return 'Alege între 1 și 30 de pași.';
        var name = body.querySelector('#cf-name').value.replace(/\s+/g, ' ').trim();
        if (!name) return 'Scrie un nume pentru cifru.';
        var data = { title: name, level: lvl.cipherPlant, key: key, message: cipherTokens(prog, sym).slice(0, 40),
          word: Engine.caesar(word, shift), secret: word, shift: shift };
        setTimeout(function () { sendCipher(data, prog); }, 0);
      }
    });
  }

  function sendCipher(data, prog) {
    var title = document.createElement('b');
    title.textContent = data.title;
    var msg;
    if (preview) {
      msg = '<p>În previzualizare cifrul nu se trimite.</p>';
    } else {
      var p = profile;
      Store.recordWin(p, CIPHER_FAIR_ID, 3, Engine.countBlocks(prog), clone(prog));
      p.cipherFairStatus = Cloud.enabled ? 'pending' : 'unsent';
      save();
      syncProfile();
      if (Cloud.enabled) {
        Cloud.inventions.save(p.name, CIPHER_FAIR_ID, data).then(function (r) {
          if (r && r.status) { p.cipherFairStatus = r.status; Store.saveProfile(p); }
        }, function () { p.cipherFairStatus = 'unsent'; Store.saveProfile(p); });
      }
      msg = Cloud.enabled
        ? '<p>Cifrul ' + title.outerHTML + ' a plecat la profesor. După ce îl aprobă, colegii tăi îl vor descifra! 🔐</p>'
        : '<p>Cifrul ' + title.outerHTML + ' e gata, dar târgul are nevoie de internet ca să ajungă la profesor.</p>';
    }
    showModal({ art: '<div class="modal-chest modal-emoji" aria-hidden="true">🎪</div>', title: 'Cifrul tău merge la târg!',
      body: msg, actions: [{ label: 'La misiune', cls: 'btn-primary', onClick: function () { mapWorld = CIPHER_WORLD; showMap(); } }] });
  }

  // cifrul unui coleg, venit de pe server: îl primim doar dacă e întreg
  function sanitizeCipher(data) {
    if (!data || typeof data !== 'object') return null;
    var title = String(data.title || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    var base = cipherBases().filter(function (l) { return l.id === data.level; })[0];
    var A = Engine.ALPHABET;
    var okWord = function (w) { return typeof w === 'string' && w.length >= 1 && w.length <= 12 && w.split('').every(function (ch) { return A.indexOf(ch) >= 0; }); };
    if (!title || !base || !okWord(data.word) || !okWord(data.secret) || !(data.shift >= 1 && data.shift <= 30)) return null;
    var key = {}, n = 0;
    Object.keys(data.key || {}).forEach(function (sym) {
      if (CIPHER_SYMBOLS.indexOf(sym) >= 0 && DIR_NAMES[data.key[sym]] && !key[sym]) { key[sym] = data.key[sym]; n++; }
    });
    if (n !== 4 || !Array.isArray(data.message) || !data.message.length) return null;
    var message = data.message.slice(0, 40).map(String);
    if (message.some(function (t) { var m = /^(\d{1,2})?(.+)$/.exec(t); return !m || !key[m[2]]; })) return null;
    return { title: title, base: base, key: key, message: message, word: data.word, secret: data.secret, shift: data.shift };
  }

  function renderCipherFair(sec) {
    var p = profile;
    if (!p.cipherFairSolved) p.cipherFairSolved = [];
    var badge = document.createElement('div');
    badge.className = 'badge-box';
    badge.innerHTML = '<h3>🏅 Insigna Criptograf</h3><ul class="badge-steps"></ul>';
    sec.appendChild(badge);
    var fair = document.createElement('div');
    fair.className = 'fair';
    fair.innerHTML = '<h3>🎪 Târgul cifrurilor</h3><p class="fair-status"></p><p class="fair-note"></p><div class="fair-list"></div>';
    sec.appendChild(fair);
    var status = fair.querySelector('.fair-status'), note = fair.querySelector('.fair-note'), list = fair.querySelector('.fair-list');
    function draw() {
      status.textContent = CIPHER_STATUS[p.cipherFairStatus] || '';
      status.hidden = !status.textContent;
      drawCipherBadge(badge.querySelector('ul'));
    }
    draw();
    if (preview) { note.textContent = 'Aici copiii văd cifrurile aprobate ale colegilor de clasă. În previzualizare, târgul nu se încarcă.'; return; }
    if (!Cloud.enabled) { note.textContent = 'Târgul are nevoie de internet. Când ești conectat, aici apar cifrurile colegilor.'; return; }
    note.textContent = 'Se încarcă cifrurile colegilor…';
    Cloud.inventions.mine(p.name).then(function (mine) {
      if (p !== profile || !mine) return;
      (mine.inventions || []).forEach(function (it) {
        if (it.workshop !== CIPHER_FAIR_ID) return;
        p.cipherFairStatus = it.status;
        p.cipherFairSolvers = Number(it.solvers) || 0;
      });
      p.cipherFairSolvedOnline = Number(mine.solvedCiphers) || 0;
      save();
      if (sec.isConnected) draw();
    }, function () { /* fără internet rămân datele din browser */ });
    Cloud.inventions.fair(p.name).then(function (items) {
      if (p !== profile || !sec.isConnected) return;
      var shown = 0;
      (Array.isArray(items) ? items : []).forEach(function (it) {
        if (it.workshop !== CIPHER_FAIR_ID) return;
        var c = sanitizeCipher(it.data);
        if (!c) return;
        list.appendChild(cipherCard(it, c));
        shown++;
      });
      note.textContent = shown ? 'Cifrurile colegilor, aprobate de profesor. Alege unul și descifrează-l!'
        : 'Încă nu e niciun cifru al colegilor la târg. Revino mai târziu!';
    }, function () {
      if (sec.isConnected) note.textContent = 'Târgul are nevoie de internet. Când ești conectat, aici apar cifrurile colegilor.';
    });
  }

  function cipherCard(it, c) {
    var solved = !!it.solved || profile.cipherFairSolved.indexOf(it.id) >= 0;
    var author = Workshop.clean(it.author, 40);
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'fair-card' + (solved ? ' solved' : '');
    var t = document.createElement('b');
    t.textContent = '🔐 ' + c.title;
    var who = document.createElement('small');
    who.textContent = 'de ' + author + ' · ' + c.base.name + (solved ? ' · descifrat ✓' : '');
    b.appendChild(t);
    b.appendChild(who);
    b.addEventListener('click', function () {
      openLevel(cipherLevel(c.base, { id: 'cfair-play-' + it.id, titleText: 'Târgul cifrurilor · ' + c.title,
        cipher: { key: c.key, message: c.message, words: [{ label: 'Parola comorii', text: c.word, shift: c.shift }] },
        fairCipher: { id: it.id, author: author, title: c.title, secret: c.secret },
        hint: 'Cifrul lui ' + author + '. Descifrează drumul cu cheia lui, apoi parola comorii cu roata 🎡.' }, true));
    });
    return b;
  }

  // la comoară: parola descifrată
  function cipherAskWord(level) {
    formModal({
      title: 'Comoara cere parola 🔐',
      body: '<p>Ai ajuns la comoară! Scrie parola descifrată.</p><label class="field"><span>Parola</span><input id="cf-guess" type="text" maxlength="12" autocomplete="off"></label>',
      submit: 'Deschide comoara',
      onSubmit: function (body) {
        if (cleanWord(body.querySelector('#cf-guess').value) !== level.fairCipher.secret) return 'Nu e parola. Folosește roata 🎡 și încearcă din nou.';
        setTimeout(function () { cipherFairWon(level); }, 0);
      }
    });
  }

  function cipherFairWon(level) {
    var t = document.createElement('b');
    t.textContent = level.fairCipher.title;
    var a = document.createElement('b');
    a.textContent = level.fairCipher.author;
    var body = '<p>Ai descifrat cifrul ' + t.outerHTML + ' al lui ' + a.outerHTML + '! 🔐</p>';
    if (preview) {
      body += '<p>În previzualizare nu se salvează nimic.</p>';
    } else {
      if (!profile.cipherFairSolved) profile.cipherFairSolved = [];
      if (profile.cipherFairSolved.indexOf(level.fairCipher.id) < 0) { profile.cipherFairSolved.push(level.fairCipher.id); save(); }
      if (Cloud.enabled) Cloud.inventions.solve(profile.name, level.fairCipher.id).catch(function () { /* rămâne în browser */ });
    }
    showModal({ art: '<img src="assets/comoara.svg" alt="" class="modal-chest">', title: 'Comoara e a ta!', body: body,
      actions: [{ label: 'Înapoi la târg', cls: 'btn-primary', onClick: function () { mapWorld = CIPHER_WORLD; showMap(); } }] });
  }

  // Insigna Criptograf: cifrul tău la târg, descifrat de un coleg; tu descifrezi cifrul unui coleg.
  function drawCipherBadge(ul) {
    var steps = [
      { ok: !!profile.progress[CIPHER_FAIR_ID], text: 'Trimiți un cifru la Târgul cifrurilor.' },
      { ok: (profile.cipherFairSolvers || 0) > 0, text: 'Un coleg îți descifrează cifrul.' },
      { ok: (profile.cipherFairSolved || []).length > 0 || (profile.cipherFairSolvedOnline || 0) > 0, text: 'Descifrezi cifrul unui coleg.' }
    ];
    ul.innerHTML = '';
    steps.forEach(function (s) {
      var li = document.createElement('li');
      li.className = s.ok ? 'ok' : '';
      var mark = document.createElement('i');
      mark.textContent = s.ok ? '✅' : '⬜';
      li.appendChild(mark);
      li.appendChild(document.createTextNode(s.text));
      ul.appendChild(li);
    });
    if (steps.every(function (s) { return s.ok; }) && !profile.cipherBadge && !preview) {
      profile.cipherBadge = new Date().toISOString();
      save();
      showModal({ art: '<div class="modal-chest modal-emoji" aria-hidden="true">🏅</div>', title: 'Insigna Criptograf e a ta!',
        body: '<p>Ți-ai inventat cifrul, colegii l-au descifrat, iar tu l-ai descifrat pe al lor. Ești un adevărat criptograf! 🔐</p>',
        actions: [{ label: 'Super!' }] });
    }
  }

  // ================= Misiunea 8 · Strategul =================
  // Bateria: maps[].energy; rucsacul: level.pack, alegerea copilului în game.pack (salvată în profile.packs).
  var STRATEGY_WORLD = 8, TOURNEY_ID = 80;
  var TERRAIN = [ // legenda de sub hartă: [caracterul de pe hartă, icon, nume]
    ['.', '🌱', 'iarbă'], ['s', '🏖️', 'nisip'], ['m', '🟤', 'mlaștină'], ['I', '🧊', 'gheață (apoi aluneci gratis)'],
    ['O', '🌀', 'portal']
  ];
  function tourneyLevel() { return LEVELS.filter(function (l) { return l.id === TOURNEY_ID; })[0]; }
  function tourneyLeft(used) { return tourneyLevel().maps[0].energy - used; }

  // harta curentă, împreună cu uneltele din rucsac
  function mapDef() {
    var m = game.level.maps[game.mapIndex];
    if (game.level.stones) m = Object.assign({}, m, { grid: Engine.putStones(m.grid, game.stones) }); // Misiunea 9
    return game.level.pack ? Object.assign({}, m, { pack: game.pack }) : m;
  }

  function savedPack(level) {
    if (!level.pack) return [];
    var list = (profile.packs || {})[level.id];
    return (Array.isArray(list) ? list : []).filter(function (x, i, a) {
      return level.pack.options.indexOf(x) >= 0 && a.indexOf(x) === i;
    }).slice(0, level.pack.max);
  }

  function setPack(list) {
    game.pack = list;
    if (!profile.packs) profile.packs = {};
    profile.packs[game.level.id] = list.slice();
    save();
    useVariant(game.lastVariant || (mapDef().variants || [])[0]);
    renderPacker();
    resetHero();
    renderPython(game.editor.getProgram());
  }

  function shakeEl(el) {
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  function renderPacker() {
    var box = $('packer'), pack = game.level.pack;
    box.hidden = !pack;
    if (!pack) return;
    box.innerHTML = '<div class="pk-head"><b>🎒 Ce iei cu tine?</b><small>' + game.pack.length + ' din ' + pack.max + '</small></div><div class="pk-tools"></div>';
    pack.options.forEach(function (it) {
      var info = Engine.ITEM_INFO[it], on = game.pack.indexOf(it) >= 0;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pk-tool' + (on ? ' on' : '');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.innerHTML = '<span aria-hidden="true">' + info.icon + '</span>' + info.ro;
      b.addEventListener('click', function () {
        if (game.run) return;
        if (on) setPack(game.pack.filter(function (x) { return x !== it; }));
        else if (game.pack.length < pack.max) setPack(game.pack.concat([it]));
        else if (pack.max === 1) setPack([it]); // un singur loc: unealta nouă o înlocuiește pe cea veche
        else { shakeEl(box); setGuide('Rucsacul e plin. Scoate întâi o unealtă, apoi pune alta.', 'warn'); }
      });
      box.querySelector('.pk-tools').appendChild(b);
    });
  }

  // bateria și cât costă fiecare teren de pe harta asta; mood: 'up' (încărcare), 'empty' (nu mai ajunge)
  function renderBattery(left, mood) {
    var box = $('battery'), start = game.map.energy;
    box.hidden = !start;
    if (!start) return;
    var all = game.map.cells.map(function (r) { return r.join(''); }).join('');
    var pct = Math.min(100, Math.round(left / start * 100));
    var html = '<div class="bt-top' + (mood ? ' ' + mood : '') + '"><b>⚡ ' + left + '</b><span class="bt-bar"><span class="' +
      (pct <= 25 ? 'low' : pct <= 50 ? 'mid' : '') + '" style="width:' + pct + '%"></span></span><small>la start: ' + start + '</small></div><div class="bt-costs">';
    if (!duelSees('costs')) html += '<span>❔ Cât costă terenul știe Recrutul 1</span>';
    else TERRAIN.forEach(function (t) {
      if (all.indexOf(t[0]) >= 0) html += '<span>' + t[1] + ' ' + t[2] + ' <b>' + Engine.stepCost(t[0]) + '</b></span>';
    });
    if (all.indexOf('+') >= 0) html += '<span class="plus">🔋 stație <b>+' + game.map.charge + '</b></span>';
    if (duelSees('costs') && /[^#.STsmIO+L]/.test(all)) html += '<span>restul <b>1</b></span>';
    var done = profile.progress[game.level.id];
    if (done && game.level.best) html += '<span class="best">cel mai bun plan al tău: rămân <b>' + (start - done.blocks) + '</b></span>';
    box.innerHTML = html + '</div>';
  }

  // câtă energie rămâne; cu „?” pe hartă contează cazul cel mai scump
  function energyLeft(prog) {
    var m = mapDef();
    return Math.min.apply(null, (m.variants || [undefined]).map(function (v) {
      return Engine.runToEnd(prog, Engine.parseGrid(m.grid, v, m), m.dir).energy;
    }));
  }

  function energyResult(level, left, before, stars) {
    var html = '<p>' + (level.maps[0].variants ? 'Orice ar fi sub „?”, îți rămân cel puțin ' : 'Ți-au rămas ') + '<b>' + left + ' ⚡</b>.';
    if (before !== null && left > before) html += ' Planul de dinainte lăsa ' + before + ': ai găsit unul mai bun! ♟️';
    else if (before !== null && left < before) html += ' Cel mai bun plan al tău rămâne cel cu ' + before + ' ⚡.';
    html += '</p>';
    if (stars === 3) return html + '<p>Plan perfect: mai multă energie de atât nu poate rămâne!</p>';
    return html + '<p>Există un plan care consumă și mai puțin. Îl cauți?</p>';
  }

  // sub nivelele misiunii: insigna și recordul clasei (fără nume)
  function renderTournament(sec) {
    var p = profile, box = document.createElement('div');
    box.className = 'badge-box';
    box.innerHTML = '<h3>🏅 Insigna Strateg</h3><ul class="badge-steps"></ul>';
    sec.appendChild(box);
    var perfect = worldLevels(worldById(STRATEGY_WORLD)).filter(function (l) { return (p.progress[l.id] || {}).stars === 3; }).length;
    var steps = [
      { ok: !!p.progress[TOURNEY_ID], text: 'Ajungi la comoară în Turneul strategilor.' },
      { ok: perfect >= 5, text: 'Găsești planul perfect (3 stele) la cel puțin 5 nivele: ' + Math.min(perfect, 5) + ' din 5.' }
    ];
    box.querySelector('ul').innerHTML = steps.map(function (s) {
      return '<li class="' + (s.ok ? 'ok' : '') + '"><i>' + (s.ok ? '✅' : '⬜') + '</i>' + s.text + '</li>';
    }).join('');
    if (steps.every(function (s) { return s.ok; }) && !p.strategyBadge && !preview) {
      p.strategyBadge = new Date().toISOString();
      save();
      showModal({ art: '<div class="modal-chest modal-emoji" aria-hidden="true">🏅</div>', title: 'Insigna Strateg e a ta!',
        body: '<p>Ai comparat drumuri, ai ales uneltele și ai găsit planuri perfecte. Ești un adevărat strateg! ♟️</p>',
        actions: [{ label: 'Super!' }] });
    }
    var fair = document.createElement('div');
    fair.className = 'fair';
    fair.innerHTML = '<h3>🏆 Turneul strategilor</h3><p class="fair-status"></p><p class="fair-note"></p>';
    sec.appendChild(fair);
    var mine = p.progress[TOURNEY_ID], note = fair.querySelector('.fair-note'), status = fair.querySelector('.fair-status');
    status.textContent = mine ? 'Cel mai bun plan al tău: rămân ' + tourneyLeft(mine.blocks) + ' ⚡' : '';
    status.hidden = !mine;
    if (preview) { note.textContent = 'Aici copiii văd recordul clasei, fără nume. Rezultatele tuturor sunt în panou.'; return; }
    var offline = 'Recordul clasei apare când ești conectat la internet.';
    if (!Cloud.enabled) { note.textContent = offline; return; }
    note.textContent = 'Se încarcă recordul clasei…';
    // întâi ajunge online rezultatul copilului, apoi citim recordul
    Cloud.queue(p.name).then(function () { return Cloud.inventions.record(p.name); }).then(function (r) {
      if (!sec.isConnected) return;
      if (!r || r.used === null || r.used === undefined) { note.textContent = 'Încă n-a ajuns nimeni din clasă la comoară. Poți fi primul!'; return; }
      var best = tourneyLeft(Number(r.used)), own = mine ? tourneyLeft(mine.blocks) : null;
      note.textContent = 'Recordul clasei: rămân ' + best + ' ⚡.' + (own !== null && own >= best ? ' Ai egalat recordul! 🎉' : ' Poți mai bine?');
    }, function () { if (sec.isConnected) note.textContent = offline; });
  }

  // panoul profesorului: rezultatele turneului, cu nume
  function renderTourney(names) {
    var box = $('t-tourney');
    var list = names.filter(function (n) { return teacherData[n].progress[TOURNEY_ID]; }).map(function (n) {
      var r = teacherData[n].progress[TOURNEY_ID];
      return { name: n, left: tourneyLeft(r.blocks), stars: r.stars };
    }).sort(function (a, b) { return b.left - a.left || a.name.localeCompare(b.name, 'ro'); });
    box.innerHTML = list.length ? '' : '<p class="fair-note">Încă n-a terminat niciun copil turneul.</p>';
    list.forEach(function (x) {
      var row = document.createElement('span');
      row.className = 'tourney-row';
      row.textContent = x.name + ' · ' + x.left + ' ⚡';
      if (x.stars === 3) row.classList.add('top');
      box.appendChild(row);
    });
  }

  // ================= Misiunea 9 · Duelul cu Vulpea =================
  // Un nivel are două părți: pregătirea (roluri, urme, cartonașe) și cursa. game.duel ține minte ce a ales copilul:
  // { role: null = nealesă, 0 = singur, 1–3 = recrutul; card: regula ghicită; tapped: prezicerea; race: a început cursa }.
  // Jocul nu spune dacă regula e bună decât după cursă, iar alegerea nu schimbă stelele.
  var DUEL_WORLD = 9, MIRROR_ID = 90;
  var DUEL_SEES = { t: 'urma Vulpii', map: 'harta cursei', code: 'programul stricat', signs: 'semnele din pădure', costs: 'cât costă terenul',
    tools: 'uneltele', stones: 'locurile pentru pietre', v0: 'ce se întâmplă dacă sub „?” e 🔑', v1: 'ce se întâmplă dacă sub „?” e 🔦' };
  var TOOL_USE = { key: 'deschide ușa 🚪', lamp: 'luminează întunericul', boat: 'trece apa' };

  function newDuel(level) {
    return level.duel ? { role: level.duel.roles ? null : 0, card: null, tapped: false, race: false, timers: [], boards: [] } : null;
  }

  // copilul vede lucrul ăsta? (singur vede tot)
  function duelSees(key) {
    var d = game.duel, roles = game.level.duel && game.level.duel.roles;
    return !d || !roles || !d.role || roles[d.role - 1].indexOf(key) >= 0 ||
      !roles.some(function (r) { return r.indexOf(key) >= 0; }); // ce nu e împărțit văd toți
  }

  function savedStones(level) {
    if (!level.stones) return [];
    var ok = level.stones.spots.map(String), list = (profile.stones || {})[level.id];
    return (Array.isArray(list) ? list : []).filter(function (a, i, all) {
      return Array.isArray(a) && ok.indexOf(String(a)) >= 0 && all.map(String).indexOf(String(a)) === i;
    }).slice(0, level.stones.n);
  }

  function setStones(list) {
    game.stones = list;
    if (!profile.stones) profile.stones = {};
    profile.stones[game.level.id] = clone(list);
    save();
    useVariant(game.lastVariant || undefined);
    renderBoard();
    renderDuelStrip();
  }

  // pe tabla cursei: atingi un loc punctat ca să pui sau să iei o piatră
  function stoneTap(e) {
    if (!game || !game.level || !game.level.stones || game.run) return;
    var cell = e.target.closest('.cell.spot');
    if (!cell) return;
    var rc = cell.dataset.rc.split(',').map(Number), k = String(rc);
    var rest = game.stones.filter(function (a) { return String(a) !== k; });
    if (rest.length < game.stones.length) { setStones(rest); return; }
    if (game.stones.length >= game.level.stones.n) { setGuide('Ai pus toate pietrele. Atinge una ca s-o iei înapoi, apoi pune-o în alt loc.', 'warn'); return; }
    setStones(game.stones.concat([rc]));
    playDing(420);
  }
  $('board').addEventListener('click', stoneTap);

  function markSpots(cellOf) {
    if (!game.level.stones) return;
    game.level.stones.spots.forEach(function (a) { var c = cellOf(a[0], a[1]); if (c) c.classList.add('spot'); });
  }

  // semnele din pădure (nivelul „Săgețile mincinoase”); cine nu le vede primește un semn de întrebare
  var SIGN_ROT = { right: 0, down: 90, left: 180, up: -90 };
  function drawSigns(map, cellOf, hidden) {
    var signs = (map.fox && map.fox.signs) || {};
    Object.keys(signs).forEach(function (k) {
      var rc = k.split(',').map(Number), cell = cellOf(rc[0], rc[1]);
      if (!cell) return;
      var s = document.createElement('span');
      s.className = 'sign' + (hidden ? ' hidden-sign' : '');
      s.innerHTML = hidden ? '?' : '<i style="--rot:' + SIGN_ROT[signs[k]] + 'deg">➜</i>';
      cell.appendChild(s);
    });
  }

  function foxElement() {
    var f = document.createElement('div');
    f.className = 'fox';
    f.innerHTML = '<span class="fox-face" role="img" aria-label="Vulpea">🦊</span><span class="fox-bag"></span>';
    return f;
  }

  // urma: numărul pasului rămâne pe pătrățel; unde Vulpea a stat pe loc sunt două numere
  function footprint(cell, n) {
    if (!cell) return;
    var p = cell.querySelector('.paw');
    if (!p) {
      p = document.createElement('span');
      p.className = 'paw';
      cell.appendChild(p);
    }
    p.textContent = p.textContent ? p.textContent + ' ' + n : String(n);
  }

  // ---------- Vulpea pe tabla cursei ----------
  function drawFox() {
    var map = game.map;
    if (!map.fox) return;
    $('board').appendChild(foxElement()).id = 'fox';
    drawSigns(map, cellEl, !duelSees('signs'));
    markSpots(cellEl);
  }

  function placeFox(r, c, instant) {
    var f = $('fox');
    if (!f) return;
    f.style.setProperty('--fox-speed', Math.min(speed() * 0.7, 300) + 'ms'); // nu rămâne în urmă la viteza mare
    if (instant) f.style.transition = 'none';
    f.style.transform = 'translate(' + c * game.cell + 'px,' + r * game.cell + 'px)';
    if (instant) { void f.offsetWidth; f.style.transition = ''; }
  }

  function resetFox() {
    if (!game.map.fox || !$('fox')) return;
    qsa('#board .paw').forEach(function (p) { p.remove(); });
    $('fox').className = 'fox';
    $('fox').querySelector('.fox-bag').textContent = '';
    placeFox(game.map.fox.start.r, game.map.fox.start.c, true);
  }

  function foxMoved(ev) {
    var el = cellEl(ev.r, ev.c), f = $('fox');
    placeFox(ev.r, ev.c);
    footprint(el, ev.n);
    if (f) { f.classList.remove('stay'); if (ev.stay) { void f.offsetWidth; f.classList.add('stay'); } }
    if (ev.eat || ev.item) {
      game.tilesDirty = true;
      if (el) el.classList.add('taken');
      if (ev.item && f) f.querySelector('.fox-bag').textContent = Engine.ITEM_INFO[ev.item].icon;
    }
    var fog = el && el.querySelector('.fog');
    if (fog) { fog.classList.add('gone'); setTimeout(function () { fog.remove(); }, 300); }
    if (game.run.st.failed === 'fox' && f) f.classList.add('won');
  }

  function showFoxWon(steps) {
    playBump();
    showModal({
      art: '<div class="modal-chest modal-emoji" aria-hidden="true">🦊</div>',
      title: 'Vulpea a ajuns prima!',
      body: '<p>Ea a ajuns la comoară la pasul <b>' + steps + '</b>. Numerele de pe hartă arată pe unde a trecut.</p>' +
        '<p class="bug-hint">Nu e neapărat un bug. Numără câți pași face programul tău' +
        (game.level.stones ? ' și gândește-te unde ai pus pietrele' : game.level.pack ? ' și ce ai pus în rucsac' : '') + '.</p>',
      actions: [{ label: 'Mă uit la urme 🐾', cls: 'btn-ghost', onClick: showDuelPrep }, { label: 'Schimb programul', cls: 'btn-primary' }]
    });
  }

  // după cursă aflăm regula adevărată
  function duelResult(level) {
    var rule = Engine.FOX_RULES[level.maps[0].fox.rule], right = game.duel.card === level.maps[0].fox.rule;
    return '<p class="duel-rule">' + (right ? '🎯 Ai ghicit regula Vulpii!' : '🦊 Regula Vulpii era alta decât cea aleasă de tine:') +
      '<b>' + rule.icon + ' ' + rule.txt + '</b></p>';
  }

  // ---------- Pregătirea: roluri, urme, cartonașe ----------
  function stopTraces() {
    if (!game || !game.duel) return;
    game.duel.timers.forEach(clearTimeout);
    game.duel.timers = [];
  }

  function showDuelPrep() {
    stopRun();
    game.duel.race = false;
    document.querySelector('.game').classList.add('duel-prep');
    $('duel').hidden = false;
    renderDuel();
    window.scrollTo(0, 0);
  }

  function startRace() {
    stopTraces();
    game.duel.race = true;
    $('duel').hidden = true;
    $('duel').innerHTML = '';
    document.querySelector('.game').classList.remove('duel-prep');
    renderBoard(); // tabla n-a putut măsura cât timp era ascunsă
    renderDuelStrip();
    if (!game.hunt) setGuide(levelHint());
    window.scrollTo(0, 0);
  }

  // fâșia de deasupra hărții, în timpul cursei: regula ghicită și drumul înapoi la urme
  function renderDuelStrip() {
    var box = $('duel-strip'), d = game.duel;
    box.hidden = !d;
    if (!d) return;
    var rule = d.card && Engine.FOX_RULES[d.card], st = game.level.stones;
    box.innerHTML = '<p>' + (rule ? '<b>Regula ghicită de tine:</b> ' + rule.icon + ' ' + rule.txt : '') + '</p>' +
      (st ? '<span class="ds-stones">🪨 ' + game.stones.length + ' din ' + st.n + '</span>' : '') +
      '<button type="button" class="btn btn-soft btn-sm">🐾 ' + (d.role ? 'Recrutul ' + d.role + ' · indicii' : 'Urmele') + '</button>';
    box.querySelector('button').addEventListener('click', showDuelPrep);
  }

  // o tablă mică, doar de privit; opts: { signs: ascunde semnele, stones, fox }
  function duelBoard(box, map, opts) {
    opts = opts || {};
    var board = document.createElement('div');
    board.className = 'board duel-board';
    box.appendChild(board);
    var mb = { map: map, board: board, size: 16 }; // mărimea bună o află fit(), când toate părțile sunt pe ecran
    mb.fit = function () {
      var cs = getComputedStyle(box), w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20;
      mb.size = Math.max(16, Math.floor(Math.min(w / map.cols, 330 / map.rows, 50)));
      mb.reset();
    };
    game.duel.boards.push(mb);
    mb.cell = function (r, c) { return board.querySelector('[data-rc="' + r + ',' + c + '"]'); };
    mb.put = function (el, r, c) { if (el) el.style.transform = 'translate(' + c * mb.size + 'px,' + r * mb.size + 'px)'; };
    mb.reset = function () {
      board.innerHTML = '';
      mb.hero = fillBoard(board, map, mb.size);
      if (mb.hero) {
        mb.hero.querySelector('.hero-arrow').hidden = true;
        mb.put(mb.hero, map.start.r, map.start.c);
      }
      mb.fox = board.appendChild(foxElement());
      mb.put(mb.fox, map.fox.start.r, map.fox.start.c);
      drawSigns(map, mb.cell, opts.hideSigns);
      if (opts.stones) markSpots(mb.cell);
      Object.keys(map.hidden).forEach(function (k) {
        if (opts.open) return;
        var rc = k.split(',').map(Number), q = document.createElement('span');
        q.className = 'fog';
        q.textContent = '?';
        mb.cell(rc[0], rc[1]).appendChild(q);
      });
    };
    mb.reset();
    return mb;
  }

  // Vulpea merge pe tabla mică; hero = comenzile eroului (la ultimul nivel ea se mișcă după el)
  function playFox(mb, path, hero, done) {
    var r = mb.map.start ? mb.map.start.r : 0, c = mb.map.start ? mb.map.start.c : 0, i = 0, d = game.duel;
    mb.reset();
    function tick() {
      i++;
      if (!game || game.duel !== d || !mb.board.isConnected || i >= path.length) { if (done && mb.board.isConnected) done(); return; }
      var p = path[i];
      if (hero) {
        var k = Engine.ABS_DIR[hero[i - 1]];
        r += Engine.DR[k];
        c += Engine.DC[k];
        mb.put(mb.hero, r, c);
      }
      mb.put(mb.fox, p.r, p.c);
      var el = mb.cell(p.r, p.c);
      footprint(el, i);
      mb.fox.classList.remove('stay');
      if (p.stay) { void mb.fox.offsetWidth; mb.fox.classList.add('stay'); }
      if ((p.eat || p.item) && el) el.classList.add('taken');
      if (p.item) mb.fox.querySelector('.fox-bag').textContent = Engine.ITEM_INFO[p.item].icon;
      d.timers.push(setTimeout(tick, 620));
    }
    d.timers.push(setTimeout(tick, 350));
  }

  function duelPart(parent, title, text) {
    var sec = document.createElement('div');
    sec.className = 'duel-part';
    sec.innerHTML = '<h4>' + title + '</h4>' + (text ? '<p>' + text + '</p>' : '');
    parent.appendChild(sec);
    return sec;
  }

  function costChips() {
    var all = game.level.maps[0].grid.join('');
    return '<div class="bt-costs">' + TERRAIN.map(function (t) {
      return all.indexOf(t[0]) < 0 ? '' : '<span>' + t[1] + ' ' + t[2] + ' <b>' + Engine.stepCost(t[0]) + '</b></span>';
    }).join('') + '<span>restul <b>1</b></span><span class="plus">⚡ bateria ta <b>' + game.level.maps[0].energy + '</b></span></div>';
  }

  function duelClues(box) {
    var level = game.level, d = level.duel, m = level.maps[0], solo = !game.duel.role;
    function sees(k) { return duelSees(k); }
    d.traces.forEach(function (t, i) {
      if (!sees('t' + i)) return;
      var many = d.traces.length > 1;
      var sec = duelPart(box, '🐾 Urma Vulpii' + (many ? ' (recrutul ' + (i + 1) + ')' : ''),
        t.hero ? 'Aici se mișcă și eroul. Privește ce face Vulpea după fiecare pas al lui.' : 'O hartă de probă. Privește pe unde merge Vulpea.');
      if (t.hero) sec.insertAdjacentHTML('beforeend', '<p class="duel-cmds">Eroul: ' + t.hero.map(function (x) { return ARROW_ICON[x]; }).join(' ') + '</p>');
      var map = Engine.parseGrid(t.grid, undefined, { fox: { rule: m.fox.rule, signs: t.signs }, energy: m.energy });
      var mb = duelBoard(sec, map);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-soft';
      b.textContent = '▶ Vezi cum merge';
      b.addEventListener('click', function () {
        audioCtx();
        b.disabled = true;
        playFox(mb, Engine.foxPath(map, 40, t.hero), t.hero, function () { b.disabled = false; b.textContent = '↺ Încă o dată'; });
      });
      sec.appendChild(b);
    });
    if (!d.roles) return;
    var grid = Engine.putStones(m.grid, game.stones);
    if (sees('map') && !m.variants && d.traces.length === 1) {
      var txt = level.stones && sees('stones') ? 'Locurile punctate sunt pentru cele ' + level.stones.n + ' pietre. Le pui când începe cursa.'
        : Object.keys(m.fox.signs || {}).length && sees('signs') ? 'Semnele galbene le citește doar Vulpea, în felul ei.' : 'Aici se ține cursa.';
      duelBoard(duelPart(box, '🗺️ Harta cursei', txt), Engine.parseGrid(grid, undefined, m), { stones: sees('stones'), hideSigns: !sees('signs') });
    }
    if (m.variants) m.variants.forEach(function (v, i) {
      if (!sees('v' + i)) return;
      var info = Engine.ITEM_INFO[Engine.ITEMS[v]];
      duelBoard(duelPart(box, '❓ Dacă sub „?” e ' + info.icon, 'Pe unde ar merge bine eroul în cazul ăsta? ⚡ Bateria: ' + m.energy + '.'),
        Engine.parseGrid(m.grid, v, m), { open: true });
    });
    if (level.buggy && sees('code')) {
      duelPart(box, '🐞 Programul stricat', 'Citește-l colegului, cartonaș cu cartonaș. Unde o ia eroul razna?')
        .appendChild(staticProgram(Engine.fromCompact(level.buggy)));
    }
    if (level.pack && sees('costs')) duelPart(box, '⚡ Cât costă terenul').insertAdjacentHTML('beforeend', costChips());
    if (level.pack && sees('tools')) {
      duelPart(box, '🎒 Uneltele', 'În rucsac încape una singură.').insertAdjacentHTML('beforeend', '<div class="bt-costs">' + level.pack.options.map(function (t) {
        var x = Engine.ITEM_INFO[t];
        return '<span>' + x.icon + ' ' + x.ro + ': ' + TOOL_USE[t] + '</span>';
      }).join('') + '</div>');
    }
    if (!solo) {
      var other = d.roles.map(function (r, i) {
        if (i + 1 === game.duel.role) return '';
        var names = r.filter(function (k) { return !sees(k); }).map(function (k) { return DUEL_SEES[k] || DUEL_SEES.t; });
        return names.length ? '<li><b>Recrutul ' + (i + 1) + '</b> vede ' + names.join(', ') + '.</li>' : '';
      }).join('');
      duelPart(box, '🗣️ Vorbiți între voi', 'Tu nu vezi tot. Întreabă și povestește, fără să vă uitați unul la ecranul celuilalt:').insertAdjacentHTML('beforeend', '<ul>' + other + '</ul>');
    }
  }

  function renderRoles(box) {
    var n = game.level.duel.roles.length;
    var sec = duelPart(box, n === 2 ? '🤝 Nivel în doi' : '🤝 Nivel în trei',
      'Deschideți nivelul fiecare pe laptopul lui și alegeți roluri diferite. Fiecare vede doar o parte din indicii, apoi scrieți același plan.' +
      (n === 3 ? ' Dacă sunteți doar doi, unul dintre voi face pe rând rolurile 2 și 3.' : ''));
    sec.classList.add('wide');
    var row = document.createElement('div');
    row.className = 'duel-roles';
    function pick(label, role, cls) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + cls;
      b.textContent = label;
      b.addEventListener('click', function () { game.duel.role = role; renderDuel(); });
      row.appendChild(b);
    }
    for (var i = 1; i <= n; i++) pick('Recrutul ' + i, i, 'btn-primary');
    pick('Joc singur', 0, 'btn-ghost');
    sec.appendChild(row);
  }

  function renderCards(box) {
    var level = game.level, sec = duelPart(box, '🃏 Care e regula Vulpii?', 'Alege cartonașul care se potrivește cu tot ce ai văzut' +
      (game.duel.role ? ' și ce ți-a povestit colegul' : '') + '. Afli dacă ai ghicit după cursă.');
    sec.classList.add('wide');
    var row = document.createElement('div');
    row.className = 'duel-cards';
    level.duel.cards.forEach(function (c) {
      var rule = Engine.FOX_RULES[c], b = document.createElement('button');
      b.type = 'button';
      b.className = 'duel-card' + (game.duel.card === c ? ' on' : '');
      b.setAttribute('aria-pressed', game.duel.card === c ? 'true' : 'false');
      b.innerHTML = '<span aria-hidden="true">' + rule.icon + '</span>' + rule.txt;
      b.addEventListener('click', function () {
        game.duel.card = c;
        qsa('#duel .duel-card').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        $('duel-go').disabled = !!level.duel.predict && !game.duel.tapped;
        if ($('duel-predict') && $('duel-predict').hidden) { $('duel-predict').hidden = false; game.duel.boards[game.duel.boards.length - 1].fit(); }
      });
      row.appendChild(b);
    });
    sec.appendChild(row);
  }

  // nivelul 1: copilul arată cu degetul unde va fi Vulpea pe harta cursei, apoi o vede mergând
  function renderPredict(box) {
    var m = game.level.maps[0], n = game.level.duel.predict;
    var sec = duelPart(box, '👉 Unde va fi Vulpea după ' + n + ' pași?', 'Asta e harta cursei. Aplică regula cu degetul, apoi atinge pătrățelul.');
    sec.classList.add('wide');
    sec.id = 'duel-predict';
    var map = Engine.parseGrid(m.grid, undefined, m), mb = duelBoard(sec, map);
    var say = document.createElement('p');
    say.className = 'duel-say';
    say.setAttribute('aria-live', 'polite');
    sec.appendChild(say);
    var busy = false;
    mb.board.classList.add('tappable');
    mb.board.addEventListener('click', function (e) {
      var cell = e.target.closest('.cell.path');
      if (!cell || busy) return;
      busy = true;
      var rc = cell.dataset.rc, path = Engine.foxPath(map, n), end = path[path.length - 1];
      say.textContent = 'Să vedem…';
      playFox(mb, path, null, function () {
        busy = false;
        game.duel.tapped = true;
        $('duel-go').disabled = !game.duel.card;
        mb.cell(rc.split(',')[0], rc.split(',')[1]).classList.add('guess');
        var ok = rc === end.r + ',' + end.c;
        say.textContent = ok ? 'Exact acolo! 🎯 Acum știi pe unde vine.' : 'A ajuns în altă parte. Uită-te la pașii numerotați: se potrivesc cu cartonașul tău? Poți încerca din nou.';
        playDing(ok ? 1100 : 500);
      });
    });
    sec.hidden = !game.duel.card; // întâi regula, apoi prezicerea
  }

  function renderDuel() {
    stopTraces();
    game.duel.boards = [];
    var box = $('duel'), d = game.duel, level = game.level;
    box.innerHTML = '<div class="duel-head"><span class="duel-fox" aria-hidden="true">🦊</span><div><h3>Vulpea are o regulă secretă</h3>' +
      '<ol class="duel-steps"><li>Privește urmele</li><li>Ghicește regula</li><li>Câștigă cursa</li></ol></div></div><div class="duel-parts"></div>';
    var parts = box.querySelector('.duel-parts');
    if (d.role === null) { renderRoles(parts); return; }
    if (level.duel.roles) {
      var who = document.createElement('button');
      who.type = 'button';
      who.className = 'btn btn-ghost btn-sm';
      who.textContent = (d.role ? 'Recrutul ' + d.role : 'Joc singur') + ' · schimbă rolul';
      who.addEventListener('click', function () { d.role = null; renderDuel(); });
      box.querySelector('.duel-head').appendChild(who);
    }
    duelClues(parts);
    if (parts.children.length === 1) parts.firstChild.classList.add('wide');
    renderCards(parts);
    if (level.duel.predict) renderPredict(parts);
    var go = document.createElement('button');
    go.type = 'button';
    go.id = 'duel-go';
    go.className = 'btn btn-go btn-big';
    go.textContent = 'La cursă! 🏁';
    go.disabled = !d.card || (!!level.duel.predict && !d.tapped);
    go.addEventListener('click', startRace);
    box.appendChild(go);
    fitDuelBoards();
  }

  function fitDuelBoards() { game.duel.boards.forEach(function (mb) { if (mb.board.clientWidth) mb.fit(); }); }

  // ---------- Insigna și panoul profesorului ----------
  function duelPerfect(progress) {
    return worldLevels(worldById(DUEL_WORLD)).filter(function (l) { return (progress[l.id] || {}).stars === 3; }).length;
  }
  function hasMindBadge(progress) { return !!progress[MIRROR_ID] && duelPerfect(progress) >= 5; }

  function renderDuelBadge(sec) {
    var p = profile, box = document.createElement('div'), perfect = duelPerfect(p.progress);
    box.className = 'badge-box';
    box.innerHTML = '<h3>🏅 Insigna Erou al minții</h3><ul class="badge-steps"></ul>';
    sec.appendChild(box);
    box.querySelector('ul').innerHTML = [
      { ok: !!p.progress[MIRROR_ID], text: 'Câștigi ultima cursă cu Vulpea, „Oglinda”.' },
      { ok: perfect >= 5, text: 'Iei 3 stele la cel puțin 5 nivele: ' + Math.min(perfect, 5) + ' din 5.' }
    ].map(function (s) { return '<li class="' + (s.ok ? 'ok' : '') + '"><i>' + (s.ok ? '✅' : '⬜') + '</i>' + s.text + '</li>'; }).join('');
    if (hasMindBadge(p.progress) && !p.mindBadge && !preview) {
      p.mindBadge = new Date().toISOString();
      save();
      showModal({ art: '<div class="modal-chest modal-emoji" aria-hidden="true">🏅</div>', title: 'Ești Erou al minții!',
        body: '<p>Bufnița îți prinde insigna pe piept, iar Vulpea bate din palme. Ai observat, ai ghicit reguli și ai câștigat cu planuri bune. 🦊🦉</p>',
        actions: [{ label: 'Super!' }] });
    }
  }

  function renderDuelPanel(names) {
    var box = $('t-duel'), list = names.map(function (n) {
      var pr = teacherData[n].progress;
      return { name: n, done: worldLevels(worldById(DUEL_WORLD)).filter(function (l) { return pr[l.id]; }).length, stars: duelPerfect(pr), badge: hasMindBadge(pr) };
    }).filter(function (x) { return x.done; }).sort(function (a, b) { return b.badge - a.badge || b.done - a.done || a.name.localeCompare(b.name, 'ro'); });
    box.innerHTML = list.length ? '' : '<p class="fair-note">Încă n-a terminat niciun copil vreo cursă.</p>';
    list.forEach(function (x) {
      var row = document.createElement('span');
      row.className = 'tourney-row' + (x.badge ? ' top' : '');
      row.textContent = (x.badge ? '🏅 ' : '') + x.name + ' · ' + x.done + ' din 10 nivele, ' + x.stars + ' cu 3 stele';
      box.appendChild(row);
    });
  }

  // ================= Misiunea 6 · Inventatorul =================
  // Atelierele (nivelele 51–60): copilul își desenează harta, o testează scriind programul,
  // iar invenția de la atelierul 10 merge la profesor și, aprobată, la târgul clasei.
  // Tot ce scriu copiii (nume, întrebări, răspunsuri) se afișează doar prin textContent sau esc.
  var INVENTOR_WORLD = 6;
  var FAIR_OFFLINE = 'Târgul are nevoie de internet. Când ești conectat, aici apar invențiile colegilor.';
  var STATUS_TEXT = {
    pending: 'Trimisă profesorului pentru aprobare ⏳',
    approved: 'Aprobată! Invenția ta e la târgul clasei 🎪',
    rejected: 'Profesorul te roagă să mai lucrezi la ea. Schimb-o și testeaz-o din nou.',
    unsent: 'Încă n-a ajuns la profesor: e nevoie de internet. Testeaz-o din nou când ești conectat.'
  };
  var atelier = null; // { n, inv, piece } cât timp e deschis un atelier

  function inventorState() {
    if (!profile.inventions) profile.inventions = {}; // invențiile terminate, pe ateliere
    if (!profile.atelierDrafts) profile.atelierDrafts = {}; // ce desenează copilul acum
    if (!profile.fairSolved) profile.fairSolved = []; // invențiile colegilor rezolvate (id-uri)
  }

  function workshopLevel(n) { return LEVELS.filter(function (l) { return l.workshop === n; })[0] || null; }

  // aceeași invenție (fără programul de test): nu o mai trimitem încă o dată
  function sameInvention(a, b) {
    function key(x) { var c = clone(x || {}); delete c.solution; return JSON.stringify(c); }
    return !!a && !!b && key(a) === key(b);
  }

  // iconițele pieselor folosite pe o hartă (pentru cartonașele de la târg)
  function pieceIcons(grid, max) {
    var seen = {}, out = [];
    (grid || []).join('').split('').forEach(function (ch) {
      if (seen[ch] || '.#ST'.indexOf(ch) >= 0) return;
      seen[ch] = 1;
      var p = Workshop.piece(ch);
      if (p) out.push(p.icon);
    });
    return out.slice(0, max || 8).join('');
  }

  // ---------- Pe ecranul misiunii: insigna și târgul clasei ----------
  function renderInventor(sec) {
    inventorState();
    var p = profile;

    var badge = document.createElement('div');
    badge.className = 'badge-box';
    badge.innerHTML = '<h3>🏅 Insigna Inventator</h3><ul class="badge-steps"></ul>';
    sec.appendChild(badge);

    var fair = document.createElement('div');
    fair.className = 'fair';
    fair.innerHTML = '<h3>🎪 Târgul clasei</h3><p class="fair-note"></p><div class="fair-list"></div>';
    sec.appendChild(fair);
    var note = fair.querySelector('.fair-note'), list = fair.querySelector('.fair-list');

    drawBadge(badge.querySelector('ul'));
    if (preview) {
      note.textContent = 'Aici copiii văd invențiile aprobate ale colegilor de clasă. În previzualizare, târgul nu se încarcă.';
      return;
    }
    if (!Cloud.enabled) { note.textContent = FAIR_OFFLINE; return; }
    note.textContent = 'Se încarcă invențiile colegilor…';

    Cloud.inventions.mine(p.name).then(function (mine) {
      if (p !== profile || !mine) return;
      restoreInventions(mine);
      if (sec.isConnected) drawBadge(badge.querySelector('ul'));
    }, function () { /* fără internet rămân datele din browser */ });

    Cloud.inventions.fair(p.name).then(function (items) {
      if (p !== profile || !sec.isConnected) return;
      items = Array.isArray(items) ? items : [];
      var shown = 0;
      items.forEach(function (it) {
        var inv = Workshop.sanitize(it.data, Workshop.COUNT);
        if (!inv) return; // ceva nepotrivit venit de pe server: nu-l arătăm
        list.appendChild(fairCard(it, inv));
        shown++;
      });
      note.textContent = shown
        ? 'Invențiile colegilor, aprobate de profesor. Alege una și găsește drumul spre comoară!'
        : 'Încă nu e nicio invenție a colegilor la târg. Revino mai târziu!';
    }, function () {
      if (sec.isConnected) note.textContent = FAIR_OFFLINE;
    });
  }

  function fairCard(it, inv) {
    var solved = !!it.solved || profile.fairSolved.indexOf(it.id) >= 0;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'fair-card' + (solved ? ' solved' : '');
    var title = document.createElement('b');
    title.textContent = inv.title;
    var who = document.createElement('small');
    who.textContent = 'de ' + Workshop.clean(it.author, 40) + (solved ? ' · rezolvată ✓' : '');
    var icons = document.createElement('span');
    icons.className = 'fair-icons';
    icons.setAttribute('aria-hidden', 'true');
    icons.textContent = pieceIcons(inv.grid);
    b.appendChild(title);
    b.appendChild(who);
    b.appendChild(icons);
    b.addEventListener('click', function () {
      openLevel(Workshop.buildLevel(inv, { id: 'fair' + it.id, fair: true, author: it.author, fairId: it.id }));
    });
    return b;
  }

  // ce știe serverul despre invențiile copilului (de pe alt calculator sau aprobate între timp)
  function restoreInventions(mine) {
    var changed = false;
    (mine.inventions || []).forEach(function (it) {
      var n = Workshop.numberOf(it.workshop);
      if (!n) return;
      if (n === Workshop.COUNT) {
        if (profile.inventionStatus !== it.status) { profile.inventionStatus = it.status; changed = true; }
        var solvers = Number(it.solvers) || 0;
        if (profile.inventionSolvers !== solvers) { profile.inventionSolvers = solvers; changed = true; }
      }
      if (!profile.inventions[n]) {
        var inv = Workshop.sanitize(it.data, n);
        if (inv) { profile.inventions[n] = Workshop.pack(n, inv, null); changed = true; }
      }
    });
    var solved = Number(mine.solved) || 0;
    if ((profile.fairSolvedOnline || 0) !== solved) { profile.fairSolvedOnline = solved; changed = true; }
    if (changed) save();
  }

  // Insigna Inventator: trei condiții, fiecare cu starea ei; felicitarea apare o singură dată.
  function drawBadge(ul) {
    var steps = [
      { ok: !!profile.progress[Workshop.idOf(Workshop.COUNT)], text: 'Termini atelierul 10 (invenția pentru târg).' },
      { ok: (profile.inventionSolvers || 0) > 0, text: 'Un coleg îți rezolvă invenția la târg.' },
      { ok: profile.fairSolved.length > 0 || (profile.fairSolvedOnline || 0) > 0, text: 'Rezolvi invenția unui coleg.' }
    ];
    ul.innerHTML = '';
    steps.forEach(function (s) {
      var li = document.createElement('li');
      li.className = s.ok ? 'ok' : '';
      var mark = document.createElement('i');
      mark.textContent = s.ok ? '✅' : '⬜';
      li.appendChild(mark);
      li.appendChild(document.createTextNode(s.text));
      ul.appendChild(li);
    });
    var all = steps.every(function (s) { return s.ok; });
    if (all && !profile.inventorBadge && !preview) {
      profile.inventorBadge = new Date().toISOString();
      save();
      showModal({
        art: '<div class="modal-chest modal-emoji" aria-hidden="true">🏅</div>',
        title: 'Insigna Inventator e a ta!',
        body: '<p>Ai construit o invenție, colegii au rezolvat-o, iar tu ai rezolvat-o pe a lor. Ești un adevărat Inventator! 💡</p>',
        actions: [{ label: 'Super!' }]
      });
    }
  }

  // ---------- Ecranul atelierului ----------
  function atelierDraft(n) {
    var d = profile.atelierDrafts[n] || profile.inventions[n];
    var inv = d && Array.isArray(d.grid) ? clone(d) : null;
    for (var k = n - 1; !inv && k >= 1; k--) {
      var prev = profile.inventions[k] || profile.atelierDrafts[k];
      if (prev && Array.isArray(prev.grid)) {
        inv = { title: '', grid: prev.grid.slice(), npc: prev.npc ? clone(prev.npc) : null,
          hide: Array.isArray(prev.hide) ? prev.hide.slice() : [], limit: null };
      }
    }
    if (!inv) {
      var g = Workshop.emptyGrid(7, 5);
      g = Workshop.setCell(g, 2, 1, 'S');
      g = Workshop.setCell(g, 2, 5, 'T');
      inv = { title: '', grid: g, npc: null, hide: [], limit: null };
    }
    inv.workshop = n;
    if (!Array.isArray(inv.hide)) inv.hide = [];
    return inv;
  }

  function openAtelier(n) {
    stopRun();
    inventorState();
    var w = Workshop.info(n);
    if (!w) return;
    var fresh = Workshop.kit(n).filter(function (p) { return p.n === n && p.ch !== '.'; })[0];
    atelier = { n: n, inv: atelierDraft(n), piece: fresh ? fresh.ch : '#' };
    mapWorld = INVENTOR_WORLD;
    document.documentElement.style.setProperty('--world', worldById(INVENTOR_WORLD).color);
    $('at-title').textContent = 'Atelierul ' + n + ' · ' + w.name;
    setNeed(atelierIntro(n));
    $('at-errors').innerHTML = '';
    fillAtelierForm();
    renderKit();
    show('screen-atelier'); // întâi afișăm ecranul, ca harta să-și poată măsura lățimea
    renderAtelier();
  }

  // ce spune Bufnița în atelier: piesele noi (indiciul nivelului), apoi cerința atelierului
  function atelierIntro(n) {
    var lvl = LEVELS.filter(function (l) { return l.world === INVENTOR_WORLD && l.workshop === n; })[0];
    var first = n === 1 && !profile.progress[Workshop.idOf(1)] ? worldById(INVENTOR_WORLD).intro + ' ' : '';
    return first + (lvl && lvl.hint ? lvl.hint + ' ' : '') + 'Cerința: ' + Workshop.info(n).need;
  }

  function setNeed(text, mood) {
    var b = $('at-need');
    b.textContent = text;
    b.className = 'bubble' + (mood ? ' ' + mood : '');
  }

  function storeDraft() {
    profile.atelierDrafts[atelier.n] = clone(atelier.inv);
    save();
  }

  function renderKit() {
    var box = $('at-kit');
    box.innerHTML = '';
    Workshop.kit(atelier.n).forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'at-piece' + (p.ch === atelier.piece ? ' on' : '') + (p.n === atelier.n && p.ch !== '.' ? ' new' : '');
      b.setAttribute('aria-pressed', p.ch === atelier.piece ? 'true' : 'false');
      var ico = document.createElement('span');
      ico.className = 'at-ico';
      ico.setAttribute('aria-hidden', 'true');
      setPieceIcon(ico, p.ch, p.icon);
      b.appendChild(ico);
      b.appendChild(document.createTextNode(p.name));
      b.addEventListener('click', function () { atelier.piece = p.ch; renderKit(); });
      box.appendChild(b);
    });
  }

  function setPieceIcon(el, ch, icon) {
    if (ch === 'T') el.innerHTML = '<img src="assets/comoara.svg" alt="" class="at-chest">';
    else el.textContent = icon;
  }

  function renderAtelier() {
    renderAtelierBoard();
    renderAtelierExtras();
    renderAtelierStatus();
  }

  function renderAtelierBoard() {
    var g = atelier.inv.grid, rows = g.length, cols = g[0].length;
    var board = $('at-board');
    board.innerHTML = ''; // tabla veche nu trebuie să lățească ce măsurăm
    var room = board.parentNode.clientWidth - 24;
    var size = Math.max(28, Math.min(52, Math.floor(room / cols) - 2));
    board.style.setProperty('--at-cell', size + 'px');
    board.style.gridTemplateColumns = 'repeat(' + cols + ', var(--at-cell))';
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var ch = g[r][c];
        var edge = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
        var p = Workshop.piece(ch);
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'at-cell' + (ch === '#' ? ' wall' : '') + (edge ? ' edge' : '');
        b.disabled = edge;
        setPieceIcon(b, ch, ch === '#' || ch === '.' || !p ? '' : p.icon);
        b.setAttribute('aria-label', (p ? p.name : 'Gol') + ', rândul ' + (r + 1) + ', coloana ' + (c + 1));
        if (!edge) b.addEventListener('click', paintCell.bind(null, r, c));
        board.appendChild(b);
      }
    }
  }

  // piesa aleasă se pune pe căsuță; aceeași piesă încă o dată o șterge
  function paintCell(r, c) {
    var g = atelier.inv.grid;
    var ch = g[r][c] === atelier.piece && atelier.piece !== '.' ? '.' : atelier.piece;
    atelier.inv.grid = Workshop.setCell(g, r, c, ch);
    $('at-errors').innerHTML = '';
    storeDraft();
    renderAtelier();
  }

  // valorile din formular, la deschiderea atelierului
  function fillAtelierForm() {
    var inv = atelier.inv, n = atelier.n;
    $('at-name').value = inv.title || '';
    $('at-cols').value = String(inv.grid[0].length);
    $('at-rows').value = String(inv.grid.length);
    var npc = inv.npc || {};
    $('at-npc-who').value = npc.who || Workshop.NPC_WHO[0].who;
    $('at-npc-name').value = npc.name || '';
    $('at-npc-q').value = npc.q || '';
    var opts = qsa('#at-npc .at-opt');
    opts.forEach(function (o, i) { o.value = (npc.options || [])[i] || ''; });
    qsa('#at-npc input[name="at-correct"]').forEach(function (x, i) { x.checked = npc.answer === i; });
    $('at-limit').value = inv.limit != null ? String(inv.limit) : '';
    $('at-limit-row').hidden = !Workshop.usesLimit(n);
    $('at-limit').placeholder = n === Workshop.COUNT ? 'fără limită' : '';
  }

  // personajul, căsuțele „?” și limita apar doar când e nevoie de ele
  function renderAtelierExtras() {
    var inv = atelier.inv;
    var hasNpc = Workshop.count(inv.grid, 'N') > 0;
    $('at-npc').hidden = !hasNpc;
    if (hasNpc) readNpc();
    var hidden = Workshop.count(inv.grid, '?');
    $('at-hide').hidden = !hidden;
    var list = $('at-hide-list');
    list.innerHTML = '';
    for (var i = 0; i < Math.min(hidden, Workshop.LIMITS.maxHidden); i++) {
      var label = document.createElement('label');
      label.className = 'at-field';
      label.appendChild(document.createTextNode('Căsuța „?” numărul ' + (i + 1)));
      var sel = document.createElement('select');
      [['', 'Alege…'], ['k', '🔑 cheia (pentru ușă)'], ['l', '🔦 lanterna (pentru pivniță)']].forEach(function (o) {
        var opt = document.createElement('option');
        opt.value = o[0];
        opt.textContent = o[1];
        sel.appendChild(opt);
      });
      sel.value = inv.hide[i] === 'k' || inv.hide[i] === 'l' ? inv.hide[i] : '';
      sel.addEventListener('change', (function (idx, s) {
        return function () { atelier.inv.hide[idx] = s.value || '.'; storeDraft(); };
      })(i, sel));
      label.appendChild(sel);
      list.appendChild(label);
    }
  }

  function renderAtelierStatus() {
    var n = atelier.n, el = $('at-status');
    var st = n === Workshop.COUNT && profile.progress[Workshop.idOf(n)] ? profile.inventionStatus : null;
    el.className = 'at-status' + (st ? ' ' + st : '');
    if (preview) el.textContent = 'Previzualizare: poți testa atelierul, dar nu se salvează nimic.';
    else if (st && STATUS_TEXT[st]) el.textContent = STATUS_TEXT[st];
    else el.textContent = profile.progress[Workshop.idOf(n)] ? 'Atelier terminat ✓ Poți să-ți îmbunătățești invenția oricând.' : '';
  }

  // personajul din formular → invenție (răspunsurile goale nu se pun; cel bifat rămâne cel corect)
  function readNpc() {
    var raw = qsa('#at-npc .at-opt').map(function (o) { return o.value; });
    var pick = qsa('#at-npc input[name="at-correct"]').filter(function (x) { return x.checked; })[0];
    var options = [], answer = -1;
    raw.forEach(function (o, i) {
      if (!Workshop.clean(o, 1000)) return;
      if (pick && Number(pick.value) === i) answer = options.length;
      options.push(o);
    });
    atelier.inv.npc = { who: $('at-npc-who').value, name: $('at-npc-name').value, q: $('at-npc-q').value, options: options, answer: answer };
  }

  function readLimit() {
    var v = $('at-limit').value.trim();
    atelier.inv.limit = v === '' ? null : Number(v);
  }

  // listele de mărimi și personaje se fac o singură dată
  (function initAtelierForm() {
    var L = Workshop.LIMITS;
    function fill(sel, from, to) {
      for (var i = from; i <= to; i++) {
        var o = document.createElement('option');
        o.value = String(i);
        o.textContent = String(i);
        sel.appendChild(o);
      }
    }
    fill($('at-cols'), L.minCols, L.maxCols);
    fill($('at-rows'), L.minRows, L.maxRows);
    Workshop.NPC_WHO.forEach(function (x) {
      var o = document.createElement('option');
      o.value = x.who;
      o.textContent = x.who + ' ' + x.name;
      $('at-npc-who').appendChild(o);
    });
  })();

  $('at-name').addEventListener('input', function () { atelier.inv.title = this.value; storeDraft(); });
  ['at-cols', 'at-rows'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      atelier.inv.grid = Workshop.resize(atelier.inv.grid, Number($('at-cols').value), Number($('at-rows').value));
      storeDraft();
      renderAtelier();
    });
  });
  $('at-npc').addEventListener('input', function () { readNpc(); storeDraft(); });
  $('at-npc').addEventListener('change', function () { readNpc(); storeDraft(); });
  $('at-limit').addEventListener('input', function () { readLimit(); storeDraft(); });

  $('at-back').addEventListener('click', function () {
    atelier = null;
    mapWorld = INVENTOR_WORLD;
    showMap();
  });

  $('at-clear').addEventListener('click', function () {
    showModal({
      title: 'Golești harta?',
      body: '<p>Rămân doar startul 🏁 și comoara 💰. Numele și celelalte câmpuri nu se schimbă.</p>',
      actions: [{ label: 'Nu', cls: 'btn-ghost' }, { label: 'Da, golește', cls: 'btn-danger', onClick: function () {
        var g = atelier.inv.grid;
        var fresh = Workshop.emptyGrid(g[0].length, g.length);
        fresh = Workshop.setCell(fresh, 1, 1, 'S');
        fresh = Workshop.setCell(fresh, g.length - 2, g[0].length - 2, 'T');
        atelier.inv.grid = fresh;
        atelier.inv.hide = [];
        storeDraft();
        renderAtelier();
      } }]
    });
  });

  $('at-test').addEventListener('click', function () {
    var inv = atelier.inv;
    inv.title = $('at-name').value;
    if (Workshop.count(inv.grid, 'N')) readNpc(); else inv.npc = null;
    if (Workshop.usesLimit(atelier.n)) readLimit(); else inv.limit = null;
    storeDraft();
    var errs = Workshop.validate(atelier.n, inv);
    var ul = $('at-errors');
    ul.innerHTML = '';
    errs.forEach(function (e) {
      var li = document.createElement('li');
      li.textContent = e;
      ul.appendChild(li);
    });
    if (errs.length) {
      setNeed('Aproape gata! Mai sunt câteva lucruri de pus la punct înainte de test (le vezi în dreapta). Cerința: ' +
        Workshop.info(atelier.n).need, 'warn');
      return;
    }
    var test = clone(inv);
    test.workshop = atelier.n;
    openLevel(Workshop.buildLevel(test));
  });

  window.addEventListener('resize', function () {
    if (atelier && !$('screen-atelier').hidden) renderAtelierBoard();
  });

  // ---------- După ce programul a ajuns la comoară pe toate variantele ----------
  function inventionWon() {
    var level = game.level, n = level.workshop, inv = level.invention;
    var prog = game.editor.getProgram();
    setGuide('Ai găsit comoara! 🎉', 'good');
    if (level.fair) { fairWon(level); return; }

    var lost = Workshop.losingVariant(inv, prog);
    var missing = lost !== null ? 'Programul nu merge orice ar fi sub căsuțele „?”.' : Workshop.condition(n, inv, prog);
    var back = { label: 'Înapoi la atelier', cls: 'btn-primary', onClick: function () { openAtelier(n); } };
    if (missing) {
      setGuide(missing, 'warn');
      var why = document.createElement('p');
      why.textContent = missing;
      showModal({
        art: '<div class="modal-chest modal-emoji" aria-hidden="true">🛠️</div>',
        title: 'Aproape gata!',
        body: '<p>Eroul a ajuns la comoară, dar atelierul cere ceva în plus:</p>' + why.outerHTML,
        actions: [{ label: 'Mai încerc', cls: 'btn-ghost', onClick: resetHero }, back]
      });
      return;
    }

    var wasDone = !!profile.progress[level.id];
    var body = '<div class="big-stars">' + starsHtml(3) + '</div>';
    if (preview) {
      body += '<p>Invenția merge! În previzualizare nu se salvează și nu se trimite nimic.</p>';
    } else {
      inventorState();
      var packed = Workshop.pack(n, inv, prog);
      var before = profile.inventions[n];
      Store.recordWin(profile, level.id, 3, Engine.countBlocks(prog), clone(prog));
      profile.inventions[n] = packed;
      delete profile.atelierDrafts[n]; // invenția terminată e acum cea salvată
      var send = Cloud.enabled && !(wasDone && sameInvention(before, packed) && profile.inventionStatus !== 'unsent');
      if (n === Workshop.COUNT && send) profile.inventionStatus = 'pending';
      if (n === Workshop.COUNT && !Cloud.enabled) profile.inventionStatus = 'unsent';
      save();
      syncProfile();
      if (send) sendInvention(n, packed);
      if (n !== Workshop.COUNT) body += '<p>Atelierul ' + n + ' e gata! Invenția ta a fost salvată. 💡</p>';
      else if (profile.inventionStatus === 'unsent') body += '<p>Invenția ta e gata și salvată pe acest calculator. Ca s-o trimiți profesorului, e nevoie de internet.</p>';
      else body += '<p>Invenția ta e gata! <b>Trimisă profesorului pentru aprobare.</b> Când o aprobă, ajunge la târgul clasei. 🎪</p>';
    }

    var next = n < Workshop.COUNT ? workshopLevel(n + 1) : null;
    var actions = [{ label: 'Nivele', cls: 'btn-ghost', onClick: function () { mapWorld = INVENTOR_WORLD; showMap(); } }];
    if (next && levelUnlocked(next)) {
      back.cls = 'btn-ghost';
      actions.push(back, { label: 'Atelierul următor ▶', cls: 'btn-primary', onClick: function () { openAtelier(n + 1); } });
    } else {
      actions.push(back);
    }
    showModal({
      art: '<img src="assets/comoara.svg" alt="" class="modal-chest">',
      title: wasDone ? 'Bravo, din nou!' : 'Invenția ta merge!',
      body: body,
      actions: actions
    });
  }

  function sendInvention(n, packed) {
    var p = profile;
    Cloud.inventions.save(p.name, Workshop.idOf(n), packed).then(function (r) {
      if (n !== Workshop.COUNT || !r || !r.status) return;
      p.inventionStatus = r.status;
      Store.saveProfile(p);
    }, function () {
      if (n !== Workshop.COUNT) return; // atelierele 1–9 rămân oricum salvate în browser
      p.inventionStatus = 'unsent';
      Store.saveProfile(p);
      if (p === profile && game && game.level.invention) {
        setGuide('Invenția e salvată pe acest calculator, dar n-am putut-o trimite profesorului. Verifică internetul și testeaz-o din nou.', 'warn');
      }
    });
  }

  // invenția unui coleg, rezolvată la târg
  function fairWon(level) {
    var author = document.createElement('b');
    author.textContent = Workshop.clean(level.author, 40);
    var body = '<div class="big-stars">' + starsHtml(3) + '</div><p>Ai rezolvat invenția lui ' + author.outerHTML + '! 🎪</p>';
    if (preview) {
      body += '<p>În previzualizare nu se salvează nimic.</p>';
    } else {
      inventorState();
      if (profile.fairSolved.indexOf(level.fairId) < 0) { profile.fairSolved.push(level.fairId); save(); }
      if (Cloud.enabled) Cloud.inventions.solve(profile.name, level.fairId).catch(function () { /* rămâne în browser */ });
    }
    showModal({
      art: '<img src="assets/comoara.svg" alt="" class="modal-chest">',
      title: 'Comoara e a ta!',
      body: body,
      actions: [{ label: 'Mai încerc', cls: 'btn-ghost', onClick: resetHero },
        { label: 'Înapoi la târg', cls: 'btn-primary', onClick: function () { mapWorld = INVENTOR_WORLD; showMap(); } }]
    });
  }

  $('btn-run').addEventListener('click', function () {
    audioCtx(); // pornește sunetul la click, altfel unele browsere (Safari) îl blochează
    if (game.hunt) { huntBlocked(); return; }
    if (game.plant) { setGuide('Programul tău a mers deja. Acum atinge un cartonaș ca să ascunzi gândacul. 🐞', 'warn'); return; }
    if (!game.run && !startRun()) return;
    game.run.auto = true;
    if (game.run.paused) return; // eroul a ajuns la un personaj
    clearTimeout(game.run.timer);
    stepOnce();
  });

  $('btn-step').addEventListener('click', function () {
    audioCtx();
    if (game.hunt) { huntBlocked(); return; }
    if (game.plant) return;
    if (!game.run) {
      if (!startRun()) return;
    } else {
      game.run.auto = false;
      if (game.run.paused) return;
      clearTimeout(game.run.timer);
    }
    stepOnce();
  });

  $('btn-reset').addEventListener('click', function () {
    stopRun();
    if (game.mapIndex !== 0) loadMap(0); else resetHero();
    setGuide(levelHint());
  });

  // doar în previzualizare: profesorul vede o soluție scurtă (cu cele mai puține blocuri)
  $('btn-solution').addEventListener('click', function () {
    stopRun();
    if (game.level.pack) setPack(game.level.pack.best.slice());
    if (game.level.stones) setStones(clone(game.level.stones.best));
    if (game.hunt) endHunt();
    game.editor.setProgram(Engine.fromCompact(game.level.solution));
    if (game.level.best) { setGuide('Cel mai bun plan: rămân ' + game.level.best + ' ⚡ (3 stele). Apasă „Pornește” ca să-l vezi.', 'good'); return; }
    setGuide('O soluție cu ' + game.level.optimal + ' blocuri (3 stele). Apasă „Pornește” ca s-o vezi.', 'good');
  });

  $('btn-clear').addEventListener('click', function () {
    if (!game.editor.count() || game.hunt || game.plant) return;
    showModal({
      title: 'Ștergi tot programul?',
      actions: [{ label: 'Nu', cls: 'btn-ghost' }, { label: 'Da, șterge', cls: 'btn-danger', onClick: function () { game.editor.clear(); } }]
    });
  });

  $('speed').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    qsa('#speed button').forEach(function (x) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
    });
    var hero = $('hero');
    if (hero) hero.style.setProperty('--speed', Math.min(speed() * 0.85, 420) + 'ms');
  });

  $('game-back').addEventListener('click', function () {
    var l = game && game.level;
    if (l && l.invention && !l.fair) openAtelier(l.workshop); // testul unei invenții: înapoi la atelierul ei
    else showMap();
  });

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (!game || $('screen-game').hidden) return;
      if (game.duel && !game.duel.race) { if (!game.duel.timers.length) fitDuelBoards(); return; }
      var size = cellSize();
      if (size === game.cell) return;
      game.cell = size;
      $('board').style.setProperty('--cell', size + 'px');
      var st = game.run ? game.run.st : null;
      if (st) placeHero(st.r, st.c, st.dir, true);
      if (st && st.fox) placeFox(st.fox.r, st.fox.c, true);
      else resetHero();
    }, 150);
  });

  // ================= Dosarele detectivului (Misiunea 4) =================
  // În Misiunea 4, trei personaje dau pe drum câte un dosar cu 3 sarcini care recapitulează misiunile de dinainte.
  // Tot pe acest ecran apar și întrebările personajelor (un dosar cu o singură sarcină, care nu se salvează).
  // Încercările sunt nelimitate; la o greșeală Bufnița dă un indiciu, niciodată răspunsul.
  // La final, dosarul se salvează ca un nivel (id 101–103) cu 0 stele și numărul de greșeli în „blocks”.
  var chal = null; // { c, step, mistakes, mb, timer, busy, npc, onDone }

  var CH_HINTS = {
    pick: 'Nu e acesta. Pune degetul pe punctul de start și urmărește programul pas cu pas, pe fiecare desen.',
    block: 'Nu e acesta. Pune degetul pe START și urmărește programul pe hartă, bloc cu bloc. Unde se încurcă eroul?',
    fix: 'Încă nu. Uită-te pe hartă încotro trebuia să meargă eroul în locul acela.',
    fixN: 'Încă nu. Numără pe hartă câți pași trebuie făcuți acolo.',
    fixCond: 'Încă nu. Gândește-te ce are eroul în rucsac când ajunge acolo și ce poate face fără el.',
    order: 'Ordinea contează! Urmărește drumul cu degetul, de la START până la comoară.',
    where: 'Nu chiar. Urmărește programul cu degetul, pas cu pas. Ai grijă de câte ori se repetă fiecare buclă!',
    whereFlat: 'Nu chiar. Urmărește programul cu degetul, pas cu pas, și uită-te bine pe ce pătrățele calcă eroul.',
    build: 'Programul nu a mers încă. Uită-te unde s-a oprit eroul și repară.',
    draw: 'Desenul nu seamănă încă cu cel din plic. Uită-te ce lipsește și ce e în plus.'
  };

  function openChallenge(c, npc, onDone) {
    stopChallenge();
    chal = { c: c, step: 0, mistakes: 0, npc: npc, onDone: onDone };
    document.documentElement.style.setProperty('--world', worldById(c.world).color);
    $('ch-title').textContent = c.name + ' · ' + c.topic;
    show('screen-challenge');
    renderChSteps();
    setChSpeaker(npc.who);
    setChText(npc.say + ' ' + c.intro + ' Rezolvă cele ' + c.tasks.length + ' sarcini ca să mergi mai departe.');
    var body = $('ch-body');
    body.className = 'ch-body ch-intro';
    body.innerHTML = '<div class="ch-folder" aria-hidden="true">🗂️</div>' +
      '<p class="ch-lead">' + esc(npc.name) + ' ți-a dat un dosar secret de la Bufniță. Fiecare sarcină verifică ce ai învățat până acum.</p>';
    var go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn btn-primary btn-big';
    go.textContent = 'Deschide dosarul ▶';
    go.addEventListener('click', function () { renderTask(0); });
    body.appendChild(go);
  }

  // întrebarea unui personaj: un dosar mic, cu o singură sarcină
  function openQuestion(npc, onDone) {
    stopChallenge();
    chal = { c: { name: npc.name, tasks: [npc.task], small: true }, step: 0, mistakes: 0, npc: npc, onDone: onDone };
    $('ch-title').textContent = npc.who + ' ' + npc.name;
    show('screen-challenge');
    renderTask(0);
  }

  function stopChallenge() {
    if (chal) clearTimeout(chal.timer);
  }

  function setChSpeaker(who) {
    var owl = document.querySelector('#screen-challenge .guide-owl');
    var npc = document.querySelector('#screen-challenge .guide-npc');
    if (!npc) {
      npc = document.createElement('span');
      npc.className = 'guide-npc';
      npc.setAttribute('aria-hidden', 'true');
      owl.parentNode.insertBefore(npc, owl);
    }
    npc.textContent = who || '';
    npc.hidden = !who;
    owl.hidden = !!who;
  }

  function setChText(text, mood) {
    var g = $('ch-text');
    g.textContent = text;
    g.className = 'bubble' + (mood ? ' ' + mood : '');
  }

  function renderChSteps() {
    var box = $('ch-steps');
    box.hidden = !!chal.c.small;
    box.innerHTML = chal.c.tasks.map(function (t, i) {
      return '<span class="ch-step' + (i < chal.step ? ' done' : i === chal.step ? ' on' : '') + '">' +
        (i < chal.step ? '✓' : i + 1) + '</span>';
    }).join('<i class="ch-line"></i>');
  }

  function chMistake(text) {
    chal.mistakes++;
    playBump();
    var t = chal.c.tasks[chal.step];
    setChText((t && t.q ? t.q + '\n' : '') + '💡 ' + text, 'bad');
  }

  // blocurile unui program, doar de citit (fiecare bloc știe drumul până la el, pentru sarcinile cu bug)
  function staticProgram(list) {
    var ws = document.createElement('div');
    ws.className = 'workspace static';
    ws.appendChild(staticSlot(list, []));
    return ws;
  }

  function staticSlot(list, path) {
    var slot = document.createElement('div');
    slot.className = 'slot';
    list.forEach(function (node, i) { slot.appendChild(staticBlock(node, path.concat([i]))); });
    return slot;
  }

  function staticBlock(node, path) {
    var m = Editor.META[node.type];
    var el = document.createElement('div');
    el.className = 'blk cat-' + m.cat + ' t-' + node.type;
    el.dataset.id = node.id;
    el.dataset.path = JSON.stringify(path);
    if (!node.body) {
      el.innerHTML = '<span class="ico">' + m.icon + '</span><span class="lbl">' + m.label + '</span>';
      return el;
    }
    el.classList.add('container');
    var head = node.type === 'repeat' ? 'Repetă <span class="num"><b>' + node.n + '</b></span> ori'
      : node.type === 'repeatUntil' ? 'Repetă până la comoară'
      : 'Dacă <span class="cond-ph">' + Editor.condLabel(node.cond) + '</span>' + (node.type === 'ifElse' ? ' … altfel' : '');
    var h = document.createElement('div');
    h.className = 'blk-head';
    h.innerHTML = '<span class="ico">' + m.icon + '</span><span class="lbl">' + head + '</span>';
    el.appendChild(h);
    el.appendChild(staticSlot(node.body, path.concat(['body'])));
    if (node.type === 'ifElse') {
      var mid = document.createElement('div');
      mid.className = 'blk-mid';
      mid.textContent = 'altfel';
      el.appendChild(mid);
      el.appendChild(staticSlot(node.else, path.concat(['else'])));
    }
    var foot = document.createElement('div');
    foot.className = 'blk-foot';
    el.appendChild(foot);
    return el;
  }

  function nodeAt(list, path) {
    var node = list[path[0]];
    for (var i = 1; i < path.length; i += 2) node = node[path[i]][path[i + 1]];
    return node;
  }

  // tabla mică a unei sarcini; reset() o redesenează cu eroul la start
  function miniBoard(box, grid, dictation) {
    var map = Engine.parseGrid(grid);
    map.dictation = !!dictation;
    var board = document.createElement('div');
    board.className = 'board ch-board';
    box.appendChild(board);
    var w = Math.max(box.clientWidth - 20, 200);
    var size = Math.max(24, Math.floor(Math.min(w / map.cols, 360 / map.rows, 58)));
    var mb = { map: map, board: board, size: size };
    mb.cell = function (r, c) { return board.querySelector('[data-rc="' + r + ',' + c + '"]'); };
    mb.place = function (r, c, dir) {
      mb.hero.style.transform = 'translate(' + c * size + 'px,' + r * size + 'px)';
      mb.hero.classList.toggle('face-left', dir === 3);
    };
    mb.trail = function (r, c, color) {
      var el = mb.cell(r, c);
      if (!el) return;
      el.classList.add('trail');
      el.classList.toggle('c2', color === 2);
    };
    mb.reset = function () {
      board.innerHTML = '';
      mb.hero = fillBoard(board, map, size);
      mb.hero.querySelector('.hero-arrow').hidden = true; // eroul nu se rotește: săgeata nu ajută aici
      mb.hero.style.transition = 'none';
      mb.place(map.start.r, map.start.c, 1);
      void mb.hero.offsetWidth;
      mb.hero.style.transition = '';
      mb.trail(map.start.r, map.start.c);
    };
    mb.reset();
    return mb;
  }

  // rulează programul pe tabla mică, cu animație; onDone(st) la final
  function chRun(mb, program, onDone, side) {
    clearTimeout(chal.timer);
    chal.busy = true;
    mb.reset();
    var st = Engine.newState(mb.map, 1);
    var gen = Engine.run(program, st);
    var mine = chal;
    function mark(id) {
      if (!side) return;
      Array.prototype.forEach.call(side.querySelectorAll('.running'), function (b) { b.classList.remove('running'); });
      var el = id && side.querySelector('[data-id="' + id + '"]');
      if (el) el.classList.add('running');
    }
    function finish() {
      mark(null);
      if (mb.map.dictation && !st.failed) Engine.judge(st);
      mine.busy = false;
      if (chal === mine) onDone(st);
    }
    function tick() {
      if (chal !== mine) return;
      var res = gen.next();
      if (res.done) { finish(); return; }
      var ev = res.value;
      mark(ev.id);
      if (ev.kind === 'move' || ev.kind === 'win' || ev.kind === 'slide' || ev.kind === 'teleport' || ev.kind === 'fall' || ev.kind === 'stray') {
        mb.place(st.r, st.c, st.dir);
        mb.trail(st.r, st.c, st.color);
        var el = mb.cell(ev.r, ev.c);
        if ((ev.key || ev.coin) && el) { el.classList.add('taken'); playDing(ev.coin ? 1320 : 880); }
        if ((ev.gate || ev.door) && el) el.classList.add('open');
        if (ev.item && el) { el.classList.add('taken'); playDing(990); }
        if (ev.crumble) { var old = mb.cell(ev.crumble.r, ev.crumble.c); if (old) old.classList.add('crumbled'); }
        if (ev.kind === 'fall') { playSplash(); mb.hero.classList.add('fall', 'fall-' + ev.hazard); }
        if (ev.kind === 'stray') { playBump(); if (el) el.classList.add('stray'); }
        if (ev.kind === 'win') mb.hero.classList.add('happy');
      } else if (ev.kind === 'bump') {
        playBump();
        var wall = mb.cell(ev.r, ev.c);
        if (wall) wall.classList.add('bumped');
        mb.hero.style.setProperty('--bx', Engine.DC[st.dir] * mb.size * 0.28 + 'px');
        mb.hero.style.setProperty('--by', Engine.DR[st.dir] * mb.size * 0.28 + 'px');
        mb.hero.classList.add('bump');
      } else if (ev.kind === 'check' && ev.result !== undefined && side) {
        var blk = side.querySelector('[data-id="' + ev.id + '"]');
        if (blk) { blk.classList.remove('check-yes', 'check-no'); void blk.offsetWidth; blk.classList.add(ev.result ? 'check-yes' : 'check-no'); }
      }
      if (st.won || st.failed) { chal.timer = setTimeout(finish, 650); return; }
      chal.timer = setTimeout(tick, ev.kind === 'check' ? 140 : 320);
    }
    tick();
  }

  // ---------- Sarcinile ----------
  function renderTask(i) {
    stopChallenge();
    chal.step = i;
    chal.busy = false;
    renderChSteps();
    var t = chal.c.tasks[i];
    setChSpeaker(chal.c.small ? chal.npc.who : null);
    setChText(chal.c.small ? chal.npc.say + ' ' + t.q : t.q);
    var body = $('ch-body');
    body.className = 'ch-body ch-' + t.type;
    body.innerHTML = '';
    var left = document.createElement('div');
    left.className = 'ch-left';
    var right = document.createElement('div');
    right.className = 'ch-right';
    body.appendChild(left);
    body.appendChild(right);
    TASKS[t.type](t, left, right);
  }

  function taskSolved(text) {
    playDing(1320);
    setChText(text || 'Bravo, ' + heroTitle().call + '! ' + heroTitle().icon, 'good');
    var body = $('ch-body');
    var last = chal.step === chal.c.tasks.length - 1;
    var next = document.createElement('div');
    next.className = 'ch-next';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-primary btn-big';
    b.textContent = chal.c.small ? 'Mai departe ▶' : last ? 'Închide dosarul 🔍' : 'Sarcina următoare ▶';
    b.addEventListener('click', function () { if (last) challengeSolved(); else renderTask(chal.step + 1); });
    next.appendChild(b);
    body.appendChild(next);
    body.classList.add('solved');
    b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function leaveChallenge() {
    var onDone = chal.onDone;
    chal = null;
    onDone();
  }

  function challengeSolved() {
    var c = chal.c, mistakes = chal.mistakes;
    if (c.small) { leaveChallenge(); return; }
    if (!profile.progress[c.id]) {
      profile.progress[c.id] = { stars: 0, blocks: Math.min(mistakes, 1000), program: null, done: new Date().toISOString() };
      save();
      syncProfile();
    }
    chal.step = c.tasks.length;
    renderChSteps();
    showModal({
      art: '<div class="modal-chest modal-emoji" aria-hidden="true">🔍</div>',
      title: c.name + ' e rezolvat!',
      body: '<p>Ai rezolvat toate sarcinile ' + (mistakes ? 'și ai găsit singur drumul cel bun.' : 'din prima! Ochi de detectiv!') +
        ' Ai primit o dovadă pentru dosarul tău. 🔍</p>',
      actions: [{ label: 'Mai departe ▶', cls: 'btn-primary', onClick: leaveChallenge }]
    });
  }

  function heading(text) {
    var h = document.createElement('h3');
    h.className = 'ch-h';
    h.textContent = text;
    return h;
  }

  function button(label, cls, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + cls;
    b.innerHTML = label;
    b.addEventListener('click', onClick);
    return b;
  }

  // desenul mic dintr-o variantă de răspuns (ca plicul cu desenul secret)
  function drawingHtml(rows) {
    var cols = rows[0].length;
    var out = '<span class="env-grid ch-drawing" style="grid-template-columns:repeat(' + cols + ', 1fr)">';
    rows.forEach(function (row) {
      row.split('').forEach(function (ch) { out += '<i class="' + (ch === 'S' ? 'on start' : ch === 'D' ? 'on' : '') + '"></i>'; });
    });
    return out + '</span>';
  }

  var TASKS = {
    pick: function (t, left, right) {
      left.appendChild(heading('Programul robotului desenator'));
      left.appendChild(staticProgram(Engine.fromCompact(t.program)));
      right.appendChild(heading('Ce desen iese?'));
      var opts = document.createElement('div');
      opts.className = 'ch-options';
      t.options.forEach(function (o, k) {
        var b = button(drawingHtml(o) + '<span>Desenul ' + String.fromCharCode(65 + k) + '</span>', 'btn-soft ch-option', function () {
          if (opts.classList.contains('locked')) return;
          if (k === t.answer) {
            qsa('#ch-body .ch-option.wrong').forEach(function (x) { x.classList.remove('wrong'); });
            b.classList.add('right');
            opts.classList.add('locked');
            taskSolved('Exact! Robotul face exact ce scrie în program. 🎨');
          } else {
            b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong');
            chMistake(CH_HINTS.pick);
          }
        });
        opts.appendChild(b);
      });
      right.appendChild(opts);
    },

    bug: function (t, left, right) {
      var mb = miniBoard(left, t.grid);
      var program = Engine.fromCompact(t.program);
      var field = t.fix.field;
      right.appendChild(heading(field === 'n' ? 'Atinge bucla cu numărul greșit' : 'Atinge blocul greșit'));
      var ws = staticProgram(program);
      ws.classList.add('pickable');
      right.appendChild(ws);
      var fixBox = document.createElement('div');
      fixBox.className = 'ch-fix';
      var controls = document.createElement('div');
      controls.className = 'ch-controls';
      controls.appendChild(button('▶ Pornește programul', 'btn-go', function () {
        if (chal.busy) return;
        chRun(mb, program, function () { setChText('Ai văzut unde se încurcă? ' + t.q); }, right);
      }));
      right.appendChild(fixBox);
      right.appendChild(controls);
      var found = false;
      ws.addEventListener('click', function (e) {
        if (found || chal.busy) return;
        var el = e.target.closest(field === 'n' ? '.blk.t-repeat' : field === 'cond' ? '.blk.t-if, .blk.t-ifElse' : '.blk:not(.container)');
        if (!el) el = e.target.closest('.blk');
        if (!el) return;
        if (el.dataset.path !== JSON.stringify(t.wrong)) {
          el.classList.remove('err'); void el.offsetWidth; el.classList.add('err');
          chMistake(CH_HINTS.block);
          return;
        }
        found = true;
        qsa('#ch-body .static .err').forEach(function (x) { x.classList.remove('err'); });
        el.classList.add('selected');
        setChText('Ai găsit bug-ul! 🐞 Acum repară-l: cu ce îl înlocuiești?', 'good');
        showFix(el);
      });
      function showFix(el) {
        fixBox.innerHTML = '';
        fixBox.appendChild(heading('Cu ce îl înlocuiești?'));
        var row = document.createElement('div');
        row.className = 'ch-fix-row';
        t.fix.options.forEach(function (v) {
          var label = field === 'type' ? Editor.META[v].icon + ' ' + Editor.META[v].label
            : field === 'cond' ? 'Dacă ' + Editor.condLabel(v) : '× ' + v;
          row.appendChild(button(label, 'btn-soft', function () {
            if (chal.busy) return;
            var fixed = Engine.fromCompact(t.program);
            nodeAt(fixed, t.wrong)[field] = v;
            ws.replaceWith(ws = staticProgram(fixed));
            chRun(mb, fixed, function (st) {
              if (st.won) {
                row.classList.add('locked');
                taskSolved('Bug reparat! Eroul a ajuns la comoară. 🛠️');
              } else {
                chMistake(field === 'n' ? CH_HINTS.fixN : field === 'cond' ? CH_HINTS.fixCond : CH_HINTS.fix);
                var back = staticProgram(program);
                var sel = back.querySelector('[data-path=\'' + JSON.stringify(t.wrong) + '\']');
                if (sel) sel.classList.add('selected');
                ws.replaceWith(ws = back);
              }
            }, right);
          }));
        });
        fixBox.appendChild(row);
        fixBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    },

    order: function (t, left, right) {
      var mb = miniBoard(left, t.grid);
      var cards = Engine.fromCompact(t.cards);
      var placed = [];
      right.appendChild(heading('Cartonașele amestecate'));
      var pool = document.createElement('div');
      pool.className = 'palette ch-pool';
      right.appendChild(pool);
      right.appendChild(heading('Programul tău'));
      var progBox = document.createElement('div');
      right.appendChild(progBox);
      var controls = document.createElement('div');
      controls.className = 'ch-controls';
      var run = button('▶ Verifică', 'btn-go', function () {
        if (chal.busy || placed.length < cards.length) return;
        chRun(mb, placed, function (st) {
          if (st.won) { pool.classList.add('locked'); progBox.classList.add('locked'); taskSolved('Ordinea e perfectă! Eroul a ajuns la comoară. 🎉'); }
          else chMistake(CH_HINTS.order);
        }, right);
      });
      controls.appendChild(run);
      right.appendChild(controls);
      function draw() {
        pool.innerHTML = '';
        cards.forEach(function (n) {
          if (placed.indexOf(n) >= 0) return;
          var b = staticBlock(n, []);
          b.addEventListener('click', function () { if (chal.busy) return; placed.push(n); mb.reset(); draw(); });
          pool.appendChild(b);
        });
        if (!pool.children.length) pool.innerHTML = '<span class="slot-empty">Ai pus toate cartonașele.</span>';
        progBox.innerHTML = '';
        var ws = staticProgram(placed);
        ws.classList.add('pickable');
        if (!placed.length) ws.querySelector('.slot').innerHTML = '<div class="slot-empty">Atinge cartonașele de sus, în ordinea bună</div>';
        Array.prototype.forEach.call(ws.querySelectorAll('.blk'), function (el, i) {
          el.addEventListener('click', function () { if (chal.busy) return; placed.splice(i, 1); mb.reset(); draw(); });
        });
        progBox.appendChild(ws);
        run.disabled = placed.length < cards.length;
      }
      draw();
    },

    quiz: function (t, left, right) {
      var who = document.createElement('div');
      who.className = 'ch-npc';
      who.textContent = chal.npc.who;
      left.appendChild(who);
      t.options.forEach(function (text, i) {
        var b = button(esc(text), 'btn-ghost ch-opt', function () {
          if (b.parentNode.classList.contains('picked')) return;
          if (i === t.answer) {
            b.parentNode.classList.add('picked');
            b.classList.add('right');
            taskSolved(game && game.level.invention ? 'Corect! 🎉' : 'Corect, ' + heroTitle().call + '! ' + heroTitle().icon);
          } else {
            b.classList.remove('miss'); void b.offsetWidth; b.classList.add('miss');
            chMistake(t.hint);
          }
        });
        right.appendChild(b);
      });
    },

    where: function (t, left, right) {
      var mb = miniBoard(left, t.grid);
      var program = Engine.fromCompact(t.program);
      right.appendChild(heading('Programul'));
      right.appendChild(staticProgram(program));
      var end = Engine.runToEnd(program, mb.map, 1);
      var done = false;
      mb.board.classList.add('pickable');
      mb.board.addEventListener('click', function (e) {
        var cell = e.target.closest('.cell.path');
        if (!cell || done || chal.busy) return;
        var rc = cell.dataset.rc.split(',').map(Number);
        if (rc[0] === end.r && rc[1] === end.c) {
          done = true;
          cell.classList.add('picked');
          chRun(mb, program, function () {
            mb.cell(end.r, end.c).classList.add('picked');
            taskSolved('Exact acolo! Ai urmărit programul ca ' + heroTitle().like + '. ' + heroTitle().icon);
          }, right);
        } else {
          cell.classList.remove('miss'); void cell.offsetWidth; cell.classList.add('miss');
          chMistake(Engine.usedTypes(program).repeat ? CH_HINTS.where : CH_HINTS.whereFlat);
        }
      });
    },

    build: function (t, left, right) {
      var mb = miniBoard(left, t.grid, t.dictation);
      if (t.dictation) {
        var env = document.createElement('div');
        env.className = 'envelope';
        var model = t.grid.slice(1, -1).map(function (row) {
          return row.slice(1, -1).replace(/[^SD]/g, '.');
        });
        env.innerHTML = '<span class="env-flap" aria-hidden="true">✉️</span>' +
          '<div class="env-text"><b>Desenul secret al Bufniței</b><small>Punctul e locul de unde pornește creionul.</small></div>' + drawingHtml(model);
        left.appendChild(env);
      }
      if (t.show) {
        // programul lung e doar de citit: stă sub hartă, ca „Pornește” să rămână lângă programul copilului
        var longBox = document.createElement('div');
        longBox.className = 'ch-long';
        longBox.appendChild(heading('Programul lung (' + Engine.countBlocks(Engine.fromCompact(t.show)) + ' blocuri)'));
        var long = staticProgram(Engine.fromCompact(t.show));
        long.classList.add('compact');
        longBox.appendChild(long);
        left.appendChild(longBox);
      }
      right.appendChild(heading('Comenzi'));
      var pal = document.createElement('div');
      pal.className = 'palette';
      right.appendChild(pal);
      var head = document.createElement('div');
      head.className = 'program-head';
      head.innerHTML = '<h3 class="ch-h">Programul tău</h3><span class="block-count ch-count"></span>';
      right.appendChild(head);
      var ws = document.createElement('div');
      ws.className = 'workspace';
      right.appendChild(ws);
      var count = head.querySelector('.ch-count');
      var editor = Editor.create({
        workspace: ws, palette: pal, blocks: t.blocks, maxBlocks: t.maxBlocks, conds: t.conds || [], program: [],
        onChange: function () { if (!chal.busy) mb.reset(); },
        onRender: function (n, max) { count.innerHTML = 'Blocuri: <b>' + n + '</b> din ' + max; count.classList.toggle('full', n >= max); },
        onLimit: function () { setChText('Ai folosit toate blocurile. Poți scrie programul mai scurt, cu o buclă?', 'warn'); }
      });
      var controls = document.createElement('div');
      controls.className = 'ch-controls';
      controls.appendChild(button('▶ Pornește', 'btn-go', function () {
        if (chal.busy) return;
        var prog = editor.getProgram();
        if (!prog.length) { setChText('Programul e gol. Atinge comenzile ca să le pui în program.', 'warn'); return; }
        editor.setEnabled(false);
        chRun(mb, prog, function (st) {
          editor.setEnabled(true);
          if (st.won) {
            editor.setEnabled(false);
            taskSolved(t.dictation ? 'Desenul e identic cu cel din plic! 🎨' : 'Același drum, cu mult mai puține blocuri. Ești un arhitect adevărat! 🏗️');
            return;
          }
          if (t.dictation) {
            (st.missing || []).forEach(function (p) { var el = mb.cell(p.r, p.c); if (el) el.classList.add('missing'); });
            (st.extraCells || []).forEach(function (p) { var el = mb.cell(p.r, p.c); if (el) el.classList.add('extra'); });
          }
          chMistake(t.dictation && !st.failed ? CH_HINTS.draw : CH_HINTS.build);
        }, right);
      }));
      controls.appendChild(button('Șterge tot', 'btn-ghost', function () { if (!chal.busy) editor.clear(); }));
      right.appendChild(controls);
    }
  };

  // renunță la întâlnire: rularea se oprește și eroul se întoarce la start
  $('ch-back').addEventListener('click', function () {
    stopChallenge();
    chal = null;
    stopRun();
    show('screen-game');
    window.dispatchEvent(new Event('resize'));
    resetHero();
    setGuide(levelHint());
  });

  // ================= Panou profesor =================
  // Se deschide doar din adresa site-ului cu #profesor la final; pe ecranul copiilor nu există buton.
  var TEACHER_HASH = '#profesor';
  var pinMode = 'enter'; // enter | setup | change
  var teacherAuth = null; // { user, pw } online, ținute doar cât e deschis panoul
  var teacherData = {};
  var LOCAL_STAFF = { role: 'local', name: '', classes: [], teachers: [] };
  var staff = LOCAL_STAFF; // rolul (admin | teacher | local), clasele și profesorii
  var KEY_USER = 'labirint.teacherUser';
  var KEY_CLASS = 'labirint.classFilter';
  var classFilter = (function () { try { return localStorage.getItem(KEY_CLASS) || 'all'; } catch (e) { return 'all'; } })();
  var selected = {}; // copiii bifați pentru mutarea în clasă

  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // De unde vin datele: online (toate calculatoarele) sau doar din acest browser.
  var Teacher = Cloud.enabled ? {
    list: function () {
      return Cloud.teacher.overview(teacherAuth).then(function (o) {
        staff = { role: o.role, name: o.name, classes: o.classes || [], teachers: o.teachers || [] };
        return o.students || {};
      });
    },
    setWorld: function (name, worldId, open, classId) { return Cloud.teacher.setWorld(teacherAuth, name, worldId, open, classId); },
    remove: function (name) {
      Store.deleteProfile(name); // altfel s-ar trimite din nou de pe acest calculator
      return Cloud.teacher.remove(teacherAuth, name);
    },
    saveClass: function (id, name) { return Cloud.teacher.saveClass(teacherAuth, id, name); },
    deleteClass: function (id) { return Cloud.teacher.deleteClass(teacherAuth, id); },
    saveTeacher: function (id, name, pw) { return Cloud.teacher.saveTeacher(teacherAuth, id, name, pw); },
    deleteTeacher: function (id) { return Cloud.teacher.deleteTeacher(teacherAuth, id); },
    setClassTeachers: function (classId, ids) { return Cloud.teacher.setClassTeachers(teacherAuth, classId, ids); },
    setStudentClass: function (names, classId) { return Cloud.teacher.setStudentClass(teacherAuth, names, classId); },
    addStudents: function (names, classId) { return Cloud.teacher.addStudents(teacherAuth, names, classId); }
  } : {
    list: function () { staff = LOCAL_STAFF; return Promise.resolve(Store.loadAll()); },
    setWorld: function (name, worldId, open) {
      (name ? [name] : Object.keys(Store.loadAll())).forEach(function (n) {
        var prof = Store.getProfile(n);
        Store.setWorld(prof, worldId, open);
        Store.saveProfile(prof);
      });
      return Promise.resolve();
    },
    remove: function (name) { Store.deleteProfile(name); return Promise.resolve(); }
  };

  function showTeacher() {
    stopRun();
    teacherAuth = null;
    staff = LOCAL_STAFF;
    selected = {};
    teacherMsg('');
    $('screen-teacher').dataset.role = 'local';
    pinMode = Cloud.enabled || Store.hasPin() ? 'enter' : 'setup';
    preparePin();
    $('teacher-content').hidden = true;
    $('t-change-pin').textContent = Cloud.enabled ? 'Schimbă parola' : 'Schimbă PIN';
    $('t-refresh').hidden = !Cloud.enabled;
    $('teacher-note').textContent = Cloud.enabled
      ? 'Rezultatele sunt centralizate online, de pe toate calculatoarele. Pozele încărcate de copii rămân doar pe calculatorul lor.'
      : 'Datele sunt salvate doar în acest browser, pe acest calculator. Folosește „Backup JSON” și „Import JSON” ca să aduni progresul de pe mai multe calculatoare.';
    show('screen-teacher');
    ($('pin-user').hidden ? $('pin-1') : $('pin-user').value ? $('pin-1') : $('pin-user')).focus();
  }

  function leaveTeacher() {
    teacherAuth = null;
    teacherData = {};
    staff = LOCAL_STAFF;
    selected = {};
    if (location.hash === TEACHER_HASH) history.replaceState(null, '', location.pathname + location.search);
  }

  function preparePin() {
    $('pin-form').hidden = false;
    $('pin-error').textContent = '';
    var setup = pinMode !== 'enter';
    ['pin-1', 'pin-2'].forEach(function (id) {
      var input = $(id);
      input.value = '';
      if (Cloud.enabled) {
        input.removeAttribute('inputmode');
        input.removeAttribute('pattern');
        input.maxLength = 64;
      }
    });
    $('pin-2').hidden = !setup;
    $('pin-user').hidden = !Cloud.enabled || setup;
    if (!$('pin-user').hidden) { try { $('pin-user').value = localStorage.getItem(KEY_USER) || ''; } catch (e) { /* gol */ } }
    if (Cloud.enabled) {
      $('pin-1').placeholder = 'Parola';
      $('pin-2').placeholder = 'Repetă parola';
      $('pin-title').textContent = setup ? 'Parolă nouă' : 'Autentificare';
      $('pin-help').textContent = setup
        ? 'Cel puțin 8 caractere. Va fi noua ta parolă pe toate calculatoarele.'
        : 'Scrie utilizatorul (admin sau numele tău de profesor) și parola, ca să vezi rezultatele claselor tale.';
      return;
    }
    $('pin-title').textContent = pinMode === 'change' ? 'PIN nou' : (setup ? 'Alege un PIN de profesor' : 'PIN profesor');
    $('pin-help').textContent = setup
      ? 'Alege un PIN de 4–8 cifre. Îl vei folosi ca să intri în acest panou pe acest calculator.'
      : 'Scrie PIN-ul ca să vezi progresul copiilor.';
  }

  function setPinBusy(on) {
    var btn = $('pin-form').querySelector('button[type="submit"]');
    btn.disabled = on;
    btn.textContent = on ? 'Se încarcă…' : 'Continuă';
  }

  $('pin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var p1 = $('pin-1').value.trim(), p2 = $('pin-2').value.trim();
    if (Cloud.enabled) { submitPassword(p1, p2); return; }
    if (pinMode === 'enter') {
      if (!Store.checkPin(p1)) { $('pin-error').textContent = 'PIN greșit.'; $('pin-1').value = ''; return; }
    } else {
      if (!/^\d{4,8}$/.test(p1)) { $('pin-error').textContent = 'PIN-ul trebuie să aibă 4–8 cifre.'; return; }
      if (p1 !== p2) { $('pin-error').textContent = 'Cele două PIN-uri nu sunt la fel.'; return; }
      Store.setPin(p1);
      if (pinMode === 'change') teacherMsg('PIN-ul a fost schimbat.');
    }
    loadTeacher();
  });

  function submitPassword(p1, p2) {
    if (pinMode !== 'change') {
      if (!p1) return;
      var user = $('pin-user').value.trim();
      teacherAuth = { user: user, pw: p1 };
      try { localStorage.setItem(KEY_USER, user); } catch (e) { /* nu-l reținem */ }
      setPinBusy(true);
      loadTeacher().then(function () { setPinBusy(false); });
      return;
    }
    if (p1.length < 8) { $('pin-error').textContent = 'Parola trebuie să aibă cel puțin 8 caractere.'; return; }
    if (p1 !== p2) { $('pin-error').textContent = 'Cele două parole nu sunt la fel.'; return; }
    setPinBusy(true);
    Cloud.teacher.changePassword(teacherAuth, p1).then(function () {
      setPinBusy(false);
      teacherAuth.pw = p1;
      teacherMsg('Parola a fost schimbată.');
      loadTeacher();
    }, function (err) {
      setPinBusy(false);
      $('pin-error').textContent = 'Parola nu s-a putut schimba: ' + err.message;
    });
  }

  var OFFLINE_MSG = 'Nu mă pot conecta la baza de date. Verifică internetul și încearcă din nou.';

  // Citește copiii și afișează tabelul; dacă parola e greșită, revine la formular.
  function loadTeacher() {
    return Teacher.list().then(function (data) {
      teacherData = data || {};
      $('screen-teacher').dataset.role = staff.role;
      $('pin-form').hidden = true;
      $('teacher-content').hidden = false;
      renderTeacher();
      renderInventions();
    }, function (err) {
      if (Cloud.isWrongPassword(err)) {
        teacherAuth = null;
        pinMode = 'enter';
        preparePin();
        $('teacher-content').hidden = true;
        $('pin-error').textContent = 'Utilizator sau parolă greșită.';
        $('pin-1').focus();
      } else if ($('teacher-content').hidden) {
        $('pin-error').textContent = OFFLINE_MSG;
      } else {
        teacherMsg(OFFLINE_MSG);
      }
    });
  }

  // rulează o schimbare, apoi reîncarcă tabelul
  function actionError(err) { return err && err.code ? err.message : OFFLINE_MSG; }

  function teacherAction(promise, okMsg) {
    return promise.then(function () {
      teacherMsg(okMsg);
      return loadTeacher();
    }, function (err) { teacherMsg(actionError(err)); });
  }

  function teacherMsg(text) { $('teacher-msg').textContent = text; }

  function highestLevel(p) {
    var best = null;
    LEVELS.forEach(function (l) { if (p.progress[l.id]) best = l; });
    return best;
  }

  // Misiunile: profesorul poate previzualiza fiecare misiune și o poate deschide pentru toată clasa.
  function renderMissions(names) {
    var box = $('missions');
    box.innerHTML = '';
    WORLDS.filter(function (w) { return w.available; }).forEach(function (w) {
      var levels = LEVELS.filter(function (l) { return l.world === w.id; });
      var openFor = names.filter(function (n) { return Store.isWorldUnlocked(teacherData[n], w.id); }).length;
      var allOpen = Store.alwaysOpen(w.id) || (names.length > 0 && openFor === names.length);
      var card = document.createElement('div');
      card.className = 'mission-card';
      card.style.setProperty('--world', w.color);
      card.innerHTML =
        '<span class="world-icon">' + w.icon + '</span>' +
        '<div class="mission-info"><span class="eyebrow">' + missionLabel(w) + '</span><h4></h4>' +
        '<p class="mission-status"></p></div><div class="mission-actions"></div>';
      card.querySelector('h4').textContent = w.name;
      card.querySelector('.mission-status').textContent = levels.length + ' nivele · ' + (Store.alwaysOpen(w.id)
        ? 'deschisă pentru toți'
        : (allOpen ? 'deschisă pentru toți' : (openFor ? 'deschisă pentru ' + openFor + ' din ' + names.length + ' copii' : 'închisă')));
      card.classList.toggle('open', allOpen);
      var actions = card.querySelector('.mission-actions');
      actions.appendChild(teacherButton('👁 Previzualizează', 'btn-ghost', function () { startPreview(w.id); }));
      if (!Store.alwaysOpen(w.id)) {
        actions.appendChild(allOpen
          ? teacherButton('🔒 Închide pentru toți', 'btn-ghost', function () { bulkWorld(w.id, false); })
          : teacherButton('🔓 Deblochează pentru toți', 'btn-primary', function () { bulkWorld(w.id, true); }));
      }
      box.appendChild(card);
    });
    // următoarea misiune încă nu e gata: o arătăm doar ca să se știe că urmează
    var nextUp = WORLDS.filter(function (w) { return !w.available; })[0];
    if (nextUp) {
      var soon = document.createElement('div');
      soon.className = 'mission-card soon';
      soon.innerHTML = '<span class="world-icon">🔒</span><div class="mission-info"><span class="eyebrow">' +
        missionLabel(nextUp) + '</span><h4>În pregătire</h4>' +
        '<p class="mission-status">Când e gata, o poți previzualiza și debloca de aici.</p></div>';
      box.appendChild(soon);
    }
  }

  function teacherButton(label, cls, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm ' + cls;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  // ---------- Târgul invențiilor (Misiunea 6) ----------
  // Invențiile de la atelierul 10 ajung aici „în așteptare”; profesorul le aprobă, le respinge
  // sau le corectează textele. Tot ce au scris copiii trece prin textContent sau esc.
  var INV_STATUS = { pending: 'în așteptare', approved: 'aprobată', rejected: 'respinsă' };

  function renderInventions() {
    var box = $('t-inventions');
    box.innerHTML = '';
    if (!Cloud.enabled || !teacherAuth) return; // fără bază de date: se vede doar nota din panou
    var auth = teacherAuth;
    var wait = document.createElement('p');
    wait.className = 'empty';
    wait.textContent = 'Se încarcă invențiile…';
    box.appendChild(wait);
    Cloud.teacher.inventions(auth).then(function (list) {
      if (teacherAuth !== auth) return;
      box.innerHTML = '';
      list = Array.isArray(list) ? list : [];
      if (!list.length) {
        var none = document.createElement('p');
        none.className = 'empty';
        none.textContent = 'Încă nu a trimis nimeni o invenție de la atelierul 10.';
        box.appendChild(none);
        return;
      }
      list.forEach(function (it) { box.appendChild(inventionCard(it)); });
    }, function (err) {
      if (teacherAuth !== auth) return;
      wait.textContent = 'Nu am putut încărca invențiile. ' + actionError(err);
    });
  }

  function inventionCard(it) {
    var d = it.data && typeof it.data === 'object' ? it.data : {};
    var status = INV_STATUS[it.status] ? it.status : 'pending';
    var card = document.createElement('div');
    card.className = 'inv-card ' + status;

    var h = document.createElement('h4');
    h.textContent = it.title || '(fără nume)';
    card.appendChild(h);

    var meta = document.createElement('div');
    meta.className = 'inv-meta';
    var solvers = Number(it.solvers) || 0;
    meta.textContent = [it.author, className(it.classId) || 'fără clasă', INV_STATUS[status],
      solvers ? 'rezolvată de ' + solvers + (solvers === 1 ? ' coleg' : ' colegi') : null]
      .filter(Boolean).join(' · ');
    card.appendChild(meta);

    // harta mică: doar iconițele pieselor cunoscute
    var grid = Array.isArray(d.grid) ? d.grid.slice(0, Workshop.LIMITS.maxRows) : [];
    if (grid.length) {
      var cols = Math.min(String(grid[0]).length, Workshop.LIMITS.maxCols);
      var mini = document.createElement('div');
      mini.className = 'inv-mini';
      mini.setAttribute('aria-hidden', 'true');
      mini.style.gridTemplateColumns = 'repeat(' + cols + ', 20px)';
      grid.forEach(function (line) {
        for (var c = 0; c < cols; c++) {
          var ch = String(line).charAt(c);
          var span = document.createElement('span');
          var p = Workshop.piece(ch);
          if (ch === '#') span.className = 'wall';
          else if (p && ch !== '.') span.textContent = p.icon;
          mini.appendChild(span);
        }
      });
      card.appendChild(mini);
    }

    var isBug = Array.isArray(d.program); // Misiunea 5: gândacul de la Târgul gândăcilor
    if (isBug) {
      var lv = LEVELS.filter(function (l) { return l.id === d.level; })[0];
      var bq = document.createElement('p');
      bq.className = 'inv-q';
      bq.textContent = '🐞 Gândac ascuns pe harta „' + (lv ? lv.name : '?') + '” (Misiunea 5) · ' +
        (Array.isArray(d.bugs) && d.bugs.length > 1 ? '2 gândăcei' : '1 gândăcel');
      card.appendChild(bq);
    }
    var isCipher = it.workshop === 70 || typeof d.secret === 'string'; // Misiunea 7: Târgul cifrurilor
    if (isCipher) {
      var cl = LEVELS.filter(function (l) { return l.id === d.level; })[0];
      var cq = document.createElement('p');
      cq.className = 'inv-q';
      cq.textContent = '🔐 Cifru pe harta „' + (cl ? cl.name : '?') + '” (Misiunea 7) · parola: ' + String(d.secret || '?') +
        ' · cifrată: ' + String(d.word || '?') + ' (' + (Number(d.shift) || '?') + ' pași) · drum: ' +
        (Array.isArray(d.message) ? d.message.slice(0, 40).join(' ') : '');
      card.appendChild(cq);
    }
    var npc = d.npc && typeof d.npc === 'object' ? d.npc : null;
    if (npc) {
      var who = Workshop.NPC_WHO.some(function (x) { return x.who === npc.who; }) ? npc.who : '🧑';
      var q = document.createElement('p');
      q.className = 'inv-q';
      var opts = Array.isArray(npc.options) ? npc.options : [];
      q.textContent = who + ' ' + (npc.name || '') + ': „' + (npc.q || '') + '” · ' +
        opts.map(function (o, i) { return (i === npc.answer ? '✓ ' : '') + o; }).join(' / ');
      card.appendChild(q);
    }

    var actions = document.createElement('div');
    actions.className = 'inv-actions';
    var title = it.title || '';
    if (status !== 'approved') {
      actions.appendChild(teacherButton('✓ Aprobă', 'btn-primary', function () {
        teacherAction(Cloud.teacher.inventionStatus(teacherAuth, it.id, 'approved'),
          'Invenția „' + title + '” a fost aprobată și a ajuns la târgul clasei.');
      }));
    }
    if (status !== 'rejected') {
      actions.appendChild(teacherButton('✗ Respinge', 'btn-ghost', function () {
        teacherAction(Cloud.teacher.inventionStatus(teacherAuth, it.id, 'rejected'),
          'Invenția „' + title + '” a fost respinsă. Copilul o poate schimba și trimite din nou.');
      }));
    }
    if (!isBug && !isCipher) actions.appendChild(teacherButton('✎ Editează texte', 'btn-ghost', function () { editInventionTexts(it, npc); }));
    card.appendChild(actions);
    return card;
  }

  // Profesorul corectează doar textele; harta și răspunsul corect rămân ale copilului.
  function editInventionTexts(it, npc) {
    var L = Workshop.LIMITS;
    var opts = npc && Array.isArray(npc.options) ? npc.options : [];
    var html = '<div class="modal-form"><label>Numele invenției<input id="f-title" maxlength="' + L.title + '" value="' + esc(it.title || '') + '"></label>';
    if (npc) {
      html += '<label>Numele personajului<input id="f-npc" maxlength="' + L.npcName + '" value="' + esc(npc.name || '') + '"></label>' +
        '<label>Întrebarea<textarea id="f-q" maxlength="' + L.question + '" rows="3">' + esc(npc.q || '') + '</textarea></label>' +
        opts.map(function (o, i) {
          return '<label>Răspunsul ' + (i + 1) + (i === npc.answer ? ' (cel corect)' : '') +
            '<input class="f-opt" maxlength="' + L.option + '" value="' + esc(o) + '"></label>';
        }).join('');
    }
    html += '</div>';
    formModal({
      title: 'Textele invenției', submit: 'Salvează', body: html,
      onSubmit: function (b) {
        var t = { title: Workshop.clean(b.querySelector('#f-title').value, 1000) };
        if (!t.title) return 'Scrie numele invenției.';
        if (t.title.length > L.title) return 'Numele invenției are cel mult ' + L.title + ' de litere.';
        if (npc) {
          t.npcName = Workshop.clean(b.querySelector('#f-npc').value, 1000);
          t.question = Workshop.clean(b.querySelector('#f-q').value, 1000);
          t.options = qsa('#modal-body .f-opt').map(function (x) { return Workshop.clean(x.value, 1000); });
          if (!t.npcName || t.npcName.length > L.npcName) return 'Numele personajului: între 1 și ' + L.npcName + ' de litere.';
          if (!t.question || t.question.length > L.question) return 'Întrebarea: între 1 și ' + L.question + ' de litere.';
          if (t.options.some(function (o) { return !o || o.length > L.option; })) return 'Fiecare răspuns: între 1 și ' + L.option + ' de litere.';
        }
        return Cloud.teacher.inventionEdit(teacherAuth, it.id, t).then(function () {
          teacherMsg('Textele invenției au fost salvate.');
          loadTeacher();
        });
      }
    });
  }

  // Ordinea din tabel: implicit după ultima dată (cei mai recenți sus); un clic pe antet schimbă criteriul,
  // al doilea clic pe același antet inversează ordinea.
  var SORT_KEY = 'labirint.teacherSort';
  var SORT_DEFAULT_DIR = { name: 1, class: 1, level: -1, stars: -1, worlds: -1, date: -1 };
  var teacherSort = (function () {
    try {
      var s = JSON.parse(localStorage.getItem(SORT_KEY));
      if (s && SORT_DEFAULT_DIR[s.by] && (s.dir === 1 || s.dir === -1)) return s;
    } catch (e) { /* ordinea implicită */ }
    return { by: 'date', dir: -1 };
  })();

  function sortValue(p, n, by) {
    if (by === 'name') return n;
    if (by === 'class') return className(p.classId) || '\uffff';
    if (by === 'level') { var best = highestLevel(p); return (best ? levelNo(best) : 0) * 1000 + doneCount(p); }
    if (by === 'stars') return Store.totalStars(p);
    if (by === 'worlds') return p.worlds.length;
    return p.lastSeen || '';
  }

  function sortedNames(all) {
    var by = teacherSort.by, dir = teacherSort.dir;
    return Object.keys(all).sort(function (a, b) {
      var va = sortValue(all[a], a, by), vb = sortValue(all[b], b, by);
      var c = typeof va === 'string' ? va.localeCompare(vb, 'ro') : va - vb;
      return c * dir || a.localeCompare(b, 'ro');
    });
  }

  function renderSortHeaders() {
    qsa('#kids-table th[data-sort]').forEach(function (th) {
      var on = th.dataset.sort === teacherSort.by;
      th.classList.toggle('sorted', on);
      th.setAttribute('aria-sort', on ? (teacherSort.dir === 1 ? 'ascending' : 'descending') : 'none');
      th.querySelector('.th-sort').dataset.arrow = on ? (teacherSort.dir === 1 ? '▲' : '▼') : '';
    });
  }

  qsa('#kids-table th[data-sort] .th-sort').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var by = btn.parentNode.dataset.sort;
      teacherSort = by === teacherSort.by ? { by: by, dir: -teacherSort.dir } : { by: by, dir: SORT_DEFAULT_DIR[by] };
      try { localStorage.setItem(SORT_KEY, JSON.stringify(teacherSort)); } catch (e) { /* doar pentru sesiunea curentă */ }
      renderTeacher();
    });
  });

  // ---------- Clase ----------
  function className(id) {
    if (id == null) return '';
    var c = staff.classes.filter(function (x) { return x.id === id; })[0];
    return c ? c.name : '';
  }

  function inFilter(p) {
    if (classFilter === 'all') return true;
    if (classFilter === 'none') return p.classId == null;
    return p.classId === Number(classFilter);
  }

  // ce trimitem serverului pentru acțiunile pe grup: null = toate clasele vizibile, -1 = fără clasă
  function filterClassId() {
    return classFilter === 'all' ? null : classFilter === 'none' ? -1 : Number(classFilter);
  }

  function classOptions(withNone) {
    return staff.classes.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') +
      (withNone ? '<option value="none">Fără clasă</option>' : '');
  }

  function renderFilter() {
    var isAdmin = staff.role === 'admin';
    var opts = [];
    if (isAdmin || staff.classes.length > 1) opts.push('<option value="all">' + (isAdmin ? 'Toate clasele' : 'Toate clasele mele') + '</option>');
    opts.push(classOptions(isAdmin));
    var sel = $('class-filter');
    sel.innerHTML = opts.join('');
    if (!qsa('#class-filter option').some(function (o) { return o.value === classFilter; })) {
      classFilter = sel.options.length ? sel.options[0].value : 'all';
    }
    sel.value = classFilter;
    $('who-label').textContent = isAdmin ? '👑 Administrator' : '👩‍🏫 ' + staff.name;
  }

  $('class-filter').addEventListener('change', function () {
    classFilter = $('class-filter').value;
    try { localStorage.setItem(KEY_CLASS, classFilter); } catch (e) { /* doar pentru sesiunea curentă */ }
    selected = {};
    renderTeacher();
  });

  // Clase și profesori (doar administrator)
  function renderManage() {
    if (staff.role !== 'admin') return;
    var counts = {};
    Object.keys(teacherData).forEach(function (n) {
      var id = teacherData[n].classId;
      if (id != null) counts[id] = (counts[id] || 0) + 1;
    });

    var cl = $('class-list');
    cl.innerHTML = '';
    if (!staff.classes.length) cl.innerHTML = '<li class="m-empty">Nicio clasă încă.</li>';
    staff.classes.forEach(function (c) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="m-name"></span><span class="m-sub"></span>';
      li.querySelector('.m-name').textContent = c.name;
      li.querySelector('.m-sub').textContent = (counts[c.id] || 0) + ' elevi · ' + (c.teachers.length ? c.teachers.join(', ') : 'fără profesor');
      li.appendChild(teacherButton('Profesori', 'btn-ghost', function () { editClassTeachers(c); }));
      li.appendChild(teacherButton('Redenumește', 'btn-ghost', function () { renameClass(c); }));
      li.appendChild(teacherButton('🗑', 'btn-ghost', function () {
        showModal({
          title: 'Ștergi clasa ' + c.name + '?',
          body: '<p>Copiii din clasă nu se șterg, doar rămân fără clasă.</p>',
          actions: [{ label: 'Nu', cls: 'btn-ghost' }, { label: 'Da, șterge', cls: 'btn-danger', onClick: function () {
            teacherAction(Teacher.deleteClass(c.id), 'Clasa ' + c.name + ' a fost ștearsă.');
          } }]
        });
      }));
      cl.appendChild(li);
    });

    var tl = $('teacher-list');
    tl.innerHTML = '';
    if (!staff.teachers.length) tl.innerHTML = '<li class="m-empty">Niciun profesor încă.</li>';
    staff.teachers.forEach(function (t) {
      var mine = staff.classes.filter(function (c) { return c.teacherIds.indexOf(t.id) >= 0; }).map(function (c) { return c.name; });
      var li = document.createElement('li');
      li.innerHTML = '<span class="m-name"></span><span class="m-sub"></span>';
      li.querySelector('.m-name').textContent = t.name;
      li.querySelector('.m-sub').textContent = mine.length ? 'Clase: ' + mine.join(', ') : 'fără clasă';
      li.appendChild(teacherButton('Editează', 'btn-ghost', function () { editTeacher(t); }));
      li.appendChild(teacherButton('🗑', 'btn-ghost', function () {
        showModal({
          title: 'Ștergi profesorul ' + t.name + '?',
          body: '<p>Contul lui dispare. Clasele și rezultatele copiilor rămân.</p>',
          actions: [{ label: 'Nu', cls: 'btn-ghost' }, { label: 'Da, șterge', cls: 'btn-danger', onClick: function () {
            teacherAction(Teacher.deleteTeacher(t.id), 'Profesorul ' + t.name + ' a fost șters.');
          } }]
        });
      }));
      tl.appendChild(li);
    });
  }

  // fereastră cu formular; onSubmit întoarce un text (eroare), o promisiune sau nimic
  function formModal(o) {
    showModal({ title: o.title, body: o.body, actions: [{ label: 'Anulează', cls: 'btn-ghost' }] });
    var body = $('modal-body');
    var err = document.createElement('p');
    err.className = 'error';
    err.setAttribute('role', 'alert');
    body.appendChild(err);
    var ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn btn-primary';
    ok.textContent = o.submit;
    ok.addEventListener('click', function () {
      var r = o.onSubmit(body);
      if (typeof r === 'string') { err.textContent = r; return; }
      ok.disabled = true;
      Promise.resolve(r).then(function () { $('modal').hidden = true; }, function (e) {
        ok.disabled = false;
        err.textContent = actionError(e);
      });
    });
    $('modal-actions').appendChild(ok);
    var first = body.querySelector('input:not([type=checkbox]), textarea, select');
    if (first) first.focus();
  }

  function renameClass(c) {
    formModal({
      title: 'Redenumește clasa', submit: 'Salvează',
      body: '<div class="modal-form"><label>Numele clasei<input id="f-name" maxlength="40" value="' + esc(c.name) + '"></label></div>',
      onSubmit: function (b) {
        var name = b.querySelector('#f-name').value.trim();
        if (!name) return 'Scrie numele clasei.';
        return Teacher.saveClass(c.id, name).then(function () { teacherMsg('Clasa a fost redenumită.'); loadTeacher(); });
      }
    });
  }

  function editClassTeachers(c) {
    if (!staff.teachers.length) {
      showModal({ title: 'Mai întâi adaugă profesori', body: '<p>Creează profesorii din lista „Profesori”, apoi îi poți alege pentru clasă.</p>' });
      return;
    }
    var boxes = staff.teachers.map(function (t) {
      return '<label class="check"><input type="checkbox" value="' + t.id + '"' + (c.teacherIds.indexOf(t.id) >= 0 ? ' checked' : '') + '> ' + esc(t.name) + '</label>';
    }).join('');
    formModal({
      title: 'Profesorii clasei ' + c.name, submit: 'Salvează',
      body: '<div class="modal-form">' + boxes + '</div>',
      onSubmit: function (b) {
        var ids = qsa('#modal-body input[type=checkbox]').filter(function (x) { return x.checked; }).map(function (x) { return Number(x.value); });
        return Teacher.setClassTeachers(c.id, ids).then(function () { teacherMsg('Profesorii clasei ' + c.name + ' au fost salvați.'); loadTeacher(); });
      }
    });
  }

  function editTeacher(t) {
    formModal({
      title: 'Profesor', submit: 'Salvează',
      body: '<div class="modal-form"><label>Nume<input id="f-name" maxlength="40" value="' + esc(t.name) + '"></label>' +
        '<label>Parolă nouă (lasă gol ca să rămână cea veche)<input id="f-pass" type="password" maxlength="64" autocomplete="new-password"></label></div>',
      onSubmit: function (b) {
        var name = b.querySelector('#f-name').value.trim(), pw = b.querySelector('#f-pass').value;
        if (!name) return 'Scrie numele profesorului.';
        if (pw && pw.length < 8) return 'Parola trebuie să aibă cel puțin 8 caractere.';
        return Teacher.saveTeacher(t.id, name, pw).then(function () { teacherMsg('Profesorul ' + name + ' a fost salvat.'); loadTeacher(); });
      }
    });
  }

  $('class-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('class-name').value.trim();
    if (!name) return;
    teacherAction(Teacher.saveClass(null, name), 'Clasa ' + name + ' a fost adăugată.').then(function () { $('class-name').value = ''; });
  });

  $('teacher-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('teacher-name').value.trim(), pw = $('teacher-pass').value;
    if (!name) return;
    if (pw.length < 8) { teacherMsg('Parola profesorului trebuie să aibă cel puțin 8 caractere.'); return; }
    teacherAction(Teacher.saveTeacher(null, name, pw), 'Profesorul ' + name + ' a fost adăugat.').then(function () {
      $('teacher-name').value = '';
      $('teacher-pass').value = '';
    });
  });

  $('t-add-students').addEventListener('click', function () {
    var preset = /^\d+$/.test(classFilter) ? classFilter : '';
    formModal({
      title: 'Adaugă elevi', submit: 'Adaugă',
      body: '<div class="modal-form"><label>Elevii (unul pe rând, ex. Ana.P)<textarea id="f-names" spellcheck="false"></textarea></label>' +
        '<label>În clasa<select id="f-class"><option value="">Fără clasă</option>' + classOptions(false) + '</select></label></div>',
      onSubmit: function (b) {
        var parts = b.querySelector('#f-names').value.split(/[\n,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
        var names = [], bad = [];
        parts.forEach(function (x) {
          var n = Store.normalizeName(x);
          if (!n) bad.push(x); else if (names.indexOf(n) < 0) names.push(n);
        });
        if (bad.length) return 'Format greșit: ' + bad.join(', ') + '. Folosește prenume, punct și inițiala (ex. Ana.P).';
        if (!names.length) return 'Scrie cel puțin un nume.';
        var cid = b.querySelector('#f-class').value;
        return Teacher.addStudents(names, cid ? Number(cid) : null).then(function () {
          teacherMsg(names.length + ' elevi adăugați' + (cid ? ' în clasa ' + className(Number(cid)) : '') + '.');
          loadTeacher();
        });
      }
    });
    if (preset) $('f-class').value = preset;
  });

  function updateBulkBar() {
    var n = Object.keys(selected).length;
    $('bulk-bar').hidden = !n;
    $('bulk-count').textContent = n + (n === 1 ? ' copil selectat' : ' copii selectați');
  }

  $('bulk-move').addEventListener('click', function () {
    var names = Object.keys(selected);
    var v = $('bulk-class').value;
    var cid = v === 'none' ? null : Number(v);
    selected = {};
    teacherAction(Teacher.setStudentClass(names, cid),
      names.length + ' copii mutați ' + (cid == null ? 'fără clasă' : 'în clasa ' + className(cid)) + '.');
  });

  $('select-all').addEventListener('change', function () {
    var on = $('select-all').checked;
    qsa('#kids-body input.pick').forEach(function (cb) {
      cb.checked = on;
      if (on) selected[cb.dataset.name] = true; else delete selected[cb.dataset.name];
    });
    updateBulkBar();
  });

  function renderTeacher() {
    var all = teacherData;
    var isCloud = Cloud.enabled;
    if (isCloud) renderFilter();
    var names = sortedNames(all).filter(function (n) { return !isCloud || inFilter(all[n]); });
    Object.keys(selected).forEach(function (n) { if (names.indexOf(n) < 0) delete selected[n]; });
    renderSortHeaders();
    renderManage();
    if (staff.role === 'admin') {
      $('bulk-class').innerHTML = classOptions(true);
      $('select-all').checked = false;
      updateBulkBar();
    }

    var multiWorld = WORLDS.filter(function (w) { return w.available; }).length > 1;
    $('kids-table').classList.toggle('single-world', !multiWorld);
    renderMissions(names);
    renderTourney(names);
    renderDuelPanel(names);

    var body = $('kids-body');
    body.innerHTML = '';
    if (!names.length) {
      body.innerHTML = '<tr><td colspan="9" class="empty">' + (Cloud.enabled
        ? (staff.role === 'teacher' && !staff.classes.length ? 'Nu ai nicio clasă încă. Cere administratorului să te adauge la o clasă.'
          : classFilter === 'all' ? 'Încă nu a intrat niciun copil.' : 'Niciun copil în această clasă.')
        : 'Încă nu a intrat niciun copil pe acest calculator.') + '</td></tr>';
      return;
    }
    names.forEach(function (n) {
      var p = all[n];
      var best = highestLevel(p);
      var done = doneCount(p);
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td class="col-select admin-only"><input class="pick" type="checkbox"></td>' +
        '<td><div class="kid-cell"><img alt=""><span></span></div></td>' +
        '<td class="col-class cloud-only"></td>' +
        '<td>' + (best ? 'Nivelul ' + levelNo(best) + ' <small>(' + missionLabel(worldById(best.world)) + ', ' + done + ' terminate)</small>' : '—') + '</td>' +
        '<td>' + Store.totalStars(p) + '</td>' +
        '<td class="col-cases">' + casesHtml(p) + '</td>' +
        '<td class="col-worlds"><div class="world-toggles"></div></td>' +
        '<td>' + formatDate(p.lastSeen) + '</td>' +
        '<td><button type="button" class="btn btn-ghost btn-sm del-kid" aria-label="Șterge profilul">🗑</button></td>';
      tr.querySelector('img').src = avatarSrc(p);
      tr.querySelector('.kid-cell span').textContent = n;
      var pick = tr.querySelector('.pick');
      pick.dataset.name = n;
      pick.checked = !!selected[n];
      pick.setAttribute('aria-label', 'Selectează ' + n);
      pick.addEventListener('change', function () {
        if (pick.checked) selected[n] = true; else delete selected[n];
        updateBulkBar();
      });
      var classCell = tr.querySelector('.col-class');
      if (staff.role === 'admin') {
        var sel = document.createElement('select');
        sel.setAttribute('aria-label', 'Clasa lui ' + n);
        sel.innerHTML = '<option value="none">Fără clasă</option>' + classOptions(false);
        sel.value = p.classId == null ? 'none' : String(p.classId);
        sel.addEventListener('change', function () {
          var cid = sel.value === 'none' ? null : Number(sel.value);
          teacherAction(Teacher.setStudentClass([n], cid), n + (cid == null ? ' a rămas fără clasă.' : ' a fost mutat în clasa ' + className(cid) + '.'));
        });
        classCell.appendChild(sel);
      } else {
        classCell.textContent = className(p.classId) || '—';
      }
      var toggles = tr.querySelector('.world-toggles');
      WORLDS.filter(function (w) { return w.available; }).forEach(function (w) {
        var on = Store.isWorldUnlocked(p, w.id);
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'wt' + (on ? ' on' : '');
        b.style.setProperty('--world', w.color);
        b.textContent = (on ? '🔓 ' : '🔒 ') + w.number;
        b.title = (on ? 'Închide' : 'Deschide') + ' ' + missionLabel(w) + ' pentru ' + n;
        b.disabled = Store.alwaysOpen(w.id);
        b.addEventListener('click', function () {
          teacherAction(Teacher.setWorld(n, w.id, !on, null),
            missionLabel(w) + ' a fost ' + (on ? 'închisă' : 'deschisă') + ' pentru ' + n + '.');
        });
        toggles.appendChild(b);
      });
      if (staff.role === 'teacher') tr.querySelector('.del-kid').remove();
      else tr.querySelector('.del-kid').addEventListener('click', function () {
        showModal({
          title: 'Ștergi profilul ' + n + '?',
          body: Cloud.enabled
            ? '<p>Se pierd toate rezultatele acestui copil, de pe toate calculatoarele.</p>'
            : '<p>Se pierd personajul și progresul acestui copil de pe acest calculator.</p>',
          actions: [{ label: 'Nu', cls: 'btn-ghost' }, { label: 'Da, șterge', cls: 'btn-danger', onClick: function () {
            teacherAction(Teacher.remove(n), 'Profilul ' + n + ' a fost șters.');
          } }]
        });
      });
      body.appendChild(tr);
    });
  }

  // dosarele detectivului: rezolvat (și din câte greșeli) sau încă nu
  function casesHtml(p) {
    return CHALLENGES.map(function (c) {
      var r = p.progress[c.id];
      var title = c.name + (r ? ': rezolvat' + (r.blocks ? ', cu ' + r.blocks + (r.blocks === 1 ? ' greșeală' : ' greșeli') : ' din prima') : ': nerezolvat');
      return '<span class="case' + (r ? ' ok' : '') + (r && r.blocks >= 3 ? ' hard' : '') + '" title="' + title + '">' +
        c.number + (r ? ' ✓' + (r.blocks ? '<small>' + r.blocks + '</small>' : '') : '') + '</span>';
    }).join('');
  }

  function casesText(p) {
    return CHALLENGES.map(function (c) {
      var r = p.progress[c.id];
      return '#' + c.number + ' ' + (r ? 'rezolvat (' + r.blocks + ' greșeli)' : '—');
    }).join(', ');
  }

  function bulkWorld(worldId, unlocked) {
    var count = sortedNames(teacherData).filter(function (n) { return !Cloud.enabled || inFilter(teacherData[n]); }).length;
    teacherAction(Teacher.setWorld(null, worldId, unlocked, Cloud.enabled ? filterClassId() : null),
      missionLabel(worldById(worldId)) + ' a fost ' + (unlocked ? 'deschisă' : 'închisă') + ' pentru ' + count + ' copii.');
  }

  // ---------- Previzualizare ----------
  // Profesorul joacă misiunea ca un copil, cu toate nivelele deschise; nimic nu se salvează sau trimite online.
  function startPreview(worldId) {
    preview = { world: worldId };
    profile = {
      name: 'Profesor', avatar: { type: 'preset', id: 'bufnita' }, progress: {}, drafts: {},
      worlds: WORLDS.map(function (w) { return w.id; })
    };
    showMap();
  }

  function exitPreview() {
    stopRun();
    preview = null;
    profile = null;
    game = null;
    show('screen-teacher');
  }

  function csvCell(v) {
    var s = String(v);
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  $('t-export-csv').addEventListener('click', function () {
    var all = teacherData;
    var rows = [['Copil', 'Clasa', 'Nivel atins', 'Nivele terminate', 'Stele', 'Dosare (Misiunea 4)', 'Turneu: energie rămasă (Misiunea 8)', 'Insigna Erou al minții (Misiunea 9)', 'Misiuni deschise', 'Ultima activitate']];
    sortedNames(all).filter(function (n) { return !Cloud.enabled || inFilter(all[n]); }).forEach(function (n) {
      var p = all[n];
      var best = highestLevel(p);
      rows.push([n, className(p.classId), best ? levelNo(best) : 0, doneCount(p), Store.totalStars(p), casesText(p), p.progress[80] ? tourneyLeft(p.progress[80].blocks) : '', hasMindBadge(p.progress) ? 'da' : '',
        p.worlds.map(function (id) { var w = worldById(id); return w ? w.number : id; }).join(' '), formatDate(p.lastSeen)]);
    });
    var csv = '﻿' + rows.map(function (r) { return r.map(csvCell).join(';'); }).join('\r\n');
    download('labirint-progres-' + new Date().toISOString().slice(0, 10) + '.csv', csv, 'text/csv;charset=utf-8');
  });

  $('t-export-json').addEventListener('click', function () {
    var shown = {};
    Object.keys(teacherData).forEach(function (n) { if (!Cloud.enabled || inFilter(teacherData[n])) shown[n] = teacherData[n]; });
    download('labirint-backup-' + new Date().toISOString().slice(0, 10) + '.json', Store.exportJSON(shown), 'application/json');
  });

  $('t-import').addEventListener('click', function () { $('t-import-file').click(); });
  $('t-import-file').addEventListener('change', function (e) {
    var file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var r;
      try {
        r = Store.importJSON(reader.result);
      } catch (err) {
        teacherMsg('Importul nu a reușit: ' + err.message);
        return;
      }
      var msg = 'Import reușit: ' + r.added + ' copii noi, ' + r.merged + ' actualizați.';
      // online: profilurile importate pleacă din acest browser spre baza de date
      teacherAction(Cloud.queue(r.names), msg);
    };
    reader.readAsText(file);
  });

  $('t-refresh').addEventListener('click', function () {
    teacherMsg('');
    loadTeacher();
  });

  $('t-change-pin').addEventListener('click', function () {
    pinMode = 'change';
    preparePin();
    $('teacher-content').hidden = true;
    $('pin-1').focus();
  });

  $('teacher-back').addEventListener('click', showLogin);
  $('t-logout').addEventListener('click', showLogin); // showLogin() uită utilizatorul și parola din memorie

  window.addEventListener('hashchange', function () {
    if (location.hash === TEACHER_HASH) showTeacher();
    else if (!$('screen-teacher').hidden) showLogin();
  });

  // ================= Pornire =================
  var openTeacher = location.hash === TEACHER_HASH; // showLogin() șterge #profesor din adresă
  showLogin();
  if (openTeacher) showTeacher();
})();
