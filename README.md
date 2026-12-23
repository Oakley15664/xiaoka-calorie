# 小卡路里（朋友版）

拍照算熱量的小網站。照片分析用你自己的 Claude：

1. 在網站選「餐點照片／營養標示／打字」，按「複製提示詞」。
2. 到 Claude（App 或 claude.ai）貼上提示詞，附上照片送出。
3. 把 Claude 的回答整段貼回網站，按「送出」，再「加入今天的紀錄」。

紀錄只存在自己手機的瀏覽器裡，不會上傳。換手機前按「備份」下載備份檔，新手機按「還原」。

這是靜態網站（`index.html` + `app.js`），不需要伺服器、API 金鑰或資料庫。

## 資安設定

- `vercel.json`：安全標頭，包括 CSP（不允許網頁裡的行內程式碼，只能跑這個網站自己的 `.js` 檔）。改了 Supabase 網址或新增外部網站時，要一起改這裡的 `connect-src` / `script-src`。
- 程式碼放在 `app.js`、`theme-init.js`，不要再寫回 `index.html` 的 `<script>` 裡，不然會被 CSP 擋掉。
- `vendor/` 裡是固定版本的 supabase-js，`app.js` 用 SRI（integrity）檢查檔案沒被改過。要升級時換檔案並重算 sha384。
- 備份檔、雲端資料和 localStorage 讀進來時都會檢查格式（日期只收 YYYY-MM-DD）。
- `#add=` 連結會先跳出確認視窗才記錄。

