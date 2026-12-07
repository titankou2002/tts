/**
 * V44.0 (2026-12-01)：退單 LINE 通知改成「彙整發送」
 *
 * 為什麼：阿速是 LINE 輕用量（每月 200 則），推到群組每則按群組人數計（約 12 人），
 * 以前每按一次退回就發一則，11/11 就用完額度，之後的退單通知都被 LINE 拒收，
 * 而且舊程式不看 LINE 回應，頁面和操作記錄都顯示成功。
 *
 * 規則：
 *   - 每筆退單先放進佇列 (Script Property RETURN_NOTICE_QUEUE)。
 *   - 佇列累積到 10 筆 → 立刻合併成一則發出。
 *   - 不滿 10 筆 → 從「第一筆進佇列」起算 30 分鐘，由一次性觸發器發出。
 *   - 一次退回超過 10 筆也只發一則（字數太長就拆成同一次推播裡的多個訊息框，LINE 只算一則）。
 *   - 發送會檢查 LINE 回應；LINE 失敗（例如額度用完）在操作記錄寫「失敗」和原因，不再假裝成功。
 *
 * V44.24 (2026-12-03)：Telegram 每筆退單「馬上」發到該分公司自己的群組（TG_BRANCH_GROUPS），
 *   各家只看到自己的退單；沒有 Telegram 群組的分公司（例如漢樺）只在 LINE 彙整裡。
 *   LINE 照樣彙整當總表。因為 Telegram 每次都會發，LINE 失敗不再轉發 Telegram。
 */

var RETURN_NOTICE_PROP = 'RETURN_NOTICE_QUEUE';
var RETURN_NOTICE_MAX = 10;
var RETURN_NOTICE_WAIT_MS = 30 * 60 * 1000;
var RETURN_NOTICE_HANDLER = 'returnNoticeFlushTrigger_V44';

/** 退單地址只留「區＋路」，跟舊版退回清單同一套規則 */
function _rnShortAddr_(addr) {
  var a = String(addr || '').trim();
  var clean = a.replace(/^(台北市|臺北市|新北市|桃園市|基隆市|[一-鿿]{2,3}[縣市])/g, '');
  var m = clean.match(/([一-鿿]{2}區)([一-鿿0-9a-zA-Z]+[路街])/);
  if (m) return m[1] + m[2];
  return clean.replace(/(號)([\s,，-].*)$/, '$1').replace(/(\d+)(樓|F|層|號-.*)$/i, '$1號').trim();
}

function _rnLoad_() {
  try {
    var q = JSON.parse(PropertiesService.getScriptProperties().getProperty(RETURN_NOTICE_PROP) || 'null');
    if (q && Array.isArray(q.items)) return q;
  } catch (e) { }
  return { first: 0, items: [] };
}

function _rnSave_(q) {
  var props = PropertiesService.getScriptProperties();
  if (!q.items.length) props.deleteProperty(RETURN_NOTICE_PROP);
  else props.setProperty(RETURN_NOTICE_PROP, JSON.stringify(q));
}

function _rnDeleteTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === RETURN_NOTICE_HANDLER) ScriptApp.deleteTrigger(t);
  });
}

/**
 * 把退單放進彙整佇列。items: [{ branch, customer, id, address, reason, driver, thumbnail }]
 * 回傳 { queued, sent, count, sendAt, result }，給派車頁顯示用。
 */
function _rnNormalize_(items, now) {
  return (items || []).filter(function (it) { return it && (it.id || it.customer); }).map(function (it) {
    return {
      t: now,
      br: String(it.branch || '其它').trim() || '其它',
      cu: String(it.customer || '').trim(),
      id: String(it.id || '').trim(),
      ad: _rnShortAddr_(it.address),
      rs: String(it.reason || '').trim(),
      dr: String(it.driver || '').trim(),
      th: String(it.thumbnail || '').trim()
    };
  });
}

function queueReturnNotice_V44_(items) {
  var now = Date.now();
  var add = _rnNormalize_(items, now);
  if (!add.length) return { queued: 0, sent: false, count: 0 };

  // Telegram：先馬上發給各分公司（不等彙整，也不佔 LINE 額度）
  var tgNow;
  try { tgNow = _rnPushTelegramNow_(add); }
  catch (te) { tgNow = { sent: [], failed: [], skipped: [], error: te.message }; }

  var lock = LockService.getScriptLock();
  var toSend = null, q, sendAt = 0;
  var heldByCaller = lock.hasLock(); // 例：運費不同意自動退單時，呼叫端已拿著鎖
  if (!heldByCaller) lock.waitLock(20000);
  try {
    q = _rnLoad_();
    if (!q.items.length) q.first = now;
    q.items = q.items.concat(add);
    var overdue = q.first && (now - q.first >= RETURN_NOTICE_WAIT_MS); // 觸發器若沒跑到，下一筆退單順便補發
    if ((q.items.length >= RETURN_NOTICE_MAX || overdue) && heldByCaller) {
      // 呼叫端拿著鎖時不在這裡發（寫操作記錄可能會動到同一把鎖），改成 1 分鐘後由觸發器發
      _rnSave_(q);
      _rnDeleteTriggers_();
      ScriptApp.newTrigger(RETURN_NOTICE_HANDLER).timeBased().after(60 * 1000).create();
      sendAt = now + 60 * 1000;
    } else if (q.items.length >= RETURN_NOTICE_MAX || overdue) {
      toSend = q.items;
      _rnSave_({ first: 0, items: [] });
      _rnDeleteTriggers_();
    } else {
      _rnSave_(q);
      var hasTrigger = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === RETURN_NOTICE_HANDLER; });
      if (!hasTrigger) {
        var wait = Math.max(60 * 1000, q.first + RETURN_NOTICE_WAIT_MS - now);
        ScriptApp.newTrigger(RETURN_NOTICE_HANDLER).timeBased().after(wait).create();
      }
      sendAt = q.first + RETURN_NOTICE_WAIT_MS;
    }
  } finally {
    if (!heldByCaller) lock.releaseLock();
  }

  if (toSend) {
    var res = _rnSend_(toSend);
    return { queued: add.length, sent: true, count: toSend.length, result: res, telegram: tgNow };
  }
  return {
    queued: add.length, sent: false, count: q.items.length,
    sendAt: Utilities.formatDate(new Date(sendAt), 'Asia/Taipei', 'HH:mm'),
    telegram: tgNow
  };
}

/** 一次性觸發器：時間到把佇列發出去 */
function returnNoticeFlushTrigger_V44(e) {
  _requireSystemContext_(e);
  return flushReturnNotice_V44_();
}

/** 立刻把佇列發出（觸發器、或編輯器手動補發用） */
function flushReturnNotice_V44_() {
  var lock = LockService.getScriptLock();
  var toSend;
  lock.waitLock(20000);
  try {
    toSend = _rnLoad_().items;
    _rnSave_({ first: 0, items: [] });
    _rnDeleteTriggers_();
  } finally {
    lock.releaseLock();
  }
  if (!toSend.length) return { sent: false, count: 0 };
  return _rnSend_(toSend);
}

/** 編輯器手動用：不等 30 分鐘，現在就把佇列發出 */
function flushReturnNoticeNow_V44() {
  _requireSystemContext_();
  return flushReturnNotice_V44_();
}

/** 編輯器手動用：看佇列現在有幾筆 */
function peekReturnNotice_V44() {
  _requireSystemContext_();
  var q = _rnLoad_();
  return { count: q.items.length, first: q.first ? new Date(q.first) : null, items: q.items };
}

function _rnHM_(ms) { return Utilities.formatDate(new Date(ms), 'Asia/Taipei', 'HH:mm'); }

/** 依分公司分組，保持進佇列的先後順序 */
function _rnGroup_(items) {
  var order = [], map = {};
  items.forEach(function (it) {
    if (!map[it.br]) { map[it.br] = []; order.push(it.br); }
    map[it.br].push(it);
  });
  return order.map(function (b) { return { branch: b, items: map[b] }; });
}

function _rnItemLines_(it, n) {
  var head = n + '. ' + (it.cu || '（未填客戶）') + (it.ad ? '｜' + it.ad : '');
  var lines = [head, '   單號 ' + (it.id || '-')];
  var why = it.rs || '未填原因';
  lines.push('   原因：' + why + (it.dr ? '（' + it.dr + '載回）' : ''));
  if (it.th) lines.push('   ' + it.th);
  return lines;
}

/** LINE 文字：標題一行 + 各分公司區塊。回傳字串陣列（每個 ≤ 4800 字，超過就拆框） */
function _rnBuildLine_(items) {
  var t0 = items[0].t, t1 = items[items.length - 1].t;
  var day = Utilities.formatDate(new Date(t0), 'Asia/Taipei', 'MM/dd');
  var span = _rnHM_(t0) === _rnHM_(t1) ? _rnHM_(t0) : _rnHM_(t0) + ' 至 ' + _rnHM_(t1);
  var header = '🔁 退單彙整 ' + day + '（' + span + '）共 ' + items.length + ' 筆';
  var footer = '以上已轉回各分公司「業務配送清單」，請重新安排。';

  var blocks = _rnGroup_(items).map(function (g) {
    var lines = ['【' + g.branch + '】' + g.items.length + ' 筆'];
    g.items.forEach(function (it, i) {
      lines = lines.concat(_rnItemLines_(it, i + 1));
      if (i < g.items.length - 1) lines.push('');
    });
    return lines.join('\n');
  });

  var LIMIT = 4800, msgs = [], cur = header;
  blocks.forEach(function (b) {
    if ((cur + '\n\n' + b).length > LIMIT && cur !== header) { msgs.push(cur); cur = '（續）' + header; }
    cur += '\n\n' + b;
  });
  cur += '\n\n' + footer;
  msgs.push(cur);
  return msgs.slice(0, 5); // 單次推播最多 5 個訊息框
}

function _rnPushLine_(texts) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  var to = props.getProperty('LINE_TARGET_ID');
  if (!token || !to) return { ok: false, code: 0, error: '未設定 LINE token 或群組' };
  try {
    var resp = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      payload: JSON.stringify({ to: to, messages: texts.map(function (s) { return { type: 'text', text: s }; }) }),
      muteHttpExceptions: true
    });
    var code = resp.getResponseCode();
    if (code === 200) return { ok: true, code: 200 };
    var body = String(resp.getContentText() || '');
    var err = body;
    try { err = JSON.parse(body).message || body; } catch (e) { }
    if (code === 429) err = 'LINE 本月免費則數已用完（' + err + '）';
    return { ok: false, code: code, error: String(err).slice(0, 200) };
  } catch (e) {
    return { ok: false, code: -1, error: e.message };
  }
}

/**
 * Telegram 即時通知：依分公司拆開，各發到自己的群組。
 * 回傳 { sent:[分公司], failed:[分公司], skipped:[沒設群組的分公司] }；有發送失敗就寫一筆操作記錄。
 */
function _rnPushTelegramNow_(items) {
  var sent = [], failed = [], skipped = [];
  var hm = _rnHM_(items[0].t);
  var day = Utilities.formatDate(new Date(items[0].t), 'Asia/Taipei', 'MM/dd');
  _rnGroup_(items).forEach(function (g) {
    var chat = _getTgGroupIdForBranch_V11(g.branch);
    if (!chat) { skipped.push(g.branch); return; }
    var lines = ['🔁 <b>退單通知｜' + _tgEsc_(g.branch) + ' ' + g.items.length + ' 筆</b>　' + day + ' ' + hm, ''];
    g.items.forEach(function (it, i) {
      lines.push(_tgEsc_(_rnItemLines_(it, i + 1).join('\n')));
      if (i < g.items.length - 1) lines.push('');
    });
    lines.push('', '已轉回「業務配送清單」，請重新安排。');
    var r = null;
    try { r = _tgCall_('sendMessage', { chat_id: chat, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true }); } catch (e) { }
    if (r && r.ok) sent.push(g.branch);
    else failed.push(g.branch + (r && r.description ? '（' + r.description + '）' : ''));
  });
  if (failed.length) {
    try {
      __AUDIT_WHO__ = __AUDIT_WHO__ || '系統（退單通知）';
      _auditWrite_('returnNoticeTelegram_V44', {
        label: '退單 Telegram 通知',
        target: function () { return items.length + ' 筆'; },
        detail: function () { return items.map(function (it) { return it.id; }).join(', '); }
      }, [], { success: false, error: 'Telegram 發送失敗：' + failed.join('、') }, null, '', 0);
    } catch (e) { console.error('退單 Telegram 失敗寫記錄失敗: ' + e.message); }
  }
  return { sent: sent, failed: failed, skipped: skipped };
}

/** 發送一批，並寫入操作記錄（成功/失敗都記） */
function _rnSend_(items) {
  var started = Date.now();
  var texts = _rnBuildLine_(items);
  var line = _rnPushLine_(texts);
  var result = { sent: true, count: items.length, via: 'LINE', ok: line.ok };
  var errMsg = '';
  if (!line.ok) {
    // Telegram 在退單當下已經各家發過了，這裡只記錄 LINE 失敗
    errMsg = 'LINE 失敗（' + line.code + '）：' + line.error + '（Telegram 已在退單當下各家通知）';
    result.error = errMsg;
  }
  try {
    var ids = items.map(function (it) { return it.id; }).join(', ');
    __AUDIT_WHO__ = __AUDIT_WHO__ || '系統（退單彙整）';
    _auditWrite_('returnNoticeSend_V44', {
      label: '退單彙整通知',
      target: function () { return items.length + ' 筆'; },
      detail: function () { return '經由 ' + result.via + '｜' + ids; }
    }, [], (line.ok ? { success: true } : { success: false, error: errMsg }), null, texts.join('\n\n'), Date.now() - started);
  } catch (e) { console.error('退單彙整寫記錄失敗: ' + e.message); }
  return result;
}
