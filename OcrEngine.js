/**
 * 鈦傳速｜AI 訂單識別與寫入規範 V0316.35 (介面優化版)
 * 獨立運作檔案，避免影響原 Code.js 核心
 */

/**
 * 預處理 OCR 取得的純文字
 * 移除換行符號、合併多餘空格、全形轉半形、統一大小寫
 */
function preprocessOcrText(rawText) {
    if (!rawText) return "";
    let text = String(rawText);
    // 全形轉半形
    text = text.replace(/[\uff01-\uff5e]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xfee0); });
    // 移除換行符號、合併多餘空格
    text = text.replace(/\r?\n|\r/g, " ");
    text = text.replace(/\s+/g, " ");
    // 統一大小寫 (轉大寫方便比對 AA, EE, SS, WW, KG)
    text = text.toUpperCase();
    return text.trim();
}

/**
 * 核心共用：確保「業務配送清單」分頁存在，且標頭同步
 * V11.PROD.UTIL
 */
function ensureSalesDeliverySheet_Core(ss) {
    if (typeof _requireCtx_ === 'function') _requireCtx_();
    var targetName = "業務配送清單";
    var sheet = ss.getSheetByName(targetName);
    if (!sheet) {
        sheet = ss.insertSheet(targetName);
        var sourceSheet = ss.getSheetByName(V11_PROD_CONFIG.SHEET_TASKS);
        if (sourceSheet) {
            var headerRange = sourceSheet.getRange(1, 1, 1, sourceSheet.getLastColumn());
            var headers = headerRange.getValues();
            sheet.getRange(1, 1, 1, headers[0].length).setValues(headers);
            
            // 套用基礎凍結樣式
            sheet.setFrozenRows(1);
            sheet.getRange(1, 1, 1, headers[0].length)
                 .setBackground("#1e293b")
                 .setFontColor("#cbd5e1")
                 .setFontWeight("bold");
        }
    }
    return sheet;
}

/**
 * 對業務配送清單執行排序 (依照分公司 -> 日期排序)
 */
function sortSalesSheetByCompany_Core(sheet) {
    if (typeof _requireCtx_ === 'function') _requireCtx_();
    var range = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn());
    var data = range.getValues();
    if (data.length <= 0) return;
    
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function(v){ return String(v).trim(); });
    var idxB = typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, "BRANCH") : headers.indexOf("分公司");
    var idxD = typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, "DATE") : headers.indexOf("日期");
    var idxC = typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, "CUSTOMER") : headers.indexOf("客戶");

    // 🧪 使用 JS 記憶體內排序，實現複雜的「樣品分流」邏輯
    data.sort(function(a, b) {
        // 1. 樣品優先順序：沒包含「樣品」的排在前面 (出貨)，包含的排後面 (樣品)
        var isSampleA = (idxC !== -1 && String(a[idxC]).indexOf("樣品") !== -1) ? 1 : 0;
        var isSampleB = (idxC !== -1 && String(b[idxC]).indexOf("樣品") !== -1) ? 1 : 0;
        if (isSampleA !== isSampleB) return isSampleA - isSampleB;

        // 2. 分公司排序
        if (idxB !== -1) {
            var bA = String(a[idxB]), bB = String(b[idxB]);
            if (bA !== bB) return bA.localeCompare(bB);
        }

        // 3. 日期反向排序 (最新的在上面)
        if (idxD !== -1) {
            var dA = a[idxD] instanceof Date ? a[idxD].getTime() : 0;
            var dB = b[idxD] instanceof Date ? b[idxD].getTime() : 0;
            return dB - dA;
        }
        return 0;
    });

    range.setValues(data);
}

/**
 * V41.42: 指送地點改由「運費管理表」J–L 欄維護 (小姐可自己加/改)：
 *   J 指送簡稱 (可用逗號放多個，例如「仟聖,任聖」)、K 全名、L 完整地址
 * 讀不到或該區空白時退回下方寫死的預設清單；快取 10 分鐘。
 * 選單「把指送地點清單寫進運費管理表」可把預設清單灌進去當起手式。
 */
var DIRECT_MAP_COLS = { key: 9, fullName: 10, address: 11 }; // J, K, L (0-based)
function getDirectMap_V20() {
    var cacheKey = "direct_map_v43";
    try {
        var cached = CacheService.getScriptCache().get(cacheKey);
        if (cached) return JSON.parse(cached);
    } catch (e) { }
    var list = [];
    try {
        var ss = getSS_V11();
        var sheet = ss.getSheetByName(V11_PROD_CONFIG.SHEET_FREIGHT);
        if (sheet && sheet.getLastColumn() >= DIRECT_MAP_COLS.address + 1) {
            var data = sheet.getRange(2, DIRECT_MAP_COLS.key + 1, Math.max(sheet.getLastRow() - 1, 1), 3).getValues();
            data.forEach(function (r) {
                var key = String(r[0] || "").trim(), full = String(r[1] || "").trim(), addr = String(r[2] || "").trim();
                if (key && addr) list.push({ key: key, fullName: full || key.split(/[,，、]/)[0], address: addr, phone: "" });
            });
        }
    } catch (e) { console.log("讀取運費管理表指送區失敗: " + e.message); }
    if (!list.length) list = getDirectMapDefault_V20();
    try { CacheService.getScriptCache().put(cacheKey, JSON.stringify(list), 600); } catch (e) { }
    return list;
}
/**
 * V41.50: 地址是否為指送對照表上的貨運行/加工廠 (地址含「(財利貨運)」之類的全名、或整個地址相同)。
 * 是的話一律視為「貨運行集貨」(打折、不算偏遠)，不再靠掃描畫面上的按鈕有沒有被勾到。
 */
function _isCarrierAddress_(addr) {
    var a = String(addr || "").replace(/\s/g, "");
    if (!a) return false;
    try {
        return getDirectMap_V20().some(function (m) {
            var full = String(m.fullName || "").replace(/\s/g, "");
            return (full && a.indexOf(full) !== -1) || a === String(m.address || "").replace(/\s/g, "");
        });
    } catch (e) { return false; }
}
/** 預設清單 (運費管理表 J–L 空白時使用) */
function getDirectMapDefault_V20() {
    return [
        // V41.45: 自家倉庫 — 手寫「指送 安帝嘉 / 指送 喜悅納」就把地址換成鶯歌倉 (地址含公司名 → 會命中 HOME_ADDR_KEYWORDS → 樣品免費、歸「載回鶯歌」)
        { key: "安帝嘉,安帝嘉倉,回安帝嘉", fullName: "安帝嘉鶯歌倉", address: "新北市鶯歌區高職東街13號(安帝嘉)", phone: "" },
        { key: "喜悅納,喜悅納倉,回喜悅納", fullName: "喜悅納鶯歌倉", address: "新北市鶯歌區高職東街13號(喜悅納)", phone: "" },
        { key: "弘昇", fullName: "弘昇貨運", address: "桃園市八德區後庄街52-1號(弘昇貨運)", phone: "" },
        { key: "財利", fullName: "財利貨運", address: "新北市鶯歌區德昌二街70巷32弄88號-5(財利貨運)", phone: "" },
        { key: "超奕", fullName: "超奕貨運", address: "新北市三峽區麻園路40之9號(超奕貨運)", phone: "" },
        { key: "世鵬", fullName: "世鵬貨運", address: "新北市鶯歌區尖山路101巷18號之5(世鵬貨運)", phone: "" },
        { key: "尚毅", fullName: "尚毅貨運", address: "桃園市八德區興豐路2350巷506號(尚毅貨運)", phone: "" },
        { key: "韋承", fullName: "韋承加工", address: "新北市鶯歌區高職西街118巷42-25號(韋承加工)", phone: "" },
        { key: "鈦度", fullName: "鈦度加工", address: "新北市五股區民義路一段282-1號(鈦度加工)", phone: "" },
        { key: "中誌", fullName: "中誌加工", address: "新北市五股區壟鉤路7-5號(中誌加工)", phone: "" },
        { key: "棨新,啟新,檠新,棊新,紫新,祭新", fullName: "棨新陶瓷", address: "新北市鶯歌區高職西街118巷42之51號(棨新)", phone: "" },
        { key: "仟聖,任聖,仼聖,韌聖", fullName: "仟聖加工", address: "新北市鶯歌區西湖街279巷11號(仟聖加工)", phone: "" },
        { key: "甲等", fullName: "甲等加工", address: "新北市鶯歌區二甲路297號(甲等加工)", phone: "" },
        { key: "晨亦", fullName: "晨亦加工", address: "新北市鶯歌區西湖街279巷20-3號(晨亦)", phone: "" },
        { key: "宜美", fullName: "宜美加工", address: "新北市鶯歌區高職西街118巷42-28號(宜美加工)", phone: "" },
        { key: "金眾", fullName: "金眾加工", address: "桃園市八德區興豐路2350巷289號(金眾加工)", phone: "" },
        { key: "積福", fullName: "積福加工", address: "新北市鶯歌區高職西街118巷42-29號(積福加工)", phone: "" },
        { key: "文德", fullName: "文德加工", address: "新北市蘆洲區中正路518巷1號(文德加工)", phone: "" },
        { key: "全鉞", fullName: "全鉞實業", address: "新北市五股區民義路一段287巷22-10號(全鉞)", phone: "" },
        { key: "百興", fullName: "百興加工", address: "新北市蘆洲區環堤大道398-1號 396號(百興加工)", phone: "" },
        { key: "中薪", fullName: "中薪", address: "新北市鶯歌區大湖路160號(中薪)", phone: "" }
    ];
}

/** V34.23: 標籤過濾函式，防止抓到下一個欄位的標籤 */
function cleanLabelValue_V23(val) {
    if (!val) return "";
    // 排除掉地址中常見的標籤文字，避免 greediness 抓過頭
    const labels = ["客戶", "名稱", "日期", "地址", "電話", "重量", "單號", "業務", "頁次", "備註", "送貨", "銷貨", "單位"];
    let cleaned = val.trim();
    labels.forEach(l => {
        // 如果抓到的內容包含標籤且後面帶有冒號或空格，則切斷
        const regex = new RegExp("[:：\\s]*(" + l.split("").join("\\s*") + ")[:：\\s]*.*$", "i");
        cleaned = cleaned.replace(regex, "");
    });
    return cleaned.trim();
}

function inferWrapSealFromOcr_V11(result, rawText) {
    var text = String(rawText || "").toUpperCase();
    var address = String(result && result.address || "").trim();
    var note = String(result && result.note || "").trim();
    var branch = String(result && result.branch || "").trim();
    var customerCode = String(result && result.customerCode || "").trim().toUpperCase();

    var freightText = (text + " " + address + " " + note).replace(/\s/g, "");
    if (/[\u4e00-\u9fffA-Z0-9]{1,12}(?:貨運|物流|托運)/i.test(freightText)) return "封";

    var normalizedAddress = address.replace(/\s/g, "");
    if (normalizedAddress) {
        var isTaipeiArea = /(台北市|臺北市|新北市|台北|臺北|新北)/.test(normalizedAddress);
        var isTaoyuan = /(桃園市|桃園縣|桃園)/.test(normalizedAddress);
        var hasOtherCity = /(?:基隆市|新竹縣|新竹市|苗栗縣|台中市|臺中市|彰化縣|南投縣|雲林縣|嘉義縣|嘉義市|台南市|臺南市|高雄市|屏東縣|宜蘭縣|花蓮縣|台東縣|臺東縣|澎湖縣|金門縣|連江縣)/.test(normalizedAddress);
        if (isTaipeiArea || isTaoyuan) return "";
        if (hasOtherCity) return "封";
    }

    if (!customerCode) {
        var codeMatch = text.match(/客\s*戶\s*名\s*稱\s*[:：]?\s*.*?\b([A-Z]{1,3}\d{0,6})(?:-\d+)?\b/);
        if (codeMatch) customerCode = codeMatch[1];
    }

    if (customerCode) {
        if (branch.indexOf("高雅瓷") !== -1) return customerCode.indexOf("A") === 0 ? "" : "封";
        if (branch.indexOf("安帝嘉") !== -1 || branch.indexOf("喜悅納") !== -1) return customerCode.indexOf("AB") === 0 ? "" : "封";
    }

    return "";
}

/**
 * 核心：規則引擎解析標準
 * input: 預處理過的 OCR 純文字, 登入者的分公司 (fallback)
 * output: 結構化 JSON 物件
 */
function parseOcrToOrder_V2(preprocessedText, loginBranch) {
    // V34.23: 表格偵測強化 - 偵測項次、代號、名稱(排除客戶名稱)、數量等關鍵字起點
    const text = preprocessedText;
    // 使用排除邏輯，避免「客戶名稱」誤導表格起點
    var tableStartIdx = text.search(/(?:項\s*次|代\s*號|(?<!客戶)名\s*稱|數\s*量\s*單\s*位)/);
    // 如果環境不支援 lookbehind，則用更嚴格的匹配
    if (tableStartIdx === -1) {
        tableStartIdx = text.search(/(?:項\s*次|代\s*號|數\s*量\s*單\s*位)/);
    }
    const metadataText = (tableStartIdx !== -1) ? text.substring(0, tableStartIdx) : text;
    var tableText = (tableStartIdx !== -1) ? text.substring(tableStartIdx) : text; // 如果沒抓到標頭，嘗試掃描全圖

    // V37.31: 截斷表格尾部 footer/免責聲明，防止簽章名字(如 Doris)或備註干擾品項辨識
    // V39.4: 「簽收」須帶冒號才視為表尾，避免備註中「找管理員簽收、」等字樣導致表格被提前截斷 (品項被切掉)
    var footerIdx = tableText.search(/(?:※|製\s*表|倉\s*管\s*[:：]|客\s*戶\s*簽\s*收|簽\s*收\s*[:：]|款\s*項\s*未\s*付)/i);
    if (footerIdx !== -1) {
        tableText = tableText.substring(0, footerIdx);
    }

    // V35.8: 備註區補強 - 防止「備 項次 代號 註:」被誤判為表格起點，導致備註內容(重量/電話/時間)被切除
    // 當 tableStartIdx 誤切時，從切除段落中再額外抓一次備註內容
    var backupNoteZone = "";
    if (tableStartIdx !== -1) {
        var afterCut = text.substring(tableStartIdx);
        // 匹配 "代號 (備?) 註: 內容" 的模式，抓出 「:」後 到 「名稱/數量」前 的備註主體
        var bnMatch = afterCut.match(/[注註]\s*[:：]\s*([\s\S]*?)(?:\s+名\s*稱|\s+數\s*量|$)/i);
        if (bnMatch && bnMatch[1].trim().length > 2) {
            backupNoteZone = bnMatch[1].trim();
        }
    }

    var result = {
        branch: "",
        orderId: "",
        uniqueKey: "", // branch-orderId
        customerName: "",
        contactName: "", // 新增聯絡人欄位
        phone: "",
        address: "",
        location: "", // 新增地點欄位 (社區/加工廠/案名)
        weight: 0,
        size: "",
        boxes: "",
        etaTime: "",
        date: "",
        note: "",
        customerCode: "",
        wrapSeal: "",
        isValid: false,
        error: ""
    };

    // 1. 分公司判別 (AA, EE, SS, WW，支援字元間含有空格的情況如 E E)
    const branchMap = { 'AA': '安帝嘉', 'EE': '高雅瓷', 'SS': '喜悅納', 'WW': '漢樺' };
    
    // 💡 排除 S/N 批號的干擾：因商品型號尾碼可能為 -S，若剛好與下一行的「S/N批號」相接，
    // 換行空白化後會變成「-S S/N」，其「S S」會被誤判成「SS (喜悅納)」分公司，因此需預先將「S/N」替換。
    // 同時，為了防止品項編號或客戶代碼如 AA-61250, AA 61250 誤判為分公司章，正則後面加上了 negative lookahead 排除後方緊鄰數字的情形。
    // V39.34: 分公司浮水印章有時會被 OCR 疊字誤讀成 3 個以上同字母(如「E E」被讀成「EEE」)，
    // 導致 \b(E\s*E)\b 因「EEE」中間沒有字界而完全抓不到，誤判成預設值(漢樺)。
    // 改用「同一字母重複 2 次以上」的寫法，並統一正規化回 2 碼再查表，容錯 OCR 疊字。
    var textForBranch = preprocessedText.replace(/S\/N/gi, "");
    var branchMatch = textForBranch.match(/\b([AESW])(?:\s*\1)+\b(?!\s*[-/]?\s*\d)/i);
    var code = branchMatch ? (branchMatch[1] + branchMatch[1]).toUpperCase() : "";
    result.branch = String(branchMap[code] || loginBranch || "漢樺").trim();

    // 2. 原始單號 (V35.6: 補回單號解析，支持 6~11 碼純數字)
    // V36.27+: 改為在全域 preprocessedText 中搜尋，避免錯位佈局被切除
    var orderMatch = text.match(/(?:銷\s*貨\s*單\s*號|單\s*號)[:：\s]*\s*(\d{6,11})/);
    if (orderMatch) {
        const shortBranchMap = { '安帝嘉': '安', '高雅瓷': '高', '喜悅納': '喜', '漢樺': '漢' };
        var shortBranch = shortBranchMap[result.branch] || (result.branch ? result.branch.charAt(0) : "");
        result.orderId = orderMatch[1] + (shortBranch ? "-" + shortBranch : "");
        result.uniqueKey = result.branch + "-" + result.orderId;
    }

    // 3. 電話與聯絡人聯動 (V35.7.1: 修復電話長度截斷聯絡人 Bug，容忍市話空白)
    // V35.8: 也搜尋備註補強區 (backupNoteZone)
    // V36.28: 加入「聯絡：」標籤支援 (系統自產結案單格式)
    var phoneSearchText = metadataText + (backupNoteZone ? " " + backupNoteZone : "");
    var phoneMatch = phoneSearchText.match(/([0Oo]\s*9[\d\s-]{7,15})/) ||
        phoneSearchText.match(/((?:0[2-8])[\s-]*\d{3,5}[\s-]*\d{3,5}(?:\s*#\s*\d{1,6})?)/) ||
        phoneSearchText.match(/聯\s*絡\s*[:：]\s*[^\s|]+\s*\|\s*([0Oo]\s*9[\d\s-]{7,15})/);
    var phoneIdx = -1;
    var phoneLen = 0;
    if (phoneMatch) {
        var rawPhone = (phoneMatch[2] || phoneMatch[1]).replace(/[-\s]/g, "");
        // 自動將 O/o 修正回數值 0 (手機專用)
        if (rawPhone.match(/^[Oo]9/)) {
            rawPhone = rawPhone.replace(/^[Oo]/, '0');
        }

        if (rawPhone.startsWith("09")) {
            result.phone = rawPhone.substring(0, 4) + "-" + rawPhone.substring(4, 7) + "-" + rawPhone.substring(7);
        } else {
            result.phone = rawPhone; // 市話直接填入
        }
        phoneIdx = phoneMatch.index;
        phoneLen = phoneMatch[0].length;
    }

    // 3B. 獨立擷取聯絡人 (即使電話沒抓到，依舊要掃描)
    // V35.5: 先識別業務姓名，防止誤抓 (業務：214 謝博皓)
    var salesMatch = metadataText.match(/(?:業\s*務)[:：\s]*\s*(?:\d{1,4}\s*)?([\u4e00-\u9fa5]{2,4})/);
    var salesName = salesMatch ? salesMatch[1].trim() : "";
    result.salesName = salesName; // V43.49: 單據上「業務」欄的名字 (原始 OCR；是否為白名單業務由 processVisionOcr_Backend 驗證)

    // V35.7: 嚴格搜尋範圍限制 - 電話前後 15 個字
    // 如果有電話，以電話為中心找；沒電話，禁用百家姓模糊搜索
    var rangeSource = phoneSearchText; // V34.28: 改用包含備註補強區的來源
    var searchRange = rangeSource;
    if (phoneIdx !== -1) {
        // V35.7.1修正：以電話號碼結尾往後算 15 碼，而不是電話開頭往後算
        searchRange = rangeSource.substring(Math.max(0, phoneIdx - 15), Math.min(rangeSource.length, phoneIdx + phoneLen + 15));
    } else {
        // 如果沒有電話，則搜尋區鎖定在後半段，且不啟動地毯式搜索
        searchRange = metadataText.substring(Math.floor(metadataText.length / 2));
    }

    // 台灣常見百家姓 (約 80 大姓) 作為錨點
    var surnames = "陳林黃張李王吳劉蔡楊許鄭謝洪郭邱曾廖賴徐周蘇葉莊呂江何蕭羅高簡朱鍾彭游詹胡施沈余盧梁趙顏柯翁魏孫戴范方宋鄧杜侯曹薛傅丁溫紀蔣歐藍連唐卓程汪田金尤童陸";

    // 職業/身分前綴 (泥作、設計師等)
    var jobPrefixes = "泥\\s*作|師\\s*[父傅]|設\\s*計(?:師)?|業\\s*主|工\\s*地|工\\s*務|主\\s*任|廠\\s*長|經\\s*理|老\\s*闆|統\\s*包|水\\s*電|木\\s*工|保\\s*全|警\\s*衛|送\\s*貨|收\\s*件|聯\\s*絡|司\\s*機|採\\s*購";

    // 優先匹配帶有「職業前綴/稱謂後綴」的
    // 例如: 泥作陳先生、設計師李姐、聯絡人王經理、王董
    var nameMatch = searchRange.match(new RegExp("((?:(?:" + jobPrefixes + ")\\s*)?[\\u4e00-\\u9fa5]{1,3}\\s*(?:[RrSs]|先生|小姐|哥|姊|姐|老\\s*闆|董|總|太\\s*太|夫\\s*人|Sir))", "i")) ||
        searchRange.match(/(?:聯\s*絡\s*人|收\s*件\s*人|姓?\s*名)[:：\s]*\s*([\u4e00-\u9fa5]{1,5})/);

    if (nameMatch) {
        var n = cleanLabelValue_V23(nameMatch[1]);
        // V35.5: 排除單個「稱」字，且排除識別出的業務姓名
        if (n.length >= 1 && n !== "稱" && n !== salesName && n.length <= 7 && !/^(地址|重量|日期|單號|公斤|電話|公司|備註|客戶|名稱|時間|業務)/.test(n)) {
            result.contactName = n;
        }
    }

    // V34.25: 全局百家姓地毯式搜索 (保底防護網)
    // V35.7: 現在規定只有在電話號碼旁才執行模糊辨識
    if (!result.contactName && phoneIdx !== -1) {
        // 放寬到百家姓前帶有職業稱謂的 (泥作方秋)
        var surnameMatches = searchRange.match(new RegExp("((?:(?:" + jobPrefixes + ")\\s*)?[" + surnames + "][\\u4e00-\u9fa5]{1,3})", "g"));
        if (surnameMatches) {
            for (var i = 0; i < surnameMatches.length; i++) {
                var n = cleanLabelValue_V23(surnameMatches[i]);
                // V35.7: 排除業務姓名
                if (n.length >= 2 && n !== salesName && n.length <= 6 && !/^(地址|重量|日期|單號|公斤|電話|公司|備註|客戶|名稱|時間|聯絡人|收件人|業務)/.test(n)) {
                    result.contactName = n;
                    break;
                }
            }
        }
    }

    // 4. 日期 (V37.30: 為了防止表格起點切除導致日期遺漏，採用「優先全文搜尋標籤，次之搜尋前半部，最後保底」策略)
    var dateMatch = text.match(/(?:銷\s*貨\s*日\s*期|日\s*期|時\s*間)[:：\s]*\s*(\d{2,4}[\s/-]*\d{1,2}[\s/-]*\d{1,2})/) ||
        metadataText.match(/(?:銷\s*貨\s*日\s*期|日\s*期|時\s*間)[:：\s]*\s*(\d{2,4}[\s/-]*\d{1,2}[\s/-]*\d{1,2})/) ||
        text.match(/(\d{2,4}[/-]\d{1,2}[/-]\d{1,2})/);

    if (dateMatch) {
        var dStr = dateMatch[1];
        var parts = dStr.split(/[/-]/);
        // 如果是 MM/DD 格式，補上今年
        if (parts.length === 2) {
            dStr = new Date().getFullYear() + "/" + dStr;
        } else if (parts.length === 3) {
            // 處理民國年：若年份為 3 碼 (例如 115)
            var year = parseInt(parts[0]);
            if (year < 200) {
                parts[0] = year + 1911;
            }
            dStr = parts.join("/");
        }
        result.date = dStr.replace(/-/g, "/");
        result.date = cleanLabelValue_V23(result.date);
    }

    // V37.30: 智慧備用日期解析 - 當 OCR 完全沒抓到日期標籤時，若單號為標準 9 碼數字(含分公司字尾)，則從單號前6碼(YYMMDD)智慧提取日期！
    if (!result.date && result.orderId) {
        var pureId = result.orderId.replace(/-[安高漢喜]$/i, '').trim();
        if (/^\d{9}$/.test(pureId)) {
            var yy = parseInt(pureId.substring(0, 2), 10);
            var mm = pureId.substring(2, 4);
            var dd = pureId.substring(4, 6);
            var mNum = parseInt(mm, 10);
            var dNum = parseInt(dd, 10);
            if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
                result.date = (yy + 2011) + "/" + mm + "/" + dd;
            }
        }
    }


    // 5. 重量關鍵字強化 (V34.22: 加入「公斤」前綴容錯)
    // V35.8: 也搜尋備註補強區 (backupNoteZone)
    var weightMatch = metadataText.match(/(?:重\s*量)[:：\s]*\s*(\d{1,5}(?:\.\d{1,2})?)/i) ||
        metadataText.match(/(\d{1,5}(?:\.\d{1,2})?)\s*(?:K\s*G|公\s*斤)/i) ||
        (backupNoteZone && backupNoteZone.match(/(\d{1,5}(?:\.\d{1,2})?)\s*(?:K\s*G|公\s*斤)/i));
    if (weightMatch) {
        result.weight = parseFloat(weightMatch[1]) || 0;
    }

    // 6. 到貨時間詞彙擴充 (V34.22: 補上 午前、午後)
    // V35.8: 也搜尋備註補強區 (backupNoteZone)
    var timeSearchText = metadataText + (backupNoteZone ? " " + backupNoteZone : "");
    var timeMatch = timeSearchText.match(/(\d{1,2}[:：]\d{2})/) ||
        timeSearchText.match(/((?:早上|上午|午前|下午|午後|中午前|之前)\s*\d{1,2}點?)/) ||
        timeSearchText.match(/(中午前|午前|午後|上午|下午|早上|中午|晚上)/) ||
        timeSearchText.match(/(\d{1,2}點)/);
    if (timeMatch) {
        result.etaTime = (timeMatch[1] || timeMatch[0]).replace('：', ':');
    }

    // 7. 客戶名稱 (V34.23: 加入標籤過濾, V34.27 防呆: 「名稱」必須接冒號，防止剛好掃到表格標題的「名稱」進而抓到品名)
    var custMatch = metadataText.match(/(?:客\s*戶\s*名\s*稱|客\s*戶|抬\s*頭|名\s*稱\s*[:：])\s*[:：\s]*\s*([^\s]{2,40})/);
    if (!custMatch) {
        // V34.28: 如果在上半部沒抓到，放寬到全文件搜尋 (解決 OCR 把客戶名稱排在後面的問題)
        custMatch = preprocessedText.match(/(?:客\s*戶\s*名\s*稱|客\s*戶|抬\s*頭|名\s*稱\s*[:：])\s*[:：\s]*\s*([^\s]{2,40})/);
    }
    if (custMatch) {
        result.customerName = cleanLabelValue_V23(custMatch[1]);
    }
    var custCodeMatch = preprocessedText.match(/客\s*戶\s*名\s*稱\s*[:：]?\s*.*?\b([A-Z]{1,3}\d{0,6})(?:-\d+)?\b/);
    if (custCodeMatch) {
        result.customerCode = custCodeMatch[1].toUpperCase();
    }

    // 8. 地址 (支援括號內的社區名稱) - V4.1 加入「段」關鍵字
    var addrMatch = preprocessedText.match(/(?:送貨地址|地址|地點)[:：]\s*([^\s\x00-\x1f/]{2,60}(?:路|街|段|巷|弄|號|樓)(?:\([^\)]+\)|\（[^\）]+\）)?)/);
    if (!addrMatch) {
        // V36.27+: 放寬條件，支援「縣市+短字」或「地址: 瑞士/溪湖」這類無路號描述
        addrMatch = preprocessedText.match(/(?:送貨地址|地址|地點)[:：]\s*([^\s]{2,30}(?:\([^\)]+\)|\（[^\）]+\）)?)/) ||
            preprocessedText.match(/([^\s]{2,5}(?:縣|市)[^\s]{2,30}(?:路|街|巷|弄|號|樓|里|鎮|村|鄉)(?:\([^\)]+\)|\（[^\）]+\）)?)/);
    }
    if (addrMatch) {
        var rawParsedAddr = (addrMatch[1] || addrMatch[0]).trim();
        // 將括號內的內容抽離為地點
        var locMatch = rawParsedAddr.match(/\((.*?)\)|（(.*?)）/);
        if (locMatch) {
            result.location = (locMatch[1] || locMatch[2]).trim();
            result.address = rawParsedAddr.replace(/\((.*?)\)|（(.*?)）/, "").trim();
        } else {
            result.address = rawParsedAddr.trim();
        }
    }

    // V4.1 補強：從「導航」關鍵字提取地點 (社區名稱)
    if (!result.location) {
        var navMatch = preprocessedText.match(/(?:導\s*航)[:：]\s*([^\s\x00-\x1f/]{2,20})/);
        if (navMatch) {
            result.location = cleanLabelValue_V23(navMatch[1]);
        }
    }

    // 9. 備註關鍵字與案場資訊 (V34.22: 僅從 metadataText 掃描)
    // V35.8: 也從備註補強區掃描關鍵字
    var noteText = metadataText + (backupNoteZone ? " " + backupNoteZone : "");
    if (result.weight > 0) {
        noteText = noteText.replace(new RegExp(result.weight + "\\s*(KG|公斤|公里|公厅|KG)", "gi"), "");
    }

    // 縮減 lookahead 並排除表格起點字眼
    var ctxMatch = noteText.match(/(?:卸貨區|限高|貨下\s*[bB]\d|換[證証]|限高\s*\d)[^\/／]{0,10}/g);
    if (ctxMatch) {
        let cleanCtx = ctxMatch.map(m => cleanLabelValue_V23(m));
        result.note += " [" + cleanCtx.join(", ") + "]";
    }
    // 10. 備註 (僅在 metadataText 中掃描)
    var bracketRegex = /\[(.*?)\]|【(.*?)】/g;
    var bracketMatch;
    var bracketNotes = [];
    while ((bracketMatch = bracketRegex.exec(metadataText)) !== null) {
        var innerText = bracketMatch[1] || bracketMatch[2];
        if (innerText) {
            bracketNotes.push("[" + innerText.trim() + "]");
        }
    }
    if (bracketNotes.length > 0) {
        result.note = (result.note ? result.note + " " : "") + bracketNotes.join(" ");
    }

    // 尺寸解析（支援 AA/SS 格式 60*120 和 EE 格式 60x120.2cm）
    var sizeMatch = preprocessedText.match(/(\d+(?:\.\d+)?)\s*[x×*X]\s*(\d+(?:\.\d+)?(?:\.\d+)?)\s*(?:cm|CM)?/);
    if (sizeMatch) {
        var s1 = sizeMatch[1];
        var s2 = sizeMatch[2];
        
        // V34.26 防呆機制：若 OCR 誤將前面的字元跟數字連在一起 (例如 批號 8 與 59.8 連成 859.8)
        // 將超過 300 的離譜尺寸前方數字切除，直到小於等於 300
        while (parseFloat(s1) > 300 && s1.length > 2) {
            s1 = s1.substring(1);
            // 如果切掉後變成以 . 開頭，就補回 0
            if (s1.startsWith('.')) s1 = '0' + s1;
        }
        while (parseFloat(s2) > 300 && s2.length > 2) {
            s2 = s2.substring(1);
            if (s2.startsWith('.')) s2 = '0' + s2;
        }
        
        result.size = s1 + 'x' + s2;
    }

    // 箱數解析（三家格式一樣：3箱*2片）
    var boxMatch = preprocessedText.match(/(\d+)\s*箱/);
    if (boxMatch) {
        result.boxes = boxMatch[1] + '箱';
    }

    // 12. 多品項與批號解析 (V11.27: 結構化重構)
    result.items = [];
    // 使用上方定義好的 tableText (包含全圖保底)
    
    if (tableText) {
        var productMap = typeof lookupProductMasterData_V11 === 'function' ? lookupProductMasterData_V11() : {};

        // V11.28: 針對多品項與分次擷取進行代碼定位式優化
        const isWW = result.branch === '漢樺';
        var codes = tableText.match(/\b[A-Z0-9\-/]{4,12}\b/g) || [];
        
        // V37.38: 嚴格篩選出真正的產品編號，排除電話、系統人員、分公司標籤、以及批號或尺寸雜訊
        const filteredCodes = [];
        const seenCodes = new Set();
        
        // Step 1: 預檢候選代碼並標記是否在編號價目表 (productMap) 中
        const candidates = [];
        var hasAnyDbMatch = false;
        
        codes.forEach(c => {
            c = c.trim();
            if (seenCodes.has(c)) return;
            if (/^(AA|EE|SS|WW|Doris|DORIS)$/i.test(c)) return;
            
            var cleanCode = typeof normalizeProductCode_V11 === 'function' ? normalizeProductCode_V11(c) : c.toUpperCase().replace(/\s/g, "");
            var isDbMatch = !!productMap[cleanCode];
            if (isDbMatch) {
                hasAnyDbMatch = true;
            }
            candidates.push({ code: c, isDbMatch: isDbMatch });
            seenCodes.add(c);
        });
        
        // Step 2: 根據資料庫比對結果實施高精度過濾
        candidates.forEach(cand => {
            const c = cand.code;
            if (isWW) {
                // 漢樺：編號為純數字，前導零為正式格式（如 0424001），長度可達 9 碼以上
                // 表內有匹配的直接接受；否則只接受傳統六碼，避免抓入電話/單號雜訊
                var isSixDigit = /^\d{6}$/.test(c);
                if (cand.isDbMatch || isSixDigit) {
                    if (hasAnyDbMatch && !cand.isDbMatch && !isSixDigit) return;
                    filteredCodes.push(c);
                }
            } else {
                // 非漢樺：優先核對價目表；若為新編號，則必須嚴格符合「2個大寫英文 + 4個以上數字，只容許出現 - 符號，絕不包含 / 及其它符號」的標準業務規則
                var isStandardPattern = /^[A-Z]{2}\d{4,}(?:-[A-Z0-9]+)?$/i.test(c);
                if (cand.isDbMatch || isStandardPattern) {
                    if (hasAnyDbMatch && !cand.isDbMatch) return;
                    filteredCodes.push(c);
                }
            }
        });

        // 核心切分：利用產品代號本身作為分割邊界，將表格分割成每個商品獨佔的區間段
        var segments = [];
        for (let i = 0; i < filteredCodes.length; i++) {
            const currentCode = filteredCodes[i];
            const nextCode = filteredCodes[i + 1];
            const startIdx = tableText.indexOf(currentCode);
            const endIdx = nextCode ? tableText.indexOf(nextCode) : tableText.length;
            if (startIdx !== -1) {
                segments.push({
                    code: currentCode,
                    text: tableText.substring(startIdx, endIdx)
                });
            }
        }

        segments.forEach(seg => {
            var code = seg.code;
            var cleanCode = typeof normalizeProductCode_V11 === 'function' ? normalizeProductCode_V11(code) : code.toUpperCase().replace(/\s/g, "");
            var pInfo = productMap[cleanCode] || { name: "", size: "", img: "" };
            
            // B. 抓取該區間對應的數量 (優先匹配帶等號片數或單純片數)
            var qty = "";
            var totalMatch = seg.text.match(/=(\d+)\s*片/) || seg.text.match(/(\d+)\s*片/);
            if (totalMatch) {
                qty = totalMatch[1];
            } else {
                // 保底：抓取該區間中第一個數字作為數量
                var numMatch = seg.text.match(/(\d+)/);
                qty = numMatch ? numMatch[1] : "1";
            }
            
            // C. 放棄批號抓取 (設為空字串，專注於編號與數量的精準抓取)
            var lot = "";
            
            if (code && qty) {
                result.items.push({
                    code: code,
                    qty: qty,
                    lot: lot,
                    name: pInfo.name,
                    size: pInfo.size,
                    img: pInfo.img
                });
            }
        });
        // 如果 segments 失敗，用舊的 rowRegex 做最後保底
        if (result.items.length === 0) {
            var rowRegex = /(\d+)\s+([A-Z0-9]{4,10})\s+.*?\s+(\d+)\s*片/g;
            var m;
            while ((m = rowRegex.exec(tableText)) !== null) {
                var c = m[2];
                var cleanC = typeof normalizeProductCode_V11 === 'function' ? normalizeProductCode_V11(c) : c.toUpperCase().replace(/\s/g, "");
                var p = productMap[cleanC] || { name: "", size: "", img: "" };
                result.items.push({ code: c, qty: m[3], lot: "", name: p.name, size: p.size, img: p.img });
                if (result.items.length >= 10) break;
            }
        }

        // V39.3 備案邏輯改進：不只檢查 items.length，也檢查代號是否有效
        // 條件：items 為空 OR 所有代號都不在 productMap 中（代號無效）
        var needsFallback = result.items.length === 0;
        if (!needsFallback && result.items.length > 0) {
            // 檢查是否所有代號都無效
            var hasValidCode = result.items.some(function(item) {
                var cleanItemCode = typeof normalizeProductCode_V11 === 'function' ? normalizeProductCode_V11(item.code) : item.code.toUpperCase().replace(/\s/g, "");
                return productMap[cleanItemCode];
            });
            needsFallback = !hasValidCode;
        }

        if (needsFallback) {
            var fallbackCode = typeof extractProductCodeFallback === 'function' ? extractProductCodeFallback(tableText) : null;
            if (fallbackCode) {
                var qty = "";
                var totalMatch = tableText.match(/=(\d+)\s*片/) || tableText.match(/(\d+)\s*片/);
                if (totalMatch) qty = totalMatch[1];
                else qty = "1";

                var cleanFallbackCode = typeof normalizeProductCode_V11 === 'function' ? normalizeProductCode_V11(fallbackCode) : fallbackCode.toUpperCase().replace(/\s/g, "");
                var pInfo = productMap[cleanFallbackCode] || { name: "", size: "", img: "" };
                result.items = [{
                    code: fallbackCode,
                    qty: qty,
                    lot: "",
                    name: pInfo.name,
                    size: pInfo.size,
                    img: pInfo.img
                }];
            }
        }

        // V37.33: 優先使用編號從編號價目表 (productMap) 撈出的「標準尺寸」，取代 OCR 直接掃出的「實際尺寸」
        if (result.items && result.items.length > 0) {
            var standardSizes = [];
            result.items.forEach(function(item) {
                if (item.size) {
                    var cleanSize = String(item.size).trim();
                    if (cleanSize && !standardSizes.includes(cleanSize)) {
                        standardSizes.push(cleanSize);
                    }
                }
            });
            if (standardSizes.length > 0) {
                result.size = standardSizes.join(',');
            }
        }
    }

    // 核心欄位檢查
    if (!result.orderId && !result.customerName) {
        result.error = "無法自動辨識關鍵欄位 (單號/客戶)";
        return result;
    }

    // 11. 指送/直送 自動取代 (V34.22: 在上半部搜尋)
    // V36.27+: 改為全域搜尋，支援單號在表格下方的單據 (如雅麗佳案例)
    const directMap = getDirectMap_V20();
    // V41.49: 「指送」比對改成「視窗搜尋」——不再要求關鍵字緊接在冒號後面。
    // 喜悅納的單備註是「736公斤 / 指送：財利」同一行，Vision 常把冒號/斜線/空白讀得亂七八糟，
    // 以前的正則只要冒號後第一個字不是簡稱就整個失敗。現在：找到「指送」後往後取 60 字，
    // 去掉空白，只要對照表任何簡稱出現在這段裡就算命中 (長簡稱優先)。
    var dPos = text.search(/指\s*送|直\s*送/);
    var foundDirect = null;
    if (dPos !== -1) {
        var winRaw = text.substr(dPos, 70).replace(/^(?:指\s*送|直\s*送)\s*[:：\s]*/, "");
        // 切掉後面誤吞的欄位標籤 / 表格標頭
        winRaw = winRaw.replace(/\s*(項\s*次|代\s*號|名\s*稱|數\s*量|單\s*位|備\s*註|頁\s*次|業\s*務|S\/N|銷\s*貨\s*單\s*號).*$/i, "");
        var win = winRaw.replace(/\s+/g, "").toUpperCase();
        var directText = win.split(/[\/|,，、]/)[0] || win;   // 給「指送地址」/ 備註用的第一段

        // Step A: 對照表簡稱只要出現在視窗裡就算 (長的先比，避免「仟聖」蓋掉「仟聖加工」)
        var keyList = [];
        directMap.forEach(function (m) { m.key.split(/[,，、]/).forEach(function (k) { k = String(k).trim().toUpperCase(); if (k) keyList.push({ k: k, m: m, pos: -1 }); }); });
        keyList.forEach(function (e) { e.pos = win.indexOf(e.k); });
        var hits = keyList.filter(function (e) { return e.pos !== -1; }).sort(function (a, b) { return a.pos - b.pos || b.k.length - a.k.length; });
        if (hits.length) foundDirect = hits[0].m;

        // Step A2: 近似比對 — 冷僻字 (棨、仟…) OCR 常認錯，兩字簡稱若只錯一個字、而且只有一家符合，就當它
        var looksLikeAddr = /[\u4e00-\u9fff]+(?:縣|市|區|里|鄰|路|街|巷|弄|號|樓)/.test(directText);
        if (!foundDirect && directText.length >= 2 && directText.length <= 4 && !looksLikeAddr) {
            var cands = [];
            var probe = directText;
            keyList.forEach(function (e) {
                if (e.k.length !== 2) return;
                for (var i = 0; i + 2 <= probe.length; i++) {
                    var w = probe.substr(i, 2);
                    if (w !== e.k && (w[0] === e.k[0] || w[1] === e.k[1])) { cands.push(e.m); return; }
                }
            });
            var uniq = cands.filter(function (m, i, a) { return a.indexOf(m) === i; });
            if (uniq.length === 1) {
                foundDirect = uniq[0];
                result.note = (result.note ? result.note + " " : "") + "[指送辨識：「" + probe + "」≈" + foundDirect.fullName + "]";
            }
        }

        if (foundDirect) {
            // 情境 1: 匹配到熟客清單 -> 套用標準化資訊
            result.note = (result.note ? result.note + " " : "") + "[指送：" + foundDirect.fullName + "]";
            result.address = foundDirect.address;
            result.location = foundDirect.fullName;
        } else if (looksLikeAddr) {
            // 情境 2: 未匹配清單但像地址 -> 視為「指送地址」
            result.address = directText;
            result.location = "[指送地]";
        } else {
            // 情境 3: 認不出來 -> 把 OCR 讀到的原文留在備註，並標記 unmatchedDirect 讓前端提示小姐一鍵建檔
            result.note = (result.note ? result.note + " " : "") + "[指送未辨識：" + (directText || winRaw.substr(0, 12)) + "]";
            result.unmatchedDirect = directText || winRaw.substr(0, 12);
        }
    }

    // V39.28: 判斷是否為既有貨運行/加工廠清單(getDirectMap_V20)裡的地址，
    // 若是，前端「貨運行集貨(打5折)」按鈕預設打勾，小姐不用每次手動勾
    result.suggestCarrier = false;
    if (foundDirect) {
        result.suggestCarrier = true;
    } else if (result.address) {
        result.suggestCarrier = directMap.some(function (m) {
            return result.address.indexOf(m.fullName) !== -1 || m.address === result.address;
        });
    }

    // 唯一鍵
    if (result.branch && result.orderId) {
        result.uniqueKey = result.branch + "-" + result.orderId;
    } else {
        result.uniqueKey = ""; // 如果沒有單號，則不生成 uniqueKey
    }
    result.isValid = true;
    result.wrapSeal = inferWrapSealFromOcr_V11(result, preprocessedText);

    return result;
}

/**
 * 寫入與覆蓋邏輯 (情境 A / B)
 */
/**
 * V43.86: 呼叫 Gemini 2.5 Flash-Lite 視覺模型直接擷取結構化單據 JSON
 * 改善 Vision+Regex 漏字、手寫備註辨識差、以及非產品欄位編號誤掃進品項明細的問題。
 */
function callGeminiOcr_V43(base64Data, loginBranch) {
    if (typeof _requireCtx_ === 'function') _requireCtx_();
    var apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (!apiKey) return null; // 無 Key 時交給上層自動退回 Vision

    var prompt = [
        '你是台灣磁磚物流銷貨單辨識專家。請仔細閱讀這張銷貨單／出貨單圖片（包含印刷字、手寫字、印章、備註、左下角公司代碼），只輸出一個合法 JSON 物件，不要加任何 markdown 標記或額外文字。',
        '',
        '欄位規格（找不到的欄位請填空字串 ""，數字填 0，items 填 []）：',
        '{',
        '  "branch": "分公司名稱（必須是 安帝嘉、高雅瓷、漢樺、喜悅納 之一）。判別優先順序：看單據最左下角兩個英文字母代碼 AA=安帝嘉、EE=高雅瓷、SS=喜悅納、WW=漢樺；若完全看不到再填：' + (loginBranch || '') + '",',
        '  "branchCode": "單據左下角兩個英文字母代碼（如 AA、EE、SS、WW；沒有則空字串）",',
        '  "orderId": "銷貨單號／出貨單號純數字（去除空白，例如 151201015）",',
        '  "date": "送貨日期或單據日期，轉為西元 yyyy/MM/dd（民國年如 115/12/01 請加 1911 變 2026/12/01）",',
        '  "customerName": "客戶名稱（公司行號或門市名稱，不要包含後面如 A140-0 的客戶代號）",',
        '  "customerCode": "客戶名稱後面的客戶代號（例如 A140-0、A022-1；無則空字串）",',
        '  "address": "完整送貨地址（含縣市、區、路街巷弄號樓；若有括號註記社區或貨運行可保留）",',
        '  "location": "社區名稱、建案名、工地名、或貨運行/加工廠簡稱（沒有則空字串）",',
        '  "contactName": "現場聯絡人／收貨人姓名（如 李師父、陳小姐、施威廷；不要填右上角公司業務員）",',
        '  "phone": "聯絡電話或手機（例如 0933-131-963）",',
        '  "weight": 總重量公斤數（純數字，無則 0）,',
        '  "etaTime": "到貨時段或指定時間（如 上午、下午、下午三點前、10:30前、中午前；無則空字串）",',
        '  "size": "磁磚尺寸（如 60x120、6.5x20；無則空字串）",',
        '  "boxes": "全部品項的整箱數加總（例如 6箱 + 4箱 + 4箱 = 14箱，只算整箱、散片不算；填純數字或 XX箱，無則空字串）",',
        '  "salesName": "單據右上角「業務」欄的人名（純姓名，去掉前面員工編號如 214 謝博皓 → 謝博皓）",',
        '  "directTo": "若備註或地址有寫 指送／直送 某貨運行或加工廠，填該名稱；無則空字串",',
        '  "note": "只擷取單據上半部表頭「備註：」欄位內容，以及單據空白處的手寫／大字印章註記（如 需封膠膜、代收、電梯、不可遲到、指送說明、樣品）。嚴禁把明細表格內的 S/N批號、實際尺寸(59.8x119.8)、箱片算式(20箱*2片+0片=40片)、或明細表格最右欄的品項備註(如 社子街8號-工、3F廁所牆) 寫進 note！",',
        '  "items": [ { "code": "產品編號", "qty": 總片數純數字, "boxes": 該列整箱數純數字(如 6箱*2片+1片 填 6，散片不管，無則 0) } ]',
        '}',
        '',
        '【極重要規則】',
        '1. items 只能擷取「明細表格內」的產品代號／品號（例如 BE07201、RE612114、VP36050、PR61275-F）與該列對應的片數（qty）及整箱數（boxes）。嚴禁把表頭單號、統編、客戶代號、電話、S/N批號、頁次、或備註欄的數字放進 items！',
        '2. 箱數計算：若有多個品項（例如項次1寫 6箱*2片+1片、項次2寫 4箱*7片+3片、項次3寫 4箱*2片+0片），每一列都要填該列整箱數 boxes（6、4、4），且頂層 boxes 必須填加總後的整箱數（例如 "14箱"），散片不計入箱數。',
        '3. 罕見字特別注意：單據中常見客戶／加工廠／貨運名稱包含「鏷城實業有限公司」（「鏷」字常被誤看成 鎂/璞/撲/樸/僕，只要單據上出現 鎂城／璞城／撲城／樸城，一律輸出「鏷城」！）、「棨新加工」（「棨」字由戶+攵+木組成，常被誤看成 榮/啟/啓/棐/繁，只要單據上「指送」後面出現形似 榮新/啟新/啓新/棐新/繁新，一律輸出「棨新加工」！）、「仟聖加工」、「晨亦加工」、「金眾加工」、「美和欣倉庫」、「財利貨運」、「弘昇貨運」、「大順貨運」、「安帝嘉」、「喜悅納」、「高雅瓷」、「漢樺」。',
        '4. 所有中文字（包含「磚」「棨」「仟」等筆畫多的字、社區名、手寫備註）請完整辨識不可漏字。'
    ].join('\n');

    var modelCandidates = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash'];
    var usedModel = modelCandidates[0];
    var response = null, code = 0, resText = "";
    var payloadStr = JSON.stringify({
        contents: [{
            parts: [
                { text: prompt },
                { inline_data: { mime_type: "image/jpeg", data: base64Data } }
            ]
        }],
        generationConfig: {
            temperature: 0,
            responseMimeType: "application/json"
        }
    });

    for (var mi = 0; mi < modelCandidates.length; mi++) {
        usedModel = modelCandidates[mi];
        var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + usedModel + ':generateContent?key=' + encodeURIComponent(apiKey);
        response = UrlFetchApp.fetch(url, {
            method: "post",
            contentType: "application/json",
            payload: payloadStr,
            muteHttpExceptions: true
        });
        code = response.getResponseCode();
        resText = response.getContentText();
        if (code >= 200 && code < 300) break;
        if (code !== 404) break; // 非 404 錯誤不重試其他模型
    }
    if (code < 200 || code >= 300) {
        throw new Error("Gemini API HTTP " + code + " (" + usedModel + "): " + resText.substr(0, 260));
    }

    var json = JSON.parse(resText);
    var cand = json && json.candidates && json.candidates[0];
    var text = cand && cand.content && cand.content.parts && cand.content.parts[0] && cand.content.parts[0].text;
    if (!text) throw new Error("Gemini 未回傳有效文字");

    text = String(text).replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    var g = JSON.parse(text);

    // V43.90: 分公司判別強化 (AA/EE/SS/WW 浮水印優先 → 單據業務所屬分公司 → Gemini 判別 → loginBranch)
    var branchCodeMap = { 'AA': '安帝嘉', 'EE': '高雅瓷', 'SS': '喜悅納', 'WW': '漢樺' };
    var shortBranchMap = { '安帝嘉': '安', '高雅瓷': '高', '喜悅納': '喜', '漢樺': '漢' };
    var bcRaw = String(g.branchCode || "").replace(/\s+/g, "").toUpperCase();
    var resolvedBranch = branchCodeMap[bcRaw] || "";
    var cleanSalesName = String(g.salesName || "").replace(/^\d+\s*/, "").trim();
    if (!resolvedBranch && cleanSalesName && typeof _getBranchSalesMap_ === 'function') {
        try {
            var sMap = _getBranchSalesMap_();
            var matchedBranches = [];
            Object.keys(sMap).forEach(function (bk) {
                if ((sMap[bk] || []).indexOf(cleanSalesName) !== -1) matchedBranches.push(bk);
            });
            if (matchedBranches.length === 1) resolvedBranch = matchedBranches[0];
        } catch (be) { }
    }
    if (!resolvedBranch) resolvedBranch = String(g.branch || loginBranch || "漢樺").trim();

    var rawOrderId = String(g.orderId || "").replace(/\s+/g, "").trim();
    var shortBr = shortBranchMap[resolvedBranch] || (resolvedBranch ? resolvedBranch.charAt(0) : "");
    if (rawOrderId && shortBr && !/-[安高喜漢]$/.test(rawOrderId)) {
        rawOrderId = rawOrderId + "-" + shortBr;
    }

    // 罕見字自動校正：「棨新」與「鏷城」（常被誤認成 鎂城/璞城/撲城/樸城）
    var fixRareChars_ = function (s) {
        return String(s || "")
            .replace(/[榮啟啓棐繁柴]新/g, "棨新")
            .replace(/[鎂璞撲樸僕]城/g, "鏷城");
    };

    // 整理並接軌既有業務規則 (品項縮圖/標準尺寸、總箱數加總、指送貨運行對照表、封膠膜推斷)
    var result = {
        branch: resolvedBranch,
        orderId: rawOrderId,
        date: String(g.date || "").trim(),
        customerName: fixRareChars_(String(g.customerName || "").replace(/\s+[A-Z]{1,3}\d{2,5}(?:-\d+)?\s*$/i, "")).trim(),
        customerCode: String(g.customerCode || "").trim().toUpperCase(),
        address: fixRareChars_(g.address).trim(),
        location: fixRareChars_(g.location).trim(),
        contactName: String(g.contactName || "").trim(),
        phone: String(g.phone || "").trim(),
        weight: parseFloat(g.weight) || 0,
        etaTime: String(g.etaTime || "").trim(),
        size: String(g.size || "").trim(),
        boxes: String(g.boxes || "").trim(),
        salesName: cleanSalesName,
        note: fixRareChars_(g.note).trim(),
        items: [],
        isValid: true,
        ocrEngine: usedModel
    };

    // 正規化日期 (若仍是民國年如 115/12/01 → 2026/12/01)
    if (result.date) {
        var dp = result.date.split(/[\/\-]/);
        if (dp.length === 3 && parseInt(dp[0], 10) < 200) {
            result.date = (parseInt(dp[0], 10) + 1911) + "/" + dp[1].padStart(2, "0") + "/" + dp[2].padStart(2, "0");
        }
    }

    // 品項對照編號價目表 (lookupProductMasterData_V11)：補上產品圖與標準尺寸，同時加總各品項整箱數 (散片不管)
    var productMap = {};
    try { if (typeof lookupProductMasterData_V11 === 'function') productMap = lookupProductMasterData_V11() || {}; } catch (pe) { }
    var rawItems = Array.isArray(g.items) ? g.items : [];
    var orderIdClean = result.orderId.toUpperCase().replace(/[^A-Z0-9]/g, "");
    var totalItemBoxes = 0;
    rawItems.forEach(function (it) {
        var c = String((it && it.code) || "").trim().toUpperCase().replace(/\s+/g, "");
        if (!c || c.length < 3) return;
        // 防呆：過濾與銷貨單號相同、或純 8 位以上數字(統編/單號/電話)
        if (orderIdClean && c.replace(/[^A-Z0-9]/g, "") === orderIdClean) return;
        if (/^\d{8,}$/.test(c)) return;
        var q = parseInt((it && it.qty), 10) || 0;
        var bx = parseInt((it && it.boxes), 10) || 0;
        if (bx > 0) totalItemBoxes += bx;
        var cleanC = typeof normalizeProductCode_V11 === 'function' ? normalizeProductCode_V11(c) : c.replace(/\s+/g, "");
        var pInfo = productMap[cleanC] || productMap[c] || productMap[c.replace(/[^A-Z0-9]/g, "")] || null;
        result.items.push({
            code: c,
            qty: q,
            boxes: bx,
            name: pInfo ? (pInfo.name || "") : "",
            img: pInfo ? (pInfo.img || "") : "",
            size: pInfo ? (pInfo.size || "") : ""
        });
    });

    // V43.90: 總箱數統計 (優先用各品項整箱數加總，散片不計；統一格式化為「XX箱」)
    if (totalItemBoxes > 0) {
        result.boxes = totalItemBoxes + "箱";
    } else if (result.boxes) {
        var bm = result.boxes.match(/(\d+)/);
        if (bm && parseInt(bm[1], 10) > 0) result.boxes = parseInt(bm[1], 10) + "箱";
    }

    // V43.93: 尺寸一律改用產品編號從《編號價目表》撈取標準尺寸（不用單據上的實際毫米尺寸如 59.8x119.8x0.91）
    var stdSizes = [];
    result.items.forEach(function (it) {
        var s = String(it.size || "").trim();
        if (s && stdSizes.indexOf(s) === -1) stdSizes.push(s);
    });
    result.size = stdSizes.join(",");

    // V43.92/V43.93: 清理備註中的重複重量與不該出現的 S/N批號／箱片換算雜訊
    if (result.note) {
        result.note = result.note
            .replace(/S\/N\s*批號[^\n\r]*/gi, "")
            .replace(/\d+\s*箱\s*\*\s*\d+\s*片(?:\s*\+\s*\d+\s*片)?\s*=\s*\d+\s*片/g, "")
            .trim();
    }
    if (result.weight > 0 && result.note) {
        result.note = result.note
            .replace(/(?:約\s*)?\d+(?:\.\d+)?\s*(?:公斤|KG|kg)\s*[\/／,，、]?\s*/gi, "")
            .replace(/^[\/／,，、\s]+/, "")
            .replace(/[\/／,，、\s]+$/, "")
            .replace(/[\/／]{2,}/g, "/")
            .trim();
    }

    // 指送 / 貨運行對照表自動套用 (含「棨新」等罕見字校正與 2 字近似比對)
    var directMap = [];
    try { directMap = getDirectMap_V20() || []; } catch (de) { }
    var directProbe = fixRareChars_(g.directTo).trim();
    if (!directProbe && (result.note || "").search(/指\s*送|直\s*送/) !== -1) {
        var dm = result.note.match(/(?:指\s*送|直\s*送)\s*[:：\s]*([^\s,，、\/]+)/);
        if (dm) directProbe = fixRareChars_(dm[1]);
    }
    var foundDirect = null;
    if (directProbe && directMap.length) {
        var probeUp = directProbe.replace(/\s+/g, "").toUpperCase();
        var keyList = [];
        directMap.forEach(function (m) {
            m.key.split(/[,，、]/).forEach(function (k) {
                k = String(k).trim().toUpperCase();
                if (k) keyList.push({ k: k, m: m });
            });
        });
        keyList.sort(function (a, b) { return b.k.length - a.k.length; });
        for (var ki = 0; ki < keyList.length; ki++) {
            if (probeUp.indexOf(keyList[ki].k) !== -1 || keyList[ki].k.indexOf(probeUp) !== -1) {
                foundDirect = keyList[ki].m;
                break;
            }
        }
        // Step A2: 2 字簡稱若只差一字（冷僻字誤讀）且唯一命中，自動對上
        if (!foundDirect && probeUp.length >= 2 && probeUp.length <= 6) {
            var cands = [];
            keyList.forEach(function (e) {
                if (e.k.length !== 2) return;
                for (var pi = 0; pi + 2 <= probeUp.length; pi++) {
                    var w = probeUp.substr(pi, 2);
                    if (w !== e.k && (w[0] === e.k[0] || w[1] === e.k[1])) { cands.push(e.m); return; }
                }
            });
            var uniq = cands.filter(function (m, idx2, arr) { return arr.indexOf(m) === idx2; });
            if (uniq.length === 1) foundDirect = uniq[0];
        }
        if (foundDirect) {
            // V43.92: 指送已確定時，直接把原文中的「指送:XXX」替換成單一「[指送：全名]」，不重複出現兩個指送
            var tag = "[指送：" + foundDirect.fullName + "]";
            var cleanedNote = String(result.note || "")
                .replace(/\[指送[：:][^\]]*\]/g, "")
                .replace(/(?:指\s*送|直\s*送)\s*[:：\s]*[^\s,，、\/\n\r]+/g, "")
                .replace(/[\/／,，、\s]+$/g, "")
                .replace(/^[\/／,，、\s]+/g, "")
                .replace(/\n{2,}/g, "\n")
                .trim();
            result.note = cleanedNote ? (cleanedNote + " " + tag) : tag;
            result.address = foundDirect.address;
            result.location = foundDirect.fullName;
        } else {
            var looksLikeDirectAddr = /[\u4e00-\u9fff]+(?:縣|市|區|里|鄰|路|街|巷|弄|號|樓)/.test(directProbe);
            if (!looksLikeDirectAddr && directProbe.length >= 2) {
                result.unmatchedDirect = directProbe;
            }
        }
    }

    result.suggestCarrier = !!foundDirect || (!!result.address && directMap.some(function (m) {
        return result.address.indexOf(m.fullName) !== -1 || m.address === result.address;
    }));
    result.uniqueKey = (result.branch && result.orderId) ? (result.branch + "-" + result.orderId) : "";
    result.wrapSeal = inferWrapSealFromOcr_V11(result, (result.note || "") + " " + (result.address || ""));
    return { data: result, rawText: text };
}

/**
 * 前端呼叫入口：處理圖片辨識並回傳解析結果
 * V43.86: 優先使用 Gemini 2.5 Flash-Lite，失敗或未設 Key 時自動退回 Google Cloud Vision。
 */
function processVisionOcr_Backend(base64Image, loginBranch, token) {
    _requireAdmin_(token); // V41: API 按次計費，只允許已登入的管理端呼叫
    var salesMap = {};
    try { if (typeof _getBranchSalesMap_ === 'function') salesMap = _getBranchSalesMap_(); } catch (smErr) { }
    try {
        var parsed = null;
        var rawText = "";
        var geminiFallbackReason = "";

        // 1. 優先嘗試 Gemini 2.5 Flash-Lite
        var hasGemKey = !!PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
        if (!hasGemKey) {
            geminiFallbackReason = "GAS 指令碼屬性尚未設定 GEMINI_API_KEY";
        } else {
            try {
                var gemRes = callGeminiOcr_V43(base64Image, loginBranch);
                if (gemRes && gemRes.data) {
                    parsed = gemRes.data;
                    rawText = gemRes.rawText || "";
                } else {
                    geminiFallbackReason = "Gemini 回傳空值";
                }
            } catch (gemErr) {
                geminiFallbackReason = gemErr.message || "Gemini 呼叫失敗";
                console.warn("Gemini 2.5 Flash-Lite 失敗，自動退回 Vision OCR: " + geminiFallbackReason);
            }
        }

        // 2. Fallback: Google Cloud Vision API + 規則引擎
        if (!parsed) {
            rawText = callVisionAI(base64Image);
            if (!rawText) return { success: false, error: "無法從圖片中辨識出文字" };
            var cleanText = preprocessOcrText(rawText);
            parsed = parseOcrToOrder_V2(cleanText, loginBranch);
            parsed.ocrEngine = "vision-fallback";
            parsed.ocrFallbackReason = geminiFallbackReason;
        }

        // V43.49: 單據上的業務名要對到「該分公司白名單身分類型=業務」才帶入指派；小姐(行政)或對不到的一律不帶
        try { parsed.assignedSales = _matchSalesName_(parsed.salesName, parsed.branch || loginBranch); } catch (se) { parsed.assignedSales = ""; }

        // 4. 回傳給前端展示與確認 (順帶最新 branchSalesMap，確保下拉選單永遠有業務可選)
        return { success: true, data: parsed, rawText: rawText, branchSalesMap: salesMap };
    } catch (e) {
        return { success: false, error: "辨識過程出錯：" + e.message };
    }
}

/**
 * 內部函式：呼叫 Google Cloud Vision API
 */
function callVisionAI(base64Data) {
    if (typeof _requireCtx_ === 'function') _requireCtx_();
    var apiKey = PropertiesService.getScriptProperties().getProperty('VISION_API_KEY');
    if (!apiKey) throw new Error("未設定 VISION_API_KEY，請聯繫管理員。");

    var url = 'https://vision.googleapis.com/v1/images:annotate?key=' + apiKey;

    var payload = {
        requests: [{
            image: { content: base64Data },
            features: [{ type: "TEXT_DETECTION" }]
        }]
    };

    var options = {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
    };

    var response = UrlFetchApp.fetch(url, options);
    var resText = response.getContentText();
    var json = JSON.parse(resText);

    // V35.3: 強化錯誤診斷 - 若 API 回傳 error 欄位，直接回傳詳細錯誤
    if (json.error) {
        throw new Error("Vision API 錯誤: " + json.error.message + " (Code: " + json.error.code + ")");
    }

    if (json.responses && json.responses[0]) {
        var res = json.responses[0];
        if (res.error) {
             throw new Error("Vision API 單筆錯誤: " + res.error.message);
        }
        if (res.textAnnotations && res.textAnnotations[0]) {
             return res.textAnnotations[0].description;
        }
    }
    return "";
}

function upsertOrderFromOcr_V2_impl_(parsedData, token) {
    _requireAdmin_(token);
    if (!parsedData || !parsedData.isValid) {
        return { success: false, error: (parsedData && parsedData.error) || "資料無效" };
    }

    // V41 加速：地理編碼不需要試算表鎖，先在鎖外做，讓前端多筆並行時彼此不卡
    // (縮圖上傳改在鎖內、確認允許寫入之後才做，避免「禁止覆蓋」的單也留下公開分享的孤兒檔案)
    var uploadThumbIfNeeded = function () {
        if (parsedData.thumbnailB64 && !parsedData.thumbnail) {
            try {
                var thumbUrl = uploadFile({ contents: parsedData.thumbnailB64, mimeType: "image/jpeg", folderName: "OCR_Thumbnails" }, "OCR_" + (parsedData.orderId || ""));
                parsedData.thumbnail = (thumbUrl && thumbUrl.indexOf("Error") === -1) ? thumbUrl : "";
            } catch (thErr) { parsedData.thumbnail = ""; }
        }
        delete parsedData.thumbnailB64;
    };
    // V43.81: 將耗時的「縮圖上傳 Drive」、「偏遠判定」、「貨運行判定」、「地理編碼」全部移到 ScriptLock 之前，
    // 讓握鎖時間由 8~15 秒驟降至 < 0.8 秒，徹底消除多人同時建單／排車／驗貨時的「單據寫入鎖定」逾時！
    uploadThumbIfNeeded();
    var lat = "", lng = "";
    if (parsedData.address) {
        try {
            var geo = Maps.newGeocoder().geocode(parsedData.address).results[0];
            if (geo) { lat = geo.geometry.location.lat; lng = geo.geometry.location.lng; }
        } catch (e) { }
    }
    var remoteInfo = { isRemote: "否" };
    if (parsedData.address && typeof FreightEngine !== 'undefined' && FreightEngine.getRemoteInfo) {
        try { remoteInfo = FreightEngine.getRemoteInfo(parsedData.address); } catch (e) { }
    }
    var preAutoCarrier = !parsedData.carrierFlag && _isCarrierAddress_(parsedData.address);

    var lock = LockService.getScriptLock();
    try {
        if (!lock.tryLock(45000)) return { success: false, error: "系統忙碌中 (單據寫入鎖定)，請稍後再試。" };

        var ss = typeof getSS_V11 === 'function' ? getSS_V11() : SpreadsheetApp.openById(V11_PROD_CONFIG.SS_ID);
        
        // V12 / V43.83 路由優化：勾選業務配送或指派特定業務 → 寫入「業務配送清單」，不進入排車系統
        var assignedSales = String(parsedData.assignedSales || "").trim();
        var isSalesRoute = !!parsedData.isSalesDelivery || !!assignedSales;
        var targetSheetName = isSalesRoute ? "業務配送清單" : V11_PROD_CONFIG.SHEET_TASKS;
        var sheet;
        
        if (isSalesRoute) {
            sheet = ensureSalesDeliverySheet_Core(ss); // 自動確保業務表單存在且有標頭
        } else {
            sheet = ss.getSheetByName(V11_PROD_CONFIG.SHEET_TASKS);
        }

        var data = sheet.getDataRange().getValues();
        var headers = data[0].map(function (h) { return String(h).trim(); });
        if ((headers.indexOf("單號") === -1 || headers.indexOf("貨運行標示") === -1) && typeof ensureHeaders_V11 === 'function') {
            ensureHeaders_V11(sheet);
            data = sheet.getDataRange().getValues();
            headers = data[0].map(function (h) { return String(h).trim(); });
        }

        // Ensure 品項1編號 ... 品項10數量 columns exist in SHEET_TASKS
        var maxItemsSupported = 10;
        for (var n = 1; n <= maxItemsSupported; n++) {
            var colCodeName = "品項" + n + "編號";
            var colQtyName = "品項" + n + "數量";
            if (headers.indexOf(colCodeName) === -1) {
                var lastCol = sheet.getLastColumn();
                sheet.getRange(1, lastCol + 1, 1, 2).setValues([[colCodeName, colQtyName]]);
                headers.push(colCodeName, colQtyName);
            }
        }

        // 動態欄位綁定
        var idx = {
            date: headers.indexOf("日期"),
            branch: headers.indexOf("分公司"),
            orderId: headers.indexOf("單號"),
            customer: headers.indexOf("客戶"),
            phone: headers.indexOf("聯絡電話"),
            address: headers.indexOf("送貨地址"),
            location: headers.indexOf("地點"), // 新增地點欄位映射
            weight: headers.indexOf("重量(kg)"),
            size: headers.indexOf("尺寸"),
            boxes: headers.indexOf("箱數"),
            eta: headers.indexOf("到貨時間"),
            specifiedArrive: headers.indexOf("指定到貨時間"), // V40: 強制指定到貨時間
            note: headers.indexOf("備註"),
            wrapSeal: typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, ["封膠膜", "膠膜", "封膜"]) : headers.indexOf("封膠膜"),
            vehicle: headers.indexOf("車牌"),
            driver: typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, ["派遣司機", "司機"]) : headers.indexOf("派遣司機"),
            status: headers.indexOf("狀態"),
            seq: headers.indexOf("順序"),
            lat: headers.indexOf("緯度"),
            lng: headers.indexOf("經度"),
            contact: typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, "CONTACT") : headers.indexOf("聯絡人"),
            thumbnail: typeof findHIdx_Core === 'function' ? findHIdx_Core(headers, "THUMBNAIL") : headers.indexOf("貨單縮圖"), // V36.6
            // V39.23: 偏遠地區/貨運行折扣，掃描建單當下就寫入，不用等對帳頁面才動態算
            isRemote: headers.indexOf("是否偏遠"),
            carrierFlag: headers.indexOf("貨運行標示"),
            carrierDiscount: headers.indexOf("貨運行折扣")
        };

        // (remoteInfo 已於鎖外算好)

        for (var n = 1; n <= maxItemsSupported; n++) {
            idx["itemCode" + n] = headers.indexOf("品項" + n + "編號");
            idx["itemQty" + n] = headers.indexOf("品項" + n + "數量");
        }

        // V35.7.1: 修復電話長度截斷聯絡人 Bug，容忍市話空白
        const APP_VERSION = "V35.7.1";
        // 尋找是否已存在 (單號+分公司)
        var targetRow = -1;
        var currentStatus = "";
        for (var i = 1; i < data.length; i++) {
            var b = String(data[i][idx.branch]).trim();
            var o = String(data[i][idx.orderId]).trim();
            if (b + "-" + o === parsedData.uniqueKey) {
                targetRow = i + 1; // 1-based index for row
                currentStatus = String(data[i][idx.status]).trim();
                if (currentStatus === "") currentStatus = "待指派";
                break;
            }
        }

        // (經緯度已在鎖外算好)

        // V36.2: 地址重複檢查 (防止跨公司重複配送)
        var addressConflict = null;
        var todayStr = parsedData.date || Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy/MM/dd");

        if (typeof _clearWarRoomCache_ === 'function') _clearWarRoomCache_(); // V36.2: 成功寫入後清除快取
        if (targetRow !== -1) {
            // 情境 B: 已存在
            if (currentStatus === "待指派" || currentStatus === "未指派" || currentStatus === "未派車" || currentStatus === "") {
                uploadThumbIfNeeded();
                // 允許覆蓋 —— V41: 改為修改整列陣列後一次 setValues (舊版最多 ~40 次 setValue，每次一趟來回)
                var rowVals = data[targetRow - 1].slice();
                while (rowVals.length < headers.length) rowVals.push("");
                var setCell = function (ci, val) { if (ci !== -1 && ci !== undefined) rowVals[ci] = val; };
                if (parsedData.weight) setCell(idx.weight, parsedData.weight);
                if (parsedData.size) setCell(idx.size, parsedData.size);
                if (parsedData.boxes) setCell(idx.boxes, parsedData.boxes);
                if (parsedData.note) setCell(idx.note, parsedData.note);
                setCell(idx.wrapSeal, (typeof normalizeWrapSeal_Core === 'function' ? normalizeWrapSeal_Core(parsedData.wrapSeal) : (String(parsedData.wrapSeal || "").indexOf("封") !== -1 ? "封" : "")));
                if (parsedData.address) setCell(idx.address, parsedData.address);
                if (parsedData.location) setCell(idx.location, parsedData.location);
                if (parsedData.phone) setCell(idx.phone, "'" + parsedData.phone);
                if (parsedData.contactName) setCell(idx.contact, parsedData.contactName);
                if (parsedData.etaTime) setCell(idx.eta, parsedData.etaTime);
                if (parsedData.specifiedArrive) setCell(idx.specifiedArrive, parsedData.specifiedArrive); // V40
                if (parsedData.thumbnail) setCell(idx.thumbnail, parsedData.thumbnail); // V36.6
                setCell(idx.isRemote, remoteInfo.isRemote); // V39.23
                // V41.50: 指送貨運行/加工廠 → 一律貨運行集貨 (不靠前端按鈕)
                var autoCarrierU = !parsedData.carrierFlag && _isCarrierAddress_(parsedData.address);
                setCell(idx.carrierFlag, parsedData.carrierFlag || (autoCarrierU ? "貨運行集貨" : "")); // V39.23
                setCell(idx.carrierDiscount, parsedData.carrierFlag ? (parsedData.carrierDiscount || 1) : (autoCarrierU ? 0.5 : 1)); // V39.23
                if (lat && lng) { setCell(idx.lat, lat); setCell(idx.lng, lng); }
                if (assignedSales) {
                    setCell(idx.driver, assignedSales);
                    setCell(idx.status, "配送中");
                }

                // 寫入品項明細到主表欄位
                if (parsedData.items && parsedData.items.length > 0) {
                    for (var n = 1; n <= maxItemsSupported; n++) {
                        var item = parsedData.items[n - 1] || { code: "", qty: "" };
                        setCell(idx["itemCode" + n], item.code);
                        setCell(idx["itemQty" + n], item.qty);
                    }
                }
                sheet.getRange(targetRow, 1, 1, rowVals.length).setValues([rowVals]);
                if (isSalesRoute) {
                    sortSalesSheetByCompany_Core(sheet);
                }

                return { success: true, message: (assignedSales ? "已派給業務 [" + assignedSales + "]：" : "已更新現有待指派單據與明細：") + parsedData.uniqueKey, data: parsedData };
            } else {
                return { success: false, error: "單據 [" + parsedData.uniqueKey + "] 已處於「" + currentStatus + "」狀態，禁止覆蓋更新。" };
            }
        } else {
            // 情境 A: 不存在 -> 新增一筆
            uploadThumbIfNeeded();
            var newRow = new Array(headers.length).fill("");
            if (idx.date !== -1) newRow[idx.date] = parsedData.date || todayStr;
            if (idx.branch !== -1) newRow[idx.branch] = parsedData.branch;
            if (idx.orderId !== -1) newRow[idx.orderId] = parsedData.orderId;
            if (idx.customer !== -1) newRow[idx.customer] = parsedData.customerName || "OCR解析代查";
            if (idx.phone !== -1) newRow[idx.phone] = "'" + parsedData.phone;
            if (idx.contact !== -1) newRow[idx.contact] = parsedData.contactName || "";
            if (idx.address !== -1) newRow[idx.address] = parsedData.address;
            if (idx.location !== -1) newRow[idx.location] = parsedData.location || "";
            if (idx.weight !== -1) newRow[idx.weight] = parsedData.weight || 0;
            if (idx.size !== -1 && parsedData.size) newRow[idx.size] = parsedData.size;
            if (idx.boxes !== -1 && parsedData.boxes) newRow[idx.boxes] = parsedData.boxes;
            if (idx.eta !== -1) newRow[idx.eta] = parsedData.etaTime;
            if (idx.specifiedArrive !== -1) newRow[idx.specifiedArrive] = parsedData.specifiedArrive || ""; // V40
            if (idx.isRemote !== -1) newRow[idx.isRemote] = remoteInfo.isRemote; // V39.23
            var autoCarrierN = preAutoCarrier; // V43.81: 已於鎖外判定
            if (idx.carrierFlag !== -1) newRow[idx.carrierFlag] = parsedData.carrierFlag || (autoCarrierN ? "貨運行集貨" : ""); // V39.23
            if (idx.carrierDiscount !== -1) newRow[idx.carrierDiscount] = parsedData.carrierFlag ? (parsedData.carrierDiscount || 1) : (autoCarrierN ? 0.5 : 1); // V39.23
            if (idx.note !== -1) newRow[idx.note] = parsedData.note;
            if (idx.wrapSeal !== -1) newRow[idx.wrapSeal] = (typeof normalizeWrapSeal_Core === 'function' ? normalizeWrapSeal_Core(parsedData.wrapSeal) : (String(parsedData.wrapSeal || "").indexOf("封") !== -1 ? "封" : ""));
            if (idx.status !== -1) newRow[idx.status] = assignedSales ? "配送中" : "待指派";
            if (idx.vehicle !== -1) newRow[idx.vehicle] = "";
            if (idx.driver !== -1 && assignedSales) newRow[idx.driver] = assignedSales;
            if (idx.seq !== -1) newRow[idx.seq] = "";
            if (idx.lat !== -1) newRow[idx.lat] = lat;
            if (idx.lng !== -1) newRow[idx.lng] = lng;
            if (idx.thumbnail !== -1) newRow[idx.thumbnail] = parsedData.thumbnail || "";

            // 把品項填入 row 陣列中
            if (parsedData.items && parsedData.items.length > 0) {
                for (var n = 1; n <= maxItemsSupported; n++) {
                    var item = parsedData.items[n - 1] || { code: "", qty: "" };
                    var colCodeIdx = idx["itemCode" + n];
                    var colQtyIdx = idx["itemQty" + n];
                    if (colCodeIdx !== -1) newRow[colCodeIdx] = item.code;
                    if (colQtyIdx !== -1) newRow[colQtyIdx] = item.qty;
                }
            }

            sheet.appendRow(newRow);
            
            // V12: 若寫入業務表，執行自動排序
            if (isSalesRoute) {
                sortSalesSheetByCompany_Core(sheet);
            }
            
            return { success: true, message: (assignedSales ? "已派給業務 [" + assignedSales + "]（" + targetSheetName + "）：" : "已成功新增至 [" + targetSheetName + "]：") + parsedData.uniqueKey, data: parsedData };
        }
    } catch (e) {
        return { success: false, error: "upsertOrder 執行錯誤: " + e.message };
    } finally {
        lock.releaseLock();
    }
}

/**
 * V39.3: 備案代號提取 - 當 OCR 識別失敗時，從表格文本中提取符合「2英文+5~6數字」的代號
 * 改進版：去掉 \b 邊界，處理換行符和特殊字符的分散格式
 * 處理字母 O 與數字 0 的混淆 (例如 RO54505 被識別成 R054505)
 * 例如：RE612114、AA61250、RO54505、KP12010
 */
function extractProductCodeFallback(tableText) {
    if (!tableText) return null;
    // 模式 1: 標準「2英文+5~6數字」(不用 \b 邊界，處理換行和特殊字符)
    var codePattern1 = /([A-Z]{2}\d{5,6})/i;
    var match = tableText.match(codePattern1);
    if (match) return match[1].toUpperCase();

    // 模式 2: O/0混淆「1英文+1數字+5數字」(如 R054505 應為 RO54505)
    var codePattern2 = /([A-Z][0O]\d{5})/i;
    match = tableText.match(codePattern2);
    if (match) {
        var code = match[1].toUpperCase();
        // 自動修正：R0 → RO (假設第二位是被誤識為0的O)
        code = code.replace(/([A-Z])0(\d)/, "$1O$2");
        return code;
    }
    return null;
}
