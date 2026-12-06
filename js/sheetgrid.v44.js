/* =====================================================================
           V44.26: 戰情室 Excel 風格訂單總表控制器
           多選前三天/今日/後三天 + 日曆期間 + 無人簽收(咖啡呼吸框)/破損照片(紫呼吸框) + 下貨/破損照預覽下載
           ===================================================================== */
        (function initSheetGrid() {
            const activeDays = { prev3: false, today: true, next3: false, unassigned: false };
            let specialFilter = { unattended: false, damaged: false };
            let externalOnly = false;
            const selectedDrivers = new Set();
            const selectedStatuses = new Set();
            let lastDriverOpts = [];
            let lastStatusOpts = [];
            let calStart = '', calEnd = '';
            let extraRangeTasks = [];
            let lastLoadedRangeKey = '';
            let showInsertRow = false;
            let renderedTasks = [];
            let sortKey = 'id';
            let sortDir = 1;
            const BRANCHES = ['安帝嘉', '高雅瓷', '喜悅納', '漢樺'];
            const BRANCH_SHORT = { '安帝嘉': '安', '高雅瓷': '高', '喜悅納': '喜', '漢樺': '漢' };
            const BRANCH_COLOR = { '安帝嘉': '#22c55e', '高雅瓷': '#f472b6', '喜悅納': '#3b82f6', '漢樺': '#f59e0b' };
            const selectedBranches = new Set(BRANCHES);
            const PREF_KEY = 'tts_sg_prefs_v44';
            function savePrefs() {
                try {
                    localStorage.setItem(PREF_KEY, JSON.stringify({
                        activeDays: activeDays,
                        specialFilter: specialFilter,
                        externalOnly: externalOnly,
                        branches: Array.from(selectedBranches),
                        drivers: Array.from(selectedDrivers),
                        statuses: Array.from(selectedStatuses),
                        calStart: calStart,
                        calEnd: calEnd,
                        sortKey: sortKey,
                        sortDir: sortDir
                    }));
                } catch (e) { }
            }
            function syncControlStates() {
                document.querySelectorAll('[data-sgday]').forEach(b => {
                    const k = b.getAttribute('data-sgday');
                    b.classList.toggle('active', !!activeDays[k]);
                });
                const uBtn = document.getElementById('sgUnattendedBtn');
                const dBtn = document.getElementById('sgDamagedBtn');
                const extBtn = document.getElementById('sgExternalBtn');
                if (uBtn) uBtn.classList.toggle('active-brown', !!specialFilter.unattended);
                if (dBtn) dBtn.classList.toggle('active-purple', !!specialFilter.damaged);
                if (extBtn) extBtn.classList.toggle('active-ext', !!externalOnly);
                const cs = document.getElementById('sgCalStart'), ce = document.getElementById('sgCalEnd'), clr = document.getElementById('sgCalClrBtn');
                if (cs && cs.value !== calStart) cs.value = calStart;
                if (ce && ce.value !== calEnd) ce.value = calEnd;
                if (clr) clr.style.display = (calStart || calEnd) ? 'inline-block' : 'none';
            }
            (function loadPrefs() {
                try {
                    const p = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
                    if (!p || typeof p !== 'object') return;
                    if (p.activeDays && typeof p.activeDays === 'object') {
                        ['prev3', 'today', 'next3', 'unassigned'].forEach(k => {
                            if (typeof p.activeDays[k] === 'boolean') activeDays[k] = p.activeDays[k];
                        });
                    }
                    if (p.specialFilter && typeof p.specialFilter === 'object') {
                        specialFilter.unattended = !!p.specialFilter.unattended;
                        specialFilter.damaged = !!p.specialFilter.damaged;
                    }
                    if (typeof p.externalOnly === 'boolean') externalOnly = p.externalOnly;
                    if (Array.isArray(p.branches)) {
                        selectedBranches.clear();
                        p.branches.forEach(b => { if (BRANCHES.indexOf(b) !== -1) selectedBranches.add(b); });
                    }
                    if (Array.isArray(p.drivers)) {
                        selectedDrivers.clear();
                        p.drivers.forEach(d => { if (d) selectedDrivers.add(String(d)); });
                    }
                    if (Array.isArray(p.statuses)) {
                        selectedStatuses.clear();
                        p.statuses.forEach(s => { if (s) selectedStatuses.add(String(s)); });
                    }
                    if (typeof p.calStart === 'string') calStart = p.calStart;
                    if (typeof p.calEnd === 'string') calEnd = p.calEnd;
                    if (typeof p.sortKey === 'string' && p.sortKey) sortKey = p.sortKey;
                    if (p.sortDir === 1 || p.sortDir === -1) sortDir = p.sortDir;
                } catch (e) { }
            })();
            let isRangeLoading = false;
            let isSyncing = true;
            function updateLoadingBar() {
                const bar = document.getElementById('sgLoadingBar');
                if (bar) bar.classList.toggle('active', !!(isRangeLoading || isSyncing));
            }
            const BRANCH_ROW_CLASS = {
                '高雅瓷': 'sg-br-gaoya',
                '喜悅納': 'sg-br-xiyue',
                '安帝嘉': 'sg-br-andi',
                '漢樺':   'sg-br-hanhua'
            };
            const STATUSES = ['待指派', '待排車', '已指派', '配送中', '已送達', '退貨', '已完成', '退回分公司'];
            const SLOTS = ['', '上午', '下午', '上午/下午', '不限'];

            function fmtDate(d) {
                return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
            }
            const WK_MAP = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
            function fmtShortDate(ymd) {
                const s = String(ymd || '').trim().replace(/-/g, '/');
                const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
                if (!m) return s;
                const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
                const dt = new Date(y, mo - 1, da);
                const wk = isNaN(dt.getTime()) ? '' : '(' + WK_MAP[dt.getDay()] + ')';
                return String(y).slice(-2) + '/' + mo + '/' + da + wk;
            }
            function shortCust(raw) {
                let s = String(raw || '').replace(/\(.*?\)|（.*?）/g, '').trim();
                const re = /(室內裝修|室內設計|裝修|設計|工程|建材|磁磚|陶瓷|企業|實業|股份|有限|公司|國際|開發|貿易|精品|衛浴|廚具|門市|展示中心|商行|行號|收退貨|收貨|退貨|倉庫|加工廠|材料行|行)$/g;
                s = s.replace(re, '').trim().replace(re, '').trim();
                return s || String(raw || '').trim();
            }
            function initColResizers() {
                const table = document.getElementById('sgMainTable');
                if (!table || table.dataset.resizersReady) return;
                table.dataset.resizersReady = '1';
                let savedW = {};
                try { savedW = JSON.parse(localStorage.getItem('tts_sg_col_widths_v44') || '{}') || {}; } catch (e) { }
                table.querySelectorAll('thead th').forEach(th => {
                    const colKey = th.getAttribute('data-sgcol') || '';
                    if (colKey && savedW[colKey]) th.style.width = savedW[colKey] + 'px';
                    const handle = document.createElement('div');
                    handle.className = 'sg-col-resizer';
                    handle.addEventListener('click', e => e.stopPropagation());
                    handle.addEventListener('pointerdown', e => {
                        e.stopPropagation();
                        e.preventDefault();
                        const startX = e.clientX;
                        const startW = th.offsetWidth;
                        handle.classList.add('resizing');
                        function onMove(ev) {
                            const nw = Math.max(38, startW + (ev.clientX - startX));
                            th.style.width = nw + 'px';
                        }
                        function onUp() {
                            handle.classList.remove('resizing');
                            window.removeEventListener('pointermove', onMove);
                            window.removeEventListener('pointerup', onUp);
                            if (colKey) {
                                savedW[colKey] = th.offsetWidth;
                                try { localStorage.setItem('tts_sg_col_widths_v44', JSON.stringify(savedW)); } catch (er) { }
                            }
                        }
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                    });
                    th.appendChild(handle);
                });
            }
            function addDays(base, delta) {
                const d = new Date(base.getTime() + delta * 86400000);
                return fmtDate(d);
            }
            function esc(v) {
                return String(v === null || v === undefined ? '' : v)
                    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            }
            function toDriveDownloadUrl(url) {
                const s = String(url || '').trim();
                if (!s) return '';
                const m = s.match(/(?:\/d\/|[?&]id=)([a-zA-Z0-9_-]{15,})/);
                if (m && m[1]) return 'https:' + '/' + '/drive.google.com/uc?export=download&id=' + m[1];
                return s;
            }
            function setStatus(txt) {
                const el = document.getElementById('sgStatusText');
                if (el) el.textContent = txt;
            }

            function fetchRangeIfNeeded(sd, ed) {
                const key = sd + '~' + ed;
                if (key === lastLoadedRangeKey) return;
                if (typeof google === 'undefined' || !google.script || !google.script.run || !ATOKEN()) return;
                lastLoadedRangeKey = key;
                // V44.32: 先秒開本機快取 (若有)，同時背景同步最新資料並顯示頂部流光載入條
                try {
                    const rc = JSON.parse(localStorage.getItem('tts_sg_range_cache_v44') || '{}');
                    if (rc && rc.key === key && Array.isArray(rc.tasks) && (Date.now() - (rc.ts || 0)) < 15 * 60 * 1000) {
                        extraRangeTasks = rc.tasks;
                    }
                } catch (e) { }
                isRangeLoading = true;
                updateLoadingBar();
                render();
                setStatus('載入 ' + sd + (ed !== sd ? (' ~ ' + ed) : '') + ' 資料中...');
                google.script.run
                    .withSuccessHandler(res => {
                        isRangeLoading = false;
                        updateLoadingBar();
                        if (res && res.success && Array.isArray(res.tasks)) {
                            extraRangeTasks = res.tasks;
                            try { localStorage.setItem('tts_sg_range_cache_v44', JSON.stringify({ key: key, ts: Date.now(), tasks: res.tasks })); } catch (e) { }
                            render();
                        } else {
                            setStatus('載入失敗');
                            render();
                        }
                    })
                    .withFailureHandler(() => {
                        isRangeLoading = false;
                        updateLoadingBar();
                        setStatus('載入失敗');
                        render();
                    })
                    .getSheetRangeOrders_V44(sd, ed, ATOKEN());
            }

            function buildVehicleDriverMaps() {
                const plateToDrv = {};
                const drvList = [];
                const plateList = [];
                (vehicles || []).forEach(v => {
                    if (v && v.name) {
                        plateToDrv[v.name] = v.driver || v.name;
                        plateList.push(v.name);
                        if (v.driver && drvList.indexOf(v.driver) === -1) drvList.push(v.driver);
                    }
                });
                return { plateToDrv: plateToDrv, plateList: plateList, drvList: drvList };
            }

            function saveCell(el, rowIndex, orderId, fieldKey) {
                const orig = el.getAttribute('data-orig') || '';
                const val = String(el.value || '').trim();
                if (val === orig) return;
                el.setAttribute('data-orig', val);
                setStatus('儲存中...');

                const task = (allTasks || []).find(t => String(t.id) === String(orderId) && (!rowIndex || Number(t.rowIndex) === Number(rowIndex)))
                    || (extraRangeTasks || []).find(t => String(t.id) === String(orderId));
                if (task) {
                    task[fieldKey] = (fieldKey === 'weight') ? (parseFloat(val) || 0) : val;
                    const maps = buildVehicleDriverMaps();
                    if (fieldKey === 'vehicle' && maps.plateToDrv[val]) task.driver = maps.plateToDrv[val];
                }

                google.script.run
                    .withSuccessHandler(res => {
                        if (res && res.success) {
                            el.classList.remove('sg-cell-saved');
                            void el.offsetWidth;
                            el.classList.add('sg-cell-saved');
                            setStatus('已同步');
                            if (typeof renderVehicleSpace === 'function') renderVehicleSpace();
                            if (window.WarRoom3D && window._warRoomMapMode === '3d') { try { window.WarRoom3D.sync(allTasks, vehicles, carPositions); } catch (e) { } }
                        } else {
                            setStatus('儲存失敗');
                            if (typeof showToast === 'function') showToast('儲存失敗：' + ((res && res.error) || ''));
                        }
                    })
                    .withFailureHandler(err => {
                        setStatus('儲存錯誤');
                        if (typeof showToast === 'function') showToast('儲存錯誤：' + (err && err.message || err));
                    })
                    .adminUpdateSheetCell_V44(Number(rowIndex) || 0, String(orderId || ''), String(fieldKey), val, ATOKEN());
            }

            function deleteRow(orderId, branch) {
                if (!confirm('確定要刪除單號「' + orderId + '」嗎？')) return;
                setStatus('刪除中...');
                google.script.run
                    .withSuccessHandler(msg => {
                        if (typeof showToast === 'function') showToast(String(msg || '已刪除'));
                        lastLoadedRangeKey = '';
                        if (typeof refreshData === 'function') refreshData(true);
                    })
                    .withFailureHandler(err => {
                        setStatus('刪除失敗');
                        if (typeof showToast === 'function') showToast('刪除失敗：' + (err && err.message || err));
                    })
                    .adminDeleteTask_V11(String(orderId), String(branch || ''), ATOKEN());
            }

            function submitNewRow() {
                const g = id => (document.getElementById(id) ? document.getElementById(id).value.trim() : '');
                const cust = g('sgNewCust');
                const addr = g('sgNewAddr');
                if (!cust && !addr) {
                    if (typeof showToast === 'function') showToast('請至少填寫客戶名稱或送貨地址');
                    return;
                }
                const payload = {
                    date: g('sgNewDate') || fmtDate(new Date()),
                    branch: g('sgNewBranch') || (typeof getLoggedInBranch === 'function' ? getLoggedInBranch() : '') || '安帝嘉',
                    id: g('sgNewId'),
                    customer: cust,
                    address: addr,
                    contact: g('sgNewContact'),
                    phone: g('sgNewPhone'),
                    weight: parseFloat(g('sgNewWeight')) || 0,
                    vehicle: g('sgNewVehicle'),
                    driver: g('sgNewDriver'),
                    status: g('sgNewStatus') || '待指派',
                    wrapSeal: g('sgNewWrap'),
                    timeSlot: g('sgNewSlot') || '不限',
                    note: g('sgNewNote'),
                    location: g('sgNewLoc'),
                    type: '出貨'
                };
                setStatus('新增中...');
                google.script.run
                    .withSuccessHandler(res => {
                        showInsertRow = false;
                        if (typeof showToast === 'function') showToast((res && res.message) || '已插入新訂單！');
                        if (typeof refreshData === 'function') refreshData(true);
                    })
                    .withFailureHandler(err => {
                        setStatus('新增失敗');
                        if (typeof showToast === 'function') showToast('新增失敗：' + (err && err.message || err));
                    })
                    .adminAddTempTask(payload, ATOKEN());
            }

            function render() {
                initColResizers();
                syncControlStates();
                const tbody = document.getElementById('sgTableBody');
                if (!tbody) return;
                const now = new Date();
                const todayStr = fmtDate(now);
                const prev3Start = addDays(now, -3);
                const yestStr = addDays(now, -1);
                const tmrStr = addDays(now, 1);
                const next3End = addDays(now, 3);
                // 若上次記憶有勾選「前三天」或日曆區間，自動補撈區間資料
                if (!lastLoadedRangeKey && typeof ATOKEN === 'function' && ATOKEN()) {
                    if (calStart || calEnd) {
                        const sd = (calStart || calEnd).replace(/-/g, '/');
                        const ed = (calEnd || calStart).replace(/-/g, '/');
                        fetchRangeIfNeeded(sd <= ed ? sd : ed, sd <= ed ? ed : sd);
                    } else if (activeDays.prev3) {
                        fetchRangeIfNeeded(prev3Start, yestStr);
                    }
                }

                // 合併即時 allTasks 與歷史區間 extraRangeTasks (以 單號+日期 去重)
                const mergedMap = {};
                (extraRangeTasks || []).forEach(t => { mergedMap[(t.id || '') + '|' + (t.date || '')] = t; });
                (allTasks || []).forEach(t => { mergedMap[(t.id || '') + '|' + (t.date || '')] = t; });
                const sourceTasks = Object.keys(mergedMap).map(k => mergedMap[k]);

                const q = String((document.getElementById('sgSearchInput') && document.getElementById('sgSearchInput').value) || '').trim().toLowerCase();
                const maps = buildVehicleDriverMaps();

                // 同步公司複選下拉選單 (含色點、全選、清除)
                const brMenu = document.getElementById('sgBranchMsMenu');
                if (brMenu) {
                    brMenu.innerHTML =
                        '<div class="sg-ms-head">' +
                            '<button type="button" class="sg-ms-act" onclick="window.SheetGrid.msSelectAll(\'branch\')">全選<\/button>' +
                            '<button type="button" class="sg-ms-act clr" onclick="window.SheetGrid.msClear(\'branch\')">清除<\/button>' +
                        '<\/div>' +
                        BRANCHES.map(b =>
                            '<label class="sg-ms-item">' +
                                '<input type="checkbox" value="' + esc(b) + '"' + (selectedBranches.has(b) ? ' checked' : '') + ' onchange="window.SheetGrid.msToggleItem(\'branch\', this.value, this.checked)">' +
                                '<span class="sg-ms-dot" style="background:' + (BRANCH_COLOR[b] || '#64748b') + ';"><\/span>' +
                                '<span>' + esc(b) + '<\/span>' +
                            '<\/label>'
                        ).join('');
                }
                const brBtn = document.getElementById('sgBranchMsBtn');
                const brLbl = document.getElementById('sgBranchMsLbl');
                if (brLbl) {
                    if (selectedBranches.size === BRANCHES.length) brLbl.textContent = '全部公司';
                    else if (selectedBranches.size === 0) brLbl.textContent = '未選公司';
                    else if (selectedBranches.size === 1) brLbl.textContent = Array.from(selectedBranches)[0];
                    else brLbl.textContent = '公司 (' + selectedBranches.size + ')';
                }
                if (brBtn) brBtn.classList.toggle('active', selectedBranches.size !== BRANCHES.length);

                // 同步司機與狀態複選下拉選單
                const drvSet = {};
                (maps.drvList || []).forEach(n => { if (n) drvSet[String(n).trim()] = true; });
                sourceTasks.forEach(t => {
                    const dName = String(t.driver || maps.plateToDrv[t.vehicle] || '').trim();
                    if (dName) drvSet[dName] = true;
                });
                lastDriverOpts = Object.keys(drvSet).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
                const drvMenu = document.getElementById('sgDriverMsMenu');
                if (drvMenu) {
                    drvMenu.innerHTML =
                        '<div class="sg-ms-head">' +
                            '<button type="button" class="sg-ms-act" onclick="window.SheetGrid.msSelectAll(\'driver\')">全選<\/button>' +
                            '<button type="button" class="sg-ms-act clr" onclick="window.SheetGrid.msClear(\'driver\')">清除<\/button>' +
                        '<\/div>' +
                        lastDriverOpts.map(n =>
                            '<label class="sg-ms-item">' +
                                '<input type="checkbox" value="' + esc(n) + '"' + (selectedDrivers.has(n) ? ' checked' : '') + ' onchange="window.SheetGrid.msToggleItem(\'driver\', this.value, this.checked)">' +
                                '<span>' + esc(n) + '<\/span>' +
                            '<\/label>'
                        ).join('');
                }
                const drvBtn = document.getElementById('sgDriverMsBtn');
                const drvLbl = document.getElementById('sgDriverMsLbl');
                if (drvLbl) {
                    if (selectedDrivers.size === 0) drvLbl.textContent = '全部司機';
                    else if (selectedDrivers.size === 1) drvLbl.textContent = Array.from(selectedDrivers)[0];
                    else drvLbl.textContent = '司機 (' + selectedDrivers.size + ')';
                }
                if (drvBtn) drvBtn.classList.toggle('active', selectedDrivers.size > 0);

                const stList = STATUSES.slice();
                sourceTasks.forEach(t => {
                    const sv = String(t.status || '').trim();
                    if (sv && stList.indexOf(sv) === -1) stList.push(sv);
                });
                lastStatusOpts = stList;
                const stMenu = document.getElementById('sgStatusMsMenu');
                if (stMenu) {
                    stMenu.innerHTML =
                        '<div class="sg-ms-head">' +
                            '<button type="button" class="sg-ms-act" onclick="window.SheetGrid.msSelectAll(\'status\')">全選<\/button>' +
                            '<button type="button" class="sg-ms-act clr" onclick="window.SheetGrid.msClear(\'status\')">清除<\/button>' +
                        '<\/div>' +
                        stList.map(s =>
                            '<label class="sg-ms-item">' +
                                '<input type="checkbox" value="' + esc(s) + '"' + (selectedStatuses.has(s) ? ' checked' : '') + ' onchange="window.SheetGrid.msToggleItem(\'status\', this.value, this.checked)">' +
                                '<span>' + esc(s) + '<\/span>' +
                            '<\/label>'
                        ).join('');
                }
                const stBtn = document.getElementById('sgStatusMsBtn');
                const stLbl = document.getElementById('sgStatusMsLbl');
                if (stLbl) {
                    if (selectedStatuses.size === 0) stLbl.textContent = '全部狀態';
                    else if (selectedStatuses.size === 1) stLbl.textContent = Array.from(selectedStatuses)[0];
                    else stLbl.textContent = '狀態 (' + selectedStatuses.size + ')';
                }
                if (stBtn) stBtn.classList.toggle('active', selectedStatuses.size > 0);

                const hasCal = !!(calStart || calEnd);
                const cSd = (calStart || calEnd || '').replace(/-/g, '/');
                const cEd = (calEnd || calStart || '').replace(/-/g, '/');
                const anyDateBtn = activeDays.prev3 || activeDays.today || activeDays.next3;

                const filtered = sourceTasks.filter(t => {
                    const d = String(t.date || '').trim().replace(/-/g, '/');
                    if (hasCal) {
                        if (!d || d < cSd || d > cEd) return false;
                    } else if (anyDateBtn) {
                        const inPrev3 = activeDays.prev3 && d >= prev3Start && d <= yestStr;
                        const inToday = activeDays.today && (!d || d === todayStr);
                        const inNext3 = activeDays.next3 && d >= tmrStr && d <= next3End;
                        if (!inPrev3 && !inToday && !inNext3) return false;
                    }
                    if (activeDays.unassigned) {
                        const v = String(t.vehicle || '').trim();
                        if (v && v !== '待排車' && v !== '未指派') return false;
                    }
                    const brVal = String(t.branch || '').trim();
                    if (selectedBranches.size === 0) return false;
                    if (selectedBranches.size < BRANCHES.length && !selectedBranches.has(brVal)) return false;

                    // 司機(複選) / 外車 / 狀態(複選) 篩選
                    const drv = String(t.driver || maps.plateToDrv[t.vehicle] || '').trim();
                    if (selectedDrivers.size > 0 && !selectedDrivers.has(drv)) return false;
                    if (externalOnly) {
                        const vAndD = String(t.vehicle || '') + ' ' + drv;
                        if (!/外車|外派|回頭車/.test(vAndD)) return false;
                    }
                    if (selectedStatuses.size > 0) {
                        const stVal = String(t.status || '待指派').trim();
                        if (!selectedStatuses.has(stVal)) return false;
                    }

                    // 無人簽收 / 破損照片 篩選
                    const isUnatt = !!(t.isUnattended || String(t.note || '').indexOf('無人') !== -1);
                    const isDmg = !!(t.isDamaged || t.damagePhoto);
                    if (specialFilter.unattended && specialFilter.damaged) {
                        if (!isUnatt && !isDmg) return false;
                    } else if (specialFilter.unattended && !isUnatt) {
                        return false;
                    } else if (specialFilter.damaged && !isDmg) {
                        return false;
                    }

                    if (q) {
                        const hay = [t.date, t.branch, t.id, t.customer, t.address, t.contact, t.phone, t.vehicle, drv, t.status, t.timeSlot, t.note, t.location].join(' ').toLowerCase();
                        if (hay.indexOf(q) === -1) return false;
                    }
                    return true;
                });

                filtered.sort((a, b) => {
                    if (sortKey === 'weight') return ((Number(a.weight) || 0) - (Number(b.weight) || 0)) * sortDir;
                    const av = String(a[sortKey] || '').trim();
                    const bv = String(b[sortKey] || '').trim();
                    return av.localeCompare(bv, 'zh-Hant', { numeric: true }) * sortDir;
                });

                document.querySelectorAll('th[data-sgsort]').forEach(th => {
                    const k = th.getAttribute('data-sgsort');
                    const ico = th.querySelector('.sg-sort-ico');
                    const active = (k === sortKey);
                    th.classList.toggle('sg-sorted', active);
                    if (ico) ico.textContent = active ? (sortDir === 1 ? '▲' : '▼') : '⇅';
                });

                setStatus('共 ' + filtered.length + ' 筆');

                let html = '';
                if (showInsertRow) {
                    const defBr = (typeof getLoggedInBranch === 'function' ? getLoggedInBranch() : '') || '安帝嘉';
                    html += '<tr class="sg-new-row">' +
                        '<td><input class="sg-cell-in" id="sgNewDate" value="' + esc(todayStr) + '"></td>' +
                        '<td><select class="sg-cell-sel sg-br-sel-mini" id="sgNewBranch">' + BRANCHES.map(b => '<option value="' + b + '"' + (b === defBr ? ' selected' : '') + '>' + (BRANCH_SHORT[b] || b) + '</option>').join('') + '</select></td>' +
                        '<td><input class="sg-cell-in" id="sgNewId" placeholder="留空自動"></td>' +
                        '<td><input class="sg-cell-in" id="sgNewCust" placeholder="客戶名稱*"></td>' +
                        '<td style="text-align:center;color:#94a3b8;font-size:10px;">—</td>' +
                        '<td><input class="sg-cell-in" id="sgNewAddr" placeholder="送貨地址*"></td>' +
                        '<td><select class="sg-cell-sel" id="sgNewVehicle"><option value="">待排車</option>' + maps.plateList.map(p => '<option value="' + esc(p) + '">' + esc(p) + '</option>').join('') + '</select></td>' +
                        '<td><input class="sg-cell-in" id="sgNewDriver" placeholder="司機"></td>' +
                        '<td><select class="sg-cell-sel" id="sgNewStatus">' + STATUSES.map(s => '<option value="' + s + '">' + s + '</option>').join('') + '</select></td>' +
                        '<td><select class="sg-cell-sel" id="sgNewSlot">' + SLOTS.map(s => '<option value="' + s + '">' + s + '</option>').join('') + '</select></td>' +
                        '<td><input class="sg-cell-in" id="sgNewNote" placeholder="備註"></td>' +
                        '<td><input class="sg-cell-in" id="sgNewContact" placeholder="聯絡人"></td>' +
                        '<td><input class="sg-cell-in" id="sgNewPhone" placeholder="電話"></td>' +
                        '<td><input class="sg-cell-in" id="sgNewWeight" type="number" placeholder="kg"></td>' +
                        '<td><select class="sg-cell-sel" id="sgNewWrap"><option value=""></option><option value="封">封</option></select></td>' +
                        '<td><input class="sg-cell-in" id="sgNewLoc" placeholder="地點"></td>' +
                        '<td style="text-align:center;"><button type="button" class="sg-save-new-btn" onclick="window.SheetGrid.submitNewRow()">建</button></td>' +
                    '</tr>';
                }

                renderedTasks = filtered;
                filtered.forEach((t, idx) => {
                    const ri = Number(t.rowIndex) || 0;
                    const oid = esc(t.id || '');
                    const drv = t.driver || maps.plateToDrv[t.vehicle] || '';
                    const isUnatt = !!(t.isUnattended || String(t.note || '').indexOf('無人') !== -1);
                    const isDmg = !!(t.isDamaged || t.damagePhoto);

                    const inCell = (field, val, type, dispVal, titleTip) => {
                        const shown = (dispVal !== undefined) ? dispVal : val;
                        return '<input class="sg-cell-in" type="' + (type || 'text') + '" value="' + esc(shown) + '" data-orig="' + esc(val) + '" data-disp="' + esc(shown) + '" data-ri="' + ri + '" data-oid="' + oid + '" data-field="' + field + '"' + (titleTip ? (' title="' + esc(titleTip) + '"') : '') + '>';
                    };
                    const selCell = (field, val, opts, miniBranch) => {
                        const list = opts.slice();
                        if (val && list.indexOf(val) === -1) list.unshift(val);
                        return '<select class="sg-cell-sel' + (miniBranch ? ' sg-br-sel-mini' : '') + '" data-orig="' + esc(val) + '" data-ri="' + ri + '" data-oid="' + oid + '" data-field="' + field + '">' +
                            list.map(o => '<option value="' + esc(o) + '"' + (o === val ? ' selected' : '') + '>' + esc(miniBranch ? (BRANCH_SHORT[o] || o.slice(0, 1)) : o) + '</option>').join('') +
                            '</select>';
                    };

                    // V44.29: 單一「照片」欄 (無簽 / 簽收 / 破損)，點擊開燈箱預覽（上方可下載，右鍵可另存新檔）
                    const photoPills = [];
                    if (t.signPhoto) {
                        const btnCls = isUnatt ? 'brown' : 'subtle';
                        const lbl = isUnatt ? '無簽' : '簽收';
                        photoPills.push('<button type="button" class="sg-photo-btn ' + btnCls + '" onclick="window.SheetGrid.openPhoto(' + idx + ',\'sign\')" title="點擊預覽／下載' + lbl + '照">' + lbl + '<\/button>');
                    } else if (isUnatt) {
                        photoPills.push('<span class="sg-photo-btn brown">無簽<\/span>');
                    }
                    if (t.damagePhoto) {
                        photoPills.push('<button type="button" class="sg-photo-btn purple" onclick="window.SheetGrid.openPhoto(' + idx + ',\'damage\')" title="點擊預覽／下載破損照">破損<\/button>');
                    } else if (isDmg) {
                        photoPills.push('<span class="sg-photo-btn purple">破損<\/span>');
                    }
                    const photoCellHtml = photoPills.length
                        ? '<div class="sg-photo-cell" style="gap:4px;">' + photoPills.join('') + '</div>'
                        : '<span style="color:#cbd5e1;font-size:11px;">—</span>';

                    const brCls = BRANCH_ROW_CLASS[String(t.branch || '').trim()] || '';
                    const shortD = fmtShortDate(t.date || '');
                    const shortC = shortCust(t.customer || '');

                    html += '<tr class="' + brCls + '">' +
                        '<td>' + inCell('date', t.date || '', 'text', shortD, t.date || '') + '</td>' +
                        '<td>' + selCell('branch', t.branch || '', BRANCHES, true) + '</td>' +
                        '<td>' + inCell('id', t.id || '') + '</td>' +
                        '<td>' + inCell('customer', t.customer || '', 'text', shortC, t.customer || '') + '</td>' +
                        '<td style="text-align:center;">' + photoCellHtml + '</td>' +
                        '<td>' + inCell('address', t.address || '') + '</td>' +
                        '<td>' + selCell('vehicle', t.vehicle || '', [''].concat(maps.plateList)) + '</td>' +
                        '<td>' + inCell('driver', drv) + '</td>' +
                        '<td>' + selCell('status', t.status || '待指派', STATUSES) + '</td>' +
                        '<td>' + selCell('timeSlot', t.timeSlot || '', SLOTS) + '</td>' +
                        '<td>' + inCell('note', t.note || '') + '</td>' +
                        '<td>' + inCell('contact', t.contact || '') + '</td>' +
                        '<td>' + inCell('phone', t.phone || '') + '</td>' +
                        '<td>' + inCell('weight', t.weight || '', 'number') + '</td>' +
                        '<td>' + selCell('wrapSeal', t.wrapSeal || '', ['', '封']) + '</td>' +
                        '<td>' + inCell('location', t.location || '') + '</td>' +
                        '<td style="text-align:center;"><button type="button" class="sg-del-btn" title="刪除此列" data-del-oid="' + oid + '" data-del-br="' + esc(t.branch || '') + '">✕</button></td>' +
                    '</tr>';
                });

                if (!filtered.length && !showInsertRow) {
                    const stillLoading = isRangeLoading || isSyncing;
                    if (stillLoading) {
                        let skelRows = '';
                        for (let s = 0; s < 5; s++) {
                            skelRows += '<tr><td><div class="sg-skel-bar"><\/div><\/td><td><div class="sg-skel-bar"><\/div><\/td><td><div class="sg-skel-bar"><\/div><\/td><td><div class="sg-skel-bar"><\/div><\/td><td><div class="sg-skel-bar"><\/div><\/td><td colspan="12"><div class="sg-skel-bar" style="width:65%;"><\/div><\/td><\/tr>';
                        }
                        html = '<tr><td colspan="17" style="padding:0;border:none;"><div class="sg-loading-state"><div class="sg-spinner"><\/div><div class="sg-empty-title">正在載入訂單資料…<\/div><\/div><\/td><\/tr>' + skelRows;
                    } else {
                        const isOnlyToday = activeDays.today && !activeDays.prev3 && !activeDays.next3 && !hasCal;
                        const emptyTitle = isOnlyToday ? '今日暫無派車訂單' : '目前篩選條件查無訂單';
                        const emptySub = isOnlyToday ? '可切換查看前三天、後三天，或調整上方篩選條件' : '試著放寬日期、公司、司機或狀態篩選';
                        html = '<tr><td colspan="17" style="padding:0;border:none;"><div class="sg-empty-state">' +
                            '<div class="sg-empty-ico"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/><\/svg><\/div>' +
                            '<div class="sg-empty-title">' + emptyTitle + '<\/div>' +
                            '<div class="sg-empty-sub">' + emptySub + '<\/div>' +
                            '<div class="sg-empty-acts">' +
                                (!activeDays.prev3 ? '<button type="button" class="sg-empty-btn primary" onclick="window.SheetGrid.toggleDayBtn(\'prev3\')">查看前三天<\/button>' : '') +
                                (!activeDays.next3 ? '<button type="button" class="sg-empty-btn" onclick="window.SheetGrid.toggleDayBtn(\'next3\')">查看後三天<\/button>' : '') +
                                '<button type="button" class="sg-empty-btn" onclick="window.SheetGrid.toggleInsertRow()">＋ 新增訂單<\/button>' +
                            '<\/div>' +
                        '<\/div><\/td><\/tr>';
                    }
                }
                tbody.innerHTML = html;

                tbody.querySelectorAll('.sg-cell-in[data-field]').forEach(inp => {
                    inp.addEventListener('focus', () => {
                        const f = inp.dataset.field;
                        if (f === 'date' || f === 'customer') inp.value = inp.getAttribute('data-orig') || '';
                    });
                    inp.addEventListener('blur', () => {
                        saveCell(inp, inp.dataset.ri, inp.dataset.oid, inp.dataset.field);
                        const f = inp.dataset.field;
                        const cur = inp.getAttribute('data-orig') || '';
                        if (f === 'date') inp.value = fmtShortDate(cur);
                        else if (f === 'customer') inp.value = shortCust(cur);
                    });
                    inp.addEventListener('keydown', e => {
                        if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
                        if (e.key === 'Escape') { inp.value = inp.getAttribute('data-orig') || ''; inp.blur(); }
                    });
                });
                tbody.querySelectorAll('.sg-cell-sel[data-field]').forEach(sel => {
                    sel.addEventListener('change', () => saveCell(sel, sel.dataset.ri, sel.dataset.oid, sel.dataset.field));
                });
                tbody.querySelectorAll('.sg-del-btn').forEach(btn => {
                    btn.addEventListener('click', () => deleteRow(btn.dataset.delOid, btn.dataset.delBr));
                });
            }

            window.SheetGrid = {
                render: render,
                openPhoto: function (idx, kind) {
                    const t = renderedTasks[idx];
                    if (!t) return;
                    const isUnatt = !!(t.isUnattended || String(t.note || '').indexOf('無人') !== -1);
                    const baseName = (typeof receiptFileName === 'function')
                        ? receiptFileName(t)
                        : ((t.customer || t.id || '照片') + '.jpg');
                    const views = [];
                    let startIdx = 0;
                    if (t.signPhoto) {
                        if (kind === 'sign') startIdx = views.length;
                        views.push({ label: isUnatt ? '無簽照' : '簽收照', url: t.signPhoto, name: baseName });
                    }
                    if (t.damagePhoto) {
                        if (kind === 'damage') startIdx = views.length;
                        const dmgName = baseName.replace(/\.jpg$/i, '_破損.jpg');
                        views.push({ label: '破損照', url: t.damagePhoto, name: dmgName });
                    }
                    if (!views.length) return;
                    const title = [shortCust(t.customer || ''), t.id || ''].filter(Boolean).join(' · ') || '照片預覽';
                    if (typeof openPreviewShell === 'function') {
                        openPreviewShell(title, null, views, startIdx);
                    } else {
                        window.open(toDriveDownloadUrl(views[startIdx].url), '_blank', 'noopener');
                    }
                },
                toggleDayBtn: function (key) {
                    // 切換多選日期按鈕時，若原本有日曆期間則先清除日曆
                    if (calStart || calEnd) window.SheetGrid.clearCal(true);
                    activeDays[key] = !activeDays[key];
                    savePrefs();
                    syncControlStates();
                    if (key === 'prev3' && activeDays.prev3) {
                        const now = new Date();
                        fetchRangeIfNeeded(addDays(now, -3), addDays(now, -1));
                    }
                    render();
                },
                onCalChange: function () {
                    calStart = (document.getElementById('sgCalStart') && document.getElementById('sgCalStart').value) || '';
                    calEnd = (document.getElementById('sgCalEnd') && document.getElementById('sgCalEnd').value) || '';
                    savePrefs();
                    syncControlStates();
                    if (calStart || calEnd) {
                        const sd = (calStart || calEnd).replace(/-/g, '/');
                        const ed = (calEnd || calStart).replace(/-/g, '/');
                        fetchRangeIfNeeded(sd <= ed ? sd : ed, sd <= ed ? ed : sd);
                    }
                    render();
                },
                clearCal: function (silent) {
                    calStart = ''; calEnd = '';
                    savePrefs();
                    syncControlStates();
                    if (!silent) render();
                },
                toggleSpecial: function (kind) {
                    specialFilter[kind] = !specialFilter[kind];
                    savePrefs();
                    syncControlStates();
                    render();
                },
                toggleExternal: function () {
                    externalOnly = !externalOnly;
                    savePrefs();
                    syncControlStates();
                    render();
                },
                setSyncing: function (flag) {
                    isSyncing = !!flag;
                    updateLoadingBar();
                    if (!flag) render();
                },
                toggleMs: function (which, ev) {
                    if (ev) ev.stopPropagation();
                    const idMap = { branch: 'sgBranchMs', driver: 'sgDriverMs', status: 'sgStatusMs' };
                    Object.keys(idMap).forEach(k => {
                        const el = document.getElementById(idMap[k]);
                        if (!el) return;
                        if (k === which) el.classList.toggle('open');
                        else el.classList.remove('open');
                    });
                },
                msToggleItem: function (which, val, checked) {
                    const set = (which === 'branch') ? selectedBranches : (which === 'driver' ? selectedDrivers : selectedStatuses);
                    if (checked) set.add(val);
                    else set.delete(val);
                    savePrefs();
                    render();
                },
                msSelectAll: function (which) {
                    const set = (which === 'branch') ? selectedBranches : (which === 'driver' ? selectedDrivers : selectedStatuses);
                    const opts = (which === 'branch') ? BRANCHES : (which === 'driver' ? lastDriverOpts : lastStatusOpts);
                    opts.forEach(v => set.add(v));
                    savePrefs();
                    render();
                },
                msClear: function (which) {
                    const set = (which === 'branch') ? selectedBranches : (which === 'driver' ? selectedDrivers : selectedStatuses);
                    set.clear();
                    savePrefs();
                    render();
                },
                toggleSort: function (key) {
                    if (sortKey === key) sortDir = -sortDir;
                    else { sortKey = key; sortDir = 1; }
                    savePrefs();
                    render();
                },
                toggleBranch: function (br) {
                    const btn = document.querySelector('#sgBranchChecks .sg-br-btn[data-sgbr="' + br + '"]');
                    if (btn) btn.classList.toggle('active');
                    render();
                },
                toggleInsertRow: function () {
                    showInsertRow = !showInsertRow;
                    render();
                    if (showInsertRow) {
                        const c = document.getElementById('sgNewCust');
                        if (c) c.focus();
                    }
                },
                submitNewRow: submitNewRow
            };
            document.addEventListener('click', () => {
                document.querySelectorAll('.sg-ms-wrap.open').forEach(el => el.classList.remove('open'));
            });
            document.addEventListener('keydown', e => {
                if (e.key === 'Escape') {
                    document.querySelectorAll('.sg-ms-wrap.open').forEach(el => el.classList.remove('open'));
                }
            });
        })();
