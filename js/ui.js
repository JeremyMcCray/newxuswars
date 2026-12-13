/* Nexus Clash — in-game HUD: build cards, tooltips, selection, mouse and keyboard. */
(function (root) {
  'use strict';

  var D = root.NXData, S = root.NXSim, R = root.NXRender, SFX = root.NXSfx;
  var U = D.UNITS;
  var UI = {};

  var $ = function (id) { return document.getElementById(id); };
  var canvas, renderer, session = null, me = 0, hooks = {};
  var view = { placing: null, selected: null, mouse: null };   // read by the renderer
  UI.view = view;

  var cards = {};          // key -> { el, kind }
  var toastTimer = 0, leaveTimer = 0;
  var drag = null, overtimeShown = false, lastAlarm = -9999, lastNexusHp = -1;
  var hoverCard = null;

  // ------------------------------------------------------------- helpers
  function st() { return session.state; }
  function player() { return st().players[me]; }
  function playing() { return session && session.me >= 0 && st().winner < 0; }

  function researchLevel(p, k) { return k === 't' ? p.tier - 1 : p[k]; }

  function cmdCost(c) {
    var p = player();
    switch (c.t) {
      case 'b': return c.u === 'reactor' ? D.REACTOR.cost : U[c.u].cost;
      case 't': return D.TURRET.cost;
      case 'u':
        if (c.p !== undefined) return D.TURRET.upCost;
        var b = p.grid[D.cellIndex(c.c, c.r)];
        return b ? (D.REACTOR.upCosts[b.lvl - 1] || 0) : 0;
      case 'r': return D.RESEARCH[c.k].costs[researchLevel(p, c.k)] || 0;
    }
    return 0;
  }
  // minerals and supply left after everything already on its way to the simulation
  function budget() {
    var p = player(), pend = session.pendingCommands();
    var m = p.minerals, sup = p.supply, reactors = S.reactorCount(p);
    for (var i = 0; i < pend.length; i++) {
      m -= cmdCost(pend[i]);
      if (pend[i].t === 'b') { if (pend[i].u === 'reactor') reactors++; else sup += U[pend[i].u].supply; }
    }
    return { minerals: m, supply: sup, reactors: reactors };
  }
  function samePending(c) {
    var pend = session.pendingCommands();
    for (var i = 0; i < pend.length; i++) {
      var q = pend[i];
      if (q.t !== c.t) continue;
      if (c.t === 'b' && q.c === c.c && q.r === c.r) return true;
      if (c.t === 't' && q.p === c.p) return true;
      if (c.t === 'u' && q.p === c.p && q.c === c.c && q.r === c.r) return true;
      if (c.t === 'r' && q.k === c.k) return true;
      if (c.t === 's' && q.c === c.c && q.r === c.r) return true;
    }
    return false;
  }

  function toast(text, cls, ms) {
    var el = $('toast');
    el.textContent = text;
    el.className = 'show' + (cls ? ' ' + cls : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = ''; }, ms || 1600);
  }
  UI.toast = toast;

  function tryIssue(c, quiet) {
    if (!playing()) return false;
    var why = S.check(st(), me, c);
    if (!why && samePending(c)) return false;
    if (!why) {
      var b = budget();
      if (b.minerals < cmdCost(c)) why = 'Not enough minerals';
      else if (c.t === 'b' && c.u !== 'reactor' && b.supply + U[c.u].supply > D.SUPPLY_CAP) why = 'Supply cap reached';
      else if (c.t === 'b' && c.u === 'reactor' && b.reactors >= D.REACTOR.max) why = 'Four reactors is the limit';
    }
    if (why) { if (!quiet) { toast(why, 'bad'); SFX.play('error'); } return false; }
    session.issue(c);
    return true;
  }

  // --------------------------------------------------------------- cards
  function makeCard(key, kind, name, hotkey, iconKey, color) {
    var el = document.createElement('button');
    el.type = 'button'; el.className = 'card' + (kind === 'strike' ? ' strike' : '');
    el.appendChild(R.iconCanvas(iconKey, R.is3d && (kind === 'unit' || kind === 'reactor' || kind === 'turret') ? 38 : 30, color));
    var mid = document.createElement('span');
    var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = name;
    var ct = document.createElement('span'); ct.className = 'ct';
    mid.appendChild(nm); mid.appendChild(ct); mid.style.minWidth = '0';
    el.appendChild(mid);
    var kb = document.createElement('kbd'); kb.textContent = hotkey; el.appendChild(kb);
    el.addEventListener('click', function () { SFX.unlock(); activate(key, kind); el.blur(); });
    el.addEventListener('pointerenter', function () { hoverCard = key; showTip(key, kind, el); });
    el.addEventListener('pointerleave', function () { if (hoverCard === key) { hoverCard = null; $('tip').hidden = true; } });
    cards[key] = { el: el, kind: kind, ct: ct, nm: nm, name: name };
    return el;
  }
  function gap() { var d = document.createElement('div'); d.className = 'card gap'; return d; }

  function buildCards() {
    var uc = $('unitCards'), sc = $('sideCards');
    uc.textContent = ''; sc.textContent = ''; cards = {};
    var rows = [['trooper', 'brawler', 'scorcher', 'lancer', null], ['burster', 'skewer', 'wasp', 'mortar', 'mender'], ['juggernaut', 'railgun', 'dreadnought', null, null]];
    rows.forEach(function (row) {
      row.forEach(function (k) { uc.appendChild(k ? makeCard(k, 'unit', U[k].name, U[k].hotkey, k) : gap()); });
    });
    sc.appendChild(makeCard('reactor', 'reactor', 'Reactor', 'T', 'reactor'));
    sc.appendChild(makeCard('w', 'research', 'Weapons', '1', 'w', R.COL.white));
    sc.appendChild(makeCard('turret', 'turret', 'Turret', 'Y', 'turret'));
    sc.appendChild(makeCard('a', 'research', 'Plating', '2', 'a', R.COL.white));
    sc.appendChild(makeCard('strike', 'strike', 'Strike', 'N', 'strike', '#ffdf8a'));
    sc.appendChild(makeCard('t', 'research', 'Tech tier', '3', 't', R.COL.brass));
  }

  function activate(key, kind) {
    if (!playing()) return;
    var p = player();
    if (kind === 'research') {
      if (tryIssue({ t: 'r', k: key })) SFX.play('research');
      return;
    }
    if (kind === 'unit' && U[key].tier > p.tier) { toast('Research tech tier ' + U[key].tier + ' first', 'bad'); SFX.play('error'); return; }
    if (kind === 'strike' && p.nukes <= 0) { toast('No orbital strikes left', 'bad'); SFX.play('error'); return; }
    view.selected = null;
    view.placing = view.placing === key ? null : key;
  }

  function setClass(el, name, on) { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); }
  function setText(el, text) { if (el.textContent !== text) el.textContent = text; }

  function refreshCards() {
    var p = player(), b = budget();
    for (var key in cards) {
      var c = cards[key], cost = 0, locked = false, maxed = false, label = '';
      if (c.kind === 'unit') {
        cost = U[key].cost; locked = U[key].tier > p.tier; label = locked ? 'Tier ' + U[key].tier : String(cost);
      } else if (c.kind === 'reactor') {
        cost = D.REACTOR.cost; maxed = b.reactors >= D.REACTOR.max; label = maxed ? '4 of 4 built' : String(cost);
      } else if (c.kind === 'turret') {
        cost = D.TURRET.cost;
        maxed = S.turretOf(st(), me, 0).lvl > 0 && S.turretOf(st(), me, 1).lvl > 0; label = maxed ? 'Both pads used' : String(cost);
      } else if (c.kind === 'strike') {
        maxed = p.nukes <= 0; label = p.nukes + ' left';
      } else {
        var lvl = researchLevel(p, key), costs = D.RESEARCH[key].costs;
        maxed = lvl >= costs.length; cost = maxed ? 0 : costs[lvl];
        label = maxed ? 'Max' : cost + (key === 't' ? '' : '  Lv ' + lvl);
        if (key === 't') setText(c.nm, maxed ? 'Tech tier 3' : 'Tech tier ' + (p.tier + 1));
      }
      setText(c.ct, label);
      setClass(c.el, 'locked', locked);
      setClass(c.el, 'maxed', maxed);
      setClass(c.el, 'poor', !locked && !maxed && cost > b.minerals);
      setClass(c.el, 'active', view.placing === key);
    }
  }

  // ------------------------------------------------------------- tooltips
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
  function row(dt, dd) { return '<dt>' + esc(dt) + '</dt><dd>' + esc(dd) + '</dd>'; }
  function speedWord(v) { return v >= 110 ? 'Very fast' : v >= 75 ? 'Fast' : v >= 58 ? 'Medium' : 'Slow'; }

  function unitTip(k) {
    var d = U[k], p = player();
    var h = '<h4>' + esc(d.name) + '<span>' + d.cost + ' minerals</span></h4><p>' + esc(d.role) + '</p><dl>';
    h += row('Wave', d.count + ' every ' + d.period + ' s');
    h += row('Health', d.hp + (d.armor ? ' with ' + d.armor + ' armor' : ''));
    if (d.heal) h += row('Repairs', d.heal + ' health per second');
    else if (d.suicide) h += row('Blast', d.dmg + (d.bonus ? ' (+' + d.bonus.amt + ' vs ' + d.bonus.vs + ')' : '') + ' to everything nearby');
    else h += row('Damage', d.dmg + (d.bonus ? ' (+' + d.bonus.amt + ' vs ' + d.bonus.vs + ')' : '') + ' every ' + d.cd + ' s' + (d.splash ? ', area' : ''));
    if (!d.suicide) h += row('Range', d.range <= 20 ? 'Melee' : String(d.range) + (d.minRange ? ' (not within ' + d.minRange + ')' : ''));
    if (!d.heal) h += row('Hits', d.hitsGround && d.hitsAir ? 'Ground and air' : (d.hitsAir ? 'Air only' : 'Ground only'));
    h += row('Type', (d.air ? 'Flying, ' : 'Ground, ') + d.cls);
    h += row('Speed', speedWord(d.speed));
    h += row('Costs', d.supply + ' supply, pays +' + d.income + ' income');
    h += '</dl><p class="good">Good against: ' + esc(d.good) + '</p><p class="bad">Weak against: ' + esc(d.bad) + '</p>';
    if (d.tier > p.tier) h += '<p class="lock">Needs tech tier ' + d.tier + '.</p>';
    return h;
  }
  function otherTip(key, kind) {
    var p = player(), h, lvl;
    if (kind === 'reactor') {
      return '<h4>Reactor<span>' + D.REACTOR.cost + ' minerals</span></h4><p>' + esc(D.REACTOR.desc) + '</p><dl>' +
        row('Income', '+' + D.REACTOR.income[0] + ' per 10 s') + row('Upgrades', D.REACTOR.upCosts.join(', ') + ' minerals, doubling its income each time') +
        row('Limit', 'Four reactors') + '</dl><p>Click a finished reactor to upgrade it.</p>';
    }
    if (kind === 'turret') {
      var L = D.TURRET.levels;
      return '<h4>Turret<span>' + D.TURRET.cost + ' minerals</span></h4><p>' + esc(D.TURRET.desc) + '</p><dl>' +
        row('Health', L[0].hp + ' (upgraded ' + L[1].hp + ')') + row('Damage', L[0].dmg + ' every ' + L[0].cd + ' s (upgraded ' + L[1].dmg + ', area)') +
        row('Range', String(L[0].range)) + row('Upgrade', D.TURRET.upCost + ' minerals') + '</dl><p>Goes on one of the two pads in front of your base. No income.</p>';
    }
    if (kind === 'strike') {
      return '<h4>Orbital strike<span>' + p.nukes + ' left</span></h4><p>Pick a spot anywhere on the map. After 2.5 seconds it deals ' + D.NUKE.dmg +
        ' damage to every enemy unit in the circle. Buildings are not harmed.</p><p>Your opponent sees the warning circle too.</p>';
    }
    var Rr = D.RESEARCH[key];
    lvl = researchLevel(p, key);
    h = '<h4>' + esc(Rr.name) + '<span>' + (lvl >= Rr.costs.length ? 'Max' : Rr.costs[lvl] + ' minerals') + '</span></h4><p>' + esc(Rr.desc) + '</p>';
    if (key === 't') h += '<dl>' + row('Now', 'Tier ' + p.tier + ' of 3') + '</dl>';
    else h += '<dl>' + row('Level', lvl + ' of ' + Rr.costs.length) + row('Costs', Rr.costs.join(', ')) + '</dl><p>Research is instant and adds no income.</p>';
    return h;
  }
  function showTip(key, kind, el) {
    if (!session) return;
    var tip = $('tip');
    tip.innerHTML = kind === 'unit' ? unitTip(key) : otherTip(key, kind);
    if (R.is3d && (kind === 'unit' || kind === 'reactor' || kind === 'turret')) {
      var pic = R.iconCanvas(key, 92); pic.className = 'portrait';
      tip.insertBefore(pic, tip.firstChild);
    }
    tip.hidden = false;
    var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
    var panelTop = $('panel').getBoundingClientRect().top;
    tip.style.left = x + 'px';
    tip.style.top = Math.max(8, panelTop - th - 8) + 'px';
  }

  function buildingLabel(b) {
    if (b.u === 'reactor') return 'Reactor level ' + b.lvl + ', +' + D.REACTOR.income[b.lvl - 1] + ' income';
    var d = U[b.u];
    return d.name + ' building, ' + d.count + ' every ' + d.period + ' s';
  }

  function updateFieldTip(px, py) {
    var tip = $('fieldTip');
    if (!session || !view.mouse || view.placing || drag) { tip.hidden = true; return; }
    var text = null, cls = 'me';
    for (var o = 0; o < 2 && !text; o++) {
      var cell = renderer.cellAt(o, view.mouse.x, view.mouse.y);
      if (cell) {
        var b = st().players[o].grid[D.cellIndex(cell.c, cell.r)];
        var isSel = o === me && view.selected && view.selected.c === cell.c && view.selected.r === cell.r;
        if (b && !isSel) { text = buildingLabel(b) + (b.build > 0 ? ' (building)' : ''); cls = o === me ? 'me' : 'foe'; }
      }
      var pad = renderer.padAt(o, view.mouse.x, view.mouse.y);
      if (pad >= 0 && S.turretOf(st(), o, pad).lvl > 0) { text = 'Turret level ' + S.turretOf(st(), o, pad).lvl; cls = o === me ? 'me' : 'foe'; }
    }
    if (!text) { tip.hidden = true; return; }
    tip.innerHTML = '<b class="' + cls + '">' + (cls === 'me' ? 'Yours' : 'Enemy') + '</b> ' + esc(text);
    tip.style.left = px + 'px'; tip.style.top = py + 'px';
    tip.hidden = false;
  }

  // ------------------------------------------------------------ selection
  var selKey = '';
  function refreshSelection() {
    var el = $('sel');
    if (!view.selected || !playing()) { el.hidden = true; selKey = ''; view.selected = playing() ? view.selected : null; return; }
    var p = player(), s = view.selected, title, line, up = 0, sell = -1, pos;
    if (s.pad !== undefined) {
      var t = S.turretOf(st(), me, s.pad);
      if (t.lvl === 0) { view.selected = null; el.hidden = true; return; }
      title = 'Turret level ' + t.lvl;
      line = Math.ceil(t.hp) + ' / ' + t.maxHp + ' health';
      if (t.lvl < D.TURRET.levels.length && t.build === 0) up = D.TURRET.upCost;
      pos = R.is3d ? renderer.toScreen(t.x, t.y, 80) : renderer.toScreen(t.x, t.y - 44);
    } else {
      var b = p.grid[D.cellIndex(s.c, s.r)];
      if (!b) { view.selected = null; el.hidden = true; return; }
      var val = S.buildingValue(b);
      sell = b.build > 0 ? val : Math.floor(val * D.SELL_REFUND);
      if (b.u === 'reactor') {
        title = 'Reactor level ' + b.lvl;
        line = '+' + D.REACTOR.income[b.lvl - 1] + ' income per 10 s';
        if (b.lvl <= D.REACTOR.upCosts.length && b.build === 0) up = D.REACTOR.upCosts[b.lvl - 1];
      } else {
        title = U[b.u].name + ' building';
        line = U[b.u].count + ' every ' + U[b.u].period + ' s, +' + U[b.u].income + ' income';
      }
      if (b.build > 0) line = 'Under construction';
      var cc = D.cellCenter(me, s.c, s.r);
      pos = R.is3d ? renderer.toScreen(cc.x, cc.y, 66) : renderer.toScreen(cc.x, cc.y - 38);
    }
    var key = title + '|' + line + '|' + up + '|' + sell;
    if (key !== selKey) {
      selKey = key;
      var h = '<h4>' + esc(title) + '</h4><p>' + esc(line) + '</p><div class="row">';
      if (up) h += '<button class="btn" data-act="up" type="button">Upgrade for <b>' + up + '</b> <kbd>U</kbd></button>';
      if (sell >= 0) h += '<button class="btn" data-act="sell" type="button">Sell for <b>' + sell + '</b> <kbd>Del</kbd></button>';
      h += '</div>';
      el.innerHTML = h;
    }
    el.hidden = false;
    var stage = $('stageUi').getBoundingClientRect();
    var hw = el.offsetWidth / 2;
    el.style.left = Math.max(hw + 6, Math.min(stage.width - hw - 6, pos.x)) + 'px';
    el.style.top = Math.max(el.offsetHeight + 6, pos.y) + 'px';
  }
  function upgradeSelected() {
    var s = view.selected;
    if (!s) return;
    var c = s.pad !== undefined ? { t: 'u', p: s.pad } : { t: 'u', c: s.c, r: s.r };
    if (tryIssue(c)) SFX.play('research');
  }
  function sellSelected() {
    var s = view.selected;
    if (!s || s.pad !== undefined) return;
    if (tryIssue({ t: 's', c: s.c, r: s.r })) { SFX.play('sell'); view.selected = null; }
  }

  // ------------------------------------------------------------ pointer
  function local(ev) { var r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }

  function clickField(pt) {
    if (!playing()) return;
    var w = renderer.toWorld(pt.x, pt.y);
    var p = player(), cell, pad;
    if (view.placing === 'strike') {
      var x = Math.max(0, Math.min(D.WORLD_W, w.x)), y = Math.max(0, Math.min(D.WORLD_H, w.y));
      if (tryIssue({ t: 'n', x: Math.round(x), y: Math.round(y) })) { SFX.play('strikeCall'); view.placing = null; }
      return;
    }
    if (view.placing === 'turret') {
      pad = renderer.padAt(me, w.x, w.y);
      if (pad < 0) { toast('Turrets go on the two round pads in front of your base', 'bad'); return; }
      if (tryIssue({ t: 't', p: pad })) {
        SFX.play('place');
        if (S.turretOf(st(), me, 1 - pad).lvl > 0) view.placing = null;
      }
      return;
    }
    if (view.placing) {
      cell = renderer.cellAt(me, w.x, w.y);
      if (!cell) { toast('Click an empty plot in your base (left side)', 'bad'); return; }
      if (tryIssue({ t: 'b', u: view.placing, c: cell.c, r: cell.r })) SFX.play('place');
      return;
    }
    // nothing armed: select one of my structures
    pad = renderer.padAt(me, w.x, w.y);
    if (pad >= 0 && S.turretOf(st(), me, pad).lvl > 0) { view.selected = { pad: pad }; return; }
    cell = renderer.cellAt(me, w.x, w.y);
    if (cell && p.grid[D.cellIndex(cell.c, cell.r)]) { view.selected = { c: cell.c, r: cell.r }; return; }
    view.selected = null;
  }

  function bindPointer() {
    canvas.addEventListener('pointerdown', function (ev) {
      SFX.unlock();
      if (!session || session.me < 0) return;
      var pt = local(ev);
      drag = { x: pt.x, y: pt.y, lx: pt.x, ly: pt.y, moved: false, button: ev.button, id: ev.pointerId };
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* older browsers */ }
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!session || session.me < 0) return;
      var pt = local(ev);
      view.mouse = renderer.toWorld(pt.x, pt.y);
      if (drag) {
        if (Math.abs(pt.x - drag.x) + Math.abs(pt.y - drag.y) > 6) drag.moved = true;
        if (drag.moved && renderer.isZoomed()) renderer.pan(pt.x - drag.lx, pt.y - drag.ly);
        drag.lx = pt.x; drag.ly = pt.y;
      }
      updateFieldTip(pt.x, pt.y);
    });
    canvas.addEventListener('pointerup', function (ev) {
      if (!drag) return;
      var d = drag; drag = null;
      var pt = local(ev);
      view.mouse = renderer.toWorld(pt.x, pt.y);
      if (d.moved && renderer.isZoomed()) return;
      if (d.button === 2) { cancel(); return; }
      if (d.button === 0) clickField(pt);
    });
    canvas.addEventListener('pointercancel', function () { drag = null; });
    canvas.addEventListener('pointerleave', function () { if (!drag) { view.mouse = null; $('fieldTip').hidden = true; } });
    canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    canvas.addEventListener('wheel', function (ev) {
      if (!session || session.me < 0) return;
      ev.preventDefault();
      var pt = local(ev);
      renderer.zoomAt(pt.x, pt.y, ev.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });
    $('sel').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('button') : null;
      if (!btn) return;
      if (btn.getAttribute('data-act') === 'up') upgradeSelected(); else sellSelected();
    });
  }

  function cancel() {
    if (view.placing) view.placing = null;
    else view.selected = null;
  }

  // ----------------------------------------------------------- keyboard
  var KEYMAP = {};
  D.UNIT_KEYS.forEach(function (k) { KEYMAP['Key' + U[k].hotkey] = [k, 'unit']; });
  KEYMAP.KeyT = ['reactor', 'reactor']; KEYMAP.KeyY = ['turret', 'turret']; KEYMAP.KeyN = ['strike', 'strike'];
  KEYMAP.Digit1 = ['w', 'research']; KEYMAP.Digit2 = ['a', 'research']; KEYMAP.Digit3 = ['t', 'research'];

  function onKey(ev) {
    if (!session || session.me < 0 || $('hud').hidden) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (ev.code === 'KeyM') { toggleMute(); return; }
    if (ev.code === 'Escape') { cancel(); ev.preventDefault(); return; }
    if (ev.code === 'Space') { renderer.zoomAt(0, 0, 0.0001); ev.preventDefault(); return; }
    var arrows = { ArrowLeft: [90, 0], ArrowRight: [-90, 0], ArrowUp: [0, 90], ArrowDown: [0, -90] }[ev.code];
    if (arrows) { renderer.pan(arrows[0], arrows[1]); ev.preventDefault(); return; }
    if (!playing()) return;
    if (ev.code === 'KeyU' && view.selected) { upgradeSelected(); return; }
    if ((ev.code === 'Delete' || ev.code === 'Backspace') && view.selected) { sellSelected(); ev.preventDefault(); return; }
    var m = KEYMAP[ev.code];
    if (m && !ev.repeat) { SFX.unlock(); activate(m[0], m[1]); ev.preventDefault(); }
  }

  function toggleMute() {
    SFX.setMuted(!SFX.isMuted());
    syncMute();
  }
  function syncMute() {
    var t = SFX.isMuted() ? 'Sound off' : 'Sound on';
    $('btnMute').textContent = t; $('btnMuteMenu').textContent = t;
  }
  UI.syncMute = syncMute;
  UI.toggleMute = toggleMute;

  // ---------------------------------------------------------- lifecycle
  UI.init = function (cv, rend, h) {
    canvas = cv; renderer = rend; hooks = h;
    bindPointer();
    window.addEventListener('keydown', onKey);
    $('btnMute').addEventListener('click', toggleMute);
    $('btnLeave').addEventListener('click', function () {
      var b = $('btnLeave');
      if (!playing() || b.classList.contains('confirm')) { b.classList.remove('confirm'); b.textContent = 'Leave'; hooks.leave(); return; }
      b.classList.add('confirm'); b.textContent = 'Leave match?';
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(function () { b.classList.remove('confirm'); b.textContent = 'Leave'; }, 2500);
    });
    $('btnSpeed').addEventListener('click', function () {
      if (!session || session.kind !== 'local') return;
      session.speed = session.speed >= 3 ? 1 : session.speed + 1;
      $('btnSpeed').textContent = session.speed + '×';
    });
    syncMute();
  };

  UI.begin = function (sess, info) {
    session = sess; me = sess.me >= 0 ? sess.me : 0;
    view.placing = null; view.selected = null; view.mouse = null;
    overtimeShown = false; lastAlarm = -9999; lastNexusHp = -1; selKey = '';
    $('nameFoe').textContent = info.foeName;
    $('btnSpeed').hidden = sess.kind !== 'local';
    $('btnSpeed').textContent = '1×';
    $('btnLeave').classList.remove('confirm'); $('btnLeave').textContent = 'Leave';
    $('waitBanner').hidden = true; $('sel').hidden = true; $('tip').hidden = true; $('fieldTip').hidden = true;
    $('toast').className = '';
    buildCards();
    UI.refresh(0);
  };
  UI.end = function () { session = null; view.placing = null; view.selected = null; };

  UI.onEvents = function (evs) {
    if (!session || session.me < 0) return;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.e) {
        case 'income': if (e.o === me) SFX.play('income'); break;
        case 'built': if (e.o === me) SFX.play('built'); break;
        case 'reject': toast(e.why, 'bad'); SFX.play('error'); break;
        case 'nukeCall':
          if (e.o !== me) { toast('Enemy orbital strike incoming', 'big', 2400); SFX.play('alarm'); }
          break;
        case 'nuke': SFX.play('strike'); break;
        case 'research':
          if (e.o !== me) toast(e.k === 't' ? 'The enemy reached a new tech tier' : 'The enemy finished ' + D.RESEARCH[e.k].name + ' research', '', 2200);
          break;
        case 'turretDown': toast(e.o === me ? 'You lost a turret' : 'Enemy turret destroyed', e.o === me ? 'bad' : '', 2200); break;
        case 'resync': toast('Connection hiccup: game state re-synced', '', 2200); break;
      }
    }
  };

  UI.refresh = function (now) {
    if (!session || session.me < 0) return;
    var s = st(), p = s.players[me], q = s.players[1 - me];
    var myN = S.nexusOf(s, me), foeN = S.nexusOf(s, 1 - me);
    setText($('clock'), D.fmtTime(s.tick));
    $('hpMe').style.width = Math.max(0, myN.hp / myN.maxHp * 100) + '%';
    $('hpFoe').style.width = Math.max(0, foeN.hp / foeN.maxHp * 100) + '%';
    setText($('hpMeNum'), String(Math.max(0, Math.ceil(myN.hp))));
    setText($('hpFoeNum'), String(Math.max(0, Math.ceil(foeN.hp))));
    setText($('incMe'), '+' + p.income);
    setText($('incFoe'), '+' + q.income);
    setText($('techFoe'), 'Tier ' + q.tier + (q.w || q.a ? ', weapons ' + q.w + ', plating ' + q.a : ''));
    var into = s.tick % D.CYCLE_TICKS;
    $('cycleFill').style.width = (into / D.CYCLE_TICKS * 100) + '%';
    var ph = $('phase');
    if (s.tick >= D.OVERTIME.startTick) {
      setText(ph, 'Overtime: +' + Math.round((S.overtimeMult(s.tick) - 1) * 100) + '% damage to structures');
      setClass(ph, 'overtime', true);
      if (!overtimeShown) { overtimeShown = true; toast('Overtime: units now tear through turrets and the Nexus', 'big', 3500); SFX.play('alarm'); }
    } else {
      setText(ph, 'Income in ' + Math.ceil((D.CYCLE_TICKS - into) / D.TICK_RATE) + ' s');
      setClass(ph, 'overtime', false);
    }
    var b = budget();
    setText($('minerals'), String(Math.floor(b.minerals)));
    setText($('incomeLine'), '+' + p.income + ' every 10 s');
    setText($('supply'), b.supply + ' / ' + D.SUPPLY_CAP);
    setClass($('supply'), 'full', b.supply >= D.SUPPLY_CAP);
    refreshCards();
    refreshSelection();
    setClass(canvas, 'placing', !!view.placing);
    if (view.placing === 'strike' && p.nukes <= 0) view.placing = null;

    // base under attack warning
    if (myN.hp < myN.maxHp && s.tick - lastAlarm > 400) {
      if (lastNexusHp >= 0 && myN.hp < lastNexusHp - 1) { lastAlarm = s.tick; toast('Your Nexus is under attack', 'bad', 2200); SFX.play('alarm'); }
    }
    lastNexusHp = myN.hp;

    var wait = session.kind === 'net' && session.waiting && s.winner < 0 && now - session.waitSince > 700;
    $('waitBanner').hidden = !wait;
  };

  root.NXUI = UI;
})(typeof self !== 'undefined' ? self : this);
