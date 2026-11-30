# 鈦傳速｜智能運控系統 維護與規範手冊 (V8.8+)

> [!IMPORTANT]
> 本文件記錄了系統核心功能的穩定性規範，特別是與「司機端分享」與「UI 佈局」相關的寫法。
> **除非 USER 明確要求，否則嚴禁修改以下標記為「黃金標準」的程式碼區塊。**

---

## 0. 部署注意事項（重要！每次改程式必看）

### 問題：為什麼推程式後其他人進不去？

每次 `clasp push` 之後，Google 偵測到程式碼變動，會要求擁有者重新授權。
在擁有者點「信任」之前，所有其他使用者看到「需要存取權」畫面，完全無法進入系統。

**根本原因：目前使用 HEAD（最新版）部署，每次推程式碼都等於換門鎖。**

### 正確流程（現在應該這樣做）

```
平常開發：clasp push → 只更新草稿，不影響線上使用者 ✅
要上線時：GAS 後台 → 部署 → 管理部署 → 建立新版本 → 點一次信任 → 完成
```

### 改成版本部署的步驟

1. 進入 [script.google.com](https://script.google.com) → 開啟此專案
2. 右上角「部署」→「管理部署」
3. 找到現有的網頁應用程式部署 → 點「編輯」
4. 版本選「新版本」→ 儲存
5. 之後每次要對外更新：重複步驟 3-4，點一次授權即可

### 不改程式時會自動保持存活嗎？

**會。** `keepSystemAlive_V11` 觸發器每天自動跑，只要不推新程式，其他人永遠能進去。
問題只出在推程式的那一刻。

### 戰情室畫面頂端 55px 在螢幕外（2026-10-08 V43.36）

bigt.cc 外殼頁（`OS.html` 等）的 iframe 設 `height: calc(100% + 55px); margin-top: -55px`，用來遮 GAS「此應用程式由其他使用者建立」橫幅。**擁有者登入時沒有橫幅 → 系統頁面最上面 55px 實際在螢幕外。**

- 任何貼齊頂端的 `position: fixed` 視窗／提示，上方至少預留 55px（例：圖片預覽 `padding-top: 71px`、新增行程 `#tempModal padding-top: 63px`）。
- 本機測試頁沒有外殼頁，重現不了；測試時在頂端放一條 55px 色條模擬被遮。

### 部署後驗證（2026-10-08 起每版都做）

1. `clasp push -f` → `clasp version "說明"` → `clasp deploy -i <主 Web App ID> -V <版本>`。
2. `curl "<exec 網址>?p=srcline&f=Dashboard"` 抓線上原始碼，確認含新程式（剛部署 1～2 分鐘內可能還是舊版快取，重抓即可）。
3. 對每個 `<script>` 跑 `node --check`，確認沒有被 GAS 精簡器弄壞。
4. 含 `?` 或 `[?&` 的 regex 一律用 `new RegExp('...')`；JS 字串裡不要出現連續 `//`（拆成 `'https:/' + '/...'`）。

---

---

### 部署資料夾不可共用：每個 deploy.yml 只能寫自己的 server-dir（2026-10-20 事故）

bigt.cc 的網頁檔案由各專案的 GitHub Actions（`SamKirkland/FTP-Deploy-Action`）用同一組 FTP 帳號傳上去。這個工具會在 `server-dir` 裡放 `.ftp-deploy-sync-state.json`，**下次部署時把「紀錄裡有、本機沒有」的檔案刪掉**。如果兩個專案都指向同一個資料夾，後推的專案會把對方的檔案刪光並放上自己的。

- 2026-10-20：`客戶版機器人`(linebot) 的 `deploy.yml` 有一步 `server-dir: /tts/`，linebot 每推一次，`bigt.cc/tts/` 的 `OS.html`/`DRIVER.html`/`QC.html`… 全部 404，首頁變成別的專案。完整紀錄見 `PROGRESS.md` 的 10/20 事件。
- **對照表（目前）**：`智慧物流系統(tts)` → `/tts/`；`客戶版機器人(linebot)` → `/line/`；`版面記錄神器` → `/ait/`；`每周匯報` → `/finance-alert/`；`高雅瓷網頁大平台` → `/web/`、`/admin/`。其餘專案的目標在 GitHub Secrets 的 `FTP_TARGET_DIR`。
- **新增或修改任何專案的 `deploy.yml` 前**：先 `grep -rn "server-dir" */.github/workflows/` 確認沒有第二個專案指到同一個資料夾；不要把「順便傳到別的資料夾」的步驟留在 yml 裡。
- **發生時復原**：GitHub `titankou2002/tts` → Actions → 最新一次部署 → Re-run all jobs（約 10 秒）；先確認造成覆蓋的那個專案已不會再推，不然會再被蓋掉。
- **快速檢查**：`curl -s -o /dev/null -w "%{http_code}" https://bigt.cc/tts/OS.html` 應為 200。

### 外殼頁登入中繼不可被 GAS 同步覆蓋（2026-11-30 事故）

`OS.html`、`DRIVER.html`、`QC.html`、`Analytics.html`、`index.html`、`glogin.php` 是 bigt.cc 上的靜態外殼頁，**不是** GAS HtmlService 範本（戰情室實際頁是 `Dashboard.html`，分析中心是 `WebDashboard.html`，選單是 `Index.html`）。

外殼負責監聽 `tts-google-login` / `tts-google-pending`，3 秒內回 `tts-google-ack`，並用 `glogin.php` 做 Google 登入後把 `tts-google-credential` 或 `tts-google-cancel` 回給 iframe。沒有中繼時，GAS 裡的 `GoogleLogin.html` 會判定「不是從 bigt.cc 開啟」並跳出「請改用 bigt.cc 開啟」，任何人（含從正確網址進入）都登不進去。

- **2026-11-27 15:19（台北時間）`e3d37d5`**：tracking.html 改版時誤刪大半 repo，`OS.html` 被改成 59 bytes。15:20 `ba3236b` 已還原。
- **同分鐘 `5a47235`**「Sync latest V43.77 codebase from GAS @806 to GitHub Pages」：沒有獨立同步腳本，是用本機「智慧物流系統」資料夾（同時是 clasp 專案與 git repo）整包提交。GAS 目錄裡的同名薄包殼（只有 iframe、沒有中繼）覆蓋了外殼頁；Mac 大小寫不敏感，GAS 的 `Index.html` 也覆寫了 `index.html` 選單頁。作者是 GitHub 帳號 `titankou2002`。
- **修復**：2026-11-30 從 `ba3236b`（外殼內容與 `6a8ffb1` 相同）還原上述外殼頁；GAS 部署網址與當時線上相同故未改。DRIVER/QC 圖示保留後來的 `favicon-driver.svg` / `favicon-qc.svg`。未做自動跳轉。

**規則：**

1. 任何 Sync from GAS 到 GitHub Pages 的動作，**不得覆蓋**外殼頁（`OS.html`、`DRIVER.html`、`QC.html`、`Analytics.html`、`index.html`、`glogin.php`）。不要把這幾個檔加回 `.claspignore` 的允許清單。
2. 部署後必須 curl 驗證（關鍵字都要有）：
   ```
   for f in OS.html DRIVER.html QC.html Analytics.html; do
     echo -n "$f "
     curl -s "https://bigt.cc/tts/$f" | grep -c -e tts-google-login -e tts-google-pending -e tts-google-ack
   done
   ```
   每個檔應印出 3（三個關鍵字各出現至少一次）。`index.html` 應是選單／glogin 返回頁（約數 KB），不可變成 20 萬字節以上的 GAS `Index.html`。
3. `scripts/check_shells.sh` 已接在 `.github/workflows/deploy.yml` 的 FTP 步驟之前；缺少中繼關鍵字會讓 workflow 失敗，檔案不會被傳到 bigt.cc。本機提交前也可先跑 `bash scripts/check_shells.sh`。
4. 本機在 Mac 上不可用 `index.html` 與 `Index.html` 當兩個檔（檔案系統會撞在一起）。改 GAS 選單頁只動 `Index.html` 的 git 路徑；改 bigt.cc 首頁只在 Linux／box 工作目錄動 `index.html`。

---

## 1. 核心功能：LINE 結案分享 (LINE Share Logic)

### 1.1 問題背景
在行動裝置（特別是 iOS 的桌面捷徑 PWA 模式）中，`navigator.share` 對於 iframe 內的檔案分享有極其嚴格的限制。過於複雜的 `navigator.canShare` 檢查或帶有過多參數（如 `title`, `text`）的分享請求，常會導致瀏覽器基於安全性理由直接封鎖。

### 1.2 黃金標準寫法 (不可變更)
在 `Index.html` 中，分享邏輯必須保持最精簡，僅傳送 `files` 陣列：

```javascript
// 全域變數定義
var shareFile = null;

// 1. 產生檔案 (在 showSuccess 內)
canvas.toBlob(blob => {
    shareFile = new File([blob], 'result.jpg', { type: 'image/jpeg' });
    // ... 後續 UI 顯示
}, 'image/jpeg', 0.85);

// 2. 分享執行 (shareToLine 函數)
async function shareToLine() {
    if (!shareFile) return webAlert('圖片還在產生中...');
    
    // 必須跳過 canShare 檢查，直接嘗試觸發
    if (navigator.share) {
        try {
            await navigator.share({
                files: [shareFile] // 僅傳送檔案陣列，不帶 title/text 以確保最高相容性
            });
        } catch (e) {
            if (e.name !== 'AbortError') {
                webAlert('分享失敗，請長按圖片「分享」或點選「儲存」後手動傳送。');
            }
        }
    } else {
        webAlert('您的瀏覽器不支援直接分享圖片，請長按圖片儲存後分享。');
    }
}
```

---

## 2. UI 佈局：按鈕與圖示規範 (UI/UX Standards)

### 2.1 雙欄按鈕佈局
為了防止在不同尺寸的手機上按鈕位置偏移或溢出，`.photo-2col` 必須使用 **1:1 等分網格**。

**CSS 規範：**
```css
.photo-2col {
    display: grid;
    grid-template-columns: 1fr 1fr; /* 嚴禁改為 7fr 3fr 或其他非對稱比例 */
    gap: 10px;
}
```

### 2.2 相機與相簿圖示
為確保在所有 Android/iOS 版本中都能正確顯示，不使用外部圖片連結作為圖示，統一使用原生 Emoji。

**圖示標準：**
- **相機拍攝**：📷 (Camera Emoji)
- **相簿選取**：🎞️ (Film Frames Emoji)

---

## 3. 部署與同步規範 (Deployment)

### 3.1 部署環境
- **環境**：Google Apps Script (GAS)
- **工具**：CLASP
- **路徑**：`/智慧物流系統/`

### 3.2 恢復機制
若系統發生「自動恢復 (Recovery)」導致代碼倒退回 V6.3.3 等舊版本，必須立即依照此手冊手動修正 `photo-2col` 與 `shareToLine` 區塊，確保功能不中斷。

### 3.3 外殼頁與 GAS 同步必須分開（2026-11-30）
bigt.cc 外殼頁（`OS.html`、`DRIVER.html`、`QC.html`、`Analytics.html`、`index.html`、`glogin.php`）不屬於 clasp / GAS 同步範圍。細節、事故紀錄與部署後驗證見第 0 節「外殼頁登入中繼不可被 GAS 同步覆蓋」。

---

## 4. 系統授權維護 (Authorization Maintenance)

### 4.1 問題背景
當系統設定為「以管理員身份執行 (Execute as Me)」時，Google 的 OAuth 授權令牌 (Token) 會因為管理員長時間未登入後台而失效，導致其他使用者（司機、業務）在進入系統時跳出「無法登入」或「需要授權」的錯誤。

### 4.2 自動喚醒機制 (Keep-Alive)
為了確保授權永遠保持「活躍」，系統必須每小時自動執行一次存取動作，以刷新授權令牌。

**後端函式 (Code.js)：**
```javascript
function keepSystemAlive_V11() {
  try {
    var ss = SpreadsheetApp.openById(V11_PROD_CONFIG.SS_ID);
    var sheet = ss.getSheetByName(V11_PROD_CONFIG.SHEET_WHITELIST);
    if (sheet) {
      sheet.getRange(1, 1).getValue();
      console.log("✅ 系統授權已自動甦醒 (每小時自動執行)");
    }
  } catch (e) {
    console.error("❌ 甦醒失敗: " + e.message);
  }
}
```

### 4.3 觸發器設定規範
必須在 GAS 後台手動設定一個「時間驅動 (Time-driven)」觸發器：
- **執行函式**：`keepSystemAlive_V11`
- **活動來源**：時間驅動
- **類型**：小時計時器
- **間隔**：每 1 小時

---
*最後更新日期：2026-10-28*
*版本：V8.8.2 (Auth-Stability)；2026-10-28 新增「部署資料夾不可共用」*
