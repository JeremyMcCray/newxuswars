/* Nexus Clash — sessions and networking.
   LocalSession : you against the computer (or computer vs computer for the menu backdrop).
   NetSession   : two browsers in deterministic lockstep. Only commands are sent;
                  each side simulates the same ticks. A state hash is exchanged once a
                  second, and if the two ever differ the host re-sends its full state.
   Transports   : PeerJS (WebRTC data channel, works from a static site) and
                  BroadcastChannel (two tabs of one browser, used for testing). */
(function (root) {
  'use strict';

  var D = root.NXData || require('./data.js');
  var S = root.NXSim || require('./sim.js');
  var AI = root.NXAI || require('./ai.js');
  var NET = {};

  var TICK_MS = 1000 / D.TICK_RATE;
  var TURN_TICKS = 2;                 // one lockstep turn = 100 ms
  var TURN_MS = TICK_MS * TURN_TICKS;
  var DELAY = 3;                      // commands run 3 turns after they are issued
  var HASH_TURNS = 10;
  var EMPTY = [];
  NET.TURN_MS = TURN_MS;
  NET.DELAY = DELAY;
  NET.PREFIX = 'nexusclash-r1-';
  // Options passed to PeerJS. Empty = the free public PeerJS cloud server.
  // To use your own PeerServer: { host: 'example.com', port: 443, path: '/myapp', secure: true }
  NET.PEER_OPTIONS = { debug: 1 };

  NET.makeCode = function () {
    var abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 5; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
    return s;
  };
  NET.cleanCode = function (s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  };
  NET.randomSeed = function () { return (Math.random() * 0x7fffffff) | 0; };

  // ============================================================ LocalSession
  // opts: { seed, me (0, 1 or -1 for spectating), ai: [levelOrNull, levelOrNull] }
  function LocalSession(opts) {
    this.kind = 'local';
    this.me = opts.me;
    this.state = S.createState(opts.seed);
    this.events = [];
    this.ais = [null, null];
    for (var i = 0; i < 2; i++) if (opts.ai[i]) this.ais[i] = AI.create(i, opts.ai[i], opts.seed + 11 + i);
    this.queue = [];
    this.acc = 0; this.last = null;
    this.speed = 1;
    this.waiting = false;
    this.paused = false;
  }
  LocalSession.prototype.issue = function (cmd) { this.queue.push(cmd); };
  LocalSession.prototype.pendingCommands = function () { return this.queue; };
  LocalSession.prototype.update = function (now) {
    if (this.last === null) this.last = now;
    var dt = now - this.last; this.last = now;
    if (this.paused || this.state.winner >= 0) return;
    this.acc += Math.min(dt, 250) * this.speed;
    var st = this.state, i, j, c;
    var guard = 0;
    while (this.acc >= TICK_MS && guard++ < 12) {
      this.acc -= TICK_MS;
      if (this.queue.length) {
        for (i = 0; i < this.queue.length; i++) {
          c = this.queue[i];
          var why = S.check(st, this.me, c);
          if (why) this.events.push({ e: 'reject', why: why });
          else S.apply(st, this.me, c, this.events);
        }
        this.queue.length = 0;
      }
      for (i = 0; i < 2; i++) {
        if (!this.ais[i]) continue;
        var cmds = this.ais[i].update(st);
        if (cmds) for (j = 0; j < cmds.length; j++) S.apply(st, i, cmds[j], this.events);
      }
      S.step(st, this.events);
      if (st.winner >= 0) break;
    }
  };
  LocalSession.prototype.close = function () {};
  NET.LocalSession = LocalSession;

  // ============================================================== NetSession
  function NetSession(transport, isHost, seed, clock) {
    this.kind = 'net';
    this.tr = transport;
    this.host = isHost;
    this.me = isHost ? 0 : 1;
    this.state = S.createState(seed);
    this.events = [];
    this.turn = 0;
    this.cmds = [new Map(), new Map()];
    for (var t = 0; t < DELAY; t++) { this.cmds[0].set(t, EMPTY); this.cmds[1].set(t, EMPTY); }
    this.sendTurn = DELAY;
    this.pending = [];
    this.inFlight = [];          // my commands that are sent but not yet simulated (for UI ghosts)
    this.acc = 0; this.last = null;
    this.hashes = new Map(); this.remoteHashes = new Map();
    this.epoch = 0; this.outHash = null;
    this.waiting = false; this.waitSince = 0;
    this.lastRecv = clock ? clock() : 0;
    this.desyncs = 0;
    this.needSync = false;
    this.overSent = false; this.over = null;
    this.speed = 1;
  }

  NetSession.prototype.issue = function (cmd) { this.pending.push(cmd); };
  NetSession.prototype.pendingCommands = function () {
    return this.inFlight.length ? this.inFlight.concat(this.pending) : this.pending;
  };

  NetSession.prototype.flushSend = function () {
    while (this.sendTurn <= this.turn + DELAY) {
      var pkt = { k: 'c', t: this.sendTurn };
      var mine = EMPTY;
      if (this.pending.length) {
        mine = this.pending; this.pending = [];
        pkt.c = mine;
        for (var i = 0; i < mine.length; i++) this.inFlight.push(mine[i]);
      }
      if (this.outHash) { pkt.h = this.outHash; pkt.e = this.epoch; this.outHash = null; }
      this.cmds[this.me].set(this.sendTurn, mine);
      this.tr.send(pkt);
      this.sendTurn++;
    }
  };

  NetSession.prototype.compare = function (t) {
    if (!this.hashes.has(t) || !this.remoteHashes.has(t)) return;
    var same = this.hashes.get(t) === this.remoteHashes.get(t);
    this.hashes.delete(t); this.remoteHashes.delete(t);
    if (same) return;
    this.desyncs++;
    if (this.host) this.needSync = true;   // sent at the next turn boundary
  };

  // The host's simulation is the reference copy: ship it whole.
  NetSession.prototype.sendSync = function () {
    this.needSync = false;
    this.epoch++;
    this.hashes.clear(); this.remoteHashes.clear(); this.outHash = null;
    this.tr.send({ k: 'sync', turn: this.turn, e: this.epoch, s: S.serialize(this.state) });
  };

  // Returns true when the message belonged to the running match.
  NetSession.prototype.onMessage = function (m, now) {
    this.lastRecv = now;
    if (m.k === 'c') {
      if (typeof m.t !== 'number' || m.t < this.turn || m.t > this.turn + 4000) return true;
      var list = Array.isArray(m.c) ? m.c.slice(0, 40) : EMPTY;
      if (!this.cmds[1 - this.me].has(m.t)) this.cmds[1 - this.me].set(m.t, list);
      if (m.h && m.e === this.epoch) { this.remoteHashes.set(m.h[0], m.h[1]); this.compare(m.h[0]); }
      return true;
    }
    if (m.k === 'sync') {
      if (this.host) return true;
      this.state = S.deserialize(m.s);
      this.turn = m.turn; this.epoch = m.e;
      this.hashes.clear(); this.remoteHashes.clear(); this.outHash = null;
      this.acc = 0; this.inFlight.length = 0;
      this.events.push({ e: 'resync' });
      return true;
    }
    if (m.k === 'over') {
      if (!this.host && typeof m.s === 'string') this.over = m;
      return true;
    }
    return false;
  };

  NetSession.prototype.update = function (now) {
    if (this.last === null) this.last = now;
    var dt = now - this.last; this.last = now;
    var st = this.state;
    if (st.winner >= 0) {
      // The host's result is final: send it once so a guest that somehow fell out of step still ends the same way.
      if (this.host && !this.overSent) { this.overSent = true; this.tr.send({ k: 'over', turn: this.turn, s: S.serialize(st) }); }
      return;
    }
    this.acc += Math.min(dt, 500);
    if (this.needSync) this.sendSync();
    this.flushSend();
    var steps = 0, i, c, why;
    while (this.acc >= TURN_MS && steps < 10) {
      var t = this.turn;
      if (!this.cmds[0].has(t) || !this.cmds[1].has(t)) {
        if (this.over && t >= this.over.turn - 1) { this.state = S.deserialize(this.over.s); this.over = null; this.events.push({ e: 'resync' }); return; }
        if (!this.waiting) { this.waiting = true; this.waitSince = now; }
        this.acc = TURN_MS;
        break;
      }
      this.waiting = false;
      for (var pi = 0; pi < 2; pi++) {
        var list = this.cmds[pi].get(t);
        for (i = 0; i < list.length; i++) {
          c = list[i];
          if (pi === this.me) {
            var at = this.inFlight.indexOf(c);
            if (at >= 0) this.inFlight.splice(at, 1);
            why = S.check(st, pi, c);
            if (why) { this.events.push({ e: 'reject', why: why }); continue; }
          }
          S.apply(st, pi, c, this.events);
        }
      }
      for (i = 0; i < TURN_TICKS; i++) S.step(st, this.events);
      if (t % HASH_TURNS === 0) {
        this.hashes.set(t, S.hash(st));
        this.outHash = [t, this.hashes.get(t)];
        this.compare(t);
      }
      this.cmds[0].delete(t - 400); this.cmds[1].delete(t - 400);
      this.turn++; this.acc -= TURN_MS; steps++;
      if (this.needSync) this.sendSync();
      this.flushSend();
      if (st.winner >= 0) return;
    }
    // If the other side's commands are piling up we are running behind: speed up a little.
    if (this.cmds[1 - this.me].has(this.turn + DELAY + 2)) this.acc += TURN_MS * 0.5;
  };

  NetSession.prototype.silentFor = function (now) { return now - this.lastRecv; };
  NetSession.prototype.close = function () {};
  NET.NetSession = NetSession;

  // ============================================================== transports
  // A transport has: send(obj), close(), and callbacks you assign:
  //   onready(code) host is registered and waiting   onopen() link established
  //   onmessage(obj)   onclose()   onerror(text)
  var CHUNK = 6000;    // stays well under the data channel's ~16 KB message limit even after JSON escaping

  function wrap(sendRaw) {
    var t = {
      isOpen: false, onready: null, onopen: null, onmessage: null, onclose: null, onerror: null,
      _parts: {}, _nextId: 1,
      send: function (obj) {
        var str = JSON.stringify(obj);
        if (str.length <= CHUNK) { sendRaw(obj); return; }
        var id = t._nextId++, n = Math.ceil(str.length / CHUNK);
        for (var i = 0; i < n; i++) sendRaw({ k: '_p', id: id, i: i, n: n, d: str.substr(i * CHUNK, CHUNK) });
      },
      _recv: function (obj) {
        if (!obj || typeof obj !== 'object') return;
        if (obj.k === '_p') {
          var buf = t._parts[obj.id] || (t._parts[obj.id] = []);
          buf[obj.i] = obj.d;
          if (obj.i === obj.n - 1) {
            delete t._parts[obj.id];
            var whole;
            try { whole = JSON.parse(buf.join('')); } catch (e) { return; }
            if (t.onmessage) t.onmessage(whole);
          }
          return;
        }
        if (t.onmessage) t.onmessage(obj);
      }
    };
    return t;
  }

  var PEER_ERRORS = {
    'browser-incompatible': 'This browser does not support WebRTC data channels.',
    'unavailable-id': 'That room code is already in use. Try hosting again.',
    'peer-unavailable': 'No game is waiting under that code. Check the code, or ask the host to send a new link.',
    'network': 'Could not reach the matchmaking server. Check your connection and try again.',
    'server-error': 'The matchmaking server is not answering. Try again in a moment.',
    'socket-error': 'Lost contact with the matchmaking server.',
    'socket-closed': 'Lost contact with the matchmaking server.',
    'webrtc': 'The direct connection failed. One of the two networks may block peer-to-peer traffic.'
  };

  function peerTransport(code, hosting) {
    var Peer = root.Peer;
    var conn = null, closed = false;
    var t = wrap(function (obj) { if (conn && conn.open) conn.send(obj); });
    if (!Peer) {
      setTimeout(function () { if (t.onerror) t.onerror('The networking library did not load.'); }, 0);
      t.close = function () {};
      return t;
    }
    var peer = hosting ? new Peer(NET.PREFIX + code, NET.PEER_OPTIONS) : new Peer(NET.PEER_OPTIONS);

    function attach(c) {
      conn = c;
      c.on('open', function () { t.isOpen = true; if (t.onopen) t.onopen(); });
      c.on('data', function (d) { t._recv(d); });
      c.on('close', function () { if (closed) return; closed = true; t.isOpen = false; if (t.onclose) t.onclose(); });
      c.on('error', function (e) { if (t.onerror) t.onerror(PEER_ERRORS[e && e.type] || 'Connection error.'); });
    }

    peer.on('open', function () {
      if (hosting) { if (t.onready) t.onready(code); }
      else attach(peer.connect(NET.PREFIX + code, { reliable: true, serialization: 'json' }));
    });
    if (hosting) {
      peer.on('connection', function (c) {
        if (conn) {       // room is full
          c.on('open', function () { c.send({ k: 'full' }); setTimeout(function () { c.close(); }, 400); });
          return;
        }
        attach(c);
      });
    }
    peer.on('disconnected', function () {
      // Only the link to the matchmaking server dropped; an open game keeps running.
      if (!closed && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* ignore */ } }
    });
    peer.on('error', function (e) {
      var type = e && e.type;
      if (t.isOpen && (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')) return;
      if (t.onerror) t.onerror(PEER_ERRORS[type] || ('Connection error' + (type ? ' (' + type + ').' : '.')));
    });
    t.close = function () {
      closed = true; t.isOpen = false;
      try { if (conn) conn.close(); } catch (e) { /* ignore */ }
      try { peer.destroy(); } catch (e2) { /* ignore */ }
    };
    return t;
  }
  NET.hostPeer = function (code) { return peerTransport(code, true); };
  NET.joinPeer = function (code) { return peerTransport(code, false); };

  // Two tabs of the same browser (add ?net=local to the address). No server involved.
  function bcTransport(code, hosting) {
    var bc = new BroadcastChannel(NET.PREFIX + code);
    var me = hosting ? 'h' : 'g', other = hosting ? 'g' : 'h';
    var timer = null, closed = false;
    var t = wrap(function (obj) { bc.postMessage({ to: other, m: obj }); });
    bc.onmessage = function (ev) {
      var d = ev.data;
      if (!d || d.to !== me || closed) return;
      if (d.sys === 'join' && hosting) {
        if (!t.isOpen) { t.isOpen = true; bc.postMessage({ to: other, sys: 'accept' }); if (t.onopen) t.onopen(); }
        return;
      }
      if (d.sys === 'accept' && !hosting) {
        if (!t.isOpen) { t.isOpen = true; clearInterval(timer); if (t.onopen) t.onopen(); }
        return;
      }
      if (d.sys === 'bye') { closed = true; t.isOpen = false; if (t.onclose) t.onclose(); return; }
      if (d.m) t._recv(d.m);
    };
    if (hosting) setTimeout(function () { if (t.onready) t.onready(code); }, 0);
    else {
      var tries = 0;
      timer = setInterval(function () {
        if (t.isOpen || closed) { clearInterval(timer); return; }
        if (++tries > 20) { clearInterval(timer); if (t.onerror) t.onerror(PEER_ERRORS['peer-unavailable']); return; }
        bc.postMessage({ to: other, sys: 'join' });
      }, 250);
    }
    t.close = function () {
      if (closed) return;
      closed = true; t.isOpen = false; clearInterval(timer);
      try { bc.postMessage({ to: other, sys: 'bye' }); bc.close(); } catch (e) { /* ignore */ }
    };
    return t;
  }
  NET.hostLocal = function (code) { return bcTransport(code, true); };
  NET.joinLocal = function (code) { return bcTransport(code, false); };

  // A steady timer that keeps running when the tab is in the background
  // (page timers are throttled there, which would freeze the other player).
  NET.makeTicker = function (ms, fn) {
    var worker = null, interval = null;
    try {
      var src = 'var t=setInterval(function(){postMessage(0)},' + ms + ');onmessage=function(){clearInterval(t);close();};';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = fn;
      worker.onerror = function () { worker = null; if (!interval) interval = setInterval(fn, ms); };
    } catch (e) {
      interval = setInterval(fn, ms);
    }
    return { stop: function () { if (worker) worker.postMessage(0); if (interval) clearInterval(interval); } };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = NET;
  else root.NXNet = NET;
})(typeof self !== 'undefined' ? self : this);
