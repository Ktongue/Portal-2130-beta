/*************************************************************
 * Club 1130 · 「상대별전적」 계산 (Google Apps Script)
 *
 * 지난 기록이 덮어써져 다시 만들었습니다. 이 파일은 시트
 * 「Portal 1130」의  「상대별전적」 탭만 계산해서 채웁니다.
 * 다른 탭(명단·경기결과_Raw·행복롤랭크 …)은 읽기만 하고 건드리지 않습니다.
 *
 * ■ 설치
 *   1. 시트 「Portal 1130」 → 확장 프로그램 → Apps Script 를 엽니다.
 *   2. 파일 목록의 + (추가) → 스크립트 를 눌러 새 파일을 만들고 이름을
 *      RelativeRecord 로 바꿉니다. (Code.gs 는 그대로 두고 건드리지 않습니다)
 *   3. 이 파일 내용을 전부 붙여넣고 저장(Ctrl+S)합니다.
 *   4. 시트를 새로 고침하면 상단 메뉴에 「🎮 Club 1130」 이 생깁니다.
 *      → 「🎮 Club 1130 ▸ 상대별 전적 계산」 을 누르면 표가 다시 계산됩니다.
 *
 *   메뉴 없이 바로 실행하려면 편집기 위의 함수 선택에서
 *   updateRelativeRecords 를 고르고 ▶ 실행 하면 됩니다.
 *
 * ■ 계산 규칙 (기존 표와 똑같이 나오도록 원본을 역산해 확인한 규칙)
 *   - 「경기결과_Raw」 의 한 경기(같은 경기No.) 안에서,
 *     서로 다른 팀(한쪽 '승', 다른 쪽 '패')이면서 **같은 포지션**인 두 사람만
 *     맞라인 상대로 1경기로 셉니다. (표 아래 메모: "맞라인 상대로만 집계합니다")
 *   - 같은 팀끼리, 다른 포지션끼리, 포지션이 비어 있는 줄은 세지 않습니다.
 *   - 자유랭크 5인큐처럼 5명이 모두 같은 팀인 경기는 대결 상대가 없으므로
 *     자동으로 0으로 남습니다.
 *   - 경기 수는 경기No. 로 묶습니다. 경기No. 가 비어 있는 줄은 바로 앞 경기의
 *     이어지는 줄로 보되, 앞 경기가 이미 10명이면 새 경기로 봅니다.
 *   - 표시 형식은 `2승 1패`, 기록이 없으면 `-` 입니다.
 *
 * ■ 이 표의 읽는 방향 (중요)
 *   기존 표는 지금까지 **행 선수가 아니라 열 선수의 전적**이 적혀 있었습니다.
 *   예) 행 `고은산` · 열 `김탁훈` 칸의 `2승 0패` =
 *       "김탁훈이 고은산을 상대로 2승 0패" (2026-11-30 두 경기에서 김탁훈 탑 승 / 고은산 탑 패)
 *   그대로 옮겨 적으면 기존 값과 100% 같아지도록 이 관례를 그대로 재현했습니다.
 *   행 선수 본인 기준으로 바꾸고 싶으면 아래 REL_CFG.rowPlayerView 를 true 로
 *   바꾸면 표 전체가 좌우 대칭으로 뒤집혀 표시됩니다.
 *
 * ■ Code.gs 와 같은 프로젝트에 들어가므로
 *   전역 변수와 함수 이름은 모두 REL_ / REL_CFG 로 시작합니다(충돌 방지).
 *   예외는 시트 메뉴가 이름으로 부르는 onOpen·updateRelativeRecords 둘뿐이며,
 *   같은 프로젝트에 이 이름을 쓰는 함수가 또 있으면 안 됩니다.
 *************************************************************/

var REL_CFG = {
  rosterSheet: '명단',                 // 회원 이름(열 A)을 읽는 탭
  rawSheet: '경기결과_Raw',            // 경기 기록 탭
  targetSheet: '상대별전적',           // 결과를 쓰는 탭
  targetSheetAlt: '상대별 전적',       // 탭 이름에 띄어쓰기가 있는 경우
  cornerText: 'vs',                    // 표 왼쪽 위 칸 글자
  emptyMark: '-',                      // 기록이 없는 칸
  maxPlayersPerGame: 10,               // 한 경기 최대 인원(경기No. 빈칸 처리에만 사용)
  rowPlayerView: false,                // true = 행 선수 본인 기준 / false = 기존 표 그대로(열 선수 기준)
  menuName: '🎮 Club 1130',
  menuItem: '상대별 전적 계산'
};

/*************************************************************
 * 메뉴 (시트를 열거나 새로 고칠 때 자동 실행)
 *************************************************************/
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu(REL_CFG.menuName)
      .addItem(REL_CFG.menuItem, 'updateRelativeRecords')
      .addItem('상대별 전적 미리보기 (기록만)', 'REL_previewRelativeRecords')
      .addToUi();
  } catch (err) {
    // 웹앱·트리거처럼 화면(UI)이 없는 실행에서는 메뉴를 만들지 않습니다.
  }
}

/*************************************************************
 * 공개 함수
 *************************************************************/
function updateRelativeRecords() {
  var stats = REL_run_(true);
  try {
    SpreadsheetApp.getActiveSpreadsheet().toast(
      '회원 ' + stats.members + '명 · 경기 ' + stats.games + '경기 → 맞라인 ' + stats.matchups + '건 반영 (바뀐 칸 ' + stats.changes + ')',
      '상대별 전적', 8);
  } catch (err) {
    // 화면이 없는 실행(트리거 등)에서는 알림을 건너뜁니다.
  }
  return stats;
}

function REL_previewRelativeRecords() {
  return REL_run_(false);
}

/*************************************************************
 * 실행
 *************************************************************/
function REL_run_(write) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tgt = REL_sheet_(ss, [REL_CFG.targetSheet, REL_CFG.targetSheetAlt]);
  if (!tgt) {
    throw new Error('「' + REL_CFG.targetSheet + '」 탭을 찾지 못했습니다. 탭 이름을 확인해 주세요.');
  }

  var names = REL_readRoster_(ss);
  if (!names.length) {
    throw new Error('「' + REL_CFG.rosterSheet + '」 탭에서 회원 이름을 읽지 못했습니다.');
  }

  var games = REL_readGames_(ss);
  var calc = REL_compute_(names, games);

  var before = REL_readBlock_(tgt, names.length);
  var changes = REL_diff_(names, before, calc.rows);

  var stats = {
    members: names.length,
    games: games.length,
    matchedGames: calc.matchedGames,
    matchups: calc.matchups,
    filledCells: calc.filled,
    changes: changes.length,
    changedCells: changes.slice(0, 40),
    wrote: !!write
  };

  if (write) {
    REL_write_(tgt, names, calc.rows);
  }

  REL_log_(stats);
  return stats;
}

/*************************************************************
 * 읽기
 *************************************************************/
function REL_sheet_(ss, candidates) {
  for (var i = 0; i < candidates.length; i++) {
    var sh = ss.getSheetByName(candidates[i]);
    if (sh) return sh;
  }
  return null;
}

function REL_readRoster_(ss) {
  var sh = REL_sheet_(ss, [REL_CFG.rosterSheet, '명단']);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  var names = [];
  for (var i = 0; i < vals.length; i++) {
    var n = REL_text_(vals[i][0]);
    if (n && names.indexOf(n) < 0) names.push(n);
  }
  return names;
}

function REL_readGames_(ss) {
  var sh = REL_sheet_(ss, [REL_CFG.rawSheet, '경기결과_Raw']);
  if (!sh) throw new Error('「' + REL_CFG.rawSheet + '」 탭을 찾지 못했습니다.');

  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];

  var lastCol = sh.getLastColumn();
  if (lastCol < 1) lastCol = 10;
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var col = REL_columns_(head);

  var width = Math.max(col.game, col.name, col.pos, col.res);
  var vals = sh.getRange(2, 1, lastRow - 1, width).getValues();

  var games = [];
  var cur = null;
  for (var i = 0; i < vals.length; i++) {
    var row = vals[i];
    var name = REL_text_(row[col.name - 1]);
    if (!name) continue;                                  // 빈 줄
    var res = REL_result_(row[col.res - 1]);
    if (!res) continue;                                   // 승/패가 없으면 셀 수 없음
    var pos = REL_pos_(row[col.pos - 1]);
    var no = REL_text_(row[col.game - 1]);

    var sameGame = false;
    if (no) {
      sameGame = !!(cur && cur.no === no);
    } else if (cur && cur.players.length < REL_CFG.maxPlayersPerGame) {
      sameGame = true;                                    // 경기No. 빈칸 = 앞 경기의 이어지는 줄
    }
    if (!sameGame) {
      cur = { no: no || ('#' + (i + 2) + '행'), players: [] };
      games.push(cur);
    }
    cur.players.push({ name: name, pos: pos, res: res });
  }
  return games;
}

/**
 * 경기결과_Raw 머리글에서 필요한 열 위치(1부터 시작)를 찾습니다.
 * 머리글이 없거나 낯설면 A·C·D·E 열을 그대로 씁니다.
 */
function REL_columns_(head) {
  var found = { game: 0, name: 0, pos: 0, res: 0 };
  var gameH = ['경기no', '경기번호', '경기', 'game', 'gameno'];
  var nameH = ['이름', '선수', '선수명', '플레이어', 'name', 'player'];
  var posH = ['포지션', '라인', 'position', 'role'];
  var resH = ['결과', '승패', '전적', 'result', 'winloss'];

  for (var i = 0; i < head.length; i++) {
    var h = REL_text_(head[i]).toLowerCase().replace(/\s+/g, '').replace(/\.$/, '');
    if (!h) continue;
    if (!found.game && gameH.indexOf(h) >= 0) found.game = i + 1;
    else if (!found.name && nameH.indexOf(h) >= 0) found.name = i + 1;
    else if (!found.pos && posH.indexOf(h) >= 0) found.pos = i + 1;
    else if (!found.res && resH.indexOf(h) >= 0) found.res = i + 1;
  }

  if (!found.name) found.name = 3;
  if (!found.pos) found.pos = 4;
  if (!found.res) found.res = 5;
  if (!found.game) found.game = 1;
  return found;
}

/**
 * 상대별전적 탭의 지금 값을 읽어 옵니다(비교·미리보기용).
 * 돌려주는 값은 표 블록(1행 머리글 + 회원 행)의 2차원 배열입니다.
 */
function REL_readBlock_(sh, n) {
  var cols = n + 1;
  if (sh.getMaxColumns() < cols || sh.getLastRow() < 1) return [];
  var rows = Math.min(sh.getLastRow(), cols);
  if (rows < 1) return [];
  var width = Math.min(cols, sh.getMaxColumns());
  return sh.getRange(1, 1, rows, width).getValues();
}

/*************************************************************
 * 계산
 *************************************************************/
function REL_compute_(names, games) {
  var n = names.length;
  var index = {};
  for (var i = 0; i < n; i++) index[names[i]] = i;

  var wins = [];      // wins[행][열]  = 그 칸에 적히는 "승" 수
  var losses = [];    // losses[행][열] = 그 칸에 적히는 "패" 수
  for (var a = 0; a < n; a++) {
    wins.push(REL_zeros_(n));
    losses.push(REL_zeros_(n));
  }

  var matchedGames = 0;
  var matchups = 0;

  for (var g = 0; g < games.length; g++) {
    var players = REL_activePlayers_(games[g].players, index);
    var counted = false;

    for (var p = 0; p < players.length; p++) {
      for (var q = 0; q < players.length; q++) {
        if (p === q) continue;
        var R = players[p];                 // 행이 되는 선수
        var C = players[q];                 // 열이 되는 선수
        if (!R.pos || !C.pos) continue;
        if (R.pos !== C.pos) continue;      // 맞라인끼리만
        if (R.res === C.res) continue;      // 같은 팀은 대결이 아님
        if (R.res === 'loss' && C.res === 'win') {
          // 열 선수가 이긴 경기 → 그 칸의 "승"
          wins[index[R.name]][index[C.name]] += 1;
          counted = true;
        } else if (R.res === 'win' && C.res === 'loss') {
          // 행 선수가 이긴 경기 → 그 칸의 "패"
          losses[index[R.name]][index[C.name]] += 1;
          counted = true;
        }
      }
    }

    if (counted) {
      matchedGames += 1;
      matchups += REL_pairCount_(players);
    }
  }

  var rows = [];
  var filled = 0;
  for (var r = 0; r < n; r++) {
    var line = [names[r]];
    for (var c = 0; c < n; c++) {
      if (r === c) {
        line.push(REL_CFG.emptyMark);
        continue;
      }
      var w = wins[r][c];
      var l = losses[r][c];
      if (REL_CFG.rowPlayerView) {
        // 행 선수 본인 기준으로 볼 때는 승·패가 뒤집힙니다.
        var t = w; w = l; l = t;
      }
      if (w + l === 0) {
        line.push(REL_CFG.emptyMark);
      } else {
        line.push(w + '승 ' + l + '패');
        filled += 1;
      }
    }
    rows.push(line);
  }

  return { rows: rows, filled: filled, matchedGames: matchedGames, matchups: matchups };
}

/** 한 경기에서 회원만 남기고, 같은 이름이 두 번 적힌 경우 첫 줄만 씁니다. */
function REL_activePlayers_(players, index) {
  var seen = {};
  var out = [];
  for (var i = 0; i < players.length; i++) {
    var p = players[i];
    if (!(p.name in index)) continue;     // 명단에 없는 이름(용병·오타)은 건너뜀
    if (seen[p.name]) continue;
    seen[p.name] = true;
    out.push(p);
  }
  return out;
}

/** 한 경기에서 실제로 잡힌 (패자, 승자) 맞라인 조합 수 — 통계용 */
function REL_pairCount_(players) {
  var c = 0;
  for (var i = 0; i < players.length; i++) {
    for (var j = 0; j < players.length; j++) {
      if (i === j) continue;
      if (players[i].pos !== players[j].pos) continue;
      if (players[i].res === players[j].res) continue;
      if (players[i].res === 'loss' && players[j].res === 'win') c += 1;
    }
  }
  return c;
}

/*************************************************************
 * 쓰기
 *************************************************************/
function REL_write_(sh, names, rows) {
  var n = names.length;
  var needCols = n + 1;

  var oldHeader = REL_headerLabels_(sh);
  if (sh.getMaxColumns() < needCols) {
    sh.insertColumnsAfter(sh.getMaxColumns(), needCols - sh.getMaxColumns());
  }

  var block = [[REL_CFG.cornerText].concat(names)].concat(rows);
  sh.getRange(1, 1, block.length, needCols).setValues(block);

  REL_clearLeftover_(sh, oldHeader, needCols);
  SpreadsheetApp.flush();
}

/** 쓰기 전, 지금 탭의 머리글(1행)에 있던 이름들 — 지워야 할 옛 회원 행을 가려내는 데 씀 */
function REL_headerLabels_(sh) {
  var out = [];
  if (sh.getLastRow() < 1 || sh.getMaxColumns() < 1) return out;
  var head = sh.getRange(1, 1, 1, sh.getMaxColumns()).getValues()[0];
  for (var i = 0; i < head.length; i++) {
    var t = REL_text_(head[i]);
    if (t) out.push(t);
  }
  return out;
}

/**
 * 회원이 줄어든 경우 표 아래에 남는 옛 이름 행을 지웁니다.
 * A열 값이 "예전 머리글에 있던 회원 이름"일 때만 지우므로,
 * 표 아래 메모 줄("맞라인 상대로만 …", "확장 > …")은 그대로 남습니다.
 */
function REL_clearLeftover_(sh, oldHeader, needCols) {
  var last = sh.getLastRow();
  var width = sh.getMaxColumns();
  for (var r = needCols + 1; r <= last; r++) {
    var cell = sh.getRange(r, 1, 1, 1).getValues()[0][0];
    var t = REL_text_(cell);
    if (!t) continue;
    if (oldHeader.indexOf(t) < 0) continue;
    sh.getRange(r, 1, 1, width).clearContent();
  }
}

/*************************************************************
 * 비교·로그
 *************************************************************/
function REL_diff_(names, before, rows) {
  var out = [];
  for (var r = 0; r < rows.length; r++) {
    var oldRow = before ? before[r + 1] : null;   // before[0] 은 머리글 줄
    for (var c = 0; c < rows[r].length; c++) {
      var oldV = REL_normCell_(oldRow ? oldRow[c] : '');
      var newV = REL_normCell_(rows[r][c]);
      if (oldV === newV) continue;
      out.push({
        cell: REL_a1_(r + 2, c + 1),   // 1행은 머리글
        row: names[r],
        col: c === 0 ? '' : names[c - 1],
        before: oldV,
        after: newV
      });
    }
  }
  return out;
}

function REL_a1_(row, col) {
  var s = '';
  var c = col;
  while (c > 0) {
    var m = (c - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s + row;
}

function REL_log_(stats) {
  Logger.log('상대별 전적 계산 ' + (stats.wrote ? '(저장)' : '(미리보기)'));
  Logger.log('회원 ' + stats.members + '명 · 경기 ' + stats.games + '경기 중 맞라인 대결이 있는 경기 ' + stats.matchedGames + '경기');
  Logger.log('맞라인 조합 ' + stats.matchups + '건 · 값이 채워진 칸 ' + stats.filledCells + '칸');
  Logger.log('바뀐 칸 ' + stats.changes + '칸');
  for (var i = 0; i < stats.changedCells.length; i++) {
    var d = stats.changedCells[i];
    Logger.log('  ' + d.cell + ' (' + d.row + (d.col ? ' · ' + d.col : '') + ') ' + d.before + ' → ' + d.after);
  }
  if (!stats.wrote) Logger.log('미리보기라 시트에는 쓰지 않았습니다. 실제로 반영하려면 「상대별 전적 계산」을 누르세요.');
}

/*************************************************************
 * 값 정리 도우미
 *************************************************************/
function REL_text_(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\u00a0/g, ' ').trim();
}

function REL_normCell_(v) {
  var t = REL_text_(v).replace(/\s+/g, ' ');
  if (!t || t === REL_CFG.emptyMark) return REL_CFG.emptyMark;
  return t;
}

function REL_pos_(v) {
  var t = REL_text_(v).toLowerCase().replace(/\s+/g, '');
  if (!t) return '';
  var alias = {
    '탑': '탑', 'top': '탑', '탑솔': '탑', '톱': '탑',
    '정글': '정글', 'jg': '정글', 'jungle': '정글',
    '미드': '미드', 'mid': '미드', 'middle': '미드',
    '원딜': '원딜', 'adc': '원딜', 'bot': '원딜', 'bottom': '원딜',
    '서폿': '서폿', '서포터': '서폿', 'supp': '서폿', 'support': '서폿', 'sup': '서폿'
  };
  return alias[t] || t;
}

function REL_result_(v) {
  var t = REL_text_(v).toLowerCase();
  if (!t) return '';
  if (t === '승' || t === '승리' || t === 'win' || t === 'w' || t === 'v') return 'win';
  if (t === '패' || t === '패배' || t === 'loss' || t === 'lose' || t === 'l' || t === 'x') return 'loss';
  return '';
}

function REL_zeros_(n) {
  var a = [];
  for (var i = 0; i < n; i++) a.push(0);
  return a;
}
