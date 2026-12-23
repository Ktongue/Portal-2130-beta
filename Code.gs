/* 작성일시: 2026-12-24 07:20 (KST) */

/*************************************************************
 * Club 1130 · 베타 웹 연동 백엔드 (Google Apps Script)
 *
 * 구글 시트 「Portal 1130」 → 확장 프로그램 → Apps Script 에
 * 이 파일 내용을 그대로 붙여넣고 저장한 뒤,
 * 배포 → 새 배포 → 웹 앱 / 실행 계정 "나" / 액세스 "모든 사용자" 로 배포하면
 * https://script.google.com/macros/s/..../exec 주소가 나옵니다.
 * 그 주소를 웹페이지 뒤에 ?api=주소 로 붙이면 실시간 연동됩니다.
 *
 * 읽는 탭 : 명단, 행복롤랭크, 포지션별승률, 일정확인, 점심식사주문(메뉴판)
 * 쓰는 탭 : 베타_설정(날짜/시간), 베타_신청(참가·용병), 베타_MVP(투표·코멘트),
 *           베타_계정(카카오 연결), 베타_매치(여러 매치/벙개 목록), 베타_식사주문(점심 메뉴 주문)
 *           - 없으면 첫 실행 때 자동으로 만들어집니다.
 *
 * ■ 점심 식사 주문(2026-12-14)
 *   - 「점심식사주문」 탭 왼쪽 메뉴판(분류 | 메뉴명 | 가격)을 그대로 읽어 state.meal.menu 로 내려 줍니다.
 *     병합셀로 비어 있는 분류 칸은 직전 분류를 이어받습니다.
 *   - 주문은 「베타_식사주문」(매치ID | 이름 | 메뉴명 | 수량 | 단가 | 금액 | 수정시각 | 분류)에 쌓습니다.
 *     단가는 메뉴판 가격을 정본으로 씁니다(브라우저가 보낸 가격은 무시).
 *   - 팀당 예산 한도는 매치별로 저장합니다(베타_매치 「예산한도」 열, 기본 70,000원).
 *     마감 시각도 매치별(「식사마감」 열)로 저장하며 기본 11:35 입니다.
 *   - 화면은 오프라인 매치 중 11:00~13:00 에 시작하는 매치에서만 이 기능을 엽니다(프론트 판단).
 *
 * ■ 크리스마스 카드(2026-12-24)
 *   - 준혁 님만 보는 비공개 시트「크리스마스카드_2026」의 「카드」 탭(이름 | 라이엇ID | 보내기 | 제목 | 메시지 | 메모)을
 *     action=myChristmasCard 로 읽어, 로그인한 회원 본인 이름과 일치 + 보내기 Y + 메시지가 있는 행 딱 1건만 내려 줍니다.
 *   - 요청자 본인은 카카오 로그인 토큰(살아 있으면) → 카카오 사용자 ID, 또는 브라우저가 보낸 kid 를
 *     「베타_계정」의 카카오ID 와 대조해 회원 실명으로 확정합니다.
 *   - 다른 사람 행·목록은 절대 내려 보내지 않으며, 조건이 안 맞거나 시트를 못 읽어도 { ok:true, card:null } 로 조용히 끝냅니다.
 *   - 카드에는 실명 매칭(name)과 별개로 라이엇 닉네임(nick), 발신 표시 from: 'KTongue' 를 싣습니다.
 *
 * ■ 멀티 매치(2026-12-12)
 *   - 「베타_매치」 탭에 여러 매치(온라인·점심 오프내전 등)를 쌓고,
 *     「일정확인」 탭의 예정 행사(예: 12/23 점심 오프 모임)는 자동으로 매치 목록에 섞어 보여 줍니다.
 *   - 「베타_신청」·「베타_MVP」의 마지막 열 「매치ID」로 매치별 신청·투표를 구분합니다.
 *     매치ID 가 비어 있는 예전 행은 전부 기본 매치(id=base, 「베타_설정」의 날짜·시간)로 봅니다.
 *************************************************************/

// 2026-12-12 멀티 매치 확장
var SPREADSHEET_ID = '1uJwxLioswABmEREqkfixQT3uGy7pQ04wFqD8MZfxmjc';
var CHRISTMAS_CARD_SHEET_ID = '1BH2UBbhYwXj9yZbdyv2wC-oQSaa6vhYjPaQha69QQyk';  // 비공개 시트「크리스마스카드_2026」(준혁 님 전용)
var CHRISTMAS_CARD_TAB = '카드';
var CHRISTMAS_CARD_FROM = 'KTongue';   // 카드 발신 표시(라이엇 닉네임)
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
  acct: '베타_계정',
  matches: '베타_매치',
  meal: '점심식사주문',
  orders: '베타_식사주문',
  plan: "'27년계획",
  h2h: '상대별전적',
  likes: '베타_좋아요',
  noteJg: '정글수업',
  noteAd: '원딜과외'
};

var CFG_HEADERS = ['항목', '값'];
var APPLY_HEADERS = ['ID', '이름', '구분', '티어', '포지션', '상태', '신청시각', '매치ID'];
var MVP_HEADERS = ['날짜', '종류', '작성자ID', '작성자', '내용', '시각', '매치ID'];
var ACCT_HEADERS = ['카카오ID', '카카오닉네임', '회원이름', '소속', '연결시각'];
var MATCH_HEADERS = ['매치ID', '제목', '유형', '날짜', '시간', '장소메모', '상태', '생성시각', '예산한도', '식사마감'];
var LIKE_HEADERS = ['키', '작성자ID', '작성자', '시각'];
var BASE_MATCH_ID = 'base';                 // 「베타_설정」의 오늘 기본 매치
var MATCH_KINDS = ['벙개', '오프', '정기'];

/* 점심 식사 주문 */
var MEAL_HEADERS = ['매치ID', '이름', '메뉴명', '수량', '단가', '금액', '수정시각', '분류'];
var MEAL_BUDGET_DEFAULT = 70000;            // 팀당 예산 한도 기본값(원)
var MEAL_DEADLINE_DEFAULT = '11:35';        // 주문 마감 기본 시각(모임 당일)
var MEAL_FROM_MIN = 11 * 60;                // 식사 주문을 여는 시작 시각(11:00)
var MEAL_TO_MIN = 13 * 60;                  // 식사 주문을 여는 마지막 시작 시각(13:00)
var MEAL_MAX_QTY = 30;                      // 한 메뉴 최대 수량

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
    if (action === 'notes') {
      return jsonOut(readNotes());
    }
    if (action === 'myChristmasCard') {
      return jsonOut(myChristmasCard({ token: p.token || '', kid: p.kid || '' }));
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
    var createdId = '';
    if (action === 'toggle_rsvp') toggleRsvp(body);
    else if (action === 'add_guest') addGuest(body);
    else if (action === 'remove_guest') removeGuest(body);
    else if (action === 'set_match') setMatch(body);
    else if (action === 'create_match') createdId = createMatch(body);
    else if (action === 'close_match') setMatchStatus({ matchId: body.matchId, status: 'closed5' });
    else if (action === 'reopen_match') setMatchStatus({ matchId: body.matchId, status: 'open' });
    else if (action === 'set_match_status') setMatchStatus(body);
    else if (action === 'vote_mvp') voteMvp(body);
    else if (action === 'add_comment') addComment(body);
    else if (action === 'link_kakao') linkKakao(body);
    else if (action === 'unlink_kakao') unlinkKakao(body);
    else if (action === 'save_meal_order') saveMealOrder(body);
    else if (action === 'delete_meal_order') deleteMealOrder(body);
    else if (action === 'set_match_budget') setMealSetting(body, 'budget');
    else if (action === 'set_meal_deadline') setMealSetting(body, 'deadline');
    else if (action === 'toggle_like') toggleLike(body);
    else if (action === 'myChristmasCard') return jsonOut(myChristmasCard(body));
    else return jsonOut({ ok: false, error: '알 수 없는 action: ' + action });

    var st = buildState();
    if (createdId) st.createdMatchId = createdId;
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
  var matches = buildMatches(cfg);
  var apply = readApplyRows();
  var mvpRows = readMvpRows();
  var mealBoard = readMealBoard();
  var mealOrders = readMealOrders();
  var mealBudget = cfg.budgetLimit > 0 ? Math.round(cfg.budgetLimit)
                  : (mealBoard.budget > 0 ? Math.round(mealBoard.budget) : MEAL_BUDGET_DEFAULT);
  var mealDeadline = /^\d{1,2}:\d{2}$/.test(str(cfg.mealDeadline)) ? padTime(str(cfg.mealDeadline)) : MEAL_DEADLINE_DEFAULT;

  /* 매치별 예산 한도·식사 마감·노출 여부 */
  for (var mq = 0; mq < matches.length; mq++) {
    var mm0 = matches[mq];
    var ov = (cfg.ov && cfg.ov[mm0.id]) || {};
    if (!(mm0.budgetLimit > 0)) mm0.budgetLimit = num(ov['예산한도']) > 0 ? Math.round(num(ov['예산한도'])) : mealBudget;
    if (!mm0.mealDeadline) mm0.mealDeadline = str(ov['식사마감']) ? padTime(str(ov['식사마감'])) : mealDeadline;
    mm0.mealOn = mealOn(mm0);
  }

  /* 매치별 주문 묶음 — 지금 목록에 있는 매치만 싣습니다(응답·캐시 크기 유지) */
  var mealByMatch = {};
  for (var mo = 0; mo < matches.length; mo++) mealByMatch[matches[mo].id] = [];
  for (var oi = 0; oi < mealOrders.length; oi++) {
    var od = mealOrders[oi];
    if (!mealByMatch[od.matchId]) continue;
    mealByMatch[od.matchId].push({
      name: od.name, menu: od.menu, cat: od.cat, qty: od.qty,
      price: od.price, amount: od.amount, ts: od.ts
    });
  }
  var byMatch = {};
  var basePack = null;
  var todayCut = todayStartMs();

  for (var mi = 0; mi < matches.length; mi++) {
    var m = matches[mi];
    var rs = normalizeRsvp(apply.filter(function(r) {
      if (!sameMatch(r.matchId, m.id)) return false;
      /* 기본 방은 오늘 0시 이전에 들어온 신청(어제 방)을 오늘 방으로 끌고 오지 않는다 */
      if (m.id === BASE_MATCH_ID && r.ts && r.ts < todayCut) return false;
      return true;
    }), m.status === 'closed5' ? 5 : MAX_PLAYERS);
    var pack = { title: m.title, date: m.date, time: m.time, rsvp: [], guests: [] };
    var inN = 0, waitN = 0, guestIn = 0;
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i];
      if (r.kind === '용병') {
        pack.guests.push({ id: r.id, name: r.name, tier: r.tier || '-', pos: r.pos || '전 포지션', st: r.st, ts: r.ts });
        if (r.st === 'in') { inN++; guestIn++; } else waitN++;
      } else {
        pack.rsvp.push({ name: r.name, st: r.st, ts: r.ts });
        if (r.st === 'in') inN++; else waitN++;
      }
    }
    m.cnt = { in: inN, wait: waitN, guests: guestIn };
    m.mvpCount = 0;
    byMatch[m.id] = pack;
    if (m.id === BASE_MATCH_ID) basePack = pack;
  }

  for (var ai = 0; ai < matches.length; ai++) {
    var mk = byMatch[matches[ai].id];
    mk.mvp = mvpFor(matches[ai], mvpRows);
    matches[ai].mvpCount = mk.mvp.votes.length;
  }

  if (!basePack) basePack = { rsvp: [], guests: [], mvp: { date: cfg.date, votes: [], comments: [] } };
  return {
    ok: true,
    serverTime: nowText(),
    match: { date: cfg.date, time: cfg.time, id: BASE_MATCH_ID },
    matches: matches,
    defaultMatchId: BASE_MATCH_ID,
    members: members,
    rsvp: basePack.rsvp,
    guests: basePack.guests,
    mvp: basePack.mvp,
    byMatch: byMatch,
    accounts: publicAccounts(readAccounts()),
    schedule: readSchedule(),
    maxPlayers: MAX_PLAYERS,
    meal: {
      title: mealBoard.title,
      note: mealBoard.note,
      menu: mealBoard.menu,
      teams: mealBoard.teams,
      teamSize: mealBoard.teamSize || 5,
      budgetDefault: mealBudget,
      deadlineDefault: mealDeadline,
      byMatch: mealByMatch,
      sheet: SH.orders
    },
    plan: readPlan(),
    h2h: readH2h(),
    likes: readLikeCounts()
  };
}

/** 매치ID 비교: 빈 값은 기본 매치(base) */
function sameMatch(rowMatchId, matchId) {
  var a = str(rowMatchId) || BASE_MATCH_ID;
  var b = str(matchId) || BASE_MATCH_ID;
  return a === b;
}

function safeId(v) {
  var s = str(v).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  return s || BASE_MATCH_ID;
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

/* ---------- 2027 계획 (27년계획) ---------- */

function readPlan() {
  var tab = readSheetRows(SH.plan);
  if (!tab) tab = readSheetRows('27년계획');   /* 탭 이름이 앞 따옴표 없이 바뀐 경우 대비 */
  if (!tab) return null;
  var a = [], c = [];
  for (var i = 0; i < tab.values.length; i++) {
    var row = tab.values[i] || [];
    var av = str(row[0]);
    var cv = row.length > 2 ? str(row[2]) : '';
    if (av) a.push(av);
    if (cv) c.push(cv);
  }
  if (!a.length) return null;
  var months = [], lines = [];
  for (var j = 0; j < a.length; j++) {
    if (j < 2) continue;
    var mm = a[j].match(/^(\d{1,2})\s*월\s+(.+)$/);
    if (mm) months.push({ m: num(mm[1]), duo: mm[2] });
    else lines.push(a[j]);
  }
  return { title: a[0] || '', subtitle: a[1] || '', months: months, lines: lines, memos: c };
}

/* ---------- 상대별 전적 (상대별전적) ---------- */

function readH2h() {
  var sh = null;
  try { sh = ss().getSheetByName(SH.h2h); } catch (err) { sh = null; }
  if (!sh) return null;
  var last = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (last < 2 || lastCol < 2) return {};
  var vals = sh.getRange(1, 1, last, lastCol).getValues();
  var head = vals[0] || [];
  var names = [];
  for (var c = 1; c < head.length; c++) names.push(str(head[c]));
  var out = {};
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r] || [];
    var from = str(row[0]);
    if (!from) continue;
    var list = [];
    for (var cc = 1; cc < row.length; cc++) {
      var nm = names[cc - 1];
      if (!nm) continue;
      var m = str(row[cc]).match(/(\d+)\s*승\s*(\d+)\s*패/);
      if (!m) continue;
      var w = Number(m[1]), l = Number(m[2]);
      if (!(w + l > 0)) continue;
      list.push({ n: nm, w: w, l: l });
    }
    list.sort(function(x, y){ return (y.w + y.l) - (x.w + x.l) || (y.w - y.l) - (x.w - x.l) || (x.n < y.n ? -1 : x.n > y.n ? 1 : 0); });
    out[from] = list;
  }
  return out;
}

/* ---------- 좋아요 (베타_좋아요) ---------- */

function readLikeCounts() {
  var sh = ensureSheet(SH.likes, LIKE_HEADERS);
  var last = sh.getLastRow();
  var out = {};
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, 2).getValues();
  for (var i = 0; i < vals.length; i++) {
    var k = str(vals[i][0]);
    if (!k) continue;
    out[k] = (Number(out[k]) || 0) + 1;
  }
  return out;
}

function toggleLike(body) {
  var sh = ensureSheet(SH.likes, LIKE_HEADERS);
  ensureHeaderCols(sh, LIKE_HEADERS);
  var key = str(body.key).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  var vid = str(body.vid).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (!key) throw new Error('좋아요 대상이 없습니다');
  if (!vid) throw new Error('작성자 ID가 없습니다');
  var last = sh.getLastRow();
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (str(vals[i][0]) === key && str(vals[i][1]) === vid) {
        sh.deleteRow(i + 2);
        return;
      }
    }
  }
  sh.appendRow([key, vid, str(body.who).slice(0, 12), Date.now()]);
}

/* ---------- 수업 노트 (정글수업 · 원딜과외) ---------- */

function readNotes() {
  return {
    ok: true,
    serverTime: nowText(),
    notes: {
      jungle: readNoteTab(SH.noteJg, 'jungle'),
      ad: readNoteTab(SH.noteAd, 'ad')
    }
  };
}

function readNoteTab(name, kind) {
  var sh = null;
  try { sh = ss().getSheetByName(name); } catch (err) { sh = null; }
  if (!sh) return null;
  var last = sh.getLastRow();
  if (last < 1) return null;
  var vals = sh.getRange(1, 1, last, 1).getValues();
  var re = kind === 'ad' ? /^\s*Day\s*\d+/i : /^\s*\(?\s*\d+\s*일차/;
  var intro = [], days = [], cur = null;
  for (var i = 0; i < vals.length; i++) {
    var raw = String(vals[i][0] == null ? '' : vals[i][0]).replace(/\u00a0/g, ' ').replace(/\s+$/, '');
    var t = raw.replace(/^\s+/, '');
    if (!t) {
      if (cur) cur.lines.push('');
      else if (intro.length) intro.push('');
      continue;
    }
    if (re.test(t)) {
      cur = { t: t, lines: [] };
      days.push(cur);
      continue;
    }
    if (cur) cur.lines.push(raw);
    else intro.push(t);
  }
  for (var d = 0; d < days.length; d++) {
    var L = days[d].lines;
    while (L.length && !str(L[L.length - 1])) L.pop();
  }
  while (intro.length && !str(intro[intro.length - 1])) intro.pop();
  return { days: days, intro: intro };
}

/* ---------- 크리스마스 카드 (2026-12-24) ---------- */

/**
 * 로그인한 회원 본인의 크리스마스 카드 1건만 돌려준다.
 * 조건: 「카드」 탭에서 이름 일치 + 보내기 Y + 메시지 비어 있지 않음. 정확히 1건일 때만 card, 아니면 null.
 * 다른 사람의 행·목록은 어떤 경우에도 내려 보내지 않는다. 오류도 { ok:true, card:null } 로 조용히 끝낸다.
 */
function myChristmasCard(body) {
  try {
    var who = christmasMemberFor(body || {});
    if (!who) return { ok: true, card: null };
    return { ok: true, card: readChristmasCard(who) };
  } catch (err) {
    return { ok: true, card: null };
  }
}

/**
 * 요청자 본인 이름 — 카카오 토큰이 살아 있으면 토큰의 사용자 ID 를 쓰고(위조 불가),
 * 토큰이 없거나 만료됐으면 브라우저가 보낸 kid 를 「베타_계정」의 카카오ID 와 대조해 회원 실명을 확정한다.
 */
function christmasMemberFor(body) {
  var kid = str(body.kid);
  var tok = str(body.token);
  if (tok) {
    var fromTok = kakaoUserId(tok);
    if (fromTok) kid = fromTok;
  }
  if (!kid) return '';
  var accts = readAccounts();
  for (var i = accts.length - 1; i >= 0; i--) {
    if (str(accts[i].kid) === kid) return str(accts[i].member);
  }
  return '';
}

function kakaoUserId(token) {
  try {
    var res = UrlFetchApp.fetch('https://kapi.kakao.com/v2/user/me', {
      method: 'get',
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return '';
    var o = JSON.parse(res.getContentText() || '{}');
    return (o && o.id != null) ? String(o.id) : '';
  } catch (err) {
    return '';
  }
}

/** 라이엇ID 에서 태그(#...)·서버(/kr1)를 떼어 닉네임만 남김 (예: Soul Free#BES → Soul Free, 난오늘도술을마셔/kr1 → 난오늘도술을마셔) */
function riotNick(v) {
  var s = str(v);
  if (!s) return '';
  var cut = s.search(/[#\/]/);
  return (cut >= 0 ? s.slice(0, cut) : s).trim();
}

function readChristmasCard(name) {
  var target = norm(name);
  if (!target) return null;
  var sh = null;
  try {
    sh = SpreadsheetApp.openById(CHRISTMAS_CARD_SHEET_ID).getSheetByName(CHRISTMAS_CARD_TAB);
  } catch (err) {
    sh = null;
  }
  if (!sh) return null;
  var last = sh.getLastRow();
  if (last < 2) return null;
  var cols = Math.min(Math.max(sh.getLastColumn(), 6), 12);
  var vals = sh.getRange(1, 1, last, cols).getValues();
  var head = vals[0] || [];
  var cName = findCol(head, ['이름', '성명', '회원'], ['이름']);
  var cRiot = findCol(head, ['라이엇ID', '라이엇아이디', '라이엇', '닉네임', '게임ID'], ['라이엇']);
  var cSend = findCol(head, ['보내기', '발송', '전송'], ['보내기', '발송']);
  var cTitle = findCol(head, ['제목'], ['제목']);
  var cMsg = findCol(head, ['메시지', '내용', '본문'], ['메시지']);
  if (cName < 0 || cMsg < 0) return null;
  var hits = [];
  for (var i = 1; i < vals.length; i++) {
    var row = vals[i] || [];
    if (norm(row[cName]) !== target) continue;
    if (cSend >= 0 && str(row[cSend]).toUpperCase() !== 'Y') continue;
    var msg = String(row[cMsg] == null ? '' : row[cMsg]).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\s+$/, '');
    if (!str(msg)) continue;
    hits.push({
      name: str(row[cName]),
      nick: cRiot >= 0 ? riotNick(row[cRiot]) : '',
      title: cTitle >= 0 ? str(row[cTitle]) : '',
      message: msg
    });
  }
  if (hits.length !== 1) return null;
  var h = hits[0];
  var nick = h.nick || h.name;
  return {
    name: h.name,
    nick: nick,
    title: h.title || ('메리 크리스마스, ' + nick + ' 님! 🎄'),
    message: h.message,
    from: CHRISTMAS_CARD_FROM
  };
}

/* ---------- 베타_설정 ---------- */

function readConfig() {
  var out = { date: todayStr(), time: '21:30', title: '', kind: '', place: '', status: '', stale: false,
              budgetLimit: 0, mealDeadline: '', ov: {} };
  var sh = ensureSheet(SH.cfg, CFG_HEADERS);
  var last = sh.getLastRow();
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      var k = str(vals[i][0]);
      var v = vals[i][1];
      if (!k) continue;
      /* 매치별 설정: 「예산한도@매치ID」·「식사마감@매치ID」 — 시트 일정처럼 매치 행이 없는 경우에도 저장 */
      var at = k.indexOf('@');
      if (at > 0) {
        var mid = safeId(k.slice(at + 1));
        if (!out.ov[mid]) out.ov[mid] = {};
        out.ov[mid][k.slice(0, at)] = v;
        continue;
      }
      if (k === '날짜') out.date = dateStr(v) || out.date;
      else if (k === '시간') out.time = timeStr(v) || out.time;
      else if (k === '제목') out.title = str(v).slice(0, 30);
      else if (k === '유형') out.kind = str(v);
      else if (k === '장소') out.place = str(v).slice(0, 40);
      else if (k === '상태') out.status = str(v);
      else if (k === '예산한도' || k === '식사예산') out.budgetLimit = num(v);
      else if (k === '식사마감' || k === '식사마감시간') out.mealDeadline = timeStr(v);
    }
  }
  if (last < 2) {
    sh.getRange(2, 1, 1, 2).setValues([['날짜', out.date]]);
    sh.getRange(3, 1, 1, 2).setValues([['시간', out.time]]);
  }
  /* 기본 온라인 방 자동 리셋(2026-12-13): 날짜가 지난 방은 오늘 21:30 으로 되돌리고 마감도 풉니다.
     어제까지의 신청은 buildState 에서 ts 로 걸러 오늘 방에 보이지 않습니다(행은 남겨 둠). */
  var today = todayStr();
  if (/^\d{4}-\d{2}-\d{2}$/.test(out.date) && out.date < today) {
    out.date = today;
    out.time = '21:30';
    out.stale = true;
    out.status = 'open';
    try {
      setConfig('날짜', out.date);
      setConfig('시간', out.time);
      setConfig('상태', 'open');
    } catch (err) {}
  }
  return out;
}

/** 오늘 0시(서울)의 epoch ms — 기본 방의 「어제까지 신청」을 가르는 기준 (서울은 DST 없음 = +09:00 고정) */
function todayStartMs() {
  return new Date(todayStr() + 'T00:00:00+09:00').getTime();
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
  ensureHeaderCols(sh, APPLY_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var nc = Math.min(Math.max(sh.getLastColumn(), 7), APPLY_HEADERS.length);
  var vals = sh.getRange(2, 1, last - 1, nc).getValues();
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
      ts: num(row[6]) || 0,
      matchId: str(row[7])
    });
  }
  return out;
}

function normalizeRsvp(rows, cap) {
  var maxN = (typeof cap === 'number' && cap > 0) ? cap : MAX_PLAYERS;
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
    if (r.req === 'in' && confirmed < maxN) {
      st = 'in';
      confirmed++;
    }
    out.push({ row: r.row, id: r.id, name: r.name, kind: r.kind, tier: r.tier, pos: r.pos, st: st, ts: r.ts });
  }
  return out;
}

function findApplyRow(sh, body, matchId) {
  var id = str(body.id);
  var name = str(body.name);
  var want = safeId(matchId);
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var nc = Math.min(Math.max(sh.getLastColumn(), 3), APPLY_HEADERS.length);
  var vals = sh.getRange(2, 1, last - 1, nc).getValues();
  for (var i = 0; i < vals.length; i++) {
    var rowId = str(vals[i][0]);
    var rowName = str(vals[i][1]);
    var kind = str(vals[i][2]);
    var rowMatch = str(vals[i][7]) || BASE_MATCH_ID;
    if (rowMatch !== want) continue;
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
  ensureHeaderCols(sh, APPLY_HEADERS);
  var matchId = safeId(body.matchId);
  var st = str(body.st).toLowerCase();
  if (st !== 'in' && st !== 'wait' && st !== 'none') throw new Error('상태 값이 올바르지 않습니다: ' + st);
  var name = str(body.name);
  var id = str(body.id);
  if (!name && !id) throw new Error('이름이 없습니다');
  /* 5인 확정으로 마감된 방은 새 확정(in)을 받지 않고 대기로 세웁니다 */
  if (st === 'in' && matchStatusById(matchId) === 'closed5') st = 'wait';

  var rowNo = findApplyRow(sh, body, matchId);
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
  /* 기본 매치는 예전 형식(매치ID 빈칸)으로, 새 매치만 매치ID를 적습니다 */
  var tier = '', pos = '';
  var apply = readApplyRows();
  for (var i = 0; i < apply.length; i++) {
    if (apply[i].name === name) { tier = apply[i].tier; pos = apply[i].pos; break; }
  }
  var row = [id || '', name, '회원', tier, pos, st, now];
  if (matchId !== BASE_MATCH_ID) row.push(matchId);
  sh.appendRow(row);
}

function addGuest(body) {
  var sh = ensureSheet(SH.apply, APPLY_HEADERS);
  ensureHeaderCols(sh, APPLY_HEADERS);
  var matchId = safeId(body.matchId);
  var name = str(body.name).slice(0, 12);
  if (!name) throw new Error('용병 이름이 없습니다');
  var st = str(body.st).toLowerCase() === 'wait' ? 'wait' : 'in';
  /* 마감된 방에서 용병을 넣으면 대기로 */
  if (st === 'in' && matchStatusById(matchId) === 'closed5') st = 'wait';
  var tier = str(body.tier) || '-';
  var pos = str(body.pos) || '전 포지션';
  var id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  var row = [id, name, '용병', tier, pos, st, Date.now()];
  if (matchId !== BASE_MATCH_ID) row.push(matchId);
  sh.appendRow(row);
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

/* ---------- 일정 · 매치 ---------- */

/**
 * 기본 매치(base)의 날짜·시간은 「베타_설정」에, 새로 연 매치는 「베타_매치」 해당 행에 쓴다.
 * body.matchId 가 없거나 base 면 예전과 똑같이 「베타_설정」을 바꿉니다.
 */
function setMatch(body) {
  var id = safeId(body.matchId);
  var date = dateStr(body.date);
  var time = timeStr(body.time);
  var okDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  var okTime = /^\d{1,2}:\d{2}$/.test(time);
  if (id === BASE_MATCH_ID) {
    if (okDate) setConfig('날짜', date);
    if (okTime) setConfig('시간', padTime(time));
    return;
  }
  if (!okDate && !okTime) return;
  var sh = ensureSheet(SH.matches, MATCH_HEADERS);
  ensureHeaderCols(sh, MATCH_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (str(ids[i][0]) !== id) continue;
    if (okDate) sh.getRange(i + 2, 4).setValue(date);
    if (okTime) sh.getRange(i + 2, 5).setValue(padTime(time));
    return;
  }
}

/**
 * 매치 상태 저장 — 'closed5'(5인 확정 마감) / 'open'(다시 모집).
 * 기본 매치는 「베타_설정」의 「상태」 행, 새 매치는 「베타_매치」의 「상태」 열에 쓴다.
 */
function setMatchStatus(body) {
  var id = safeId(body.matchId);
  var st = normalizeMatchStatus(body.status);
  if (id === BASE_MATCH_ID) {
    setConfig('상태', st);
    return;
  }
  var sh = ensureSheet(SH.matches, MATCH_HEADERS);
  ensureHeaderCols(sh, MATCH_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (str(ids[i][0]) !== id) continue;
    sh.getRange(i + 2, 7).setValue(st);
    return;
  }
}

/** 매치ID 의 현재 상태 — 토글 시 마감 확인용 */
function matchStatusById(matchId) {
  var id = safeId(matchId);
  if (id === BASE_MATCH_ID) return normalizeMatchStatus(readConfig().status);
  var rows = [];
  try { rows = readMatchRows(); } catch (err) { rows = []; }
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].id === id) return normalizeMatchStatus(rows[i].status);
  }
  return 'open';
}

/** 새 매치(벙개·오프내전) 열기 — 누구나 가능 */
function createMatch(body) {
  var sh = ensureSheet(SH.matches, MATCH_HEADERS);
  ensureHeaderCols(sh, MATCH_HEADERS);
  var title = str(body.title).slice(0, 30);
  if (!title) throw new Error('매치 제목이 없습니다');
  var date = dateStr(body.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜 형식이 올바르지 않습니다: ' + str(body.date));
  var time = timeStr(body.time) || '21:30';
  if (!/^\d{1,2}:\d{2}$/.test(time)) throw new Error('시간 형식이 올바르지 않습니다: ' + str(body.time));
  var kind = normalizeKind(body.kind || body['유형']);
  var place = str(body.place).slice(0, 40);
  var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  sh.appendRow([id, title, kind, date, padTime(time), place, 'open', Date.now()]);
  return id;
}

function readMatchRows() {
  var sh = ensureSheet(SH.matches, MATCH_HEADERS);
  ensureHeaderCols(sh, MATCH_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var nc = Math.min(Math.max(sh.getLastColumn(), 1), MATCH_HEADERS.length);
  var vals = sh.getRange(2, 1, last - 1, nc).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i] || [];
    var id = str(r[0]);
    if (!id) continue;
    out.push({
      row: i + 2,
      id: id,
      title: str(r[1]).slice(0, 30),
      kind: normalizeKind(r[2]),
      date: dateStr(r[3]),
      time: timeStr(r[4]) || '21:30',
      place: str(r[5]).slice(0, 40),
      status: str(r[6]) || 'open',
      created: num(r[7]),
      budgetLimit: Math.round(num(r[8])),
      mealDeadline: timeStr(r[9])
    });
  }
  return out;
}

function normalizeKind(v) {
  var s = str(v);
  for (var i = 0; i < MATCH_KINDS.length; i++) {
    if (s === MATCH_KINDS[i]) return s;
  }
  if (s.indexOf('오프') >= 0) return '오프';
  if (s.indexOf('정기') >= 0) return '정기';
  return '벙개';
}

function kindTitle(kind) {
  if (kind === '오프') return '오프 내전';
  if (kind === '정기') return '정기 내전';
  return '온라인';
}

function baseMatch(cfg) {
  var date = cfg.date || todayStr();
  var time = cfg.time || '21:30';
  var kind = normalizeKind(cfg.kind || '벙개');
  var title = str(cfg.title) || kindTitle(kind);
  return {
    id: BASE_MATCH_ID, title: title, kind: kind, date: date, time: time,
    place: str(cfg.place), status: normalizeMatchStatus(cfg.status), created: 0,
    source: 'base', editable: true, isDefault: true,
    budgetLimit: num(cfg.budgetLimit) > 0 ? Math.round(num(cfg.budgetLimit)) : 0,
    mealDeadline: str(cfg.mealDeadline) ? padTime(str(cfg.mealDeadline)) : ''
  };
}

/** 매치 상태: 'closed5'(5인 확정 마감) 아니면 'open' */
function normalizeMatchStatus(v) {
  var s = str(v).toLowerCase();
  return s === 'closed5' ? 'closed5' : 'open';
}

/** 기본 매치 + 「베타_매치」 + 「일정확인」 행사를 날짜·시간 순으로 합칩니다. */
function buildMatches(cfg) {
  var list = [];
  var seen = {};
  var base = baseMatch(cfg);
  list.push(base);
  seen[base.id] = 1;

  var rows = [];
  try { rows = readMatchRows(); } catch (err) { rows = []; }
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r.date || seen[r.id]) continue;
    if (r.status && str(r.status).toLowerCase() === 'closed') continue;
    seen[r.id] = 1;
    list.push({
      id: r.id, title: r.title || kindTitle(r.kind), kind: r.kind, date: r.date, time: r.time,
      place: r.place, status: normalizeMatchStatus(r.status), created: r.created, source: 'match', editable: true,
      budgetLimit: r.budgetLimit > 0 ? Math.round(r.budgetLimit) : 0,
      mealDeadline: r.mealDeadline || ''
    });
  }

  var evs = [];
  try { evs = readScheduleEvents(); } catch (err2) { evs = []; }
  for (var j = 0; j < evs.length; j++) {
    var e = evs[j];
    if (seen[e.id]) continue;
    var dup = false;
    var key = e.date + '|' + norm(e.title);
    for (var k = 0; k < list.length; k++) {
      if (list[k].date + '|' + norm(list[k].title) === key) { dup = true; break; }
    }
    if (dup) continue;
    seen[e.id] = 1;
    list.push({
      id: e.id, title: e.title, kind: e.kind, date: e.date, time: e.time, place: '',
      status: 'open', created: 0, source: 'schedule', editable: false,
      budgetLimit: 0, mealDeadline: ''
    });
  }

  list.sort(function(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.time !== b.time) return a.time < b.time ? -1 : 1;
    if (a.id === BASE_MATCH_ID) return -1;
    if (b.id === BASE_MATCH_ID) return 1;
    return 0;
  });
  return list;
}

function matchById(id) {
  var want = str(id);
  if (!want || want === BASE_MATCH_ID) return null;
  var rows = [];
  try { rows = readMatchRows(); } catch (err) { rows = []; }
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].id === want) return rows[i];
  }
  var evs = [];
  try { evs = readScheduleEvents(); } catch (err2) { evs = []; }
  for (var j = 0; j < evs.length; j++) {
    if (evs[j].id === want) return evs[j];
  }
  return null;
}

/* ---------- 베타_MVP (투표 · 코멘트) ---------- */

function readMvpRows() {
  var sh = ensureSheet(SH.mvp, MVP_HEADERS);
  ensureHeaderCols(sh, MVP_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var nc = Math.min(Math.max(sh.getLastColumn(), 6), MVP_HEADERS.length);
  var vals = sh.getRange(2, 1, last - 1, nc).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var row = vals[i] || [];
    out.push({
      row: i + 2,
      date: dateStr(row[0]) || '',
      kind: str(row[1]),
      vid: str(row[2]),
      who: str(row[3]),
      text: str(row[4]),
      ts: num(row[5]),
      matchId: str(row[6])
    });
  }
  return out;
}

/** 매치ID가 비어 있는 예전 행은 기본 매치의 「같은 날짜」 행에만 붙입니다. */
function mvpBelongs(row, m) {
  var mid = str(row.matchId);
  if (mid) return mid === m.id;
  return m.id === BASE_MATCH_ID && row.date === m.date;
}

function mvpFor(m, rows) {
  var out = { date: m.date, matchId: m.id, title: m.title, votes: [], comments: [] };
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!mvpBelongs(r, m)) continue;
    if (r.kind === '투표' && r.text) out.votes.push({ vid: r.vid, name: r.text, ts: r.ts });
    else if (r.kind === '코멘트' && r.text) out.comments.push({ id: r.vid, who: r.who, text: r.text, at: r.ts });
  }
  return out;
}

/** 기본 매치의 투표는 예전처럼 날짜로 구분합니다. */
function dateForMatch(matchId, bodyDate) {
  if (matchId === BASE_MATCH_ID) return dateStr(bodyDate) || readConfig().date;
  var m = matchById(matchId);
  return m && m.date ? m.date : (dateStr(bodyDate) || todayStr());
}

function findMvpRow(sh, date, kind, vid, matchId) {
  var want = matchId === BASE_MATCH_ID ? '' : matchId;
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var nc = Math.min(Math.max(sh.getLastColumn(), 3), MVP_HEADERS.length);
  var vals = sh.getRange(2, 1, last - 1, nc).getValues();
  for (var i = 0; i < vals.length; i++) {
    if ((dateStr(vals[i][0]) || '') !== date) continue;
    if (str(vals[i][1]) !== kind) continue;
    if (str(vals[i][2]) !== vid) continue;
    if (str(vals[i][6]) !== want) continue;
    return i + 2;
  }
  return -1;
}

function voteMvp(body) {
  var sh = ensureSheet(SH.mvp, MVP_HEADERS);
  ensureHeaderCols(sh, MVP_HEADERS);
  var vid = str(body.vid);
  if (!vid) throw new Error('투표자 ID가 없습니다');
  var matchId = safeId(body.matchId);
  var date = dateForMatch(matchId, body.date);
  var name = str(body.name).slice(0, 12);
  var rowNo = findMvpRow(sh, date, '투표', vid, matchId);
  if (!name) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return;
  }
  if (rowNo > 0) sh.getRange(rowNo, 5, 1, 2).setValues([[name, Date.now()]]);
  else sh.appendRow([date, '투표', vid, '', name, Date.now(), matchId === BASE_MATCH_ID ? '' : matchId]);
}

function addComment(body) {
  var sh = ensureSheet(SH.mvp, MVP_HEADERS);
  ensureHeaderCols(sh, MVP_HEADERS);
  var vid = str(body.vid);
  if (!vid) throw new Error('작성자 ID가 없습니다');
  var matchId = safeId(body.matchId);
  var date = dateForMatch(matchId, body.date);
  var text = str(body.text).slice(0, 100);
  var who = str(body.who).slice(0, 10);
  var rowNo = findMvpRow(sh, date, '코멘트', vid, matchId);
  if (!text) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return;
  }
  if (rowNo > 0) sh.getRange(rowNo, 4, 1, 3).setValues([[who, text, Date.now()]]);
  else sh.appendRow([date, '코멘트', vid, who, text, Date.now(), matchId === BASE_MATCH_ID ? '' : matchId]);
}

/*************************************************************
 * 점심 식사 주문 — 메뉴판 읽기 + 주문 저장(베타_식사주문)
 *
 * 「점심식사주문」 탭 구조(예: 2026-12-23 점심모임)
 *   1~4행 : 제목·안내문 (팀당 7만원 한도 / 모임 당일 오전 11:35 까지..)
 *   6행   : 팀 이름 (A팀 · B팀 — 병합셀)
 *   7행   : 분류 | 메뉴명 | 가격 | 개수소계 | 금액소계 | 이름들 …  ← 팀마다 같은 머리글이 반복
 *   8행~   : 메뉴 (분류 칸은 병합셀로 비어 있고, 직전 분류를 이어받음)
 *************************************************************/

/** 오프라인 매치 중 11:00~13:00 에 시작하는 매치만 식사 주문 대상 */
function mealOn(m) {
  if (!m || str(m.kind) !== '오프') return false;
  var p = String(m.time || '').split(':');
  var mins = Number(p[0]) * 60 + Number(p[1] || 0);
  if (!isFinite(mins) || p.length < 2) return false;
  return mins >= MEAL_FROM_MIN && mins <= MEAL_TO_MIN;
}

/** 메뉴판·팀 구획 읽기 — 탭이 없거나 형식이 다르면 빈 배열로 조용히 돌아간다 */
function readMealBoard() {
  var out = { title: '점심 식사 주문', note: '', budget: 0, menu: [], teams: [], teamSize: 0 };
  var sh = null;
  try { sh = ss().getSheetByName(SH.meal); } catch (err) { sh = null; }
  if (!sh) return out;
  var last = sh.getLastRow();
  if (last < 2) return out;
  var nrows = Math.min(last, 400);
  var ncols = Math.min(Math.max(sh.getLastColumn(), 3), 24);
  var vals = sh.getRange(1, 1, nrows, ncols).getValues();
  if (!vals || !vals.length) return out;

  /* 1) 머리글 행 — '메뉴명' 이 있는 첫 행 */
  var hr = -1;
  for (var r = 0; r < Math.min(vals.length, 30) && hr < 0; r++) {
    var row = vals[r] || [];
    for (var c = 1; c < row.length; c++) {
      if (norm(row[c]) === '메뉴명') { hr = r; break; }
    }
  }
  if (hr < 0) return out;
  var head = vals[hr] || [];

  /* 2) 제목·안내문 (머리글 위 A열) → 제목 / 팀당 예산 */
  var lines = [];
  for (var t = 0; t < hr; t++) {
    var s = str((vals[t] || [])[0]);
    if (s) lines.push(s);
  }
  if (lines.length) out.title = lines[0].slice(0, 40);
  out.note = lines.slice(1).join(' · ').slice(0, 120);
  for (var b = 0; b < lines.length; b++) {
    var bm = lines[b].match(/팀당\s*([\d,]+)\s*(만)?\s*원/);
    if (!bm) continue;
    var bv = num(bm[1]);
    if (bm[2]) bv = bv * 10000;
    if (bv > 0) { out.budget = Math.round(bv); break; }
  }

  /* 3) 팀 구획 — 머리글 행의 '분류' 칸 수가 팀 수, 팀 이름은 위 행의 '…팀' 칸 */
  var blocks = [];
  for (var bc = 0; bc < head.length; bc++) if (norm(head[bc]) === '분류') blocks.push(bc);
  var labels = [];
  for (var lr = 0; lr < hr; lr++) {
    var lrow = vals[lr] || [];
    for (var lc = 0; lc < lrow.length; lc++) {
      var lab = str(lrow[lc]);
      if (lab && /팀$/.test(lab) && lab.length <= 12) labels.push({ col: lc, name: lab });
    }
  }
  for (var bi = 0; bi < blocks.length; bi++) {
    var start = blocks[bi];
    var end = (bi + 1 < blocks.length) ? blocks[bi + 1] : head.length;
    var bestCol = -1, tname = '';
    for (var li = 0; li < labels.length; li++) {
      if (labels[li].col <= start && labels[li].col > bestCol) { bestCol = labels[li].col; tname = labels[li].name; }
    }
    if (!tname) tname = '팀 ' + (bi + 1);
    var members = [];
    for (var mc = start + 5; mc < end; mc++) {
      var nm0 = str(head[mc]);
      if (!nm0 || /소계|가격|메뉴명|분류/.test(nm0)) continue;
      members.push({ n: nm0.replace(/\*+/g, '').trim().slice(0, 20), lead: nm0.charAt(nm0.length - 1) === '*' });
    }
    out.teams.push({ name: tname.slice(0, 10), members: members });
    if (members.length > out.teamSize) out.teamSize = members.length;
  }

  /* 4) 메뉴 — 첫 번째(왼쪽) 팀 메뉴판만 읽는다. 빈 분류 칸은 직전 분류를 이어받음 */
  var base = blocks.length ? blocks[0] : 0;
  var cat = '';
  for (var r2 = hr + 1; r2 < vals.length; r2++) {
    var rw = vals[r2] || [];
    var c0 = str(rw[base]);
    if (c0) cat = c0.slice(0, 20);
    var name = str(rw[base + 1]);
    var price = num(rw[base + 2]);
    if (!name || !(price > 0)) continue;
    if (/^(합계|총계|소계)/.test(name)) continue;
    out.menu.push({ cat: cat || '메뉴', name: name.slice(0, 40), price: Math.round(price) });
  }
  if (!out.teamSize) out.teamSize = 5;
  return out;
}

/** 주문 행 읽기 */
function readMealOrders() {
  var sh = ensureSheet(SH.orders, MEAL_HEADERS);
  ensureHeaderCols(sh, MEAL_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, MEAL_HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i] || [];
    var name = str(r[1]);
    var menu = str(r[2]);
    var qty = Math.round(num(r[3]));
    if (!name || !menu || !(qty > 0)) continue;
    var price = Math.round(num(r[4]));
    var amount = Math.round(num(r[5])) || price * qty;
    out.push({
      row: i + 2,
      matchId: str(r[0]) || BASE_MATCH_ID,
      name: name, menu: menu, qty: qty, price: price, amount: amount,
      ts: num(r[6]), cat: str(r[7])
    });
  }
  return out;
}

function findMealRow(sh, matchId, name, menu) {
  var want = safeId(matchId);
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  for (var i = 0; i < vals.length; i++) {
    var mid = str(vals[i][0]) || BASE_MATCH_ID;
    if (mid !== want) continue;
    if (str(vals[i][1]) !== name) continue;
    if (str(vals[i][2]) !== menu) continue;
    return i + 2;
  }
  return -1;
}

/** 메뉴판에서 가격 찾기 — 단가의 정본 */
function mealMenuHit(menuName, cat) {
  var board = readMealBoard();
  var menu = str(menuName);
  var wantCat = str(cat);
  for (var i = 0; i < board.menu.length; i++) {
    var it = board.menu[i];
    if (it.name !== menu) continue;
    if (wantCat && it.cat !== wantCat) continue;
    return it;
  }
  return null;
}

/** 주문 저장 — 같은 사람·같은 메뉴는 한 행을 갱신, 수량 0 이면 삭제 */
function saveMealOrder(body) {
  var matchId = safeId(body.matchId);
  var name = str(body.name).slice(0, 20);
  if (!name) throw new Error('이름이 없습니다');
  var menu = str(body.menu);
  if (!menu) throw new Error('메뉴가 없습니다');
  var hit = mealMenuHit(menu, body.cat);
  if (!hit) throw new Error('메뉴판에 없는 메뉴입니다: ' + menu);
  var qty = Math.floor(num(body.qty));
  if (!isFinite(qty) || qty < 0) qty = 0;
  if (qty > MEAL_MAX_QTY) qty = MEAL_MAX_QTY;

  var sh = ensureSheet(SH.orders, MEAL_HEADERS);
  ensureHeaderCols(sh, MEAL_HEADERS);
  var rowNo = findMealRow(sh, matchId, name, hit.name);
  if (qty === 0) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return;
  }
  var amount = hit.price * qty;
  if (rowNo > 0) {
    sh.getRange(rowNo, 4, 1, 5).setValues([[qty, hit.price, amount, Date.now(), hit.cat]]);
    return;
  }
  sh.appendRow([matchId === BASE_MATCH_ID ? '' : matchId, name, hit.name, qty, hit.price, amount, Date.now(), hit.cat]);
}

/** 주문 삭제 — 메뉴를 비우면 그 사람의 주문을 모두 지웁니다 */
function deleteMealOrder(body) {
  var matchId = safeId(body.matchId);
  var name = str(body.name).slice(0, 20);
  if (!name) throw new Error('이름이 없습니다');
  var menu = str(body.menu);
  var sh = ensureSheet(SH.orders, MEAL_HEADERS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    var mid = str(vals[i][0]) || BASE_MATCH_ID;
    if (mid !== matchId) continue;
    if (str(vals[i][1]) !== name) continue;
    if (menu && str(vals[i][2]) !== menu) continue;
    sh.deleteRow(i + 2);
  }
}

/** 예산 한도·마감 시각 저장 — 매치 행이 있으면 그 행에, 없으면 「베타_설정」에 매치ID 로 */
function setMealSetting(body, kind) {
  var id = safeId(body.matchId);
  var key = kind === 'deadline' ? '식사마감' : '예산한도';
  var value;
  if (kind === 'deadline') {
    var t = timeStr(body.deadline);
    if (!/^\d{1,2}:\d{2}$/.test(t)) throw new Error('마감 시각 형식이 올바르지 않습니다: ' + str(body.deadline));
    value = padTime(t);
  } else {
    var v = Math.round(num(body.budgetLimit));
    if (!isFinite(v) || v < 0) throw new Error('예산은 0원 이상의 숫자로 넣어 주세요');
    if (v > 5000000) v = 5000000;
    value = v;
  }

  if (id === BASE_MATCH_ID) {
    setConfig(key, value);
    return;
  }
  var sh = ensureSheet(SH.matches, MATCH_HEADERS);
  ensureHeaderCols(sh, MATCH_HEADERS);
  var last = sh.getLastRow();
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (str(ids[i][0]) !== id) continue;
      sh.getRange(i + 2, kind === 'deadline' ? 10 : 9).setValue(value);
      return;
    }
  }
  /* 「일정확인」에서 온 매치처럼 행이 없으면 「베타_설정」에 매치ID 키로 저장 */
  setConfig(key + '@' + id, value);
}

/*************************************************************
 * 일정확인 탭: 팀 × 날짜 참석 격자
 *   - 2행이 날짜 머리글('23일(수)'), 그 위 행의 '12월' 칠이 그 달의 첫 열입니다.
 *   - 칸에 O·on·off·x 처럼 참석 표시가 아닌 글자(예: '점심\n오프\n모임')가 있으면
 *     그 날짜의 행사로 보고 매치 목록에 올립니다.
 *************************************************************/

var SCHED_EVENT_RE = /모임|오프|내전|번개|벙개|회식|행사|리그|결승|정기|친선|연합|MT/i;
var SCHED_SKIP_RE = /^(o|x|p|on|off|on\/off|on\?|off\?|\*|△|○|-|\d+)$/i;

function readScheduleEvents() {
  var sh = null;
  try { sh = ss().getSheetByName(SH.sched); } catch (err) { sh = null; }
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var nrows = Math.min(last, 60);
  var ncols = Math.min(sh.getLastColumn(), 60);
  if (ncols < 3) return [];
  var vals = sh.getRange(1, 1, nrows, ncols).getValues();

  /* 1) 날짜 머리글 행 찾기 */
  var hdrRow = -1, best = 0;
  for (var r = 0; r < Math.min(vals.length, 6); r++) {
    var line = vals[r] || [], n = 0;
    for (var c = 0; c < line.length; c++) if (dayOf(line[c])) n++;
    if (n >= 2 && n > best) { best = n; hdrRow = r; }
  }
  if (hdrRow < 0) return [];
  var hdr = vals[hdrRow] || [];

  /* 2) 머리글 위 행의 'N월' 칸 → 열별 월 */
  var months = [];
  for (var mr = 0; mr < hdrRow; mr++) {
    var mline = vals[mr] || [];
    for (var mc = 0; mc < mline.length; mc++) {
      var mm = str(mline[mc]).match(/^(\d{1,2})\s*월$/);
      if (mm) months.push({ col: mc, month: Number(mm[1]) });
    }
  }

  var today = todayStr();
  var todayYear = Number(today.slice(0, 4));
  var todayMonth = Number(today.slice(5, 7));
  var limit = addDays(today, 180);
  var out = [], seen = {};

  for (var rr = hdrRow + 1; rr < vals.length; rr++) {
    var row = vals[rr] || [];
    for (var cc = 0; cc < row.length; cc++) {
      var raw = str(row[cc]);
      if (raw.length < 2) continue;
      if (SCHED_SKIP_RE.test(raw)) continue;
      if (dayOf(row[cc])) continue;
      if (!SCHED_EVENT_RE.test(raw)) continue;
      var day = dayOf(hdr[cc]);
      if (!day) continue;
      var mon = monthAt(months, cc) || todayMonth;
      var year = todayYear;
      if (mon - todayMonth > 6) year -= 1;
      else if (todayMonth - mon > 6) year += 1;
      var ymd = year + '-' + pad2(mon) + '-' + pad2(day);
      if (ymd < today || ymd > limit) continue;
      var title = cleanEventTitle(raw);
      if (!title) continue;
      var dupKey = ymd + '|' + norm(title);
      if (seen[dupKey]) continue;
      seen[dupKey] = 1;
      var sameDay = 0;
      for (var q = 0; q < out.length; q++) if (out[q].date === ymd) sameDay++;
      var kind = /오프/.test(title) ? '오프' : (/번개|벙개/.test(title) ? '벙개' : '정기');
      var time = '21:30';
      if (/점심/.test(title)) time = '12:00';
      else if (/저녁/.test(title)) time = '19:00';
      else if (/아침/.test(title)) time = '09:00';
      out.push({
        id: 'sch-' + ymd.replace(/-/g, '') + (sameDay ? '-' + (sameDay + 1) : ''),
        date: ymd, title: title, kind: kind, time: time, place: '', status: 'open', created: 0
      });
    }
  }
  return out;
}

function cleanEventTitle(v) {
  return str(v).replace(/\s+/g, ' ').slice(0, 30);
}

/** '23일(수)' · '23일' · '12/23' → 23 */
function dayOf(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (v instanceof Date) {
    try { return Number(Utilities.formatDate(v, sheetTimeZone(), 'd')); } catch (err) { return 0; }
  }
  var s = str(v);
  var m = s.match(/^(\d{1,2})\s*일/);
  if (m) return Number(m[1]);
  m = s.match(/^(\d{1,2})[\/.]\d{1,2}$/);
  if (m) return Number(m[1]);
  return 0;
}

function monthAt(months, col) {
  var found = 0, at = -1;
  for (var i = 0; i < months.length; i++) {
    if (months[i].col <= col && months[i].col > at) { at = months[i].col; found = months[i].month; }
  }
  return found;
}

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

/** 이미 있던 탭에 새 열(예: 매치ID)이 추가됐을 때 머리글만 빠짐없이 채웁니다. */
function ensureHeaderCols(sh, headers) {
  if (!sh || !headers || !headers.length) return;
  var cur;
  try { cur = sh.getRange(1, 1, 1, headers.length).getValues()[0]; } catch (err) { return; }
  for (var i = 0; i < headers.length; i++) {
    if (str(cur[i])) continue;
    if (!str(headers[i])) continue;
    try { sh.getRange(1, i + 1).setValue(headers[i]); } catch (err2) {}
  }
}

function ensureBetaSheets() {
  ensureSheet(SH.cfg, CFG_HEADERS);
  ensureSheet(SH.apply, APPLY_HEADERS);
  ensureSheet(SH.mvp, MVP_HEADERS);
  ensureSheet(SH.acct, ACCT_HEADERS);
  ensureSheet(SH.matches, MATCH_HEADERS);
  ensureSheet(SH.orders, MEAL_HEADERS);
  ensureSheet(SH.likes, LIKE_HEADERS);
  ensureHeaderCols(ensureSheet(SH.apply, APPLY_HEADERS), APPLY_HEADERS);
  ensureHeaderCols(ensureSheet(SH.mvp, MVP_HEADERS), MVP_HEADERS);
  ensureHeaderCols(ensureSheet(SH.matches, MATCH_HEADERS), MATCH_HEADERS);
  ensureHeaderCols(ensureSheet(SH.orders, MEAL_HEADERS), MEAL_HEADERS);
  ensureHeaderCols(ensureSheet(SH.likes, LIKE_HEADERS), LIKE_HEADERS);
  readConfig();
}

/** 시트 편집기에서 한 번 실행하면 베타용 탭이 만들어집니다. */
function setupBetaSheets() {
  ensureBetaSheets();
  var st = buildState();
  Logger.log('회원 ' + st.members.length + '명 / 매치 ' + st.matches.length + '개');
  Logger.log('기본 매치 ' + st.match.date + ' ' + st.match.time);
  for (var i = 0; i < st.matches.length; i++) {
    var m = st.matches[i];
    Logger.log(' - ' + m.id + ' | ' + m.title + ' | ' + m.date + ' ' + m.time + ' | ' + m.source + ' | ' + m.cnt.in + '/' + MAX_PLAYERS);
  }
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

function addDays(ymd, n) {
  var p = String(ymd).split('-');
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function isWeekend(ymd) {
  var p = String(ymd).split('-');
  if (p.length < 3) return false;
  var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  var w = d.getDay();
  return w === 0 || w === 6;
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
