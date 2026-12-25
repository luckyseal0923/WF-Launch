# WF Launch v0.1.0 試辦指南

## 適用範圍

此版本提供低風險測試用的開發者入口、管理介面、HTTP API、SQL 初始化與獨立 worker。請先用模擬環境操作，再到隔離的測試主機驗收。禁止上傳病人資料或用於正式臨床服務。

| 功能 | 現況 |
|---|---|
| 模擬環境 | Node.js 24.12 以上執行 `npm run demo`，只監聽 127.0.0.1。使用記憶體 SQLite、範例帳號和儲存庫，沒有外部網路呼叫 |
| 平台資料 | PostgreSQL 15 專用 schema、角色、交易鎖、唯一名稱、工作與稽核。帳號配額在 profiles，授權在 profiles 與 projects，部署紀錄與工作共用 deployment_jobs |
| 管理 | 開發者准入、停權排隊停止、帳號配額、全域暫停、跨專案查詢及稽核。暫停新部署不會自動關閉所有既有服務 |
| GitHub | GitHub App 使用者授權、安裝清單與分支、公開清單、Webhook 簽章、撤銷事件。需實測 OAuth、權限與重送。使用者憑證到期需重新連結 |
| 部署 | Static 或 Node.js、固定主機與專案、單工佇列、最多 3 次嘗試、版本與 HTTPS 檢查。啟動及重啟採重新建置分支當前版本。日誌僅含平台工作階段，不轉發供應商原始輸出 |
| 未驗收 | 真實 GitHub App、Supabase OTP/MFA、Coolify v4 版本相容性、網域切換與刪除、TLS、路由封鎖、資源隔離及備援復原 |
| 後續 | 動態主機管理、強制磁碟及流量配額、持續監控、回滾、團隊和預覽。開發者資料庫服務另案規劃 |

## 平台與開發者應用必須分離

`wf_launch` 僅保存平台管理資料。外部應用的業務資料庫由應用團隊另行配置。不可將平台的 PostgreSQL、Supabase、Coolify、GitHub 或管理者連線資訊設定為租戶共用環境變數。平台 Web 及 worker 使用專用帳號。Coolify 僅會收到個別專案自行新增的環境變數。

採原生 JavaScript ES modules、Node HTTP 與原生 HTML/CSS，避免模擬環境需要額外套件。實機只增加 postgres.js。Web 和 worker 共用平台資料庫，但各自執行於獨立程序。資料庫使用短交易及 advisory lock 序列化配額、名稱、工作領取；HTTP 呼叫在交易外。預設一人兩個專案，單一應用 0.5 CPU 與 512 MB，平台全域一個同步建置名額。

## 1. 資料庫

已有 `wf_launch` 的環境先核對既有資料表及角色，**不要重跑初始安裝**。首次安裝在全新的測試目標，先備份。請以有權建立 schema 與角色的遷移管理者執行。設定 `PGHOST`、`PGDATABASE`、`PGUSER` 與受保護的 pgpass 後執行下列命令。

```sh
node packages/database/setup.mjs | psql -X -v ON_ERROR_STOP=1
```

上述腳本在同一交易建立 9 張表、索引及 `wf_launch_app`。同名已存在就中止。新帳號初始無密碼，在 psql 中用 `\password wf_launch_app` 設定並交由管理者密鑰庫保管。Supabase 不應將此 schema 加入 Data API 的 exposed schemas。應用不使用 postgres 超級使用者或全域 service role。後續 `npm run migrate` 只建立必要物件，不負責角色或密碼。更新結構前比對版本、備份、在還原副本演練。

```sql
SELECT count(*) FROM pg_tables WHERE schemaname='wf_launch';
SELECT rolname, has_schema_privilege(rolname,'wf_launch','USAGE') AS can_use,
       has_table_privilege(rolname,'wf_launch.audit_events','UPDATE') AS can_rewrite_audit
FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','wf_launch_app');
```

預期只有平台專用帳號可以使用該 schema，列出的角色都無法改寫稽核。另檢查共享叢集的 PUBLIC 預設權限和網路 ACL。試辦時每日加密備份，另行備份密鑰並每月演練還原。日誌、稽核保留和清除排程尚需由管理者制定及實作。

## 2. 環境設定

複製 `.env.example` 的變數名稱至私密設定，不得提交密鑰、真實內網資料或憑證。範本不會自動載入。使用 Coolify 執行階段環境變數或 `node --env-file=.env ...`。Web 不得取得以 COOLIFY_ 開頭的機密。

- `DATABASE_URL` 使用平台帳號的內部 PostgreSQL URI，指向 `postgres` 或實際安裝目標資料庫。請勿將管理用連接埠公布至網際網路。驗證伺服器憑證並採用受信任網路。`VAULT_KEY` 為 32 隨機 bytes 的 Base64，Web 和 worker 相同，輪替前須重加密。請勿在建置階段注入。
- `SUPABASE_URL` 填 HTTPS API 根網址，不含尾斜線。`SUPABASE_KEY` 使用 publishable 或 anon key。啟用電子郵件 OTP 與 SMTP，信件模板需顯示 `{{ .Token }}`。`EMAIL_ALLOWLIST` 為逗號分隔的完整信箱或 `@example.org`。`ADMIN_ID` 填已驗證、已在可信任入口完成 TOTP 註冊的 Auth 使用者 UUID，管理員登入同時填入信箱和 TOTP 驗證碼。角色不可由註冊者設定。
- GitHub App 的 callback 使用 `<ORIGIN>/api/github/callback`，Webhook 使用 `<ORIGIN>/api/github/webhook`、JSON、至少 32 字元隨機簽章密鑰。設定 Client ID、Client Secret、App slug。授權選定儲存庫的內容與 metadata 讀取，訂閱 push、安裝、儲存庫及撤銷事件。應用要求使用者對該 repo 具有 push 權限，並符合 `GITHUB_OWNERS` 逗號分隔白名單。個人授權到期時重新連結。`PUBLIC_REPOS` 為可選的精確 `owner/repo` 例外，該模式限公開、手動部署。
- worker 的 `COOLIFY_URL` 為 HTTPS 根網址，不含 `/api/v1`。使用受限測試 team 與預先核准的 Project、Server UUID 及環境名稱。`COOLIFY_INSTALLATIONS` 為 JSON 物件，鍵為 GitHub installation ID 字串，值為 Coolify 同一安裝的 GitHub App UUID。未設定時拒絕私有建置。不要將 API token 傳到前端。
- 需先驗證 wildcard DNS、代理、單一用途應用網域、TLS、拒絕未授權流量、未匹配網域的安全回應，以及 worker 可直接取得應用 `/` 的 HTTP 200。服務入口需保留原始 Host、HTTPS Origin，並於反向代理限流。檢查所有外部路由後維護 `RESERVED_SLUGS`。平台不會操作 DNS。不要對其他服務共用的萬用網域開放不可信專案。
- 在隔離 VM 驗證建置及執行限制。控制面、租戶、同機敏感服務之間必須有防火牆、出口限制及獨立憑證，不得讓租戶連線管理主機、Docker socket、雲端 metadata、資料庫或其他租戶。必須先在基礎設施落實磁碟、PID、CPU、記憶體及流量限制。分別驗證後才將 `RESTRICTED_INGRESS_VERIFIED` 和 `ISOLATION_VERIFIED` 設為 `yes`。這些開關是人工確認，無法建立網路隔離。
- Coolify 各版本對環境變數 scope 有差異。需在一次性測試應用實測 is_buildtime、is_runtime，包含重建後的實際可見性。只有實測通過才設定 `ENV_SCOPES_VERIFIED=yes`。不支援時，存在環境變數的工作會被阻擋。建置階段不應放入敏感資料。

## 3. 啟動與驗收

```sh
npm ci --ignore-scripts
npm test
npm start
```

另開程序執行 `npm run worker`。亦可使用同一 Dockerfile 建立兩個服務，Web 使用預設命令與 3100 埠，worker 覆寫啟動命令為 `node apps/worker/start.mjs` 且不開放埠。禁止將 `npm run demo` 放在公開環境。

先檢查 `GET /api/info` 回傳 `demo=false`，再跑一次 OTP 登入、待審核拒絕、管理員核准、GitHub 連結、公開與私有 repo、同名競爭、push、停止、改名、刪除。建立/部署/停止/刪除請帶唯一 `Idempotency-Key`，寫入採同源 JSON 與 `X-WF-Request: 1`。測試帳號 A 不得讀 B 的專案、變數、工作或日誌。CI 專用 `TEST_DATABASE_URL` 只可指向一次性本機 `wf_ci`，測試會清空該資料庫的測試表，絕不可設定為共享環境。

## 4. 故障處理

- 緊急時先暫停部署並在受控代理撤下路由，再停權及確認容器停止。停權會撤銷平台會話並排隊停止，worker 故障時仍須基礎設施介入。
- worker 每次領取工作時取得 90 秒租約；逾期可接手。若外部 API 寫入回應遺失，先按 `wf-<project id>` 對帳名稱、repo、分支、網域和 UUID。`creating=1` 且無資源、或 `provider=uncertain` 時由管理員查明後再處理，勿直接重複下發。外部建置逾時後須核對取消是否生效。
- 新網域會先與舊網域並存，通過檢查才移除舊網址。刪除保留資料卷與備份，名稱隔離 30 天。隔離期內確認代理、DNS、外部路由和舊容器已解除，未解除的名稱須加入保留表。失敗更新不保證自動回滾。
- 診斷時只提供 request ID 和平台階段。不要貼出 token、連線字串、原始建置輸出或個資。

參考 [Coolify 建立應用](https://coolify.io/docs/api/endpoints/applications/create-public-application)、[部署](https://coolify.io/docs/api/endpoints/deployments/deploy-by-tag-or-uuid)、[GitHub 安裝授權](https://docs.github.com/en/rest/apps/installations)、[Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa/totp)。

## 僅部署管理入口

選擇 Docker Compose 建置，檔案為 `/docker-compose.yaml`，將 HTTPS 網域指向 portal 的容器埠 3100。`WF_DB_NETWORK` 指定既存的私有 PostgreSQL Docker 網路。只將這個受信任的控制平台連到該網路，嚴禁將租戶應用或其建置環境加入。主機需預先備妥唯讀掛載目錄與 `portal.env`，由容器內 node 使用者讀取。此檔不隨 Git 或 Docker 建置傳送。

`portal.env` 設定 `ORIGIN`、`DATABASE_URL`、`VAULT_KEY`、`APP_DOMAIN` 及 `WF_PORTAL_ONLY=yes`。此模式不啟用租戶建置和 GitHub webhook。預設只開放入口與 `GET /api/health`，登入和所有管理 API 均被拒絕。健康檢查會讀平台設定表，並驗證 PostgreSQL 帳號與 schema。回傳 503 時先檢查網路、連線權限、資料表和執行帳號。

確認管理員的已驗證信箱、既有 Supabase 帳號 UUID、Auth 端點和 TOTP 可用後，加入 `WF_LOGIN_ENABLED=yes` 啟用管理入口。限 `ADMIN_ID` 和 `EMAIL_ALLOWLIST` 同時符合的管理者使用既有密碼及驗證器登入。首次登入如未設定驗證器，需本人同意後手動將設定金鑰加入手機驗證器，並在五分鐘內完成六位數驗證。這會在該 Supabase 身分上新增驗證器，其他使用同一身分的服務可能需要驗證。不要把設定金鑰貼到聊天或載入第三方 QR 網站。僅驗證密碼不會建立管理會話。全功能模式仍須完成上方隔離驗收與所有連線設定，再移除 `WF_PORTAL_ONLY`，另行啟動 worker。切換前先保存受管的設定和資料庫加密備份。
