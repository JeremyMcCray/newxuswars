/* Nexus Clash — app flow: menu, hosting and joining, practice, end screen. */
(function (root) {
  'use strict';

  var D = root.NXData, S = root.NXSim, NET = root.NXNet, R = root.NXRender, UI = root.NXUI, SFX = root.NXSfx, AI = root.NXAI;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var LOCAL_NET = params.get('net') === 'local';      // two tabs of one browser, no server

  var canvas = $('field');
  var renderer = R.create(canvas);
  if (renderer.canvas) canvas = renderer.canvas;      // the flat fallback may have swapped the element
  var session = null;
  var mode = 'menu';              // menu | game
  var transport = null, hosting = false, online = false;
  var level = 'normal';
  var ended = false, endPending = false, wantRematch = false, peerRematch = false, peerGone = false;
  var hostRetries = 0;

  function now() { return performance.now(); }

  // ------------------------------------------------------------ sessions
  function startDemo() {
    session = new NET.LocalSession({ seed: NET.randomSeed(), me: -1, ai: ['normal', 'hard'] });
    // skip the quiet opening so the menu backdrop shows a real fight
    for (var i = 0; i < 5400 && session.state.winner < 0; i++) { session.acc = 50; session.last = 0; session.update(0); }
    session.last = null; session.events.length = 0;
    renderer.setMode('menu');
    renderer.setSession(session);
  }

  function enterGame(foeName) {
    mode = 'game'; ended = false; endPending = false; wantRematch = false; peerRematch = false; peerGone = false;
    document.body.classList.remove('in-menu', 'ended'); document.body.classList.add('in-game');
    $('hud').hidden = false; $('end').hidden = true;
    renderer.setMode('game');
    renderer.resize();
    renderer.setSession(session);
    UI.begin(session, { foeName: foeName });
    SFX.play('start');
  }

  function startPractice() {
    closeTransport();
    online = false;
    session = new NET.LocalSession({ seed: NET.randomSeed(), me: 0, ai: [null, level] });
    enterGame('Computer (' + AI.LEVELS[level].label + ')');
  }

  function startNet(seed) {
    online = true;
    session = new NET.NetSession(transport, hosting, seed, now);
    enterGame('Opponent');
  }

  function toMenu() {
    closeTransport();
    mode = 'menu'; online = false;
    UI.end();
    document.body.classList.add('in-menu'); document.body.classList.remove('in-game', 'ended');
    $('hud').hidden = true; $('end').hidden = true;
    showPane('paneMain');
    renderer.resize();
    startDemo();
  }

  // ----------------------------------------------------------- transport
  function closeTransport() {
    if (!transport) return;
    var t = transport; transport = null;
    try { if (t.isOpen) t.send({ k: 'bye' }); } catch (e) { /* ignore */ }
    setTimeout(function () { t.close(); }, 60);
  }

  function showPane(id) {
    ['paneMain', 'paneHost', 'paneJoin'].forEach(function (p) { $(p).hidden = p !== id; });
    if (id === 'paneMain') $('menuError').hidden = true;
  }
  function menuError(text) {
    closeTransport();
    showPane('paneMain');
    $('menuError').textContent = text; $('menuError').hidden = false;
  }

  function inviteLink(code) {
    var u = new URL(location.href);
    u.search = ''; u.hash = '';
    u.searchParams.set('room', code);
    if (LOCAL_NET) u.searchParams.set('net', 'local');
    return u.toString();
  }

  function wire(t) {
    t.onmessage = function (m) {
      if (t !== transport) return;
      if (session && session.kind === 'net' && mode === 'game' && (m.k === 'c' || m.k === 'sync' || m.k === 'over')) { session.onMessage(m, now()); return; }
      switch (m.k) {
        case 'hello':
          if (!hosting) return;
          if (m.v !== D.VERSION) { t.send({ k: 'version' }); menuError('Your opponent is running a different version. Both of you should reload the page.'); return; }
          var seed = NET.randomSeed();
          t.send({ k: 'start', seed: seed });
          startNet(seed);
          break;
        case 'start':
          if (hosting || typeof m.seed !== 'number') return;
          startNet(m.seed | 0);
          break;
        case 'version': menuError('The host is running a different version. Both of you should reload the page.'); break;
        case 'full': menuError('That room already has two players.'); break;
        case 'rematch': peerRematch = true; maybeRematch(); refreshEnd(); break;
        case 'bye': peerLeft(); break;
      }
    };
    t.onclose = function () { if (t === transport) peerLeft(); };
    t.onerror = function (text) {
      if (t !== transport) return;
      if (mode === 'game') { if (!t.isOpen) peerLeft(); return; }
      if (hosting && /already in use/.test(text) && hostRetries++ < 3) { closeTransport(); host(); return; }
      menuError(text);
    };
  }

  function host() {
    SFX.unlock();
    hosting = true;
    var code = NET.makeCode();
    showPane('paneHost');
    $('hostStatus').textContent = 'Opening a room…';
    $('hostCode').textContent = '·····'; $('hostLink').value = '';
    transport = LOCAL_NET ? NET.hostLocal(code) : NET.hostPeer(code);
    wire(transport);
    transport.onready = function () {
      $('hostStatus').textContent = 'Room open. Waiting for your opponent…';
      $('hostCode').textContent = code;
      $('hostLink').value = inviteLink(code);
    };
    transport.onopen = function () { $('hostStatus').textContent = 'Opponent connected. Starting…'; };
  }

  function join(code) {
    SFX.unlock();
    code = NET.cleanCode(code);
    if (code.length < 4) { $('menuError').textContent = 'Enter the room code your opponent sent you.'; $('menuError').hidden = false; return; }
    hosting = false;
    showPane('paneJoin');
    $('joinStatus').textContent = 'Connecting to room ' + code + '…';
    transport = LOCAL_NET ? NET.joinLocal(code) : NET.joinPeer(code);
    wire(transport);
    var t = transport;
    transport.onopen = function () {
      $('joinStatus').textContent = 'Connected. Starting…';
      t.send({ k: 'hello', v: D.VERSION });
    };
    setTimeout(function () {
      if (t === transport && mode === 'menu' && !t.isOpen) menuError('Could not connect to room ' + code + '. Check the code, or ask the host to open a new room.');
    }, 25000);
  }

  function peerLeft() {
    if (peerGone) return;
    peerGone = true;
    if (mode !== 'game' || !online) { if (mode === 'menu' && transport) menuError('The other player disconnected.'); return; }
    if (!ended) showEnd('forfeit');
    else refreshEnd();
  }

  // ---------------------------------------------------------- end screen
  function showEnd(reason) {
    ended = true;
    document.body.classList.add('ended');
    var st = session.state, me = session.me, w = st.winner;
    var won = reason === 'forfeit' ? true : w === me;
    var draw = reason !== 'forfeit' && w === 2;
    var box = document.querySelector('.end-box');
    box.classList.toggle('win', won && !draw); box.classList.toggle('loss', !won && !draw);
    $('endTitle').textContent = draw ? 'Draw' : (won ? 'Victory' : 'Defeat');
    $('endReason').textContent = reason === 'forfeit' ? 'Your opponent left the match.'
      : draw ? 'Both Nexuses fell in the same instant.'
      : won ? 'You destroyed the enemy Nexus in ' + D.fmtTime(st.tick) + '.'
      : 'Your Nexus was destroyed after ' + D.fmtTime(st.tick) + '.';
    $('endKicker').textContent = reason === 'forfeit' ? 'Match over' : (st.tick >= D.OVERTIME.startTick ? 'Decided in overtime' : 'Match over');
    var a = st.players[me], b = st.players[1 - me];
    var rows = [['Units sent', a.spawned, b.spawned], ['Units destroyed', a.kills, b.kills],
      ['Minerals earned', Math.floor(a.earned), Math.floor(b.earned)], ['Income', a.income, b.income, '+'],
      ['Research', a.w + a.a + a.tier - 1, b.w + b.a + b.tier - 1, '', 'W' + a.w + ' P' + a.a + ' T' + a.tier, 'W' + b.w + ' P' + b.a + ' T' + b.tier]];
    // each line is a small tug of war: your bar grows left from the label, theirs grows right
    var h = '<div class="stat-head"><span class="me">You</span><span></span><span class="foe">' + (online ? 'Opponent' : 'Computer') + '</span></div>';
    rows.forEach(function (r) {
      var top = Math.max(1, r[1], r[2]), pre = r[3] || '';
      h += '<div class="stat">' +
        '<span class="val me' + (r[1] >= r[2] ? ' best' : '') + '"><span class="bar"><i style="--v:' + (r[1] / top).toFixed(3) + '"></i></span><b>' + (r[4] || pre + r[1]) + '</b></span>' +
        '<span class="lbl">' + r[0] + '</span>' +
        '<span class="val foe' + (r[2] >= r[1] ? ' best' : '') + '"><b>' + (r[5] || pre + r[2]) + '</b><span class="bar"><i style="--v:' + (r[2] / top).toFixed(3) + '"></i></span></span>' +
        '</div>';
    });
    $('endStats').innerHTML = h;
    $('end').hidden = false;
    refreshEnd();
    SFX.play(draw ? 'start' : (won ? 'win' : 'lose'));
  }

  function refreshEnd() {
    var again = $('btnAgain'), note = $('endNote');
    if (!online) { again.textContent = 'Play again'; again.disabled = false; note.textContent = ''; return; }
    if (peerGone) { again.textContent = 'Rematch'; again.disabled = true; note.textContent = 'Your opponent has left, so a rematch is not possible.'; return; }
    again.disabled = wantRematch;
    again.textContent = wantRematch ? 'Waiting for opponent…' : 'Rematch';
    note.textContent = peerRematch && !wantRematch ? 'Your opponent wants a rematch.' : '';
  }

  function maybeRematch() {
    if (!hosting || !wantRematch || !peerRematch || !transport) return;
    var seed = NET.randomSeed();
    transport.send({ k: 'start', seed: seed });
    startNet(seed);
  }

  // ---------------------------------------------------------------- loops
  NET.makeTicker(25, function () {
    if (!session) return;
    var t = now();
    session.update(t);
    if (document.hidden && session.events.length > 400) session.events.length = 0;
    if (mode === 'game' && online && !ended && !peerGone && session.kind === 'net' && session.turn > 5 && session.silentFor(t) > 20000) peerLeft();
  });

  function frame(t) {
    requestAnimationFrame(frame);
    if (!session) return;
    var evs = session.events.length ? session.events.splice(0, session.events.length) : [];
    renderer.onEvents(evs);
    if (mode === 'game') {
      UI.onEvents(evs);
      UI.refresh(now());
      if (!ended && !endPending && session.state.winner >= 0) {
        // let the Nexus explosion play before the result covers it
        endPending = true;
        document.body.classList.add('ended');          // the controls step aside while the camera follows the blast
        var finished = session;
        setTimeout(function () { endPending = false; if (!ended && mode === 'game' && session === finished) showEnd('nexus'); }, R.is3d ? 2600 : 1100);
      }
    } else if (session.state.winner >= 0) {
      startDemo();
    }
    renderer.frame(t, mode === 'game' ? UI.view : { placing: null, selected: null, mouse: null });
  }

  // ------------------------------------------------------------ wiring
  UI.init(canvas, renderer, { leave: toMenu });

  $('btnHost').addEventListener('click', function () { hostRetries = 0; host(); });
  $('joinForm').addEventListener('submit', function (ev) { ev.preventDefault(); join($('joinCode').value); });
  $('btnPractice').addEventListener('click', function () { SFX.unlock(); startPractice(); });
  $('btnCancelHost').addEventListener('click', function () { closeTransport(); showPane('paneMain'); });
  $('btnCancelJoin').addEventListener('click', function () { closeTransport(); showPane('paneMain'); });
  $('btnCopy').addEventListener('click', function () {
    var input = $('hostLink'), btn = $('btnCopy');
    if (!input.value) return;
    var done = function () { btn.textContent = 'Invite link copied'; setTimeout(function () { btn.textContent = 'Copy invite link'; }, 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(input.value).then(done, function () { input.select(); document.execCommand('copy'); done(); });
    } else { input.select(); document.execCommand('copy'); done(); }
  });
  Array.prototype.forEach.call($('levelSeg').children, function (b) {
    b.addEventListener('click', function () {
      level = b.getAttribute('data-level');
      Array.prototype.forEach.call($('levelSeg').children, function (o) { o.setAttribute('aria-checked', o === b ? 'true' : 'false'); });
    });
  });
  $('btnHow').addEventListener('click', function () { var d = $('how'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); });
  $('btnHowClose').addEventListener('click', function () { var d = $('how'); if (d.close) d.close(); else d.removeAttribute('open'); });
  $('btnMuteMenu').addEventListener('click', function () { SFX.unlock(); UI.toggleMute(); });
  $('btnMenu').addEventListener('click', toMenu);
  $('btnAgain').addEventListener('click', function () {
    if (!online) { startPractice(); return; }
    if (peerGone || wantRematch || !transport) return;
    wantRematch = true;
    transport.send({ k: 'rematch' });
    refreshEnd();
    maybeRematch();
  });

  window.addEventListener('resize', function () { renderer.resize(); UI.layout(); });
  if (root.ResizeObserver) new ResizeObserver(function () { renderer.resize(); }).observe(canvas);
  window.addEventListener('beforeunload', function () { if (transport && transport.isOpen) { try { transport.send({ k: 'bye' }); } catch (e) { /* ignore */ } } });

  renderer.resize();
  startDemo();
  requestAnimationFrame(frame);

  // an invite link drops the guest straight into the room
  var room = NET.cleanCode(params.get('room'));
  if (room) { $('joinCode').value = room; join(room); }

  // handle for tests and the browser console
  root.NexusClash = { session: function () { return session; }, renderer: renderer, mode: function () { return mode; } };
})(typeof self !== 'undefined' ? self : this);
