/**
 * ==========================================
 * 🚚 派車系統 V15.1 超強讀取版 (數據同步對標)
 * ==========================================
 */

// V41: 設定統一走 Code.js 的 V11_PROD_CONFIG (不再各自複製一份 SS_ID)。
// 用 getter 延遲取值，避免檔案載入順序造成 TDZ。
const CONFIG = {
  get SS_ID() { return V11_PROD_CONFIG.SS_ID; },
  get SHEET_TASKS() { return V11_PROD_CONFIG.SHEET_TASKS; },
  get SHEET_VEHICLE() { return V11_PROD_CONFIG.SHEET_VEHICLE; }
};

function getSS() { return getSS_V11(); }

/** 標頭尋找器 (忽略空格、精準對位) */
function _findHeader(arr, keys) {
    for (let k of keys) {
        let i = arr.findIndex(h => h === k); if (i !== -1) return i;
        i = arr.findIndex(h => h.replace(/\s/g, '').includes(k)); if (i !== -1) return i;
    }
    return -1;
}

/** 1. 取得任務 (V15.1) */
function getUnDispatchedTasks_V3(token) {
  try {
    _requireAuth_(token, ['warehouse', 'admin', 'viewer']); // V43.0: 業務可看
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim());

    const findH = _findHeader;

    const idx = {
      date: findH(headers, ['日期']),
      branch: findH(headers, ['分公司']),
      orderNo: findH(headers, ['單號']),
      customer: findH(headers, ['客戶']),
      address: findH(headers, ['地址']),
      weight: findH(headers, ['重量']),
      status: findH(headers, ['狀態']), // 🔍 對標 Dashboard 的狀態欄
      timeSlot: findH(headers, ['到貨時間']),
      size: findH(headers, ['尺寸']),
      boxes: findH(headers, ['箱數']),
      thumbnail: findH(headers, ['圖檔', '縮圖']),
      isBack: findH(headers, ['回鶯歌']),
      order: findH(headers, ['順序', '趟次']),
      isReturn: (function () { var p = headers.indexOf('退貨'); return p !== -1 ? p : headers.indexOf('是否退貨'); })(), // V41: 精確比對，避免模糊對到「指定退貨」
      dispatchDriver: findH(headers, ['派遣司機']),
      plate: findH(headers, ['車牌', '車號']),
      whStatus: findH(headers, ['驗貨狀態']),
      whDriver: findH(headers, ['實際載貨人', '驗貨人']),
      whTime: findH(headers, ['驗貨時間']),
      shippingType: findH(headers, ['配送方式', '任務類型', '方式']),
      type: findH(headers, ['類型', '單別']),
      wrapSeal: findH(headers, ['封膠膜', '膠膜', '封膜']),
      note: findH(headers, ['備註', '備註欄', '備註事項']),
      returnReason: findH(headers, ['退回原因', '退回備註']),
      specifiedArrive: findH(headers, ['指定到貨時間']), // V39.30: 強制指定時間，供派車介面閃爍提示用
      docTypeManual: headers.indexOf('單據類型(人工)'), // V43.52: 樣品判定 (人工優先)
      backDone: headers.indexOf('已回到鶯歌'), backTime: headers.indexOf('回到鶯歌時間'), backBy: headers.indexOf('回到鶯歌確認人'), // V43.52
      adjustedFee: headers.indexOf('調整後運費'),
      feeReason: headers.indexOf('運費調整原因'),
      feeConfirmStatus: headers.indexOf('運費確認狀態'),
      carrierFlag: headers.indexOf('貨運行標示'),
      carrierDiscount: headers.indexOf('貨運行折扣'),
      isRemote: headers.indexOf('是否偏遠')
    };

    for (let n = 1; n <= 10; n++) {
        idx["itemCode" + n] = headers.indexOf("品項" + n + "編號");
        idx["itemQty" + n] = headers.indexOf("品項" + n + "數量");
    }

    const tasks = [];
    const productMap = (typeof lookupProductMasterData_V11 === 'function') ? lookupProductMasterData_V11() : {};
    const normalizeCode = (code) => (typeof normalizeProductCode_V11 === 'function')
        ? normalizeProductCode_V11(code)
        : String(code || '').trim().toUpperCase().replace(/\s/g, '');
    const findProduct = (code) => (typeof findProductInfo_V11 === 'function')
        ? findProductInfo_V11(productMap, code)
        : (productMap[normalizeCode(code)] || {});
    const calcBoxes = (qty, pcsPerBox) => (typeof calcBoxQtyFromPieces_V11 === 'function')
        ? calcBoxQtyFromPieces_V11(qty, pcsPerBox)
        : '';
    const calcWeight = (qty, pcsPerBox, kgPerBox) => (typeof calcItemWeightKg_V11 === 'function')
        ? calcItemWeightKg_V11(qty, pcsPerBox, kgPerBox)
        : '';
    const tz = Session.getScriptTimeZone();
    const todayStr = Utilities.formatDate(new Date(), tz, "yyyy/MM/dd");
    const doneCutoff = Utilities.formatDate(new Date(Date.now() - 30 * 86400000), tz, "yyyy/MM/dd"); // V43.52
    for (let i = 1; i < data.length; i++) {
        const row = data[i];
        
        // 🔒 1. 狀態嚴格過濾
        const sStr = String(row[idx.status] || '').trim();
        const skipKeys = ['已完成', '已送達', '結案', '取消'];
        // V43.52: 已完成的單先當「候選」：之後若是『樣品回鶯歌』且還沒確認已回到鶯歌，要留在排車的樣品分頁；其餘照舊不顯示
        let doneCand = false;
        if (skipKeys.some(k => sStr === k || sStr.includes(k))) {
            if (sStr.includes('取消')) continue;
            if (idx.backDone !== -1 && String(row[idx.backDone] || '').trim() !== '') continue; // 已完成且已確認回鶯歌 → 不再出現
            doneCand = true;
        }

        // 📅 2. 日期有效性
        let dVal = "";
        if (row[idx.date] instanceof Date) dVal = Utilities.formatDate(row[idx.date], tz, "yyyy/MM/dd");
        else dVal = String(row[idx.date] || '').trim();
        if (!dVal || dVal === "" || dVal.includes("1899")) continue;
        dVal = dVal.replace(/-/g, '/');
        var dParts = dVal.split('/');
        if (dParts.length >= 3) {
            var dyY = dParts[0].trim();
            var dyM = ('0' + dParts[1].replace(/\D/g, '')).slice(-2);
            var dyD = ('0' + dParts[2].replace(/\D/g, '').substring(0, 2)).slice(-2);
            var yNum2 = parseInt(dyY, 10);
            if (!isNaN(yNum2)) {
                if (yNum2 < 200) dyY = String(yNum2 + 1911);
                else if (dyY.length === 2) dyY = '20' + dyY;
            }
            dVal = dyY + '/' + dyM + '/' + dyD;
        }
        if (dVal < todayStr && !(doneCand && dVal >= doneCutoff)) continue; // V43.52: 已完成候選保留近 30 天

        // 🚛 3. 指派判定 (同步對標)
        let drv = String(row[idx.dispatchDriver] || '').trim();
        let plate = String(row[idx.plate] || '').trim();
        
        // V15.3 Fix: 如果狀態是「待指派」，則強制清空指派資訊，避免殘留文字造成不同步
        if (sStr === '待指派' || sStr === '') {
            drv = '';
            plate = '';
        }
        const finalAssigned = drv || plate; 

        const backRaw = String(row[idx.isBack] || '').toUpperCase();
        const isB = (backRaw.includes('T') || backRaw.includes('1') || backRaw.includes('V') || backRaw.includes('回'));

        tasks.push({
            id: String(row[idx.orderNo]), date: dVal, branch: String(row[idx.branch]||''),
            customer: String(row[idx.customer] || ''), address: String(row[idx.address]||''),
            weight: parseFloat(row[idx.weight]) || 0, 
            timeSlot: (row[idx.timeSlot] instanceof Date) ? Utilities.formatDate(row[idx.timeSlot], tz, "HH:mm") : String(row[idx.timeSlot] || '').trim(),
            size: String(row[idx.size]||''), boxes: String(row[idx.boxes]||'0'),
            thumbnail: String(row[idx.thumbnail]||''), isBackYingge: isB,
            status: sStr,
            // V8.5 Fix: 雙重判定退貨標籤，同時檢查「退貨」欄與「配送方式」欄
            isReturn: (idx.isReturn !== -1 && (String(row[idx.isReturn]).includes('是') || String(row[idx.isReturn]).includes('退'))) || 
                     (idx.shippingType !== -1 && String(row[idx.shippingType]).includes('退貨')),
            assignedDriver: finalAssigned, vehicle: plate, order: Number(row[idx.order]) || 999, rowIndex: i + 1,
            whStatus: String(row[idx.whStatus] || '').trim(),
            whDriver: String(row[idx.whDriver] || '').trim(),
            whTime: String(row[idx.whTime] || '').trim(),
            shippingType: idx.shippingType !== -1 ? String(row[idx.shippingType] || '').trim() : '',
            type: idx.type !== -1 ? String(row[idx.type] || '').trim() : '',
            note: idx.note !== -1 ? String(row[idx.note] || '').trim() : '',
            wrapSeal: (function() {
                var ws = idx.wrapSeal !== -1 ? String(row[idx.wrapSeal] || '').trim() : '';
                if (ws) return ws;
                return String(idx.note !== -1 ? String(row[idx.note] || '').trim() : '').indexOf('膠膜') !== -1 ? '封' : '';
            })(),
            returnReason: idx.returnReason !== -1 ? String(row[idx.returnReason] || '').trim() : '',
            specifiedArrive: idx.specifiedArrive !== -1 ? String(row[idx.specifiedArrive] || '').trim() : '', // V39.30
            // V43.52: 樣品回鶯歌分頁用
            docTypeManual: idx.docTypeManual !== -1 ? String(row[idx.docTypeManual] || '').trim() : '',
            backDone: idx.backDone !== -1 && String(row[idx.backDone] || '').trim() !== '',
            backTime: idx.backTime !== -1 ? (row[idx.backTime] instanceof Date ? Utilities.formatDate(row[idx.backTime], tz, "yyyy/MM/dd HH:mm") : String(row[idx.backTime] || '').trim()) : '',
            backBy: idx.backBy !== -1 ? String(row[idx.backBy] || '').trim() : '',
            completed: doneCand,
            // V43.55: 排車即時運費與外車完成狀態
            isExternalDone: doneCand && dVal >= todayStr && (plate.indexOf('外車') !== -1 || drv.indexOf('外車') !== -1),
            adjustedFee: idx.adjustedFee !== -1 ? (parseFloat(row[idx.adjustedFee]) || 0) : 0,
            feeReason: idx.feeReason !== -1 ? String(row[idx.feeReason] || '').trim() : '',
            feeConfirmStatus: idx.feeConfirmStatus !== -1 ? String(row[idx.feeConfirmStatus] || '').trim() : '',
            carrierFlag: idx.carrierFlag !== -1 ? String(row[idx.carrierFlag] || '').trim() : '',
            carrierDiscount: idx.carrierDiscount !== -1 ? (parseFloat(row[idx.carrierDiscount]) || 1.0) : 1.0,
            isRemoteVal: idx.isRemote !== -1 ? String(row[idx.isRemote] || '').trim() : '',
            items: (() => {
                const arr = [];
                const sizeArr = String(row[idx.size] || '').split(/[,，、；;\/]+/).map(s => String(s).trim()).filter(Boolean);
                for (let n = 1; n <= 10; n++) {
                    const cIdx = idx["itemCode" + n];
                    const qIdx = idx["itemQty" + n];
                    if (cIdx !== -1 && qIdx !== -1) {
                        const code = String(row[cIdx] || '').trim();
                        const qty = String(row[qIdx] || '').trim();
                        if (code && qty) {
                            const pInfo = findProduct(code);
                            const itemSize = String(pInfo.size || '').trim() || sizeArr[n - 1] || sizeArr[0] || '';
                            arr.push({
                                code: code,
                                qty: qty,
                                size: itemSize,
                                pcsPerBox: pInfo.pcsPerBox || '',
                                boxQty: calcBoxes(qty, pInfo.pcsPerBox),
                                kgPerBox: pInfo.kgPerBox || '',
                                itemWeight: calcWeight(qty, pInfo.pcsPerBox, pInfo.kgPerBox),
                                image: pInfo.img || '',
                                series: pInfo.name || '',
                                originalName: pInfo.originalName || ''
                            });
                        }
                    }
                }
                return arr;
            })()
        });
    }
    // V43.52: 判定「樣品回鶯歌」(isSampleBack)：單據類型是樣品，而且 (排車人員標了『回鶯歌』 或 樣品送回公司/倉內調貨)。
    // 判定沿用戰情室統計同一套 _annotateDocTypes_ (人工判定優先、銷售報表快取 6 小時)。已完成的單只有樣品回鶯歌才保留。
    try { if (typeof _annotateDocTypes_ === 'function') _annotateDocTypes_(tasks); } catch (ae) { console.error('排車樣品判定失敗: ' + ae.message); }
    const outTasks = [];
    // 實際資料：樣品單的「送貨地址」常常只寫公司名 (例：喜悅納)，沒寫「指送」或倉庫地址 → 既有判定會當成送客戶；排車這邊視為要回鶯歌。
    // 是不是樣品：人工指定的單據類型優先；否則 銷售報表/規則判成樣品，或 客戶名稱/備註有「樣品」(銷售報表若判成銷貨也不影響排車人員看到的「-樣品」單)。
    const COMPANY_NAMES = ['安帝嘉', '喜悅納', '高雅瓷', '漢樺'];
    tasks.forEach(t => {
        const addrKey = String(t.address || '').replace(/\s/g, '');
        const man = String(t.docTypeManual || '').trim();
        let isSampleDoc;
        if (man) isSampleDoc = (man === '樣品' || man === '樣品免費' || man === '樣品收費');
        else isSampleDoc = (t.docType === '樣品') || /樣品/.test(String(t.customer || '') + ' ' + String(t.note || ''));
        t.sampleHome = (t.sampleTo === 'home') || man === '樣品免費' || COMPANY_NAMES.indexOf(addrKey) !== -1;
        t.isSampleBack = isSampleDoc && (!!t.isBackYingge || t.sampleHome);
        if (t.completed && !t.isSampleBack && !t.isExternalDone) return;
        // V43.55: 預先計算公式運費供排車主管檢視
        try {
            let cFlag = t.carrierFlag || '';
            let cDisc = t.carrierDiscount || 1.0;
            if (!cFlag && typeof _isCarrierAddress_ === 'function' && _isCarrierAddress_(t.address)) { cFlag = '貨運行集貨'; cDisc = 0.5; }
            if (cDisc > 1.0) cDisc = cDisc / 100.0;
            if (typeof FreightEngine !== 'undefined' && FreightEngine.calculateFreight) {
                const fc = FreightEngine.calculateFreight(t.address, t.weight, {
                    isTimedDeliver: (t.specifiedArrive && t.specifiedArrive !== '否') ? '是' : '否',
                    isTimedReturn: (t.isReturn && String(t.note || '').indexOf('指定') !== -1) ? '是' : '否',
                    isOvertimeWait: (String(t.note || '').indexOf('等候') !== -1 || String(t.note || '').indexOf('等待') !== -1) ? '是' : '否',
                    isHeavyCarry: (String(t.note || '').indexOf('上樓') !== -1 || String(t.note || '').indexOf('搬運') !== -1) ? '是' : '否',
                    carrierFlag: cFlag,
                    carrierDiscount: cDisc,
                    isRemoteVal: t.isRemoteVal
                });
                t.estFee = t.sampleHome ? 0 : (fc.estFee || 0);
                t.freightDetail = t.sampleHome ? '樣品送回公司/內部單($0)' : (fc.detail || '');
            }
        } catch (fe) { t.estFee = 0; t.freightDetail = ''; }
        outTasks.push(t);
    });
    const customReasons = (typeof getCustomFreightReasons_V43 === 'function') ? getCustomFreightReasons_V43() : ['路線不順', '指定時間', '下貨條件多'];
    return { success: true, tasks: outTasks, customFreightReasons: customReasons };
  } catch (e) { return { success: false, error: e.message }; }
}

/** V43.52: 標記/取消「已回到鶯歌」(樣品回鶯歌分頁)。記錄 已回到鶯歌=是、時間、確認人；不改配送狀態。 */
function markYinggeBack_V3_impl_(ids, done, token) {
  var lock = LockService.getScriptLock();
  try {
    var ctx = _requireAdmin_(token);
    if (!lock.tryLock(10000)) return { success: false, error: '系統忙碌中，請稍後再試' };
    var list = (Array.isArray(ids) ? ids : [ids]).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    if (!list.length) return { success: false, error: '沒有指定單號' };
    var sheet = getSS().getSheetByName(CONFIG.SHEET_TASKS);
    ensureHeaders_V11(sheet);
    var data = sheet.getDataRange().getValues();
    var headers = data[0].map(function (h) { return String(h).trim(); });
    var cId = _findHeader(headers, ['單號']);
    var cDone = headers.indexOf('已回到鶯歌'), cTime = headers.indexOf('回到鶯歌時間'), cBy = headers.indexOf('回到鶯歌確認人');
    if (cId === -1 || cDone === -1 || cTime === -1 || cBy === -1) throw new Error('缺少「已回到鶯歌」相關欄位');
    var want = {}; list.forEach(function (x) { want[x] = true; });
    var now = Utilities.formatDate(new Date(), 'GMT+8', 'yyyy/MM/dd HH:mm');
    var who = (ctx && ctx.name) || '';
    var n = 0;
    for (var i = 1; i < data.length; i++) {
      if (!want[String(data[i][cId]).trim()]) continue;
      sheet.getRange(i + 1, cDone + 1).setValue(done ? '是' : '');
      sheet.getRange(i + 1, cTime + 1).setValue(done ? now : '');
      sheet.getRange(i + 1, cBy + 1).setValue(done ? who : '');
      n++;
    }
    return { success: true, count: n, time: done ? now : '', by: done ? who : '' };
  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    try { lock.releaseLock(); } catch (e2) { }
  }
}

/** 2. 取得司機 */
function getDrivers_V3(token) {
  try {
    _requireAuth_(token, ['driver', 'warehouse', 'admin']);
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_VEHICLE);
    const data = sheet.getDataRange().getValues();
    const h = data[0].map(v => String(v).trim());
    const cp = h.findIndex(n => n.includes('車牌'));
    const cn = h.findIndex(n => n.includes('司機') || n.includes('姓名'));
    const cc = h.findIndex(n => n.includes('載重') || n.includes('噸')); // V41.51: AI 排車要知道每台車能載多少
    const drivers = [];
    for (let i = 1; i < data.length; i++) {
        if (data[i][cn]) drivers.push({ plate: String(data[i][cp]).trim(), name: String(data[i][cn]).trim(), capacity: cc !== -1 ? (parseFloat(data[i][cc]) || 0) : 0 });
    }
    return { success: true, drivers: drivers };
  } catch (e) { return { success: false, error: e.message }; }
}

/** 3. 核心指派 (寫入 V, W, G, H, AD 欄位) */
function recordDispatch_V3_impl_(tasks, config, token) {
  var lock = LockService.getScriptLock();
  try {
    _requireAdmin_(token);
    if (!lock.tryLock(15000)) throw new Error("同步鎖定中");
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const data = sheet.getDataRange().getValues();
    const h = data[0].map(v => String(v).trim());
    
    const cId = h.indexOf('單號');
    const cDrv = h.indexOf('派遣司機');     // V
    const cPla = h.findIndex(v => v === '車牌' || v === '車號'); // G
    const cSta = h.indexOf('狀態');        // H
    const cOrd = h.findIndex(v => v === '順序' || v === '趟次'); // AD
    const cFin = h.findIndex(v => v === '配送完成時間' || v === '完成時間');
    const isExtCar = /外車/.test(String(config.plate || '') + String(config.name || ''));
    const nowFinStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy/MM/dd HH:mm:ss");

    let curMax = 0;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cPla]) === config.plate) curMax = Math.max(curMax, Number(data[i][cOrd]) || 0);
    }

    const triplen = tasks.length;
    let tripTotalWeight = 0;
    tasks.forEach(t => tripTotalWeight += Number(t.weight||0));
    
    // 🚚 V15.2: 取得車身資訊以計算利用率
    const vRef = ss.getSheetByName(CONFIG.SHEET_VEHICLE).getDataRange().getValues();
    const vH = vRef[0].map(v => String(v).trim());
    const vIdxP = vH.indexOf('車牌');
    const vIdxL = vH.indexOf('總載重');
    let vMax = (config.plate.includes('BX') || config.plate.includes('BND')) ? 6000 : 3500; // Default
    const vMatch = vRef.find(r => String(r[vIdxP]).trim() === config.plate);
    if(vMatch && vIdxL !== -1) vMax = Number(vMatch[vIdxL]) || vMax;
    const utilization = (tripTotalWeight / vMax * 100).toFixed(1) + "%";

    // V41.22: 只寫回「改到的列 × 改到的欄」(相鄰欄合併成一次呼叫)，不整表覆蓋，避免蓋掉司機同時間寫入的結案狀態
    // V43.55: 外車指派預設直接標記為「已完成」並填入配送完成時間
    tasks.forEach(t => {
      let k0 = 0;
      for(let k=1; k<data.length; k++) { if(String(data[k][cId]) === String(t.id)) { k0 = k; break; } }
      if (k0) {
        if(cDrv !== -1) data[k0][cDrv] = config.name;
        if(cPla !== -1) data[k0][cPla] = config.plate;
        if(cSta !== -1) data[k0][cSta] = isExtCar ? '已完成' : '配送中';
        if(cOrd !== -1) { curMax++; data[k0][cOrd] = curMax; }
        const colsToWrite = [cDrv, cPla, cSta, cOrd];
        if (isExtCar && cFin !== -1) { data[k0][cFin] = nowFinStr; colsToWrite.push(cFin); }
        _writeRowCells_(sheet, k0 + 1, data[k0], colsToWrite);
      }
    });
    if (typeof _clearWarRoomCache_ === 'function') _clearWarRoomCache_();
    if (typeof _clearDriverTasksCache_ === 'function') _clearDriverTasksCache_(config.plate);
    if (isExtCar && typeof _clearDashboardCache_ === 'function') _clearDashboardCache_();
    
    // 一趟一列記錄，供地址群組型排車分析使用
    logDispatchHabit_V8(ss, {
      tasks: tasks,
      config: config,
      tripTotalWeight: tripTotalWeight,
      utilization: utilization,
      source: config.source || '戰情室指派',
      operator: config.operator || 'System_AI'
    });
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (e2) { } }
}

function updateWhDriver_V3(id, driver, token) {
  try {
    _requireAdmin_(token);
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v).trim());
    const cId = h.indexOf('單號');
    const cWh = h.indexOf('實際載貨人');
    if (cId === -1 || cWh === -1) throw new Error("找不到欄位");
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cId]) === String(id)) {
        sheet.getRange(i+1, cWh + 1).setValue(driver);
        break;
      }
    }
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
}

function updateBackYinggeStatus_V3_impl_(id, dummy, isB, token) {
  try {
    _requireAdmin_(token);
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim());

    const findH = _findHeader;
    const cId = findH(headers, ['單號']);
    const cB = findH(headers, ['回鶯歌']);
    
    if (cId === -1 || cB === -1) throw new Error("無單號或回鶯歌欄位");

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cId]) === String(id)) { 
          sheet.getRange(i+1, cB+1).setValue(isB ? true : false); 
          break; 
      }
    }
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
}

function batchDispatchSave_V3(jsonStr, token) {
  try {
    _requireAdmin_(token);
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim());
    const findH = _findHeader;
    const cId = findH(headers, ['單號']);
    const cDrv = findH(headers, ['派遣司機']);
    const cYg = findH(headers, ['回鶯歌']);
    const cWh = findH(headers, ['實際載貨人']);
    const cSt = findH(headers, ['狀態']);
    if (cId === -1 || cDrv === -1) throw new Error("無單號或派遣司機欄位");

    const payloads = JSON.parse(jsonStr);
    if (!Array.isArray(payloads) || payloads.length === 0) throw new Error("空資料");

    const rowMap = {};
    for (let i = 1; i < data.length; i++) {
      rowMap[String(data[i][cId]).trim()] = i;
    }

    for (const p of payloads) {
      const rowIdx = rowMap[String(p.id).trim()];
      if (rowIdx === undefined) continue;
      const r = rowIdx + 1;
      const hasDriver = p.assignedDriver && String(p.assignedDriver).trim() !== '';
      sheet.getRange(r, cDrv + 1).setValue(p.assignedDriver || '');
      if (cSt !== -1 && hasDriver) {
        sheet.getRange(r, cSt + 1).setValue('配送中');
      }
      if (cYg !== -1) sheet.getRange(r, cYg + 1).setValue(!!p.isBackYingge);
      if (cWh !== -1) sheet.getRange(r, cWh + 1).setValue(p.whDriver || p.assignedDriver || '');
    }

    return { success: true, count: payloads.length };
  } catch (e) { return { success: false, error: e.message }; }
}

function recordDispatchOrder_impl_(updates, token) {
  var lock = LockService.getScriptLock();
  try {
    _requireAdmin_(token);
    if (!lock.tryLock(10000)) throw new Error("系統忙碌中，請稍後再試");
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v).trim());
    const cId = h.indexOf('單號');
    const cO = h.findIndex(n => n === '順序' || n === '趟次');
    if (cId === -1 || cO === -1) throw new Error("找不到單號或順序欄位");
    const data = sheet.getDataRange().getValues();
    const col = data.slice(1).map(r => [r[cO]]);
    let touched = 0;
    (updates || []).forEach(up => {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][cId]) === String(up.id)) { col[i - 1][0] = up.order; touched++; break; }
      }
    });
    if (touched) sheet.getRange(2, cO + 1, col.length, 1).setValues(col); // V41: 一次寫回
    if (typeof _clearWarRoomCache_ === 'function') _clearWarRoomCache_();
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (e2) { } }
}

function cancelDispatch_V3_impl_(id, token) {
  var lock = LockService.getScriptLock();
  try {
    _requireAdmin_(token);
    if (!lock.tryLock(10000)) throw new Error("系統忙碌中，請稍後再試");
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v).trim());
    const cId = h.indexOf('單號');
    const cPla = h.findIndex(v => v === '車牌' || v === '車號');
    const targetCols = ['派遣司機', '車牌', '車號', '狀態', '順序', '趟次'];
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cId]) === String(id)) {
        const oldPlate = cPla !== -1 ? String(data[i][cPla] || '').trim() : '';
        const colsToWrite = [];
        targetCols.forEach(colName => {
          let ci = h.indexOf(colName);
          if (ci !== -1) {
            data[i][ci] = (colName === '狀態' ? '待指派' : '');
            colsToWrite.push(ci);
          }
        });
        _writeRowCells_(sheet, i + 1, data[i], colsToWrite);
        if (typeof _clearWarRoomCache_ === 'function') _clearWarRoomCache_();
        if (oldPlate && typeof _clearDriverTasksCache_ === 'function') _clearDriverTasksCache_(oldPlate);
        break;
      }
    }
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (e2) { } }
}

function ensureDispatchHabitSheet_V2(ss) {
  if (typeof _requireCtx_ === 'function') _requireCtx_();
  const sheetName = '排車習慣記錄';
  const headers = [
    '記錄時間', '派遣批次ID', '派遣來源', '分公司',
    '車牌', '司機',
    '訂單數', '訂單清單', '客戶清單',
    '地址數', '地址清單', '主要行政區', '行政區集合',
    '總重量(kg)', '總箱數', '尺寸集合',
    '是否回鶯歌', '載重利用率', '總載重級距',
    '人工備註', '操作人'
  ];

  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) sheet = ss.insertSheet(sheetName);

  const lastCol = Math.max(sheet.getLastColumn(), headers.length);
  const currentHeaders = sheet.getLastRow() > 0
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(v => String(v).trim())
    : [];
  const hasV2Schema = currentHeaders.indexOf('派遣批次ID') !== -1 && currentHeaders.indexOf('地址清單') !== -1;

  if (sheet.getLastRow() === 0 || !hasV2Schema) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground('#111827')
      .setFontColor('#ffffff')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    sheet.setFrozenRows(1);
  }

  return { sheet: sheet, headers: headers };
}

/** 5. 智慧派遣大數據記錄器 V9.0 - 一趟一列 / 地址群組導向 */
function logDispatchHabit_V8(ss, data) {
  try {
    _requireCtx_();
    const target = ensureDispatchHabitSheet_V2(ss);
    const sheet = target.sheet;
    const headers = target.headers;
    const tasks = Array.isArray(data.tasks) && data.tasks.length ? data.tasks : (data.task ? [data.task] : []);
    if (!tasks.length) return;

    const nowDate = new Date();
    const now = Utilities.formatDate(nowDate, Session.getScriptTimeZone(), "yyyy/MM/dd HH:mm:ss");
    const config = data.config || {};

    const toNumber = (val) => {
      const n = parseFloat(String(val || '').replace(/[^\d.\-]/g, ''));
      return isNaN(n) ? 0 : n;
    };
    const uniqueList = (arr) => {
      const seen = {};
      const out = [];
      arr.forEach(v => {
        const text = String(v || '').trim();
        if (!text || seen[text]) return;
        seen[text] = true;
        out.push(text);
      });
      return out;
    };
    const summarizeWeightBand = (weight) => {
      if (weight >= 3000) return '3000+';
      if (weight >= 2500) return '2500-2999';
      if (weight >= 2000) return '2000-2499';
      if (weight >= 1500) return '1500-1999';
      if (weight >= 1000) return '1000-1499';
      if (weight >= 500) return '500-999';
      return '0-499';
    };
    const countByValue = (arr) => {
      const map = {};
      arr.forEach(v => {
        const text = String(v || '').trim();
        if (!text) return;
        map[text] = (map[text] || 0) + 1;
      });
      return map;
    };
    const pickTopKey = (map) => {
      let topKey = '';
      let topCount = -1;
      Object.keys(map).forEach(k => {
        if (map[k] > topCount) {
          topKey = k;
          topCount = map[k];
        }
      });
      return topKey;
    };

    const totalWeight = data.tripTotalWeight || tasks.reduce((sum, t) => sum + toNumber(t.weight), 0);
    const totalBoxes = tasks.reduce((sum, t) => sum + toNumber(t.boxes), 0);
    const orderIds = uniqueList(tasks.map(t => t.id));
    const customers = uniqueList(tasks.map(t => t.customer));
    const addresses = uniqueList(tasks.map(t => t.address));
    const districts = uniqueList(tasks.map(t => extractDistrict(t.address)));
    const districtTop = pickTopKey(countByValue(districts)) || (districts[0] || '未知');
    const sizes = uniqueList(tasks.map(t => t.size));
    const branches = uniqueList(tasks.map(t => t.branch));
    const anyBackYingge = tasks.some(t => !!t.isBackYingge);
    const batchId = Utilities.formatDate(nowDate, Session.getScriptTimeZone(), "yyyyMMddHHmmss") + '-' + String(config.plate || 'UNSET');

    const rowMap = {
      '記錄時間': now,
      '派遣批次ID': batchId,
      '派遣來源': data.source || '戰情室指派',
      '分公司': branches.join('、'),
      '車牌': config.plate || '',
      '司機': config.name || '',
      '訂單數': orderIds.length,
      '訂單清單': orderIds.join('、'),
      '客戶清單': customers.join('、'),
      '地址數': addresses.length,
      '地址清單': addresses.join('｜'),
      '主要行政區': districtTop,
      '行政區集合': districts.join('、'),
      '總重量(kg)': totalWeight,
      '總箱數': totalBoxes,
      '尺寸集合': sizes.join('、'),
      '是否回鶯歌': anyBackYingge ? 'TRUE' : 'FALSE',
      '載重利用率': data.utilization || '',
      '總載重級距': summarizeWeightBand(totalWeight),
      '人工備註': data.note || '',
      '操作人': data.operator || 'System_AI'
    };

    const rowData = headers.map(h => rowMap.hasOwnProperty(h) ? rowMap[h] : '');
    sheet.appendRow(rowData);
  } catch (e) { console.error("Logger Error: " + e.message); }
}

/** 6. 行政區辨識組 */
function extractDistrict(addr) {
  if (!addr) return "未知";
  const match = addr.match(/[\u4e00-\u9fff]{2,3}(區)/); // 抓取 桃園區, 八德區 等
  if (match) return match[0];
  // 備用邏輯：如果沒抓到「區」，抓前六碼
  return addr.substring(0, 6);
}

/** 6.5 倉庫批次儲存 (V0708.8) */
function batchWarehouseSave_V3_impl_(jsonStr, token) {
  var lock = LockService.getScriptLock();
  try {
    _requireWarehouse_(token);
    if (!lock.tryLock(10000)) throw new Error("系統忙碌中，請稍後再試");
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim());
    const findH = _findHeader;
    const cId = findH(headers, ['單號']);
    const cStat = findH(headers, ['驗貨狀態']);
    const cDrv = findH(headers, ['派遣司機']);
    const cWh = findH(headers, ['實際載貨人']);
    if (cId === -1) throw new Error("無單號欄位");

    const payloads = JSON.parse(jsonStr);
    const rowMap = {};
    for (let i = 1; i < data.length; i++) rowMap[String(data[i][cId]).trim()] = i;

    for (const p of payloads) {
      const rowIdx = rowMap[String(p.id).trim()];
      if (rowIdx === undefined) continue;
      const r = rowIdx + 1;
      const colsToWrite = [];
      if (cStat !== -1 && p.whStatus !== undefined) { data[rowIdx][cStat] = p.whStatus || ''; colsToWrite.push(cStat); }
      if (cDrv !== -1 && p.assignedDriver !== undefined) { data[rowIdx][cDrv] = p.assignedDriver || ''; colsToWrite.push(cDrv); }
      if (cWh !== -1 && p.whDriver !== undefined) { data[rowIdx][cWh] = p.whDriver || p.assignedDriver || ''; colsToWrite.push(cWh); }
      if (colsToWrite.length) _writeRowCells_(sheet, r, data[rowIdx], colsToWrite);
    }
    return { success: true, count: payloads.length };
  } catch (e) { return { success: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (e2) { } }
}

/** 7. 倉庫驗貨 (V1.0) */
function verifyTask_V3_impl_(id, actualDriver, token) {
  var lock = LockService.getScriptLock();
  try {
    _requireWarehouse_(token);
    if (!lock.tryLock(10000)) throw new Error("系統忙碌中，請稍後再試");
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v).trim());
    
    const cId = h.indexOf('單號');
    const cStat = h.indexOf('驗貨狀態');
    const cActD = h.indexOf('實際載貨人');
    const cTime = h.indexOf('驗貨時間');
    
    if (cId === -1 || cStat === -1) throw new Error("找不到驗貨相關欄位");
    
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cId]) === String(id)) {
        const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy/MM/dd HH:mm:ss");
        data[i][cStat] = '已上車';
        if (cActD !== -1) data[i][cActD] = actualDriver;
        if (cTime !== -1) data[i][cTime] = now;
        _writeRowCells_(sheet, i + 1, data[i], [cStat, cActD, cTime]);
        break;
      }
    }
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (e2) { } }
}

function undoVerifyTask_V3_impl_(id, token) {
  var lock = LockService.getScriptLock();
  try {
    _requireWarehouse_(token);
    if (!lock.tryLock(10000)) throw new Error("系統忙碌中，請稍後再試");
    const ss = getSS();
    const sheet = ss.getSheetByName(CONFIG.SHEET_TASKS);
    const h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v).trim());
    
    const cId = h.indexOf('單號');
    const cStat = h.indexOf('驗貨狀態');
    const cActD = h.indexOf('實際載貨人');
    const cTime = h.indexOf('驗貨時間');
    
    if (cId === -1 || cStat === -1) throw new Error("找不到驗貨相關欄位");
    
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][cId]) === String(id)) {
        data[i][cStat] = '';
        if (cActD !== -1) data[i][cActD] = '';
        if (cTime !== -1) data[i][cTime] = '';
        _writeRowCells_(sheet, i + 1, data[i], [cStat, cActD, cTime]);
        break;
      }
    }
    return { success: true };
  } catch (e) { return { success: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (e2) { } }
}

/**
 * V41.46 排車習慣 → 「路線熟悉度」
 * 把「排車習慣記錄」近 N 天的每一趟，彙總成 行政區 → {車牌: 趟數}，給戰情室 AI 排車做「分群 → 車」配對用。
 * 使用者的排車只看路線 / 重量 / 時段，不看客戶，所以只彙總行政區，不做客戶維度。
 * 回傳 { byDistrict: { '三峽區': { CAP8377: 12, ... } }, trips: 總趟數, days: N }；CacheService 1 小時。
 */
function getDispatchHabits_V41(days, token) {
  try {
    _requireViewer_(token); // V43.0: 業務可看不能改
    days = parseInt(days, 10) || 90;
    var cache = CacheService.getScriptCache();
    var cacheKey = 'dispatch_habits_v1_' + days;
    var hit = cache.get(cacheKey);
    if (hit) return JSON.parse(hit);

    var ss = getSS();
    var sheet = ss.getSheetByName('排車習慣記錄');
    var out = { success: true, byDistrict: {}, learnedDistrictBias: {}, trips: 0, learnedRecords: 0, days: days };
    var since = Date.now() - days * 86400000;
    if (sheet && sheet.getLastRow() >= 2) {
      var lastRow = sheet.getLastRow();
      var start = Math.max(2, lastRow - 3000); // 最多看最近 3000 趟
      var data = sheet.getRange(start, 1, lastRow - start + 1, sheet.getLastColumn()).getValues();
      var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
      var cTime = headers.indexOf('記錄時間'), cPlate = headers.indexOf('車牌'), cDist = headers.indexOf('行政區集合'), cTop = headers.indexOf('主要行政區');
      if (cPlate !== -1 && (cDist !== -1 || cTop !== -1)) {
        data.forEach(function (r) {
          var t = r[cTime] instanceof Date ? r[cTime].getTime() : Date.parse(String(r[cTime] || ''));
          if (t && t < since) return;
          var plate = String(r[cPlate] || '').trim();
          if (!plate) return;
          var raw = String((cDist !== -1 && r[cDist]) || (cTop !== -1 && r[cTop]) || '');
          var list = raw.split(/[、,，\s]+/).map(function (s) { return s.trim(); }).filter(function (s) { return s && s !== '未知'; });
          if (!list.length) return;
          out.trips++;
          list.forEach(function (d) {
            var m = out.byDistrict[d] || (out.byDistrict[d] = {});
            m[plate] = (m[plate] || 0) + 1;
          });
        });
      }
    }

    // V43.67 AI 排車第二階段：把「AI排車學習記錄」中主管確認／改派的結果真正回饋加權進 byDistrict
    var learnSh = ss.getSheetByName(AI_LEARN_SHEET_V42);
    if (learnSh && learnSh.getLastRow() >= 2) {
      var lCol = learnSh.getLastColumn();
      var lH = learnSh.getRange(1, 1, 1, lCol).getValues()[0].map(function (v) { return String(v).trim(); });
      var lcT = lH.indexOf('記錄時間'), lcD = lH.indexOf('行政區'), lcAi = lH.indexOf('AI建議車牌'),
          lcFin = lH.indexOf('最終車牌'), lcAdj = lH.indexOf('是否調整'), lcLearn = lH.indexOf('是否納入學習');
      if (lcD !== -1 && lcFin !== -1) {
        var lRows = learnSh.getRange(2, 1, Math.min(learnSh.getLastRow() - 1, 3000), lCol).getValues();
        lRows.forEach(function (r) {
          if (lcLearn !== -1 && String(r[lcLearn] || '').trim() === '否') return;
          var tv = lcT !== -1 ? r[lcT] : null;
          var tm = tv instanceof Date ? tv.getTime() : Date.parse(String(tv || ''));
          if (tm && tm < since) return;
          var dist = String(r[lcD] || '').trim();
          var finPlate = String(r[lcFin] || '').trim();
          var aiPlate = lcAi !== -1 ? String(r[lcAi] || '').trim() : '';
          var isAdj = lcAdj !== -1 && String(r[lcAdj] || '').trim() === '是';
          if (!dist || !finPlate) return;
          out.learnedRecords++;
          var bm = out.byDistrict[dist] || (out.byDistrict[dist] = {});
          var lm = out.learnedDistrictBias[dist] || (out.learnedDistrictBias[dist] = {});
          if (isAdj) {
            // 主管明確改派：新車 +2.5 強正回饋，原誤判車 -1.5 懲罰（最低不扣到負分）
            bm[finPlate] = (bm[finPlate] || 0) + 2.5;
            lm[finPlate] = (lm[finPlate] || 0) + 2.5;
            if (aiPlate && aiPlate !== finPlate) {
              bm[aiPlate] = Math.max(0, (bm[aiPlate] || 0) - 1.5);
              lm[aiPlate] = (lm[aiPlate] || 0) - 1.5;
            }
          } else {
            // 主管認可 AI 建議：+1 正向強化
            bm[finPlate] = (bm[finPlate] || 0) + 1;
            lm[finPlate] = (lm[finPlate] || 0) + 1;
          }
        });
      }
    }
    try { cache.put(cacheKey, JSON.stringify(out), 3600); } catch (e) { }
    return out;
  } catch (e) { return { success: false, error: e.message, byDistrict: {}, trips: 0 }; }
}

/**
 * V42.54 AI 排車學習 第一階段：每次套用 AI 排車，把「每一張單」AI 建議的車 vs 最後實際派的車記一列。
 * 沒被改的單也記（=主管確認過的正確答案，也是修正率的分母）；被改的單附上調整原因。
 * 以車牌為主（司機會換人、車不會）。新資料插在第 2 列，最新的在最上面。欄位依標題名稱對應，不寫死欄位順序。
 */
var AI_LEARN_SHEET_V42 = 'AI排車學習記錄';
var AI_LEARN_HEADERS_V42 = [
  '記錄時間', '批次ID', '派送日期', '單號', '客戶', '地址', '行政區', '重量(kg)', '指定到貨時間', '時段',
  'AI建議車牌', 'AI建議司機', 'AI理由', '最終車牌', '最終司機',
  '是否調整', '調整原因', '是否納入學習', '備註',
  '最終同車單號', '最終同車行政區', 'AI車上指定時間單', '寫入結果', '操作人'
];

function _ensureAiLearnSheet_V42_(ss) {
  var sh = ss.getSheetByName(AI_LEARN_SHEET_V42);
  var created = false;
  if (!sh) { sh = ss.insertSheet(AI_LEARN_SHEET_V42); created = true; }
  var lastCol = sh.getLastColumn();
  var cur = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); }) : [];
  while (cur.length && !cur[cur.length - 1]) cur.pop();
  var missing = AI_LEARN_HEADERS_V42.filter(function (h) { return cur.indexOf(h) === -1; });
  if (missing.length) {
    sh.getRange(1, cur.length + 1, 1, missing.length).setValues([missing]);
    cur = cur.concat(missing);
  }
  if (created) {
    sh.getRange(1, 1, 1, cur.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return { sheet: sh, headers: cur };
}

function logAiDispatchLearning_V42(batchId, rows, token) {
  var lock = LockService.getScriptLock();
  try {
    var ctx = _requireAdmin_(token);
    if (!Array.isArray(rows) || !rows.length) return { success: true, written: 0 };
    if (rows.length > 500) throw new Error('一次最多 500 筆');
    if (!lock.tryLock(15000)) throw new Error('同步鎖定中');
    var target = _ensureAiLearnSheet_V42_(getSS());
    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy/MM/dd HH:mm:ss');
    // 防止備註等自由文字被 Sheets 當成公式執行
    var txt = function (v) {
      var s = String(v == null ? '' : v).slice(0, 500);
      return /^[=+\-@]/.test(s) ? "'" + s : s;
    };
    var out = rows.map(function (r) {
      r = r || {};
      var m = {
        '記錄時間': now, '批次ID': txt(batchId), '派送日期': txt(r.date), '單號': txt(r.id),
        '客戶': txt(r.customer), '地址': txt(r.address), '行政區': txt(r.district),
        '重量(kg)': Number(r.weight) || 0, '指定到貨時間': txt(r.specifiedArrive), '時段': txt(r.timeSlot),
        'AI建議車牌': txt(r.aiPlate), 'AI建議司機': txt(r.aiDriver), 'AI理由': txt(r.aiWhy),
        '最終車牌': txt(r.finalPlate), '最終司機': txt(r.finalDriver),
        '是否調整': r.adjusted === '是' ? '是' : '否', '調整原因': txt(r.reason), '是否納入學習': txt(r.learn),
        '備註': txt(r.note), '最終同車單號': txt(r.sameCarIds), '最終同車行政區': txt(r.sameCarDistricts),
        'AI車上指定時間單': txt(r.aiCarTimed), '寫入結果': txt(r.writeResult),
        '操作人': txt((ctx && ctx.name) || '管理員')
      };
      return target.headers.map(function (h) { return m.hasOwnProperty(h) ? m[h] : ''; });
    });
    var sh = target.sheet;
    sh.insertRowsAfter(1, out.length);
    sh.getRange(2, 1, out.length, target.headers.length)
      .setValues(out)
      .setFontWeight('normal');
    // V43.67: 寫入新學習紀錄後立即清掉排車習慣快取，下次 AI 排車立刻套用新權重
    try { CacheService.getScriptCache().removeAll(['dispatch_habits_v1_90', 'dispatch_habits_v1_30', 'dispatch_habits_v1_60']); } catch (ce) { }
    return { success: true, written: out.length };
  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    try { lock.releaseLock(); } catch (e2) { }
  }
}

/** AI 排車修正率統計（排車視窗 AI 預覽上方顯示；之後分析中心也共用這支） */
function getAiDispatchLearningStats_V42(days, token) {
  try {
    _requireViewer_(token); // V43.0: 業務可看不能改
    days = parseInt(days, 10) || 30;
    var out = { success: true, days: days, total: 0, adjusted: 0, accuracyPct: 0, batches: 0, learnedDistricts: 0, byReason: {}, topReasons: [], byDay: [] };
    var sh = getSS().getSheetByName(AI_LEARN_SHEET_V42);
    if (!sh || sh.getLastRow() < 2) return out;
    var lastCol = sh.getLastColumn();
    var h = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); });
    var cT = h.indexOf('記錄時間'), cB = h.indexOf('批次ID'), cA = h.indexOf('是否調整'), cR = h.indexOf('調整原因'), cD = h.indexOf('行政區'), cL = h.indexOf('是否納入學習');
    if (cT === -1 || cA === -1) return out;
    var n = Math.min(sh.getLastRow() - 1, 5000); // 最新的在最上面，讀前 5000 列就夠
    var data = sh.getRange(2, 1, n, lastCol).getValues();
    var since = Date.now() - days * 86400000;
    var tz = Session.getScriptTimeZone();
    var dayMap = {}, batchSet = {}, distSet = {};
    data.forEach(function (r) {
      var tv = r[cT];
      var tm = tv instanceof Date ? tv.getTime() : Date.parse(String(tv || ''));
      if (!tm || tm < since) return;
      out.total++;
      if (cB !== -1 && r[cB]) batchSet[r[cB]] = 1;
      if (cD !== -1 && r[cD] && (cL === -1 || String(r[cL] || '').trim() !== '否')) distSet[String(r[cD]).trim()] = 1;
      var day = Utilities.formatDate(new Date(tm), tz, 'yyyy/MM/dd');
      var dm = dayMap[day] || (dayMap[day] = { date: day, total: 0, adjusted: 0 });
      dm.total++;
      if (String(r[cA]).trim() === '是') {
        out.adjusted++; dm.adjusted++;
        var rs = (cR !== -1 && String(r[cR] || '').trim()) || '未填';
        out.byReason[rs] = (out.byReason[rs] || 0) + 1;
      }
    });
    out.batches = Object.keys(batchSet).length;
    out.learnedDistricts = Object.keys(distSet).length;
    out.accuracyPct = out.total ? Math.round(((out.total - out.adjusted) / out.total) * 100) : 0;
    out.topReasons = Object.keys(out.byReason)
      .map(function (k) { return { reason: k, count: out.byReason[k] }; })
      .sort(function (a, b) { return b.count - a.count; })
      .slice(0, 3);
    out.byDay = Object.keys(dayMap).sort().map(function (k) { return dayMap[k]; });
    return out;
  } catch (e) { return { success: false, error: e.message }; }
}
