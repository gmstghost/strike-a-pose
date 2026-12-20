/* =====================================================================
   booth-sdk.js — 축제 부스 공용 코어 + 게임 연동 SDK
   ---------------------------------------------------------------------
   - 중앙제어 프로그램(index.html)과 HTML/JS 게임이 같이 쓰는 파일입니다.
   - 사용법(게임):  <script src="config.js"></script>
                    <script src="booth-sdk.js"></script>
       await BoothSDK.init({ game: "oddeven" });
       const player = await BoothSDK.askStudentId();   // 학번 입력 화면 → 참여 가능 확인 → 시도 1회 차감
       ... 게임 진행 ...
       BoothSDK.submitScore(점수);                      // 점수 저장 (인터넷이 끊겨도 나중에 자동 재전송)
   자세한 설명은 README.md 참고.
   ===================================================================== */
(function (global) {
  'use strict';

  var FIREBASE_VERSION = '13.5.1';
  var CFG = global.BOOTH_CONFIG || {};
  var SCRIPT_BASE = (function () {
    try {
      var src = (document.currentScript && document.currentScript.src) || '';
      return src ? src.replace(/[^/]*$/, '') : '';
    } catch (e) { return ''; }
  })();

  /* ------------------------------------------------------------------ */
  /* 게임 목록                                                            */
  /* ------------------------------------------------------------------ */
  var GAME_COLORS = ['#FF5C8A', '#2FD08A', '#4FC3FF', '#FF8A3D', '#FFD83A', '#B58CFF', '#7BE0E0', '#F2A7FF'];
  var DEFAULT_GAMES = [
    { id: 'laser', name: '레이저총', input: 'auto' },
    { id: 'pose', name: '자세 따라하기', input: 'auto' },
    { id: 'oddeven', name: '홀짝', input: 'auto' },
    { id: 'bullet', name: '탄막 피하기', input: 'auto' },
    { id: 'rps', name: '가위바위보', input: 'manual' }
  ];
  var GAMES = (CFG.games && CFG.games.length ? CFG.games : DEFAULT_GAMES).map(function (g, i) {
    return {
      id: String(g.id),
      name: String(g.name || g.id),
      input: g.input === 'manual' ? 'manual' : 'auto',
      color: g.color || GAME_COLORS[i % GAME_COLORS.length]
    };
  });
  var GAME_BY_ID = {};
  GAMES.forEach(function (g) { GAME_BY_ID[g.id] = g; });

  /* ------------------------------------------------------------------ */
  /* 작은 도구들                                                          */
  /* ------------------------------------------------------------------ */
  function cyrb53(str, seed) {
    seed = seed || 0;
    var h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  function hashPin(pin) { return 'p' + cyrb53('booth-pin:' + String(pin || '')); }

  function clone(v) { return v == null ? null : JSON.parse(JSON.stringify(v)); }
  function stripNulls(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
    var out = {}, any = false;
    Object.keys(v).forEach(function (k) {
      var c = stripNulls(v[k]);
      if (c !== null && c !== undefined) { out[k] = c; any = true; }
    });
    return any ? out : null;
  }
  function splitPath(p) { return String(p || '').split('/').filter(Boolean); }
  function joinPath(a, b) { return splitPath(a).concat(splitPath(b)).join('/'); }
  var lastPushTime = 0, pushSeq = 0;
  function pushId() {
    var t = Date.now();
    if (t === lastPushTime) pushSeq++; else { lastPushTime = t; pushSeq = 0; }
    var rnd = Math.random().toString(36).slice(2, 8);
    return t.toString(36).padStart(10, '0') + pushSeq.toString(36).padStart(2, '0') + rnd;
  }
  function withTimeout(promise, ms, message) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; reject(new BoothError('timeout', message || 'DB 응답이 없어요. 인터넷 연결을 확인하세요.')); }
      }, ms);
      promise.then(function (v) { if (!done) { done = true; clearTimeout(timer); resolve(v); } },
        function (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    });
  }
  function BoothError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function friendlyError(e) {
    var code = String((e && e.code) || '');
    var msg = String((e && (e.message || e.code)) || e || '');
    if (/permission[_ ]denied/i.test(msg)) return '권한이 없어요. 이 기기에 로그인한 계정으로는 할 수 없는 작업이에요. (관리자 기능은 관리자 계정으로 로그인해야 해요)';
    if (/auth\/(invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login-credentials)/.test(code + msg)) return '아이디 또는 비밀번호가 맞지 않아요.';
    if (/auth\/too-many-requests/.test(code + msg)) return '로그인 시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.';
    if (/auth\/network-request-failed/.test(code + msg)) return '인터넷 연결을 확인하세요.';
    if (/auth\/operation-not-allowed/.test(code + msg)) return 'Firebase 콘솔에서 Authentication → 이메일/비밀번호 로그인을 켜 주세요.';
    if (/auth\/(requests-from-referer|unauthorized-domain)/.test(code + msg)) return '이 주소에서는 로그인할 수 없어요. Firebase 콘솔 Authentication → 설정 → 승인된 도메인, API 키 제한을 확인하세요.';
    return msg || '알 수 없는 오류';
  }
  /* 로그인 아이디 ↔ Firebase 이메일: "booth" → "booth@{config.js 의 loginDomain}" */
  var LOGIN_DOMAIN = String(CFG.loginDomain || '').replace(/^@/, '');
  function idToEmail(id) {
    id = String(id || '').trim().toLowerCase();
    if (!id || id.indexOf('@') >= 0 || !LOGIN_DOMAIN) return id;
    return id + '@' + LOGIN_DOMAIN;
  }
  function emailToId(email) {
    email = String(email || '');
    var suffix = '@' + LOGIN_DOMAIN.toLowerCase();
    return LOGIN_DOMAIN && email.toLowerCase().slice(-suffix.length) === suffix ? email.slice(0, -suffix.length) : email;
  }
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { s.remove(); reject(new Error('load failed: ' + src)); };
      document.head.appendChild(s);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 저장소 1: 데모 모드 (이 브라우저의 localStorage)                      */
  /* ------------------------------------------------------------------ */
  function LocalDB(key) {
    var self = this;
    this.key = key;
    this.listeners = [];
    this.data = this._load();
    window.addEventListener('storage', function (e) {
      if (e.key === self.key) { self.data = self._load(); self._emit(); }
    });
  }
  LocalDB.prototype.kind = 'demo';
  LocalDB.prototype._load = function () {
    try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { return {}; }
  };
  LocalDB.prototype._commit = function () {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch (e) { console.warn('[booth] localStorage 저장 실패', e); }
    this._emit();
  };
  LocalDB.prototype._read = function (path) {
    var node = this.data;
    var parts = splitPath(path);
    for (var i = 0; i < parts.length; i++) {
      if (node === null || typeof node !== 'object') return null;
      node = node[parts[i]];
      if (node === undefined) return null;
    }
    return clone(node);
  };
  LocalDB.prototype._write = function (path, value) {
    value = stripNulls(clone(value));
    var parts = splitPath(path);
    if (!parts.length) { this.data = value && typeof value === 'object' ? value : {}; return; }
    var node = this.data, chain = [];
    for (var i = 0; i < parts.length - 1; i++) {
      if (node[parts[i]] === null || typeof node[parts[i]] !== 'object') {
        if (value === null) return;
        node[parts[i]] = {};
      }
      chain.push([node, parts[i]]);
      node = node[parts[i]];
    }
    var last = parts[parts.length - 1];
    if (value === null) delete node[last]; else node[last] = value;
    for (var j = chain.length - 1; j >= 0; j--) {
      var parent = chain[j][0], k = chain[j][1];
      if (parent[k] && typeof parent[k] === 'object' && Object.keys(parent[k]).length === 0) delete parent[k];
    }
  };
  LocalDB.prototype._valueFor = function (l) {
    var v = this._read(l.path);
    if (l.limitToLast && v && typeof v === 'object') {
      var keys = Object.keys(v).sort().slice(-l.limitToLast), out = {};
      keys.forEach(function (k) { out[k] = v[k]; });
      v = out;
    }
    return v;
  };
  LocalDB.prototype._emit = function () {
    var self = this;
    this.listeners.slice().forEach(function (l) {
      var v = self._valueFor(l), s = JSON.stringify(v);
      if (s !== l.last) { l.last = s; try { l.cb(v); } catch (e) { console.error(e); } }
    });
  };
  LocalDB.prototype.on = function (path, cb, opts) {
    var self = this;
    var l = { path: path, cb: cb, last: undefined, limitToLast: opts && opts.limitToLast };
    this.listeners.push(l);
    setTimeout(function () {
      if (self.listeners.indexOf(l) < 0) return;
      var v = self._valueFor(l); l.last = JSON.stringify(v); cb(v);
    }, 0);
    return function () { var i = self.listeners.indexOf(l); if (i >= 0) self.listeners.splice(i, 1); };
  };
  LocalDB.prototype.get = function (path) { this.data = this._load(); return Promise.resolve(this._read(path)); };
  LocalDB.prototype.set = function (path, v) { this.data = this._load(); this._write(path, v); this._commit(); return Promise.resolve(); };
  LocalDB.prototype.update = function (path, obj) {
    var self = this;
    this.data = this._load();
    Object.keys(obj).forEach(function (k) { self._write(joinPath(path, k), obj[k]); });
    this._commit();
    return Promise.resolve();
  };
  LocalDB.prototype.remove = function (path) { return this.set(path, null); };
  LocalDB.prototype.push = function (path, v) {
    var key = pushId();
    return this.set(joinPath(path, key), v).then(function () { return key; });
  };
  LocalDB.prototype.txn = function (path, fn) {
    this.data = this._load();
    var cur = this._read(path);
    var next = fn(clone(cur));
    if (next === undefined) return Promise.resolve({ committed: false, value: cur });
    this._write(path, next);
    this._commit();
    return Promise.resolve({ committed: true, value: this._read(path) });
  };
  LocalDB.prototype.onConnection = function (cb) { setTimeout(function () { cb(true); }, 0); return function () {}; };
  LocalDB.prototype.now = function () { return Date.now(); };

  /* ------------------------------------------------------------------ */
  /* 저장소 2: Firebase Realtime Database (무료 Spark 요금제)             */
  /* ------------------------------------------------------------------ */
  function sdkReady() { var fb = global.firebase; return !!(fb && fb.database && fb.auth); }
  function loadFirebaseSdk() {
    if (sdkReady()) return Promise.resolve();
    var bases = [];
    if (SCRIPT_BASE) bases.push(SCRIPT_BASE + 'vendor/');
    bases.push('https://www.gstatic.com/firebasejs/' + FIREBASE_VERSION + '/');
    bases.push('https://cdn.jsdelivr.net/npm/firebase@' + FIREBASE_VERSION + '/');
    var i = 0;
    function next() {
      if (i >= bases.length) return Promise.reject(new BoothError('sdk', 'Firebase 라이브러리를 불러오지 못했어요. vendor 폴더가 같이 있는지, 인터넷이 되는지 확인하세요.'));
      var base = bases[i++];
      var p = global.firebase ? Promise.resolve() : loadScript(base + 'firebase-app-compat.js');
      return p.then(function () {
        if (global.firebase && global.firebase.database) return;
        return loadScript(base + 'firebase-database-compat.js');
      }).then(function () {
        if (global.firebase && global.firebase.auth) return;
        return loadScript(base + 'firebase-auth-compat.js');
      }).then(function () {
        if (!sdkReady()) return next();
      }, function () { return next(); });
    }
    return next();
  }

  function FirebaseDB(conf) { this.conf = conf; this.offset = 0; this.user = null; this.isAdmin = false; }
  FirebaseDB.prototype.kind = 'firebase';
  FirebaseDB.prototype.init = function () {
    var self = this;
    return loadFirebaseSdk().then(function () {
      var fb = global.firebase;
      var app = fb.apps && fb.apps.length ? fb.app() : fb.initializeApp(self.conf);
      self.db = app.database();
      self.auth = app.auth();
      return self._signIn();
    }).then(function (user) {
      self.user = user;
      self.db.ref('.info/serverTimeOffset').on('value', function (s) { self.offset = s.val() || 0; });
      return withTimeout(self.db.ref('admins/' + user.uid).once('value'), 9000)
        .then(function (s) { self.isAdmin = s.val() === true; }, function () { self.isAdmin = false; });
    });
  };
  /* 이 기기에 저장된 로그인이 있으면 그대로, 없으면 로그인 화면을 띄움 */
  FirebaseDB.prototype._signIn = function () {
    var auth = this.auth;
    return new Promise(function (resolve) {
      var off = auth.onAuthStateChanged(function (u) {
        off();
        if (u) resolve(u); else resolve(showLogin(auth));
      });
    });
  };
  FirebaseDB.prototype.signOut = function () { return this.auth.signOut(); };
  FirebaseDB.prototype.ref = function (p) { return this.db.ref(splitPath(p).join('/') || '/'); };
  FirebaseDB.prototype.on = function (path, cb, opts, onError) {
    var q = this.ref(path);
    if (opts && opts.limitToLast) q = q.orderByKey().limitToLast(opts.limitToLast);
    var h = function (s) { cb(s.val()); };
    q.on('value', h, function (err) { console.error('[booth] 읽기 실패', path, err); if (onError) onError(err); });
    return function () { q.off('value', h); };
  };
  FirebaseDB.prototype.get = function (path) {
    return withTimeout(this.ref(path).once('value').then(function (s) { return s.val(); }), 9000);
  };
  FirebaseDB.prototype.set = function (path, v) { return withTimeout(this.ref(path).set(v), 12000); };
  FirebaseDB.prototype.update = function (path, obj) { return withTimeout(this.ref(path).update(obj), 12000); };
  FirebaseDB.prototype.remove = function (path) { return withTimeout(this.ref(path).remove(), 12000); };
  FirebaseDB.prototype.push = function (path, v) {
    var r = this.ref(path).push();
    return withTimeout(r.set(v), 12000).then(function () { return r.key; });
  };
  FirebaseDB.prototype.txn = function (path, fn) {
    return this.ref(path).transaction(function (cur) {
      var next = fn(clone(cur));
      return next === undefined ? undefined : next;
    }, undefined, false).then(function (r) { return { committed: r.committed, value: r.snapshot.val() }; });
  };
  FirebaseDB.prototype.onConnection = function (cb) {
    var r = this.db.ref('.info/connected');
    var h = function (s) { cb(!!s.val()); };
    r.on('value', h);
    return function () { r.off('value', h); };
  };
  FirebaseDB.prototype.now = function () { return Date.now() + this.offset; };

  /* ------------------------------------------------------------------ */
  /* 코어: 규칙(학번 확인, 중복 방지, 점수 합산)                           */
  /* ------------------------------------------------------------------ */
  var DEFAULT_SETTINGS = {
    title: '축제 부스',
    idMin: 5,
    idMax: 5,
    requireEntry: true,
    useRoster: false,
    maxScore: {},
    adminPin: hashPin('0000'),
    staffPin: hashPin('0000')
  };

  var Core = {
    games: GAMES,
    game: function (id) { return GAME_BY_ID[id] || null; },
    mode: null,          // 'demo' | 'firebase'
    db: null,
    settings: clone(DEFAULT_SETTINGS),
    roster: {},
    connected: false,
    error: null,
    user: null,          // Firebase 로그인 사용자 (데모 모드는 null)
    isAdmin: false,      // admins/{uid} 가 true 인 계정 (데모 모드는 항상 true)
    hashPin: hashPin,
    friendlyError: friendlyError,
    DEFAULT_PIN_HASH: hashPin('0000'),
    _ready: null,
    _settingsSubs: [],
    _connSubs: [],

    start: function () {
      if (this._ready) return this._ready;
      var self = this;
      var fbConf = CFG.firebase;
      this._ready = new Promise(function (resolve, reject) {
        var adapter;
        if (fbConf && typeof fbConf === 'object') {
          if (!fbConf.databaseURL) {
            reject(new BoothError('config', 'config.js 의 firebase 설정에 databaseURL 이 없어요. Realtime Database 페이지 위쪽의 주소(https://…firebasedatabase.app 또는 …firebaseio.com)를 넣어주세요.'));
            return;
          }
          adapter = new FirebaseDB(fbConf);
          self.mode = 'firebase';
        } else {
          adapter = new LocalDB('booth_demo_db_v1');
          self.mode = 'demo';
        }
        self.db = adapter;
        var init = adapter.init ? adapter.init() : Promise.resolve();
        init.then(function () {
          self.user = adapter.user || null;
          self.isAdmin = self.mode === 'demo' ? true : !!adapter.isAdmin;
          var gotSettings = false, gotRoster = false, finished = false;
          var failTimer = setTimeout(function () {
            if (finished) return;
            finished = true;
            reject(new BoothError('timeout', 'Firebase에 연결하지 못했어요. ① 인터넷 연결 ② config.js의 databaseURL ③ 보안 규칙(읽기 허용)을 확인하세요.'));
          }, 15000);
          function maybeDone() {
            if (gotSettings && gotRoster && !finished) { finished = true; clearTimeout(failTimer); resolve(self); }
          }
          function onReadError(err) {
            if (finished) return;
            finished = true; clearTimeout(failTimer);
            reject(new BoothError('read', friendlyError(err)));
          }
          adapter.on('settings', function (v) {
            self.settings = Object.assign(clone(DEFAULT_SETTINGS), v || {});
            if (!self.settings.maxScore || typeof self.settings.maxScore !== 'object') self.settings.maxScore = {};
            self.settings.idMin = Math.max(1, parseInt(self.settings.idMin, 10) || DEFAULT_SETTINGS.idMin);
            self.settings.idMax = Math.max(self.settings.idMin, parseInt(self.settings.idMax, 10) || self.settings.idMin);
            gotSettings = true;
            self._settingsSubs.forEach(function (cb) { try { cb(self.settings); } catch (e) { console.error(e); } });
            maybeDone();
          }, null, onReadError);
          adapter.on('roster', function (v) {
            self.roster = v || {};
            gotRoster = true;
            self._settingsSubs.forEach(function (cb) { try { cb(self.settings); } catch (e) { console.error(e); } });
            maybeDone();
          }, null, onReadError);
          adapter.onConnection(function (c) {
            self.connected = c;
            self._connSubs.forEach(function (cb) { try { cb(c); } catch (e) { console.error(e); } });
          });
        }, function (e) { reject(e); });
      });
      return this._ready;
    },

    onSettings: function (cb) {
      var self = this;
      this._settingsSubs.push(cb);
      return function () { var i = self._settingsSubs.indexOf(cb); if (i >= 0) self._settingsSubs.splice(i, 1); };
    },
    onConnection: function (cb) {
      var self = this;
      this._connSubs.push(cb);
      setTimeout(function () { cb(self.connected); }, 0);
      return function () { var i = self._connSubs.indexOf(cb); if (i >= 0) self._connSubs.splice(i, 1); };
    },
    now: function () { return this.db ? this.db.now() : Date.now(); },
    accountName: function () { return this.user ? (emailToId(this.user.email) || this.user.uid) : ''; },
    /* 로그아웃 후 새로고침 → 로그인 화면이 다시 뜸 (다른 계정으로 바꿀 때) */
    signOut: function () {
      var p = this.db && this.db.signOut ? this.db.signOut() : Promise.resolve();
      return p.then(function () { location.reload(); });
    },
    deviceName: function () {
      try { return localStorage.getItem('booth_device_name') || ''; } catch (e) { return ''; }
    },
    setDeviceName: function (n) { try { localStorage.setItem('booth_device_name', String(n || '').slice(0, 30)); } catch (e) {} },
    _by: function (fallback) { return this.deviceName() || fallback || '이름 없는 기기'; },
    requireOnline: function () {
      if (!this.connected) throw new BoothError('offline', '인터넷(DB) 연결이 끊겨 있어요. 연결된 뒤 다시 시도하세요.');
    },

    /* 이름: 명단(roster)에 있으면 그 이름, 없으면 입장 등록 때 받은 이름(players/{학번}.name) */
    nameOf: function (sid, player) {
      var v = this.roster && this.roster[sid];
      if (v && typeof v === 'object') v = v.name;
      if (!v && player && typeof player === 'object') v = player.name;
      return v ? String(v) : '';
    },
    cleanName: function (raw) {
      return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    },
    validateName: function (raw) {
      var n = this.cleanName(raw);
      if (!n) return { ok: false, msg: '이름을 입력하세요.' };
      if (n.length > 20) return { ok: false, msg: '이름은 20자까지 입력할 수 있어요.' };
      if (/^[0-9]+$/.test(n)) return { ok: false, msg: '이름에는 학번 말고 이름을 입력하세요.' };
      return { ok: true, name: n };
    },
    validateId: function (raw) {
      var sid = String(raw == null ? '' : raw).trim();
      var s = this.settings;
      if (!sid) return { ok: false, code: 'empty', msg: '학번을 입력하세요.' };
      if (!/^[0-9]+$/.test(sid)) return { ok: false, code: 'format', msg: '학번은 숫자만 입력할 수 있어요.' };
      if (sid.length < s.idMin || sid.length > s.idMax) {
        var want = s.idMin === s.idMax ? s.idMin + '자리' : s.idMin + '~' + s.idMax + '자리';
        return { ok: false, code: 'length', msg: '학번은 ' + want + ' 숫자예요. (입력: ' + sid.length + '자리)' };
      }
      if (s.useRoster && !this.nameOf(sid)) return { ok: false, code: 'roster', msg: '명단에 없는 학번이에요. 다시 확인해 주세요.' };
      return { ok: true, sid: sid, name: this.nameOf(sid) };
    },

    log: function (type, data) {
      var entry = Object.assign({ t: this.now(), type: type }, data || {});
      return this.db.push('log', stripNulls(entry)).catch(function (e) { console.warn('[booth] 기록 실패', e); });
    },

    /* 입장 등록 여부 확인 (저장하지 않음). needName: 처음 등록이라 이름을 받아야 하는지 */
    lookupPlayer: function (raw) {
      var self = this;
      var v = this.validateId(raw);
      if (!v.ok) return Promise.resolve(v);
      return this.db.get('players/' + v.sid).then(function (p) {
        var name = self.nameOf(v.sid, p);
        return { ok: true, sid: v.sid, name: name, player: p || null, registered: !!p, needName: !p && !name };
      });
    },

    /* 입장 등록: 학번당 한 번만. 처음 등록할 때 이름을 같이 저장 (명단에 이름이 있으면 생략 가능) */
    register: function (raw, by, nameRaw) {
      var self = this;
      var v = this.validateId(raw);
      if (!v.ok) return Promise.resolve(v);
      var name = this.cleanName(nameRaw) || v.name;
      if (nameRaw != null && this.cleanName(nameRaw)) {
        var vn = this.validateName(nameRaw);
        if (!vn.ok) return Promise.resolve({ ok: false, code: 'name', msg: vn.msg });
        name = vn.name;
      }
      try { this.requireOnline(); } catch (e) { return Promise.reject(e); }
      var at = this.now(), who = this._by(by || '입구 키오스크');
      return withTimeout(this.db.txn('players/' + v.sid, function (cur) {
        if (cur) return undefined;
        var rec = { at: at, by: who };
        if (name) rec.name = name;
        return rec;
      }), 12000).then(function (r) {
        if (r.committed) {
          self.log('entry', { sid: v.sid, by: who, note: name || undefined });
          return { ok: true, isNew: true, sid: v.sid, name: name, at: at };
        }
        return { ok: true, isNew: false, sid: v.sid, name: self.nameOf(v.sid, r.value), at: r.value && r.value.at };
      });
    },

    /* 게임 참여 가능 여부 확인 (저장은 하지 않음) */
    checkForGame: function (gameId, raw) {
      var self = this;
      var g = this.game(gameId);
      if (!g) return Promise.resolve({ ok: false, code: 'game', msg: 'config.js에 없는 게임 id예요: ' + gameId });
      var v = this.validateId(raw);
      if (!v.ok) return Promise.resolve(v);
      var tasks = [this.db.get('scores/' + gameId + '/' + v.sid), this.db.get('players/' + v.sid)];
      return Promise.all(tasks).then(function (res) {
        var existing = res[0], player = res[1];
        v.name = self.nameOf(v.sid, player);
        if (existing) {
          var msg = existing.status === 'playing'
            ? '이미 ' + g.name + ' 게임을 시작한 학번이에요. (1인 1회)'
            : '이미 ' + g.name + '에 참여했어요. 받은 점수: ' + existing.score + '점 (1인 1회)';
          return { ok: false, code: 'already', msg: msg, sid: v.sid, name: v.name, existing: existing };
        }
        if (self.settings.requireEntry && !player) {
          return { ok: false, code: 'not_entered', msg: '입장 등록이 안 된 학번이에요. 입구 키오스크에서 먼저 등록해 주세요.', sid: v.sid, name: v.name };
        }
        return { ok: true, sid: v.sid, name: v.name };
      });
    },

    /* 시도 1회 차감 (게임 시작 시점에 자리 잡기) */
    claim: function (gameId, sid, by) {
      var self = this;
      try { this.requireOnline(); } catch (e) { return Promise.reject(e); }
      var at = this.now(), who = this._by(by || ('게임:' + this.game(gameId).name));
      return withTimeout(this.db.txn('scores/' + gameId + '/' + sid, function (cur) {
        if (cur) return undefined;
        return { score: 0, status: 'playing', at: at, by: who };
      }), 12000).then(function (r) {
        if (!r.committed) return { ok: false, code: 'already', msg: '이미 참여한 학번이에요. (1인 1회)', existing: r.value };
        self.log('start', { sid: sid, game: gameId, by: who });
        return { ok: true, at: at };
      });
    },

    /* 점수 저장: 새 기록이거나, 같은 시도의 '진행 중' 자리만 채울 수 있음 */
    submit: function (gameId, sid, score, opts) {
      var self = this;
      opts = opts || {};
      if (!this.game(gameId)) return Promise.reject(new BoothError('game', 'config.js에 없는 게임 id예요: ' + gameId));
      var n = Number(score);
      if (!isFinite(n) || n < 0) return Promise.reject(new BoothError('score', '점수는 0 이상의 숫자여야 해요.'));
      n = Math.round(n);
      if (opts.checkMax) {
        var max = Number(this.settings.maxScore[gameId]);
        if (max > 0 && n > max) return Promise.reject(new BoothError('max', '최대 점수(' + max + '점)보다 커요. 다시 확인하세요.'));
      }
      var who = this._by(opts.by || ('게임:' + this.game(gameId).name)), at = this.now();
      var claimAt = opts.claimAt;
      return withTimeout(this.db.txn('scores/' + gameId + '/' + sid, function (cur) {
        var rec = { score: n, at: at, by: who };
        if (!cur) return rec;
        if (claimAt && cur.status === 'playing' && cur.at === claimAt) { rec.startedAt = cur.at; return rec; }
        return undefined;
      }), opts.timeout || 12000).then(function (r) {
        if (!r.committed) return { ok: false, code: 'already', msg: '이미 점수가 저장된 학번이에요. (1인 1회)', existing: r.value };
        self.log('score', { sid: sid, game: gameId, score: n, by: who });
        return { ok: true, score: n, at: at };
      });
    },

    /* 같은 기기에서 방금 저장한 점수 되돌리기 */
    undo: function (gameId, sid, at, by) {
      var self = this;
      try { this.requireOnline(); } catch (e) { return Promise.reject(e); }
      var prev = null;
      return withTimeout(this.db.txn('scores/' + gameId + '/' + sid, function (cur) {
        if (!cur || cur.at !== at) return undefined;
        prev = cur.score;
        return null;
      }), 12000).then(function (r) {
        if (!r.committed) return { ok: false, msg: '이미 바뀐 기록이라 되돌릴 수 없어요. 관리자 화면에서 수정하세요.' };
        self.log('undo', { sid: sid, game: gameId, prev: prev, by: self._by(by || '부스') });
        return { ok: true };
      });
    },

    /* 시작만 하고 끝나지 않은 시도 풀어주기 (게임 오류 등) */
    release: function (gameId, sid, claimAt, by) {
      var self = this;
      return withTimeout(this.db.txn('scores/' + gameId + '/' + sid, function (cur) {
        if (!cur || cur.status !== 'playing' || (claimAt && cur.at !== claimAt)) return undefined;
        return null;
      }), 12000).then(function (r) {
        if (r.committed) self.log('release', { sid: sid, game: gameId, by: self._by(by || ('게임:' + self.game(gameId).name)) });
        return { ok: r.committed };
      });
    },

    /* 관리자 전용 */
    adminSetScore: function (gameId, sid, score, by) {
      var self = this;
      var n = Number(score);
      if (!isFinite(n) || n < 0) return Promise.reject(new BoothError('score', '점수는 0 이상의 숫자여야 해요.'));
      n = Math.round(n);
      var who = this._by(by || '관리자'), at = this.now(), prev = null;
      return withTimeout(this.db.txn('scores/' + gameId + '/' + sid, function (cur) {
        prev = cur ? cur.score : null;
        return { score: n, at: at, by: who, edited: true };
      }), 12000).then(function () {
        self.log('edit', { sid: sid, game: gameId, score: n, prev: prev, by: who });
        return { ok: true };
      });
    },
    adminRemoveScore: function (gameId, sid, by) {
      var self = this;
      var prev = null;
      return withTimeout(this.db.txn('scores/' + gameId + '/' + sid, function (cur) {
        prev = cur ? cur.score : null;
        return null;
      }), 12000).then(function () {
        self.log('delete', { sid: sid, game: gameId, prev: prev, by: self._by(by || '관리자') });
        return { ok: true };
      });
    },
    adminSetEntry: function (sid, entered, by, name) {
      var self = this;
      var who = this._by(by || '관리자');
      var rec = { at: this.now(), by: who };
      name = this.cleanName(name);
      if (name) rec.name = name;
      var p = entered ? this.db.set('players/' + sid, rec) : this.db.remove('players/' + sid);
      return p.then(function () {
        self.log(entered ? 'entry' : 'entry-delete', { sid: sid, by: who, note: (entered && name) || undefined });
        return { ok: true };
      });
    },
    adminSetName: function (sid, name, by) {
      var self = this;
      var vn = this.validateName(name);
      if (!vn.ok) return Promise.reject(new BoothError('name', vn.msg));
      var who = this._by(by || '관리자');
      return withTimeout(this.db.txn('players/' + sid, function (cur) {
        if (!cur) return undefined;
        cur.name = vn.name;
        return cur;
      }), 12000).then(function (r) {
        if (!r.committed) return { ok: false, msg: '입장 등록이 안 된 학번이에요. 먼저 입장 처리하세요.' };
        self.log('rename', { sid: sid, by: who, note: vn.name });
        return { ok: true, name: vn.name };
      });
    },
    saveSettings: function (patch) { return this.db.update('settings', patch); },

    /* 순위표 만들기: 총점 = 모든 게임 점수 합 */
    buildTable: function (players, scores) {
      var self = this, map = {};
      players = players || {}; scores = scores || {};
      function row(sid) {
        if (!map[sid]) map[sid] = { sid: sid, name: self.nameOf(sid, players[sid]), enteredAt: null, scores: {}, total: 0, played: 0, playing: 0, lastAt: 0 };
        return map[sid];
      }
      Object.keys(players).forEach(function (sid) { row(sid).enteredAt = players[sid] && players[sid].at; });
      GAMES.forEach(function (g) {
        var gs = scores[g.id] || {};
        Object.keys(gs).forEach(function (sid) {
          var rec = gs[sid] || {}, r = row(sid);
          r.scores[g.id] = rec;
          if (rec.status === 'playing') { r.playing++; return; }
          r.played++;
          r.total += Number(rec.score) || 0;
          r.lastAt = Math.max(r.lastAt, rec.at || 0);
        });
      });
      var rows = Object.keys(map).map(function (k) { return map[k]; });
      rows.sort(function (a, b) {
        if (b.total !== a.total) return b.total - a.total;
        var at = a.lastAt || Infinity, bt = b.lastAt || Infinity;
        if (at !== bt) return at - bt;
        return a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0;
      });
      rows.forEach(function (r, i) { r.rank = i + 1; });
      return rows;
    }
  };

  /* ------------------------------------------------------------------ */
  /* 게임용 SDK: 학번 입력 화면 + 점수 전송 (+ 끊겼을 때 재전송)          */
  /* ------------------------------------------------------------------ */
  var CSS = [
    '.bsdk-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(16,21,61,.72);font-family:Pretendard,"Pretendard Variable","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif;-webkit-font-smoothing:antialiased}',
    '.bsdk-panel{width:min(440px,94vw);background:#2238D6;color:#fff;border-radius:22px;padding:22px 22px 18px;box-shadow:0 0 0 4px #10153D,0 24px 60px rgba(0,0,0,.45)}',
    '.bsdk-head{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px;font-weight:600}',
    '.bsdk-game{display:inline-flex;align-items:center;gap:8px}',
    '.bsdk-dot{width:12px;height:12px;border-radius:50%;display:inline-block}',
    '.bsdk-mode{opacity:.75;font-weight:500}',
    '.bsdk-title{margin:14px 0 10px;font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-.01em}',
    '.bsdk-display{height:68px;border-radius:14px;background:#10153D;display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:800;letter-spacing:.18em;font-variant-numeric:tabular-nums;color:#FFD83A}',
    '.bsdk-display.empty{color:rgba(255,255,255,.35);font-size:20px;letter-spacing:0;font-weight:600}',
    '.bsdk-msg{min-height:44px;margin:10px 2px 8px;font-size:16px;line-height:1.4;font-weight:600}',
    '.bsdk-msg.err{color:#FFB3C7}.bsdk-msg.ok{color:#9BF5C9}',
    '.bsdk-pad{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}',
    '.bsdk-pad button{height:60px;border:0;border-radius:14px;background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:26px;font-weight:700;cursor:pointer;touch-action:manipulation}',
    '.bsdk-pad button:active{transform:translateY(1px);background:rgba(255,255,255,.24)}',
    '.bsdk-pad .bsdk-go{background:#FFD83A;color:#10153D;font-size:20px}',
    '.bsdk-pad .bsdk-del{font-size:18px}',
    '.bsdk-pad button:disabled{opacity:.5;cursor:default}',
    '.bsdk-pad button:focus-visible,.bsdk-cancel:focus-visible{outline:3px solid #FFD83A;outline-offset:2px}',
    '.bsdk-cancel{margin-top:12px;width:100%;height:40px;border:0;border-radius:12px;background:transparent;color:rgba(255,255,255,.8);font:inherit;font-size:15px;cursor:pointer}',
    '.bsdk-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483001;background:#10153D;color:#fff;padding:12px 18px;border-radius:12px;font:600 16px/1.3 Pretendard,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);border-left:6px solid #2FD08A;max-width:92vw}',
    '.bsdk-toast.err{border-left-color:#FF5C8A}',
    '.bsdk-field{display:block;margin:0 0 10px;font-size:14px;font-weight:600}',
    '.bsdk-input{display:block;width:100%;box-sizing:border-box;margin-top:6px;height:52px;padding:0 14px;border:0;border-radius:12px;background:#10153D;color:#fff;font:inherit;font-size:18px}',
    '.bsdk-input:focus-visible{outline:3px solid #FFD83A;outline-offset:2px}',
    '.bsdk-submit{width:100%;height:56px;border:0;border-radius:14px;background:#FFD83A;color:#10153D;font:inherit;font-size:20px;font-weight:800;cursor:pointer}',
    '.bsdk-submit:disabled{opacity:.5;cursor:default}',
    '.bsdk-submit:focus-visible{outline:3px solid #fff;outline-offset:2px}',
    '@media (prefers-reduced-motion:no-preference){.bsdk-panel{animation:bsdkIn .18s ease-out}@keyframes bsdkIn{from{transform:scale(.96);opacity:0}to{transform:none;opacity:1}}}'
  ].join('\n');

  function injectCss() {
    if (document.getElementById('bsdk-style')) return;
    var st = document.createElement('style');
    st.id = 'bsdk-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var toastTimer = null;
  function toast(msg, isErr, ms) {
    injectCss();
    var t = document.querySelector('.bsdk-toast');
    if (!t) { t = el('div', 'bsdk-toast'); t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.className = 'bsdk-toast' + (isErr ? ' err' : '');
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.remove(); }, ms || 3200);
  }

  /* 로그인 화면: 성공한 사용자로 resolve. 기기마다 한 번 로그인하면 브라우저에 기억됩니다. */
  function showLogin(auth) {
    injectCss();
    return new Promise(function (resolve) {
      var ov = el('div', 'bsdk-overlay');
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-modal', 'true');
      ov.setAttribute('aria-labelledby', 'bsdk-login-title');
      var form = el('form', 'bsdk-panel');
      form.noValidate = true;
      var title = el('h2', 'bsdk-title', '이 기기 로그인');
      title.id = 'bsdk-login-title';
      var info = el('p', 'bsdk-msg', '부스·게임 기기는 부스 계정, 본부 관리자 기기는 관리자 계정으로 로그인하세요. 한 번 로그인하면 이 기기에 기억돼요.');
      var lId = el('label', 'bsdk-field', '아이디');
      var idIn = el('input', 'bsdk-input');
      idIn.type = 'text'; idIn.name = 'username'; idIn.autocomplete = 'username'; idIn.required = true;
      idIn.setAttribute('autocapitalize', 'none'); idIn.setAttribute('autocorrect', 'off'); idIn.spellcheck = false;
      try { idIn.value = localStorage.getItem('booth_login_id') || ''; } catch (e) {}
      lId.appendChild(idIn);
      var lPw = el('label', 'bsdk-field', '비밀번호');
      var pw = el('input', 'bsdk-input');
      pw.type = 'password'; pw.name = 'password'; pw.autocomplete = 'current-password'; pw.required = true;
      lPw.appendChild(pw);
      var msg = el('p', 'bsdk-msg err', '');
      msg.setAttribute('aria-live', 'polite');
      var btn = el('button', 'bsdk-submit', '로그인');
      btn.type = 'submit';
      form.appendChild(title); form.appendChild(info); form.appendChild(lId); form.appendChild(lPw); form.appendChild(msg); form.appendChild(btn);
      ov.appendChild(form);
      function mount() { document.body.appendChild(ov); (idIn.value ? pw : idIn).focus(); }
      if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var id = idIn.value.trim(), p = pw.value, em = idToEmail(id);
        if (!id || !p) { msg.textContent = '아이디와 비밀번호를 입력하세요.'; return; }
        if (em.indexOf('@') < 0) { msg.textContent = 'config.js 에 loginDomain 이 없어요. 관리자에게 알려 주세요.'; return; }
        btn.disabled = true; msg.textContent = ''; btn.textContent = '로그인 중…';
        auth.signInWithEmailAndPassword(em, p).then(function (cred) {
          try { localStorage.setItem('booth_login_id', id); } catch (er) {}
          ov.remove();
          resolve(cred.user);
        }, function (er) {
          btn.disabled = false; btn.textContent = '로그인';
          msg.textContent = friendlyError(er);
          pw.select();
        });
      });
    });
  }

  var SDK = {
    core: Core,
    gameId: null,
    current: null,   // { sid, name, claimAt }
    _by: null,

    init: function (opts) {
      opts = opts || {};
      var self = this;
      this.gameId = opts.game;
      this._by = opts.by || null;
      if (!Core.game(this.gameId)) {
        var msg = 'config.js의 games에 "' + this.gameId + '" 가 없어요. 사용 가능: ' + GAMES.map(function (g) { return g.id; }).join(', ');
        return Promise.reject(new BoothError('game', msg));
      }
      return Core.start().then(function () {
        Core.onConnection(function (c) { if (c) self._flushPending(); });
        return self;
      });
    },

    /* 학번 입력 화면 → 확인되면 {sid, name} 반환. 닫으면 null. */
    askStudentId: function (opts) {
      opts = opts || {};
      var self = this;
      var claim = opts.claim !== false;
      var g = Core.game(this.gameId);
      injectCss();
      return Core.start().then(function () {
        return new Promise(function (resolve) {
          var buf = '', busy = false;
          var maxLen = Core.settings.idMax;
          var ov = el('div', 'bsdk-overlay');
          ov.setAttribute('role', 'dialog');
          ov.setAttribute('aria-modal', 'true');
          var panel = el('div', 'bsdk-panel');
          var head = el('div', 'bsdk-head');
          var gl = el('span', 'bsdk-game');
          var dot = el('span', 'bsdk-dot'); dot.style.background = g.color;
          gl.appendChild(dot); gl.appendChild(document.createTextNode(g.name));
          head.appendChild(gl);
          head.appendChild(el('span', 'bsdk-mode', Core.mode === 'demo' ? '데모 모드' : (Core.connected ? 'DB 연결됨' : 'DB 연결 중…')));
          var title = el('h2', 'bsdk-title', opts.title || '학번을 입력하세요');
          title.id = 'bsdk-title';
          ov.setAttribute('aria-labelledby', 'bsdk-title');
          var disp = el('div', 'bsdk-display empty', '학번 ' + (Core.settings.idMin === Core.settings.idMax ? Core.settings.idMin + '자리' : Core.settings.idMin + '~' + Core.settings.idMax + '자리'));
          var msg = el('p', 'bsdk-msg', opts.hint || '1인 1회만 참여할 수 있어요.');
          msg.setAttribute('aria-live', 'polite');
          var pad = el('div', 'bsdk-pad');
          var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'go'];
          keys.forEach(function (k) {
            var b = el('button', k === 'go' ? 'bsdk-go' : k === 'del' ? 'bsdk-del' : '', k === 'go' ? '확인' : k === 'del' ? '지우기' : k);
            b.type = 'button';
            b.addEventListener('click', function () { press(k); });
            pad.appendChild(b);
          });
          panel.appendChild(head); panel.appendChild(title); panel.appendChild(disp); panel.appendChild(msg); panel.appendChild(pad);
          if (opts.cancelable !== false) {
            var cancel = el('button', 'bsdk-cancel', '닫기');
            cancel.type = 'button';
            cancel.addEventListener('click', function () { close(null); });
            panel.appendChild(cancel);
          }
          ov.appendChild(panel);
          document.body.appendChild(ov);
          pad.querySelector('.bsdk-go').focus();

          function render() {
            if (buf) { disp.className = 'bsdk-display'; disp.textContent = buf; }
            else { disp.className = 'bsdk-display empty'; disp.textContent = '학번 입력'; }
          }
          function setMsg(t, kind) { msg.textContent = t; msg.className = 'bsdk-msg' + (kind ? ' ' + kind : ''); }
          function setBusy(b) { busy = b; pad.querySelectorAll('button').forEach(function (x) { x.disabled = b; }); }
          function close(v) {
            document.removeEventListener('keydown', onKey, true);
            ov.remove();
            resolve(v);
          }
          function onKey(e) {
            if (busy) { e.preventDefault(); e.stopPropagation(); return; }
            if (/^[0-9]$/.test(e.key)) press(e.key);
            else if (e.key === 'Backspace') press('del');
            else if (e.key === 'Enter') press('go');
            else if (e.key === 'Escape' && opts.cancelable !== false) close(null);
            else return;
            e.preventDefault(); e.stopPropagation();
          }
          document.addEventListener('keydown', onKey, true);

          function press(k) {
            if (busy) return;
            if (k === 'del') { buf = buf.slice(0, -1); render(); setMsg(''); return; }
            if (k !== 'go') { if (buf.length < Math.max(maxLen, 12)) buf += k; render(); return; }
            setBusy(true); setMsg('확인 중…');
            Core.checkForGame(self.gameId, buf).then(function (r) {
              if (!r.ok) { setBusy(false); setMsg(r.msg, 'err'); buf = ''; render(); return; }
              if (!claim) return r;
              return Core.claim(self.gameId, r.sid, self._by).then(function (c) {
                if (!c.ok) { setBusy(false); setMsg(c.msg, 'err'); buf = ''; render(); return; }
                r.claimAt = c.at;
                return r;
              });
            }).then(function (r) {
              if (!r) return;
              self.current = { sid: r.sid, name: r.name, claimAt: r.claimAt || null };
              setMsg((r.name ? r.name + '님, ' : '') + '확인됐어요. 게임을 시작합니다!', 'ok');
              setTimeout(function () { close({ sid: r.sid, name: r.name }); }, opts.okDelay == null ? 900 : opts.okDelay);
            }).catch(function (e) {
              setBusy(false); setMsg(friendlyError(e), 'err');
            });
          }
        });
      });
    },

    /* 점수 저장. 끊겨 있으면 이 기기에 보관했다가 연결되면 자동 전송. */
    submitScore: function (score, opts) {
      opts = opts || {};
      var self = this;
      var cur = opts.sid ? { sid: String(opts.sid), claimAt: null } : this.current;
      if (!cur) return Promise.reject(new BoothError('nostudent', 'askStudentId()로 학번을 먼저 받아야 해요.'));
      this.current = null;
      var item = { game: this.gameId, sid: cur.sid, score: score, claimAt: cur.claimAt, t: Date.now() };
      this._pending('add', item);
      return this._send(item).then(function (r) {
        if (opts.toast !== false) {
          if (r.ok) toast((cur.name ? cur.name + ' ' : '') + cur.sid + ' · ' + r.score + '점 저장됐어요');
          else toast(r.msg, true, 5000);
        }
        return r;
      }, function (e) {
        var msg = '점수를 아직 못 보냈어요. 연결되면 자동으로 다시 보냅니다. (' + friendlyError(e) + ')';
        if (opts.toast !== false) toast(msg, true, 6000);
        return { ok: false, code: 'pending', msg: msg };
      });
    },

    /* 게임 오류로 시작만 하고 끝내지 못했을 때 시도 되돌리기 */
    releaseAttempt: function () {
      var cur = this.current;
      this.current = null;
      if (!cur || !cur.claimAt) return Promise.resolve({ ok: false });
      return Core.release(this.gameId, cur.sid, cur.claimAt, this._by);
    },

    check: function (sid) { return Core.checkForGame(this.gameId, sid); },
    toast: toast,

    _send: function (item) {
      var self = this;
      if (!Core.connected) return Promise.reject(new BoothError('offline', '인터넷 끊김'));
      return Core.submit(item.game, item.sid, item.score, { claimAt: item.claimAt, by: self._by, timeout: 15000 })
        .then(function (r) { self._pending('remove', item); return r; });
    },
    _pendingKey: function () { return 'booth_pending_' + this.gameId; },
    _pending: function (op, item) {
      var key = this._pendingKey(), list = [];
      try { list = JSON.parse(localStorage.getItem(key)) || []; } catch (e) {}
      if (op === 'add') list.push(item);
      if (op === 'remove') list = list.filter(function (x) { return !(x.sid === item.sid && x.t === item.t); });
      try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) {}
      return list;
    },
    _flushing: false,
    _flushPending: function () {
      var self = this;
      if (this._flushing) return;
      var list = this._pending('list');
      if (!list.length) return;
      this._flushing = true;
      var chain = Promise.resolve();
      list.forEach(function (item) {
        chain = chain.then(function () {
          return self._send(item).then(function (r) {
            toast(item.sid + (r.ok ? ' · 미전송 점수 ' + r.score + '점 저장됐어요' : ' · ' + r.msg), !r.ok, 4000);
          }, function () {});
        });
      });
      chain.then(function () { self._flushing = false; });
    }
  };

  global.BoothCore = Core;
  global.BoothSDK = SDK;
})(window);
