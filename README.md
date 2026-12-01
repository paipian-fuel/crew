# 劇組交通報帳

給劇組用的交通費與停車費報帳網頁。美術組優先設計（多站跑道具、停車費），製片與各組都能用。

網址：https://paipian-fuel.github.io/crew/

## 功能

- **帳號**：Email＋密碼註冊登入、忘記密碼
- **專案**：任何人都可以開專案，開的人就是組頭；組員用組頭的邀請連結加入
- **記一趟**：多站行程、每站停車費與停車單照片、汽車／機車／小貨車計價、國道通行費
- **記停車**：不屬於某一趟的停車費（片場整天停車、場勘、月租）
- **紀錄**：組頭看全部、核准或退回；組員只看自己的
- **彙整**（組頭）：交通費與停車費分開加總，依組別、人、場次，對照各組零用金，下載 CSV
- **成員與設定**（組頭）：邀請連結、換新連結、改組員名字、移除組員、每公里單價、組別、零用金、刪除專案

## 權限

權限寫在資料庫（`supabase/schema.sql` 的 Row Level Security），不是只靠網頁隱藏按鈕：

| | 組頭 | 組員 |
|---|---|---|
| 新增自己的紀錄 | ✓ | ✓ |
| 看其他人的紀錄 | ✓ | ✗ |
| 修改／刪除自己未核准的紀錄 | ✓ | ✓（修改後回到待核准） |
| 修改／刪除已核准或別人的紀錄 | ✓ | ✗ |
| 核准、退回 | ✓ | ✗ |
| 改專案設定、邀請連結、成員 | ✓ | ✗ |
| 記錄人姓名 | 系統帶入，不能冒用 | 系統帶入，不能冒用 |

## 設定（只需做一次）

1. 到 [supabase.com](https://supabase.com) 建立免費專案。
2. 打開 **SQL Editor** → New query，貼上 `supabase/schema.sql` 全部內容 → Run。
3. **Authentication → URL Configuration**：Site URL 與 Redirect URLs 都填 `https://paipian-fuel.github.io/crew/`。
4. **Project Settings → API**：複製 Project URL 和 anon（或 publishable）金鑰，填進 `config.js`。
   不要把 service_role／secret 金鑰放進網頁。

## 檔案

- `index.html`、`app.js`：網頁本體（純靜態，放在 GitHub Pages）
- `config.js`：Supabase 連線設定
- `supabase/schema.sql`：資料表、權限規則、邀請碼函式、照片儲存權限
- `local/`：單機版（不用帳號，資料存在瀏覽器，用備份檔分享）

與「油錢計算」網站分開維護。
