# WF Data｜資料工作台

WF Data 是 WF Launch 的選用功能。尚未設定時不顯示入口，本機模擬模式也不連線到開發者環境。

## 使用流程

1. 管理員登入 WF Launch 並完成雙重驗證，從「WF Data」選「開通帳號」。先確認信箱由本人持有，再設定獨立密碼並安全交付。這個操作不會寄出驗證信。
2. 複製開發者入口交給本人。開發者在 `/#data` 使用剛開通的帳號登入，從「範例清單」新增、修改及刪除一筆虛構資料。
3. 在「建立資料表」輸入 `tasks`，加入文字欄位 `title`、日期欄位 `due_date` 和是非欄位 `done`。每人可建 10 張表，每張 1 到 12 欄。名稱以小寫英文開頭，可使用小寫英數或底線，最長 40 字元。系統自動加上 `id` 和 `created_at`。
4. 選取資料表後，點「網站串接」取得該表的 API 表名、公開金鑰、Supabase URL 和 JavaScript 讀取範例。程式需先安裝 `@supabase/supabase-js`，由使用者在自己的登入表單輸入帳密。不同人的同名資料表會有不同 API 表名。
5. 管理員可在「WF Data」停用或恢復帳號。停用保留資料，資料庫會在每次查詢時重新檢查帳號狀態。恢復後請重新登入。平台部署權限另行管理。

## 資料分工

| 項目 | 儲存與存取 |
|---|---|
| 管理員身分、部署專案、稽核 | `supabase-test`。平台保留管理員操作的帳號識別碼、動作與結果，不寫入開發者表格內容或密碼。 |
| 開發者登入 | `supabase-learning` 的 Auth，只有管理員開通且具指定角色的帳號可使用。平台和工作台的登入狀態獨立，兩者同時使用時請分別登出。 |
| 範例清單 | `wf_data_items` 以使用者識別碼套用資料列層級安全性規則（RLS）。 |
| 自訂表 | `wf_data_tables` 保存個人的清單，`wf_rows_…` 是實際資料表。每張表只允許建立者讀寫資料列。 |
| 工作台後端 | `wfdata` 獨立容器只在 Compose 網路內提供服務。管理金鑰用於帳號管理及受限制的建表程序，讀寫資料使用本人身分。 |

本版限虛構、低風險的測試資料。所有開發者共用一套 Supabase 和資源。RLS 限制資料列存取，API 結構資訊仍可能顯示部分表名和欄名，請勿使用敏感名稱。沒有每人容量上限、刪表、修改欄位或正式多使用者網站的訪客授權功能。不得將開發者密碼放入前端或給所有網站訪客共用。

## 首次安裝到 Coolify

以下步驟只適用於已建立的 WF Launch 管理入口及全新的 `supabase-learning`。請先確認備份、主機和資源身分。既有開發者資料不會自動搬移。勿匯入教學範例帳號。

1. 確定專用 Supabase 服務公開網址為 `https://supabase-learning.wfhai.org`，Studio 和 DB 容器屬於同一服務。確認 `auth.users` 和 `public` 資料表為空。安裝程式在發現既有帳號、資料表或平台 schema 時會停止。
2. 在 Coolify 主機以 root 進入經核對的程式碼版本。將該服務的 Coolify 資源識別碼指定為 `LEARNING_STACK`。這是 `supabase-db-` 後面的識別碼。切勿使用平台資料庫識別碼。

```sh
git rev-parse HEAD
LEARNING_STACK='<supabase-learning 的資源識別碼>' bash infra/install-wf-data.sh
```

3. 腳本從 Studio 取得兩種金鑰，檢查服務和登入介面，在開發者資料庫執行一次 `apps/data/install.sql`。它只在主機的 `/data/coolify/wf-launch/data-runtime/service.env` 寫入後端金鑰，在 `runtime/portal.env` 補入內部驗證密鑰。請勿輸出、提交或將這些檔案提供給其他專案。已完成安裝的主機不需重跑。
4. 在 Coolify 同步 WF Launch 的 Compose 設定。保留 `portal` 的網址與連接埠 3100，`wfdata` 不設定網域、對外連接埠或平台資料庫網路。重新部署同一個版本。`WF_PORTAL_ONLY=yes` 可維持開啟，開發者部署功能不會因此啟用。
5. 檢查 `/api/health` 的 `ok` 與 `/api/info` 的 `hasData`。前者只驗證管理資料庫。再以專用測試帳號驗證工作台實際登入、同名建表、資料隔離、網頁串接和停用後禁止讀寫。僅通過自動測試不足以證明正式環境連線成功。

若需停用工作台，移除 `portal.env` 的 `DATA_BRIDGE_KEY` 並重新部署入口，保留原始檔的權限和安全備份。這只關閉平台入口，既有網站仍能連 Supabase。需要停止直接存取時先在帳號管理停用對應帳號。勿直接刪除資料表或重設 Supabase。

## 測試

`npm test` 驗證工作台權限、帳號操作、登入票證、欄位驗證和介面資料。GitHub Actions 另建暫存 PostgreSQL，使用 `tests/learning-fixture.sql` 模擬 Supabase 角色，再執行安裝和 `tests/learning-isolation.sql`。測試腳本只可在一次性的 CI 資料庫內執行。
