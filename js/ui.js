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
  var hudTop = 0, hudBottom = 0, layoutTick = 0, frontShown = [0.5, 0.5], paidTimer = 0;
  var ICON = 44;           // card pictures are drawn at this size and scaled by the stylesheet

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
      case 'x': return D.upCost(c.u, D.upLevel(p.up[U[c.u].index], c.p)) || 0;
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
      if (c.t === 'x' && q.u === c.u) return true;          // one step per unit type at a time, whichever path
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
  function span(cls, text) { var e = document.createElement('span'); e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function makePips(n) {
    var box = span('pips');
    for (var i = 0; i < n; i++) box.appendChild(document.createElement('i'));
    return box;
  }
  function setPips(box, on) {
    for (var i = 0; i < box.children.length; i++) setClass(box.children[i], 'on', i < on);
  }

  function makeCard(key, kind, name, hotkey, iconKey, color, pipCount) {
    var el = document.createElement('button');
    el.type = 'button'; el.className = 'card' + (kind === 'strike' ? ' strike' : '');
    el.setAttribute('data-kind', kind);
    var pic = span('pic');
    pic.appendChild(R.iconCanvas(iconKey, ICON, color));
    var own = document.createElement('b'); own.className = 'own'; pic.appendChild(own);
    el.appendChild(pic);
    var txt = span('txt'), nm = span('nm', name), ln = span('ln'), ct = span('ct');
    ln.appendChild(ct);
    var pips = pipCount ? makePips(pipCount) : null;
    if (pips) ln.appendChild(pips);
    txt.appendChild(nm); txt.appendChild(ln);
    el.appendChild(txt);
    var kb = document.createElement('kbd'); kb.textContent = hotkey; el.appendChild(kb);
    var wave = document.createElement('i'); wave.className = 'wave'; el.appendChild(wave);
    el.addEventListener('click', function () { SFX.unlock(); activate(key, kind); el.blur(); });
    el.addEventListener('pointerenter', function () { hoverCard = key; showTip(key, kind, el); });
    el.addEventListener('pointerleave', function () { if (hoverCard === key) { hoverCard = null; $('tip').hidden = true; } });
    cards[key] = { el: el, kind: kind, ct: ct, nm: nm, own: own, pips: pips, name: name, wv: -1, up: -1 };
    return el;
  }
  function gap() { var d = document.createElement('div'); d.className = 'card gap'; return d; }

  function buildCards() {
    var uc = $('unitCards'), sc = $('sideCards');
    uc.textContent = ''; sc.textContent = ''; cards = {};
    var rows = [['trooper', 'brawler', 'scorcher', 'lancer', null], ['burster', 'skewer', 'wasp', 'mortar', 'mender'], ['juggernaut', 'railgun', 'dreadnought', null, null]];
    rows.forEach(function (row) {
      row.forEach(function (k) {
        if (!k) { uc.appendChild(gap()); return; }
        uc.appendChild(makeCard(k, 'unit', U[k].name, U[k].hotkey, k, undefined, 4));
        cards[k].pips.className = 'pips paths';          // two pips per upgrade path
      });
    });
    sc.appendChild(makeCard('reactor', 'reactor', 'Reactor', 'T', 'reactor', undefined, D.REACTOR.max));
    sc.appendChild(makeCard('w', 'research', 'Weapons', '1', 'w', R.COL.white, D.RESEARCH.w.costs.length));
    sc.appendChild(makeCard('turret', 'turret', 'Turret', 'Y', 'turret', undefined, 2));
    sc.appendChild(makeCard('a', 'research', 'Plating', '2', 'a', R.COL.white, D.RESEARCH.a.costs.length));
    sc.appendChild(makeCard('strike', 'strike', 'Strike', 'N', 'strike', '#ffdf8a', D.NUKE.count));
    sc.appendChild(makeCard('t', 'research', 'Tech tier', '3', 't', R.COL.brass, D.RESEARCH.t.costs.length + 1));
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
    var p = player(), b = budget(), s = st(), key;
    var owned = {};
    for (var i = 0; i < p.grid.length; i++) if (p.grid[i]) owned[p.grid[i].u] = (owned[p.grid[i].u] || 0) + 1;
    for (key in cards) {
      var c = cards[key], cost = 0, locked = false, maxed = false, label = '', money = true, pipsOn = 0;
      if (c.kind === 'unit') {
        cost = U[key].cost; locked = U[key].tier > p.tier; label = locked ? 'Tier ' + U[key].tier : String(cost); money = !locked;
        var n = owned[key] || 0;
        setText(c.own, n ? String(n) : '');
        setClass(c.el, 'owned', n > 0);
        var code = p.up[U[key].index];
        if (code !== c.up) {
          c.up = code;
          for (var pp = 0; pp < 4; pp++) setClass(c.pips.children[pp], 'on', D.upLevel(code, pp >> 1) > (pp & 1));
        }
        if (n) {                                    // every building of a type fires on the same beat
          var wv = Math.round((s.tick % U[key].periodTicks) / U[key].periodTicks * 100);
          if (wv !== c.wv) { c.wv = wv; c.el.style.setProperty('--w', (wv / 100).toFixed(2)); }
        }
      } else if (c.kind === 'reactor') {
        cost = D.REACTOR.cost; maxed = b.reactors >= D.REACTOR.max; label = maxed ? 'All built' : String(cost); money = !maxed;
        pipsOn = Math.min(D.REACTOR.max, b.reactors);
      } else if (c.kind === 'turret') {
        cost = D.TURRET.cost;
        var t0 = S.turretOf(s, me, 0).lvl > 0, t1 = S.turretOf(s, me, 1).lvl > 0;
        maxed = t0 && t1; label = maxed ? 'Pads full' : String(cost); money = !maxed;
        pipsOn = (t0 ? 1 : 0) + (t1 ? 1 : 0);
      } else if (c.kind === 'strike') {
        maxed = p.nukes <= 0; label = maxed ? 'None left' : p.nukes + ' left'; money = false;
        pipsOn = p.nukes;
      } else {
        var lvl = researchLevel(p, key), costs = D.RESEARCH[key].costs;
        maxed = lvl >= costs.length; cost = maxed ? 0 : costs[lvl];
        label = maxed ? 'Max' : String(cost); money = !maxed;
        pipsOn = key === 't' ? p.tier : lvl;
        if (key === 't') setText(c.nm, maxed ? 'Tech tier 3' : 'Tech tier ' + (p.tier + 1));
      }
      setText(c.ct, label);
      setClass(c.ct, 'money', money);
      if (c.pips && c.kind !== 'unit') setPips(c.pips, pipsOn);
      setClass(c.el, 'locked', locked);
      setClass(c.el, 'maxed', maxed);
      setClass(c.el, 'poor', !locked && !maxed && cost > b.minerals);
      setClass(c.el, 'active', view.placing === key);
    }
    var tiers = $('tiers').children;
    for (var ti = 0; ti < tiers.length; ti++) setClass(tiers[ti], 'on', p.tier >= ti + 1);
  }

  // ------------------------------------------------------------- tooltips
  function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
  function row(dt, dd) { return '<dt>' + esc(dt) + '</dt><dd>' + esc(dd) + '</dd>'; }
  function speedWord(v) { return v >= 110 ? 'Very fast' : v >= 75 ? 'Fast' : v >= 58 ? 'Medium' : 'Slow'; }
  function cap(s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  // the header of a dossier: name, price, and a few one-word facts
  function tipHead(name, cost, money, tags) {
    var h = '<div class="tip-head plain"><div><h4>' + esc(name) + '</h4><span class="cost' + (money ? ' money' : '') + '">' + esc(cost) + '</span>';
    if (tags && tags.length) {
      h += '<div class="tags">';
      for (var i = 0; i < tags.length; i++) h += '<span>' + esc(tags[i]) + '</span>';
      h += '</div>';
    }
    return h + '</div></div>';
  }

  // ---- upgrade paths: wording shared by the dossier and the selection panel
  function num(v) { return String(Math.round(v * 100) / 100); }
  var VS = [['vsLight', 'light'], ['vsArmored', 'armored'], ['vsAir', 'air'], ['vsStruct', 'structures']];
  function bonusText(d) {
    var out = [];
    for (var i = 0; i < VS.length; i++) if (d[VS[i][0]]) out.push('+' + num(d[VS[i][0]]) + ' vs ' + VS[i][1]);
    return out.length ? ' (' + out.join(', ') + ')' : '';
  }
  // what a unit can do beyond its plain numbers, as short phrases
  function abilities(d) {
    var out = [];
    if (d.pierce) out.push('Ignores armor');
    if (d.regen) out.push('Regenerates ' + num(d.regen) + ' health per second');
    if (d.leech) out.push('Heals itself for ' + num(d.leech * 100) + '% of the damage it deals');
    if (d.burn) out.push('Sets targets on fire: ' + num(d.burn) + ' damage per second for ' + num(d.burnSecs) + ' s');
    if (d.slowSecs) out.push('Hits slow the target by ' + num((1 - D.SLOW) * 100) + '% for ' + num(d.slowSecs) + ' s');
    if (d.healSplash) out.push('Also repairs allies next to its target, at half rate');
    if (d.guard) out.push('Units it is repairing take ' + num(D.GUARD * 100) + '% less damage');
    return out;
  }
  // What one step changes, worked out from the unit before (a) and after (b) it.
  function stepEffects(a, b) {
    var out = [], i;
    function ch(f, label, unit) {
      if (a[f] !== b[f]) out.push(label + ' ' + num(a[f]) + (unit || '') + ' \u2192 ' + num(b[f]) + (unit || ''));
    }
    ch('hp', 'Health'); ch('armor', 'Armor');
    ch('dmg', a.suicide ? 'Blast damage' : 'Damage');
    for (i = 0; i < VS.length; i++) {
      var f = VS[i][0];
      if (a[f] === b[f]) continue;
      out.push(a[f] ? 'Bonus vs ' + VS[i][1] + ' ' + num(a[f]) + ' \u2192 ' + num(b[f]) : '+' + num(b[f]) + ' damage vs ' + VS[i][1]);
    }
    ch('cd', 'Reload', ' s'); ch('heal', 'Repair rate'); ch('range', 'Range');
    if (a.splash !== b.splash) out.push(a.splash ? 'Blast radius ' + num(a.splash) + ' \u2192 ' + num(b.splash) : 'Shots explode, radius ' + num(b.splash));
    ch('speed', 'Speed');
    if (a.count !== b.count) out.push(num(b.count) + ' per wave instead of ' + num(a.count));
    if (!a.hitsAir && b.hitsAir) out.push('Can shoot air units');
    var was = abilities(a), now = abilities(b);
    for (i = 0; i < now.length; i++) if (was.indexOf(now[i]) < 0) out.push(now[i]);
    return out.join('. ');
  }
  // One path of a unit's tree as the player `p` has it: each step's name, cost, effect and state
  // ('got' bought, 'next' can be bought now, 'wait' needs the step before it, 'shut' the other path was chosen).
  function pathInfo(p, k, path) {
    var code = p.up[U[k].index], have = D.upLevel(code, path), other = D.upLevel(code, 1 - path);
    var shut = D.UPGRADE.exclusive && other > 0;
    var def = D.UPGRADES[k][path], steps = [];
    for (var n = 0; n < def.steps.length; n++) {
      var a = D.VARIANTS[k][path === 0 ? D.upCode(n, other) : D.upCode(other, n)];
      var b = D.VARIANTS[k][path === 0 ? D.upCode(n + 1, other) : D.upCode(other, n + 1)];
      steps.push({
        name: def.steps[n].name, cost: D.upCost(k, n), text: stepEffects(a, b),
        state: n < have ? 'got' : (shut ? 'shut' : (n === have ? 'next' : 'wait'))
      });
    }
    return { name: def.name, shut: shut, have: have, steps: steps };
  }
  // short form for labels: "Marksman 2" for whatever a player has bought for a unit type
  function upLabel(p, k) {
    var code = p.up[U[k].index], out = [];
    for (var path = 0; path < 2; path++) {
      var lv = D.upLevel(code, path);
      if (lv) out.push(D.UPGRADES[k][path].name + ' ' + lv);
    }
    return out.join(', ');
  }

  function unitTip(k) {
    var p = player(), d = D.unitOf(p, k), i, n;
    var h = tipHead(d.name, d.cost, true, [d.air ? 'Flying' : 'Ground', cap(d.cls), 'Tier ' + d.tier]) + '<p>' + esc(d.role) + '</p><dl>';
    h += row('Wave', d.count + ' every ' + d.period + ' s');
    h += row('Health', d.hp + (d.armor ? ' with ' + d.armor + ' armor' : ''));
    if (d.heal) h += row('Repairs', d.heal + ' health per second');
    else if (d.suicide) h += row('Blast', d.dmg + bonusText(d) + ' to everything nearby');
    else h += row('Damage', d.dmg + bonusText(d) + ' every ' + num(d.cd) + ' s' + (d.splash ? ', area' : ''));
    if (!d.suicide) h += row('Range', d.range <= 20 ? 'Melee' : String(d.range) + (d.minRange ? ' (not within ' + d.minRange + ')' : ''));
    if (!d.heal) h += row('Hits', d.hitsGround && d.hitsAir ? 'Ground and air' : (d.hitsAir ? 'Air only' : 'Ground only'));
    h += row('Speed', speedWord(d.speed));
    var ab = abilities(d);
    for (i = 0; i < ab.length; i++) h += row(i ? '' : 'Special', ab[i]);
    h += row('Costs', d.supply + ' supply, pays +' + d.income + ' income');
    h += '</dl><p class="good">Good against: ' + esc(d.good) + '</p><p class="bad">Weak against: ' + esc(d.bad) + '</p>';
    h += '<div class="tip-tree"><h5>Upgrades<span>' + (D.UPGRADE.exclusive ? 'choose one path' : 'two paths') + '</span></h5><div class="cols">';
    for (i = 0; i < 2; i++) {
      var pi = pathInfo(p, k, i);
      h += '<div class="tp' + (pi.shut ? ' shut' : '') + '"><b>' + esc(pi.name) + '</b>';
      for (n = 0; n < pi.steps.length; n++) {
        var sp = pi.steps[n];
        h += '<p class="' + sp.state + '"><i>' + esc(sp.name) + '</i><em>' + (sp.state === 'got' ? 'Owned' : sp.cost) + '</em><span>' + esc(sp.text) + '</span></p>';
      }
      h += '</div>';
    }
    h += '</div></div>';
    if (d.tier > p.tier) h += '<p class="lock">Needs tech tier ' + d.tier + '.</p>';
    else h += '<p class="hint">' + (S.owns(p, k) ? 'Click one of your ' + esc(d.name) + ' buildings to buy upgrades.' : 'Upgrades apply to every ' + esc(d.name) + ' you field. Build one to unlock them.') + '</p>';
    return h;
  }
  function otherTip(key, kind) {
    var p = player(), h, lvl;
    if (kind === 'reactor') {
      return tipHead('Reactor', D.REACTOR.cost, true, ['Economy']) + '<p>' + esc(D.REACTOR.desc) + '</p><dl>' +
        row('Income', '+' + D.REACTOR.income[0] + ' per 10 s') + row('Upgrades', D.REACTOR.upCosts.join(', ') + ' minerals, doubling its income each time') +
        row('Limit', 'Four reactors') + '</dl><p>Click a finished reactor to upgrade it.</p>';
    }
    if (kind === 'turret') {
      var L = D.TURRET.levels;
      return tipHead('Turret', D.TURRET.cost, true, ['Defence']) + '<p>' + esc(D.TURRET.desc) + '</p><dl>' +
        row('Health', L[0].hp + ' (upgraded ' + L[1].hp + ')') + row('Damage', L[0].dmg + ' every ' + L[0].cd + ' s (upgraded ' + L[1].dmg + ', area)') +
        row('Range', String(L[0].range)) + row('Upgrade', D.TURRET.upCost + ' minerals') + '</dl><p>Goes on the pad at the mouth of either lane and covers that lane. No income.</p><p>The forward turret ahead of the pads is separate: it comes with your base and cannot be rebuilt.</p>';
    }
    if (kind === 'strike') {
      return tipHead('Orbital strike', p.nukes + ' left', false, ['Once-only']) + '<p>Pick a spot anywhere on the map. After 2.5 seconds it deals ' + D.NUKE.dmg +
        ' damage to every enemy unit in the circle. Buildings are not harmed.</p><p>Your opponent sees the warning circle too.</p>';
    }
    var Rr = D.RESEARCH[key];
    lvl = researchLevel(p, key);
    var maxed = lvl >= Rr.costs.length;
    h = tipHead(Rr.name, maxed ? 'Max' : Rr.costs[lvl], !maxed, ['Research']) + '<p>' + esc(Rr.desc) + '</p>';
    if (key === 't') h += '<dl>' + row('Now', 'Tier ' + p.tier + ' of 3') + '</dl>';
    else h += '<dl>' + row('Level', lvl + ' of ' + Rr.costs.length) + row('Costs', Rr.costs.join(', ')) + '</dl><p>Research is instant and adds no income.</p>';
    return h;
  }
  function showTip(key, kind, el) {
    if (!session) return;
    var tip = $('tip');
    tip.innerHTML = kind === 'unit' ? unitTip(key) : otherTip(key, kind);
    setClass(tip, 'wide', kind === 'unit');          // room for the two upgrade paths side by side
    if (R.is3d && (kind === 'unit' || kind === 'reactor' || kind === 'turret')) {
      var head = tip.firstChild;
      var pic = R.iconCanvas(key, 76); pic.className = 'portrait';
      head.classList.remove('plain');
      head.insertBefore(pic, head.firstChild);
    }
    tip.hidden = false;
    var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
    var panelTop = $('panel').getBoundingClientRect().top;
    tip.style.left = x + 'px';
    tip.style.top = Math.max(8, panelTop - th - 10) + 'px';
  }

  function buildingLabel(b, owner) {
    if (b.u === 'reactor') return 'Reactor level ' + b.lvl + ', +' + D.REACTOR.income[b.lvl - 1] + ' income';
    var d = D.unitOf(owner, b.u), up = upLabel(owner, b.u);
    return d.name + ' building, ' + d.count + ' every ' + d.period + ' s' + (up ? ', upgraded: ' + up : '');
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
        if (b && !isSel) { text = buildingLabel(b, st().players[o]) + (b.build > 0 ? ' (building)' : ''); cls = o === me ? 'me' : 'foe'; }
      }
      var pad = renderer.padAt(o, view.mouse.x, view.mouse.y);
      if (pad >= 0 && S.turretOf(st(), o, pad).lvl > 0) { text = 'Turret level ' + S.turretOf(st(), o, pad).lvl; cls = o === me ? 'me' : 'foe'; }
      var ft = S.frontOf(st(), o), fdx = view.mouse.x - ft.x, fdy = view.mouse.y - ft.y;
      if (fdx * fdx + fdy * fdy <= 56 * 56) {
        text = ft.lvl > 0 ? D.TURRET.front.name + ', ' + Math.ceil(ft.hp) + ' / ' + ft.maxHp + ' health. Covers both lanes, cannot be rebuilt'
          : D.TURRET.front.name + ', destroyed. It cannot be rebuilt';
        cls = o === me ? 'me' : 'foe';
      }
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
    var p = player(), s = view.selected, title, line, up = 0, sell = -1, pos, tree = '', treeKey = '';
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
        var ud = D.unitOf(p, b.u), money = budget().minerals, busy = samePending({ t: 'x', u: b.u });
        title = ud.name + ' building';
        line = ud.count + ' every ' + ud.period + ' s, +' + ud.income + ' income';
        tree = '<div class="tree">';
        for (var path = 0; path < 2; path++) {
          var pi = pathInfo(p, b.u, path);
          tree += '<div class="path' + (pi.shut ? ' shut' : '') + '"><h5>' + esc(pi.name) + (pi.shut ? '<span>Locked</span>' : (pi.have < pi.steps.length ? '<kbd>' + (path ? 'I' : 'U') + '</kbd>' : '')) + '</h5>';
          for (var n = 0; n < pi.steps.length; n++) {
            var sp = pi.steps[n], cls = sp.state;
            if (cls === 'next' && busy) cls = 'wait';
            if (cls === 'next' && sp.cost > money) cls += ' poor';
            tree += (cls.indexOf('next') === 0 ? '<button type="button" data-act="x' + path + '" class="step ' : '<div class="step ') + cls + '">' +
              '<span class="sn">' + esc(sp.name) + '</span><b>' + (sp.state === 'got' ? 'Owned' : sp.cost) + '</b>' +
              '<span class="sd">' + esc(sp.text) + '</span>' + (cls.indexOf('next') === 0 ? '</button>' : '</div>');
            treeKey += cls + ';';
          }
          tree += '</div>';
        }
        tree += '</div>';
      }
      if (b.build > 0) line = 'Under construction';
      var cc = D.cellCenter(me, s.c, s.r);
      pos = R.is3d ? renderer.toScreen(cc.x, cc.y, 66) : renderer.toScreen(cc.x, cc.y - 38);
    }
    var key = title + '|' + line + '|' + up + '|' + sell + '|' + treeKey;
    if (key !== selKey) {
      selKey = key;
      var h = '<h4>' + esc(title) + '</h4><p>' + esc(line) + '</p>' + tree + '<div class="row">';
      if (up) h += '<button class="btn" data-act="up" type="button">Upgrade for <b>' + up + '</b> <kbd>U</kbd></button>';
      if (sell >= 0) h += '<button class="btn" data-act="sell" type="button">Sell for <b>' + sell + '</b> <kbd>Del</kbd></button>';
      h += '</div>';
      el.innerHTML = h;
    }
    el.hidden = false;
    var stage = $('stageUi').getBoundingClientRect();
    var hw = el.offsetWidth / 2;
    el.style.left = Math.max(hw + 6, Math.min(stage.width - hw - 6, pos.x)) + 'px';
    el.style.top = Math.max(el.offsetHeight + (R.is3d ? hudTop : 0) + 10, pos.y - 8) + 'px';
  }
  // the unit type of the selected production building, or null
  function selectedUnit() {
    var s = view.selected;
    if (!s || s.pad !== undefined) return null;
    var b = player().grid[D.cellIndex(s.c, s.r)];
    return b && b.u !== 'reactor' ? b.u : null;
  }
  function upgradeSelected() {
    var s = view.selected;
    if (!s) return;
    if (selectedUnit()) { buyStep(0); return; }
    var c = s.pad !== undefined ? { t: 'u', p: s.pad } : { t: 'u', c: s.c, r: s.r };
    if (tryIssue(c)) SFX.play('research');
  }
  // buy the next step of one upgrade path for the selected building's unit type
  function buyStep(path) {
    var k = selectedUnit();
    if (k && tryIssue({ t: 'x', u: k, p: path })) SFX.play('research');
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
      if (pad < 0) { toast('Turrets go on the two round pads in front of your base, one per lane', 'bad'); return; }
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
      var act = btn.getAttribute('data-act');
      if (act === 'up') upgradeSelected();
      else if (act === 'x0' || act === 'x1') buyStep(act === 'x0' ? 0 : 1);
      else sellSelected();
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
    if (arrows) { renderer.pan(arrows[0], arrows[1], true); ev.preventDefault(); return; }
    if (!playing()) return;
    if (ev.code === 'KeyU' && view.selected) { upgradeSelected(); return; }
    if (ev.code === 'KeyI' && selectedUnit()) { buyStep(1); return; }
    if ((ev.code === 'Delete' || ev.code === 'Backspace') && view.selected) { sellSelected(); ev.preventDefault(); return; }
    var m = KEYMAP[ev.code];
    if (m && !ev.repeat) { SFX.unlock(); activate(m[0], m[1]); ev.preventDefault(); }
  }

  function toggleMute() {
    SFX.setMuted(!SFX.isMuted());
    syncMute();
  }
  function syncMute() {
    var muted = SFX.isMuted(), t = muted ? 'Sound off' : 'Sound on';
    var b = $('btnMute');
    setClass(b, 'muted', muted); b.setAttribute('aria-label', t); b.title = t + ' (M)';
    $('btnMuteMenu').textContent = t;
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
      var b = $('btnLeave'), txt = $('leaveText');
      if (!playing() || b.classList.contains('confirm')) { b.classList.remove('confirm'); txt.textContent = ''; hooks.leave(); return; }
      b.classList.add('confirm'); txt.textContent = 'Leave match?';
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(function () { b.classList.remove('confirm'); txt.textContent = ''; }, 2500);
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
    $('btnLeave').classList.remove('confirm'); $('leaveText').textContent = '';
    $('waitBanner').hidden = true; $('sel').hidden = true; $('tip').hidden = true; $('fieldTip').hidden = true;
    $('toast').className = '';
    frontShown[0] = frontShown[1] = 0.5; layoutTick = 0;
    buildCards();
    UI.refresh(0);
    layout();
    if (sess.me >= 0) toast('Break the enemy Nexus', 'big', 2400);
  };
  UI.end = function () { session = null; view.placing = null; view.selected = null; };

  UI.onEvents = function (evs) {
    if (!session || session.me < 0) return;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.e) {
        case 'income':
          if (e.o === me) {
            SFX.play('income');
            var res = $('minerals').parentNode.parentNode;
            res.classList.remove('paid'); void res.offsetWidth; res.classList.add('paid');
            clearTimeout(paidTimer); paidTimer = setTimeout(function () { res.classList.remove('paid'); }, 600);
          }
          break;
        case 'built': if (e.o === me) SFX.play('built'); break;
        case 'reject': toast(e.why, 'bad'); SFX.play('error'); break;
        case 'nukeCall':
          if (e.o !== me) { toast('Enemy orbital strike incoming', 'big', 2400); SFX.play('alarm'); }
          break;
        case 'nuke': SFX.play('strike'); break;
        case 'research':
          if (e.o !== me) toast(e.k === 't' ? 'The enemy reached a new tech tier' : 'The enemy finished ' + D.RESEARCH[e.k].name + ' research', '', 2200);
          break;
        case 'unitUp':
          if (e.o !== me) toast('Enemy ' + U[e.u].name + ' upgrade: ' + D.UPGRADES[e.u][e.p].steps[e.n].name, '', 2600);
          else toast(U[e.u].name + ' upgrade ready: ' + D.UPGRADES[e.u][e.p].steps[e.n].name, '', 2000);
          break;
        case 'turretDown':
          if (e.f) toast(e.o === me ? 'Your forward turret has fallen. It cannot be rebuilt' : 'Enemy forward turret destroyed', e.o === me ? 'bad' : '', 3000);
          else toast(e.o === me ? 'You lost a turret' : 'Enemy turret destroyed', e.o === me ? 'bad' : '', 2200);
          break;
        case 'resync': toast('Connection hiccup: game state re-synced', '', 2200); break;
      }
    }
  };

  // Where the two armies meet in one lane, 0 at my Nexus and 1 at theirs; null while the lane is empty.
  function frontLine(s, lane) {
    var mine = -1, theirs = 1e9;
    for (var i = 0; i < s.units.length; i++) {
      var u = s.units[i], x = D.mirrorX(me, u.x);
      if (D.laneOf(u.y) !== lane) continue;
      if (u.o === me) { if (x > mine) mine = x; } else if (x < theirs) theirs = x;
    }
    if (mine < 0 && theirs > 1e8) return null;
    var f = mine < 0 ? theirs : (theirs > 1e8 ? mine : (mine + theirs) / 2);
    var x0 = D.NEXUS.x, x1 = D.WORLD_W - D.NEXUS.x;
    return Math.max(0, Math.min(1, (f - x0) / (x1 - x0)));
  }

  // The HUD floats over the battlefield: tell the renderer how much of the window it covers.
  function layout() {
    if ($('hud').hidden) return;
    var top = Math.round($('topbar').getBoundingClientRect().bottom);
    var bottom = Math.round(window.innerHeight - $('panel').getBoundingClientRect().top);
    if (top === hudTop && bottom === hudBottom) return;
    hudTop = top; hudBottom = bottom;
    var rs = document.documentElement.style;
    rs.setProperty('--hud-top', top + 'px'); rs.setProperty('--hud-bottom', bottom + 'px');
    if (renderer.setInsets) renderer.setInsets(top, bottom); else renderer.resize();
  }
  UI.layout = layout;

  function setWidth(el, pct) { var v = pct.toFixed(1) + '%'; if (el.style.width !== v) el.style.width = v; }

  UI.refresh = function (now) {
    if (!session || session.me < 0) return;
    if (layoutTick++ % 20 === 0) layout();
    var s = st(), p = s.players[me], q = s.players[1 - me];
    var myN = S.nexusOf(s, me), foeN = S.nexusOf(s, 1 - me);
    var myHp = Math.max(0, myN.hp / myN.maxHp * 100), foeHp = Math.max(0, foeN.hp / foeN.maxHp * 100);
    setText($('clock'), D.fmtTime(s.tick));
    setWidth($('hpMe'), myHp); setWidth($('hpMeGhost'), myHp);
    setWidth($('hpFoe'), foeHp); setWidth($('hpFoeGhost'), foeHp);
    setClass($('hpMe').parentNode.parentNode, 'low', myHp < 30 && s.winner < 0);
    setClass($('hpFoe').parentNode.parentNode, 'low', foeHp < 30 && s.winner < 0);
    setText($('hpMeNum'), String(Math.max(0, Math.ceil(myN.hp))));
    setText($('hpFoeNum'), String(Math.max(0, Math.ceil(foeN.hp))));
    setText($('incMe'), '+' + p.income);
    setText($('incFoe'), '+' + q.income);
    var tech = 'T' + q.tier + ' W' + q.w + ' P' + q.a, tf = $('techFoe');
    if (tf.getAttribute('data-v') !== tech) {
      tf.setAttribute('data-v', tech);
      tf.title = 'Opponent: tech tier ' + q.tier + ', weapons ' + q.w + ', plating ' + q.a;
      tf.innerHTML = '<i>T' + q.tier + '</i><i>W' + q.w + '</i><i>P' + q.a + '</i>';
    }

    for (var ln = 0; ln < 2; ln++) {
      var fl = frontLine(s, ln), fr = $('front' + ln);
      setClass(fr, 'idle', fl === null);
      frontShown[ln] += ((fl === null ? 0.5 : fl) - frontShown[ln]) * 0.08;
      var fv = (frontShown[ln] * 100).toFixed(1) + '%';
      if (fr.getAttribute('data-f') !== fv) { fr.setAttribute('data-f', fv); fr.style.setProperty('--f', fv); }
    }

    var into = s.tick % D.CYCLE_TICKS;
    setWidth($('cycleFill'), into / D.CYCLE_TICKS * 100);
    setText($('cycleLeft'), Math.ceil((D.CYCLE_TICKS - into) / D.TICK_RATE) + ' s');
    var ph = $('phase'), over = s.tick >= D.OVERTIME.startTick;
    if (over) {
      setText(ph, 'Overtime +' + Math.round((S.overtimeMult(s.tick) - 1) * 100) + '%');
      ph.title = 'Overtime: units deal this much more damage to turrets and the Nexus';
      if (!overtimeShown) { overtimeShown = true; toast('Overtime: units now tear through turrets and the Nexus', 'big', 3500); SFX.play('alarm'); }
    } else {
      var left = Math.ceil((D.OVERTIME.startTick - s.tick) / D.TICK_RATE);
      setText(ph, left <= 60 ? 'Overtime in ' + left + ' s' : 'Overtime at ' + D.fmtTime(D.OVERTIME.startTick));
      ph.title = 'From ' + D.fmtTime(D.OVERTIME.startTick) + ' on, units deal steadily more damage to turrets and the Nexus';
    }
    setClass($('clockBox'), 'overtime', over);
    var b = budget();
    setText($('minerals'), String(Math.floor(b.minerals)));
    setText($('incomeLine'), '+' + p.income);
    setText($('supply'), b.supply + ' / ' + D.SUPPLY_CAP);
    setClass($('supply'), 'full', b.supply >= D.SUPPLY_CAP);
    setWidth($('supplyFill'), Math.min(100, b.supply / D.SUPPLY_CAP * 100));
    setClass($('supplyFill'), 'full', b.supply >= D.SUPPLY_CAP);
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
