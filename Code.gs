/*************************************************************
 * Portal 2130 · 베타 웹 연동 백엔드 (Google Apps Script)
 *
 * 구글 시트 「Portal 1130」 → 확장 프로그램 → Apps Script 에
 * 이 파일 내용을 그대로 붙여넣고 저장한 뒤,
 * 배포 → 새 배포 → 웹 앱 / 실행 계정 "나" / 액세스 "모든 사용자" 로 배포하면
 * https://script.google.com/macros/s/..../exec 주소가 나옵니다.
 * 그 주소를 웹페이지 뒤에 ?api=주소 로 붙이면 실시간 연동됩니다.
 *
 * 읽는 탭 : 명단, 행복롤랭크, 포지션별승률, 일정확인
 * 쓰는 탭 : 베타_설정(날짜/시간), 베타_신청(참가·용병), 베타_MVP(투표·코멘트)
 *           - 없으면 첫 실행 때 자동으로 만들어집니다.
 *************************************************************/

var SPREADSHEET_ID = '1uJwxLioswABmEREqkfixQT3uGy7pQ04wFqD8MZfxmjc';
var TZ = 'Asia/Seoul';
var MAX_PLAYERS = 10;      // 확정 인원
var STATE_TTL = 15;        // 상태 캐시(초) - 여러 명이 동시에 열어도 시트 읽기를 줄임
var POSITIONS = ['탑', '정글', '미드', '원딜', '서폿'];

var SH = {
  roster: '명단',
  rank: '행복롤랭크',
  pos: '포지션별승률',
  sched: '일정확인',
  cfg: '베타_설정',
  apply: '베타_신청',
  mvp: '베타_MVP',
  acct: '베타_계정'
};

var CFG_HEADERS = ['항목', '값'];
var APPLY_HEADERS = ['ID', '이름', '구분', '티어', '포지션', '상태', '신청시각'];
var MVP_HEADERS = ['날짜', '종류', '작성자ID', '작성자', '내용', '시각'];
var ACCT_HEADERS = ['카카오ID', '카카오닉네임', '회원이름', '소속', '연결시각'];

/*************************************************************
 * 웹 엔트리 포인트
 *************************************************************/

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = String(p.action || 'state');
  try {
    if (action === 'ping') {
      return jsonOut({ ok: true, pong: nowText() });
    }
    if (action === 'state') {
      var cached = readCache();
      if (cached) return jsonOut(cached);
      var st = buildState();
      writeCache(st);
      return jsonOut(st);
    }
    return jsonOut({ ok: false, error: '알 수 없는 action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: errText(err) });
  }
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut({ ok: false, error: '요청 본문(JSON)을 읽지 못했습니다' });
  }

  var action = String(body.action || '');
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    locked = lock.tryLock(15000);
  } catch (err) {
    locked = false;
  }
  if (!locked) {
    return jsonOut({ ok: false, error: '다른 사람이 저장 중입니다. 잠시 뒤 다시 눌러 주세요.' });
  }

  try {
    if (action === 'toggle_rsvp') toggleRsvp(body);
    else if (action === 'add_guest') addGuest(body);
    else if (action === 'remove_guest') removeGuest(body);
    else if (action === 'set_match') setMatch(body);
    else if (action === 'vote_mvp') voteMvp(body);
    else if (action === 'add_comment') addComment(body);
    else if (action === 'link_kakao') linkKakao(body);
    else if (action === 'unlink_kakao') unlinkKakao(body);
    else return jsonOut({ ok: false, error: '알 수 없는 action: ' + action });

    var st = buildState();
    writeCache(st);
    return jsonOut(st);
  } catch (err) {
    return jsonOut({ ok: false, error: errText(err) });
  } finally {
    try { lock.releaseLock(); } catch (err2) {}
  }
}

/*************************************************************
 * 상태 만들기
 *************************************************************/

function buildState() {
  ensureBetaSheets();
  var cfg = readConfig();
  var members = buildMembers();
  var apply = readApplyRows();
  var rs = normalizeRsvp(apply);
  var rsvp = [];
  var guests = [];
  for (var i = 0; i < rs.length; i++) {
    var r = rs[i];
    if (r.kind === '용병') {
      guests.push({ id: r.id, name: r.name, tier: r.tier || '-', pos: r.pos || '전 포지션', st: r.st, ts: r.ts });
    } else {
      rsvp.push({ name: r.name, st: r.st, ts: r.ts });
    }
  }
  return {
    ok: true,
    serverTime: nowText(),
    match: { date: cfg.date, time: cfg.time },
    members: members,
    rsvp: rsvp,
    guests: guests,
    mvp: readMvp(cfg.date),
    accounts: publicAccounts(readAccounts()),
    schedule: readSchedule(),
    maxPlayers: MAX_PLAYERS
  };
}

/* ---------- 명단 + 행복롤랭크 + 포지션별승률 → 회원 배열 ---------- */

function buildMembers() {
  var out = [];
  var byName = {};

  var roster = readSheetRows(SH.roster);
  if (roster) {
    var hi = headerRowIndex(roster.values);
    if (hi < 0) hi = 0;
    var h = roster.values[hi] || [];
    var cName = findCol(h, ['이름', '성명', 'name']);
    var cRiot = findCol(h, ['라이엇id', 'riot', 'riot id', '소환사명', 'riot id#']);
    var cTier = findCol(h, ['tier', '티어', '랭크']);
    var cMbti = findCol(h, ['mbti']);
    var cPos = findCol(h, ['주 포지션', '포지션', 'position']);
    var cTeam = findCol(h, ['팀', '소속', 'team']);

    for (var r = hi + 1; r < roster.values.length; r++) {
      var row = roster.values[r] || [];
      var n = str(row[cName]);
      if (!n) continue;
      var m = newMember(n);
      m.riot = str(row[cRiot]);
      m.tier = normalizeTier(row[cTier], str(row[cTier]));
      m.mbti = str(row[cMbti]);
      m.pos = str(row[cPos]);
      m.team = cTeam >= 0 ? str(row[cTeam]) : '';
      out.push(m);
      byName[n] = m;
    }
  }

  var rank = readSheetRows(SH.rank);
  if (rank) {
    var rhi = headerRowIndex(rank.values);
    if (rhi < 0) rhi = 0;
    var rh = rank.values[rhi] || [];
    var rName = findCol(rh, ['이름', 'name']);
    var rRank = findCol(rh, ['행복 롤 rank', '행복롤랭크', '순위', 'rank']);
    var rRiot = findCol(rh, ['라이엇id', 'riot']);
    var rG = findCol(rh, ['총 경기수', '경기수', 'games']);
    var rW = findCol(rh, ['승', '승리', 'win']);
    var rL = findCol(rh, ['패', '패배', 'loss']);
    var rPt = findCol(rh, ['point', '승점', '포인트']);
    var rKda = findCol(rh, ['내전 kda', 'kda']);
    var rDd = findCol(rh, [], ['죽돌이']);

    for (var i2 = rhi + 1; i2 < rank.values.length; i2++) {
      var rw = rank.values[i2] || [];
      var nm = str(rw[rName]);
      if (!nm) continue;
      var m2 = byName[nm];
      if (!m2) {                       // 명단에 없지만 랭크에만 있는 회원도 살림
        m2 = newMember(nm);
        m2.riot = str(rw[rRiot]);
        out.push(m2);
        byName[nm] = m2;
      }
      m2.rank = Math.round(num(rw[rRank])) || 0;
      m2.g = Math.round(num(rw[rG]));
      m2.w = Math.round(num(rw[rW]));
      m2.l = Math.round(num(rw[rL]));
      m2.pt = num(rw[rPt]);
      m2.kda = round2(num(rw[rKda]));
      m2.dd = num(rw[rDd]);
    }
  }

  var pos = readSheetRows(SH.pos);
  if (pos) {
    var phi = headerRowIndex(pos.values);
    if (phi < 0) phi = 0;
    var ph = pos.values[phi] || [];
    var pName = findCol(ph, ['이름', 'name']);
    var posCols = {};
    for (var p = 0; p < POSITIONS.length; p++) {
      posCols[POSITIONS[p]] = findCol(ph, [POSITIONS[p]]);
    }
    for (var i3 = phi + 1; i3 < pos.values.length; i3++) {
      var prow = pos.values[i3] || [];
      var pn = str(prow[pName]);
      if (!pn) continue;
      var pm = byName[pn];
      if (!pm) continue;
      var pw = {};
      for (var q = 0; q < POSITIONS.length; q++) {
        var key = POSITIONS[q];
        var ci = posCols[key];
        if (ci < 0) continue;
        var v = pct(prow[ci]);
        if (v !== null) pw[key] = v;
      }
      pm.pw = pw;
    }
  }

  /* 카카오로 새로 들어온 사람(소속 '게스트')은 명단에 없어도 보드에 함께 보이게 */
  var acct = readAccounts();
  for (var a = 0; a < acct.length; a++) {
    var acc = acct[a];
    if (!acc.member || acc.org !== '게스트') continue;
    if (byName[acc.member]) continue;
    var gm = newMember(acc.member);
    gm.team = '게스트';
    out.push(gm);
    byName[acc.member] = gm;
  }

  return out;
}

function newMember(name) {
  return {
    n: name, riot: '', tier: '-', mbti: '', pos: '', team: '',
    rank: 0, g: 0, w: 0, l: 0, pt: 0, kda: 0, dd: 0, pw: {}
  };
}

/* ---------- 베타_설정 ---------- */

function readConfig() {
  var out = { date: todayStr(), time: '21:30' };
  var sh = ensureSheet(SH.cfg, CFG_HEADERS);
  var last = sh.getLastRow();
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      var k = str(vals[i][0]);
      var v = vals[i][1];
      if (k === '날짜') out.date = dateStr(v) || out.date;
      else if (k === '시간') out.time = timeStr(v) || out.time;
    }
  }
  if (last < 2) {
    sh.getRange(2, 1, 1, 2).setValues([['날짜', out.date]]);
    sh.getRange(3, 1, 1, 2).setValues([['시간', out.time]]);
  }
  return out;
}

/**
 * 시트 시간대. 시트의 시간/날짜 셀은 「시트 시간대」로 해석되므로,
 * Date 값을 읽을 때는 TZ(서울)가 아니라 시트 시간대로 표시해야 어긋나지 않는다.
 * (시트 시간대가 America/Los_Angeles 이고 스크립트 시간대가 서울이면
 *  21:30 이 13:57 처럼 16시간 27분 밀려 보이던 원인)
 */
var SHEET_TZ_CACHE = '';
function sheetTimeZone() {
  if (SHEET_TZ_CACHE) return SHEET_TZ_CACHE;
  try {
    SHEET_TZ_CACHE = ss().getSpreadsheetTimeZone() || TZ;
  } catch (err) {
    SHEET_TZ_CACHE = TZ;
  }
  return SHEET_TZ_CACHE;
}

function setConfig(key, value) {
  var sh = ensureSheet(SH.cfg, CFG_HEADERS);
  var last = sh.getLastRow();
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (str(vals[i][0]) === key) {
        sh.getRange(i + 2, 2).setValue(value);
        return;
      }
    }
  }
  sh.appendRow([key, value]);
}

/* ---------- 베타_신청 ---------- */

function readApplyRows() {
  var sh = ensureSheet(SH.apply, APPLY_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 7).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var row = vals[i];
    var name = str(row[1]);
    if (!name) continue;
    var req = str(row[5]).toLowerCase();
    out.push({
      row: i + 2,
      id: str(row[0]),
      name: name,
      kind: str(row[2]) === '용병' ? '용병' : '회원',
      tier: str(row[3]),
      pos: str(row[4]),
      req: (req === 'in' || req === 'wait') ? req : '',
      ts: num(row[6]) || 0
    });
  }
  return out;
}

function normalizeRsvp(rows) {
  var list = rows.filter(function(r) { return r.req === 'in' || r.req === 'wait'; });
  list.sort(function(a, b) {
    if (a.ts !== b.ts) return a.ts - b.ts;
    return a.row - b.row;
  });
  var confirmed = 0;
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    var st = 'wait';
    if (r.req === 'in' && confirmed < MAX_PLAYERS) {
      st = 'in';
      confirmed++;
    }
    out.push({ row: r.row, id: r.id, name: r.name, kind: r.kind, tier: r.tier, pos: r.pos, st: st, ts: r.ts });
  }
  return out;
}

function findApplyRow(sh, body) {
  var id = str(body.id);
  var name = str(body.name);
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  for (var i = 0; i < vals.length; i++) {
    var rowId = str(vals[i][0]);
    var rowName = str(vals[i][1]);
    var kind = str(vals[i][2]);
    if (id) {
      if (rowId === id) return i + 2;
    } else if (name && rowName === name && kind !== '용병') {
      return i + 2;
    }
  }
  return -1;
}

function toggleRsvp(body) {
  var sh = ensureSheet(SH.apply, APPLY_HEADERS);
  var st = str(body.st).toLowerCase();
  if (st !== 'in' && st !== 'wait' && st !== 'none') throw new Error('상태 값이 올바르지 않습니다: ' + st);
  var name = str(body.name);
  var id = str(body.id);
  if (!name && !id) throw new Error('이름이 없습니다');

  var rowNo = findApplyRow(sh, body);
  if (st === 'none') {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return;
  }
  var now = Date.now();
  if (rowNo > 0) {
    sh.getRange(rowNo, 6, 1, 2).setValues([[st, now]]);
    return;
  }
  if (!name) throw new Error('이름이 없습니다');
  var tier = '', pos = '';
  var apply = readApplyRows();
  for (var i = 0; i < apply.length; i++) {
    if (apply[i].name === name) { tier = apply[i].tier; pos = apply[i].pos; break; }
  }
  sh.appendRow([id || '', name, '회원', tier, pos, st, now]);
}

function addGuest(body) {
  var sh = ensureSheet(SH.apply, APPLY_HEADERS);
  var name = str(body.name).slice(0, 12);
  if (!name) throw new Error('용병 이름이 없습니다');
  var st = str(body.st).toLowerCase() === 'wait' ? 'wait' : 'in';
  var tier = str(body.tier) || '-';
  var pos = str(body.pos) || '전 포지션';
  var id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  sh.appendRow([id, name, '용병', tier, pos, st, Date.now()]);
}

function removeGuest(body) {
  var sh = ensureSheet(SH.apply, APPLY_HEADERS);
  var id = str(body.id);
  if (!id) throw new Error('용병 ID가 없습니다');
  var last = sh.getLastRow();
  if (last < 2) return;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (str(ids[i][0]) === id) { sh.deleteRow(i + 2); return; }
  }
}

/* ---------- 베타_계정 (카카오 로그인 ↔ 명단 이름) ---------- */

/**
 * 카카오 사용자 ID → 짧은 해시(8자). 시트에는 원본 ID 를 남기고,
 * 브라우저로 내려가는 state 에는 해시만 실어 남의 카카오 ID 를 공개하지 않는다.
 * index.html 의 kidHash 와 같은 식(양쪽이 같은 값을 만들어야 매칭됨).
 */
function kidHash(v) {
  var s = String(v == null ? '' : v);
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

function readAccounts() {
  var sh = ensureSheet(SH.acct, ACCT_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 5).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var kid = str(vals[i][0]);
    if (!kid) continue;
    out.push({
      row: i + 2,
      kid: kid,
      nick: str(vals[i][1]),
      member: str(vals[i][2]),
      org: str(vals[i][3]),
      at: num(vals[i][4])
    });
  }
  return out;
}

/** 화면용 공개 요약 — 카카오ID 대신 해시만 */
function publicAccounts(list) {
  return (list || []).map(function(a) {
    return { h: kidHash(a.kid), n: a.member, o: a.org, at: a.at };
  });
}

function linkKakao(body) {
  var sh = ensureSheet(SH.acct, ACCT_HEADERS);
  var kid = str(body.kid);
  if (!kid) throw new Error('카카오 ID가 없습니다');
  var member = str(body.member).slice(0, 20);
  if (!member) throw new Error('연결할 이름이 없습니다');
  var nick = str(body.nick).slice(0, 40);
  var org = str(body.org).slice(0, 20);
  var at = Date.now();

  var last = sh.getLastRow();
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 5).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (str(vals[i][0]) === kid) {
        sh.getRange(i + 2, 2, 1, 4).setValues([[nick, member, org, at]]);
        return;
      }
    }
  }
  sh.appendRow([kid, nick, member, org, at]);
}

function unlinkKakao(body) {
  var sh = ensureSheet(SH.acct, ACCT_HEADERS);
  var kid = str(body.kid);
  if (!kid) throw new Error('카카오 ID가 없습니다');
  var last = sh.getLastRow();
  if (last < 2) return;
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (str(vals[i][0]) === kid) { sh.deleteRow(i + 2); return; }
  }
}

/* ---------- 일정 ---------- */

function setMatch(body) {
  var date = str(body.date);
  var time = str(body.time);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) setConfig('날짜', date);
  if (time && /^\d{1,2}:\d{2}$/.test(time)) setConfig('시간', padTime(time));
}

/* ---------- 베타_MVP (투표 · 코멘트) ---------- */

function readMvp(date) {
  var sh = ensureSheet(SH.mvp, MVP_HEADERS);
  var last = sh.getLastRow();
  var out = { date: date, votes: [], comments: [] };
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, 6).getValues();
  for (var i = 0; i < vals.length; i++) {
    var row = vals[i];
    if ((dateStr(row[0]) || '') !== date) continue;
    var kind = str(row[1]);
    var vid = str(row[2]);
    var who = str(row[3]);
    var content = str(row[4]);
    var ts = num(row[5]);
    if (kind === '투표') {
      out.votes.push({ vid: vid, name: content, ts: ts });
    } else if (kind === '코멘트') {
      out.comments.push({ id: vid, who: who, text: content, at: ts });
    }
  }
  return out;
}

function findMvpRow(sh, date, kind, vid) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  for (var i = 0; i < vals.length; i++) {
    if ((dateStr(vals[i][0]) || '') === date && str(vals[i][1]) === kind && str(vals[i][2]) === vid) return i + 2;
  }
  return -1;
}

function voteMvp(body) {
  var sh = ensureSheet(SH.mvp, MVP_HEADERS);
  var vid = str(body.vid);
  if (!vid) throw new Error('투표자 ID가 없습니다');
  var date = dateStr(body.date) || readConfig().date;
  var name = str(body.name).slice(0, 12);
  var rowNo = findMvpRow(sh, date, '투표', vid);
  if (!name) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return;
  }
  if (rowNo > 0) sh.getRange(rowNo, 5, 1, 2).setValues([[name, Date.now()]]);
  else sh.appendRow([date, '투표', vid, '', name, Date.now()]);
}

function addComment(body) {
  var sh = ensureSheet(SH.mvp, MVP_HEADERS);
  var vid = str(body.vid);
  if (!vid) throw new Error('작성자 ID가 없습니다');
  var date = dateStr(body.date) || readConfig().date;
  var text = str(body.text).slice(0, 100);
  var who = str(body.who).slice(0, 10);
  var rowNo = findMvpRow(sh, date, '코멘트', vid);
  if (!text) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return;
  }
  if (rowNo > 0) sh.getRange(rowNo, 4, 1, 3).setValues([[who, text, Date.now()]]);
  else sh.appendRow([date, '코멘트', vid, who, text, Date.now()]);
}

/* ---------- 일정확인 탭(참고용으로 함께 내려줌) ---------- */

function readSchedule() {
  try {
    var sh = ss().getSheetByName(SH.sched);
    if (!sh) return [];
    var last = sh.getLastRow();
    if (last < 1) return [];
    var rows = Math.min(last, 12);
    var cols = Math.min(sh.getLastColumn(), 16);
    var vals = sh.getRange(1, 1, rows, cols).getValues();
    return vals.map(function(r) {
      return r.map(function(v) {
        return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : v;
      });
    });
  } catch (err) {
    return [];
  }
}

/*************************************************************
 * 시트 도우미
 *************************************************************/

function ss() {
  var active = null;
  try { active = SpreadsheetApp.getActiveSpreadsheet(); } catch (err) { active = null; }
  return active || SpreadsheetApp.openById(SPREADSHEET_ID);
}

function ensureSheet(name, headers) {
  var book = ss();
  var sh = book.getSheetByName(name);
  if (!sh) {
    sh = book.insertSheet(name);
    sh.setFrozenRows(1);
  }
  if (headers && sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sh;
}

function ensureBetaSheets() {
  ensureSheet(SH.cfg, CFG_HEADERS);
  ensureSheet(SH.apply, APPLY_HEADERS);
  ensureSheet(SH.mvp, MVP_HEADERS);
  ensureSheet(SH.acct, ACCT_HEADERS);
  readConfig();
}

/** 시트 편집기에서 한 번 실행하면 베타용 탭이 만들어집니다. */
function setupBetaSheets() {
  ensureBetaSheets();
  var st = buildState();
  Logger.log('회원 ' + st.members.length + '명 / 일정 ' + st.match.date + ' ' + st.match.time);
  Logger.log(JSON.stringify(st.mvp));
  return st;
}

function readSheetRows(name) {
  var sh = null;
  try { sh = ss().getSheetByName(name); } catch (err) { sh = null; }
  if (!sh) return null;
  var last = sh.getLastRow();
  if (last < 1) return { sh: sh, values: [] };
  var cols = Math.min(Math.max(sh.getLastColumn(), 1), 24);
  return { sh: sh, values: sh.getRange(1, 1, last, cols).getValues() };
}

function headerRowIndex(values) {
  var limit = Math.min(values.length, 8);
  for (var i = 0; i < limit; i++) {
    var row = values[i] || [];
    for (var j = 0; j < row.length; j++) {
      if (norm(row[j]) === '이름') return i;
    }
  }
  return -1;
}

function findCol(headerRow, aliases, containsAny) {
  var row = headerRow || [];
  for (var i = 0; i < row.length; i++) {
    var h = norm(row[i]);
    if (!h) continue;
    for (var j = 0; j < aliases.length; j++) {
      if (h === norm(aliases[j])) return i;
    }
  }
  if (containsAny && containsAny.length) {
    for (var k = 0; k < row.length; k++) {
      var h2 = norm(row[k]);
      if (!h2) continue;
      for (var m = 0; m < containsAny.length; m++) {
        if (h2.indexOf(norm(containsAny[m])) >= 0) return k;
      }
    }
  }
  return -1;
}

/*************************************************************
 * 값 변환
 *************************************************************/

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function readCache() {
  try {
    var v = CacheService.getScriptCache().get('p1130.state');
    if (!v) return null;
    var o = JSON.parse(v);
    return o && o.ok === true ? o : null;
  } catch (err) {
    return null;
  }
}

function writeCache(obj) {
  try {
    CacheService.getScriptCache().put('p1130.state', JSON.stringify(obj), STATE_TTL);
  } catch (err) {}
}

function errText(err) {
  if (!err) return 'unknown error';
  return String(err.message || err);
}

function str(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\u00a0/g, ' ').trim();
}

function norm(v) {
  return str(v).toLowerCase().replace(/\s+/g, ' ').replace(/[\s_]/g, '');
}

function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var s = String(v).replace(/[,\s]/g, '').replace(/%$/, '');
  var n = Number(s);
  return isFinite(n) ? n : 0;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/** '64%' · 0.64 · 64 → 0.64 / '-' · 빈값 → null */
function pct(v) {
  if (v === null || v === undefined) return null;
  var s = str(v);
  if (!s || s === '-' || s === '—') return null;
  var hasPct = s.indexOf('%') >= 0;
  var n = Number(s.replace(/[,\s%]/g, ''));
  if (!isFinite(n)) return null;
  if (hasPct || n > 1) n = n / 100;
  if (n < 0) n = 0;
  if (n > 1) n = 1;
  return Math.round(n * 10000) / 10000;
}

function normalizeTier(raw, text) {
  var t = str(text);
  if (!t) return '-';
  var up = t.toUpperCase();
  if (up === 'G~P' || up === 'G-P' || t === '골드~플래') return 'G~P';
  if (['M', 'D', 'E', 'P', 'G', 'S', 'B'].indexOf(up) >= 0) return up;
  if (t === '마스터') return 'M';
  if (t === '다이아' || t === '다이아몬드') return 'D';
  if (t === '에메랄드') return 'E';
  if (t === '플래티넘' || t === '플래') return 'P';
  if (t === '골드') return 'G';
  if (t === '실버') return 'S';
  if (t === '브론즈') return 'B';
  return t;
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function padTime(t) {
  var m = String(t).match(/^(\d{1,2}):(\d{2})/);
  if (!m) return String(t);
  return pad2(Number(m[1])) + ':' + m[2];
}

function todayStr() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function nowText() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

function dateStr(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return Utilities.formatDate(v, sheetTimeZone(), 'yyyy-MM-dd');
  var s = String(v).trim();
  var m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3]));
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (m) return m[3] + '-' + pad2(Number(m[1])) + '-' + pad2(Number(m[2]));
  return s;
}

function timeStr(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return Utilities.formatDate(v, sheetTimeZone(), 'HH:mm');
  if (typeof v === 'number' && v >= 0 && v < 1) {
    var mins = Math.round(v * 24 * 60);
    return pad2(Math.floor(mins / 60) % 24) + ':' + pad2(mins % 60);
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return pad2(Number(m[1])) + ':' + m[2];
  return s;
}
