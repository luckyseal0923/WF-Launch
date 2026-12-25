# WF Launch｜萬芳啟航

> From Code to Cloud.  
> 自助式應用程式部署與開發者服務平台

**版本：** v1.0 規劃草案　｜　**日期：** 2026-12-25  
**實作進度**　v0.1.0 試辦版。可在本機操作完整模擬流程，尚待隔離主機實機驗收。下方保留原始規格與規劃，已實作範圍及限制見 [試辦與部署指南](docs/pilot.md)。

## WF Data｜資料工作台

WF Launch 內建選用的開發者資料管理功能。開通後，管理員從「WF Data」管理帳號，開發者從「WF Data 開發者」登入，可建立資料表、編輯資料及複製網站串接範例。開發者帳號和資料使用獨立的 `supabase-learning`，平台管理與部署紀錄繼續使用 `supabase-test` 的 `wf_launch`。使用方式、安裝條件與限制見 [WF Data 指南](docs/wf-data.md)。

## 本機快速試用

安裝 Node.js 24.12 以上，在專案根目錄執行以下指令。模擬模式不需要安裝相依套件、資料庫帳密或 Coolify 主機。

```sh
npm run demo
```

開啟 [本機工作區](http://127.0.0.1:3100)，選擇「開發者」→「新增專案」→ 選擇範例儲存庫 → 填入名稱和子網域 →「建立並部署」。登出後可選「管理員」審核帳號。模擬網址不會對外生效，關閉程序即清除資料。請勿填入真實密鑰或個資。

執行 `npm test` 可測試帳號、租戶權限、網域、Webhook、工作復原及模擬 Coolify 介面。平台管理資料採 PostgreSQL 的 `wf_launch` 專用 schema。

## 1. 產品定位與目標

| 項目 | 規格 |
|---|---|
| 產品名稱 | WF Launch（萬芳啟航） |
| 平台定位 | Self-service PaaS；統一管理開發者、GitHub 專案、部署、網址及資源 |
| 入口網址 | 建議 `https://launch.wfhai.org`（待確認及設定） |
| 應用網域 | 開發者自行申請 `<slug>.wfhai.org`；可改用專屬 `<slug>.apps.wfhai.org` |
| 目標使用者 | 經審核的內部／合作開發者，以及平台管理員 |
| 核心價值 | 不必登入 Coolify、不必請管理員手動建立每個專案、不必逐一設定 DNS |
| 首版範圍 | GitHub 公有與私有儲存庫授權、自助部署、網域管理、日誌及操作權限 |
| 不包含 | 任意程式碼無限制執行、直接開放 Coolify API、個別病人資料或未經核准的正式臨床服務 |
| 成功指標 | 合格開發者能獨立完成新專案部署；不同使用者無法管理彼此專案；失敗可追蹤及復原 |

## 2. 使用角色與權限

| 功能 | 訪客／待審核 | 開發者 | 專案成員（後續） | 管理員 |
|---|:---:|:---:|:---:|:---:|
| 註冊及登入 | ✓ | ✓ | ✓ | ✓ |
| 連結本人 GitHub | 待審核後 | ✓ | 本人 | ✓ |
| 請求建立專案 | — | ✓ | 依授權 | ✓ |
| 瀏覽專案設定、日誌、部署狀態 | — | 自己 | 指定專案 | 受稽核 |
| 修改環境變數、網域 | — | 自己 | 依授權 | 緊急或授權操作 |
| 部署／停止／重啟／刪除 | — | 自己 | 依授權 | ✓ |
| 審核帳號及停權 | — | — | — | ✓ |
| 調整配額／部署策略／主機 | — | — | — | ✓ |
| 查閱全平台稽核紀錄 | — | — | — | ✓ |

開發者首次經資格審核後，符合安全政策及配額的新專案自動建立；高風險或正式臨床使用須額外審查。不以審核帳號取代執行隔離。後端每一個操作均須驗證資源歸屬與權限，不接受前端傳入的 Coolify UUID 作為授權依據。

## 3. 功能規格表

P0 = 首版必要；P1 = 第二階段；P2 = 延伸功能。以下皆為預定開發項目。

| ID | 功能模組 | 詳細需求 | 優先 |
|---|---|---|:---:|
| AUTH-01 | 帳號註冊 | Email 驗證；允許管理員設定邀請制、信箱白名單；不得將信箱驗證視作院內授權本身 | P0 |
| AUTH-02 | 使用者審核 | 待審核、啟用、停權、撤銷；停權時依政策停止服務及撤除對外路由 | P0 |
| AUTH-03 | 登入／權限 | 會話管理、登出、密碼重設或 SSO；管理員強制 MFA；RBAC | P0 |
| GIT-01 | GitHub 連結 | GitHub App 安裝授權；僅列出已授權 repository；核對 installation、repository ID 與帳號歸屬 | P0 |
| GIT-02 | 公開 Repo | 輸入 GitHub HTTPS URL，驗證 Repository 與分支存在且符合平台允許名單 | P0 |
| GIT-03 | 私有 Repo | 開發者安裝／授權指定 GitHub App；與 Coolify 可讀取的 GitHub App 或唯讀 Deploy Key 對應；不用提供個人密碼或 PAT | P0 |
| GIT-04 | 分支選擇 | 選擇部署分支（預設 main，實際以 repo 分支為準）；保留 commit SHA | P0 |
| GIT-05 | 授權撤銷 | 接收安裝／repo 授權異動；立即停止新部署，提示重新授權；舊服務依政策處理 | P0 |
| PROJ-01 | 建立專案 | 名稱、描述、Repo、分支、網域、建置模板、埠號、資源方案；自動驗證、預留名稱、排隊建立 | P0 |
| PROJ-02 | 專案列表 | 個人所有專案、狀態、網址、最新部署時間、版本、使用量（可取得時） | P0 |
| PROJ-03 | 專案詳情 | 基本資料、版本、建置設定、網域、部署狀態、日誌、環境變數 | P0 |
| PROJ-04 | 專案管理 | 修改允許的欄位、停止、啟動、重啟、重新部署；操作結果與稽核 | P0 |
| PROJ-05 | 刪除專案 | 二次確認；先停止流量和部署，再回收資源，依保留策略處理資料；失敗可補償重試 | P0 |
| DEP-01 | 自動建立資源 | 後端以 Coolify API 建立 Project（或使用預先核准的專案容器）及 Application；保存 UUID 對應 | P0 |
| DEP-02 | 建置模板 | 首版僅提供經測試模板（Static、Node.js；可增 Python）；確認 build pack、埠與健康檢查 | P0 |
| DEP-03 | Git Push 自動部署 | 經驗證的 GitHub webhook 僅依授權 repo／分支觸發；同一事件去重；不接受任意公開部署請求 | P0 |
| DEP-04 | 手動部署 | 平台內按鈕觸發部署，管理員不必介入 | P0 |
| DEP-05 | 部署排程 | 非同步 queue、併發限制、每專案鎖、timeout、限次重試、取消或協調停止 | P0 |
| DEP-06 | 版本與回滾 | 記錄 commit/image 與每次結果；保留可回復版本；先驗證所用 Coolify 版本支援的 API | P1 |
| DEP-07 | PR 預覽部署 | 為 pull request 建立隔離的預覽服務，關閉 PR 時自動回收 | P2 |
| DOM-01 | 自選子網域 | 開發者輸入 slug，系統加上 wfhai.org；查重、保留名、名稱規則、安全檢查 | P0 |
| DOM-02 | 自動路由及 HTTPS | 預先設定 wildcard DNS/route，或由後端設定單筆 DNS；Coolify domain 與正式可用 TLS 必須一致 | P0 |
| DOM-03 | 修改／回收網域 | 新名稱先預留及驗證，再切換；舊名稱隔離保留至安全回收後，不直接交給下一使用者 | P0 |
| DOM-04 | 存取政策 | 先用平台核准的公開／指定身分存取類型；院內 IP 白名單依實際院網及資訊部門核准另行設定 | P1 |
| ENV-01 | 環境變數 | 新增、更新、刪除；敏感值寫入後遮蔽；明確區分 build-time/runtime；拒絕跨專案變數 | P0 |
| ENV-02 | 批次匯入 | 支援 .env 格式，預覽 key 名稱、不記錄秘密；禁止上傳至 GitHub | P1 |
| OBS-01 | 部署日誌 | 顯示建置階段、時間、結果、經遮罩的 logs；敏感值與其他租戶日誌禁止回傳 | P0 |
| OBS-02 | 健康檢查 | 顯示 queued/building/deploying/healthy/failed/stopped；以實際探測而非 API 建立成功判定上線 | P0 |
| OBS-03 | 監控 | CPU、RAM、容量、網路流量、可用性；未支援的指標顯示未知而非填 0 | P1 |
| OBS-04 | 通知 | Email：部署成功／失敗、停權、超額；Slack／LINE 可後續整合 | P1 |
| ADMIN-01 | 開發者管理 | 查閱申請、核准、拒絕、停權、配額及活動紀錄 | P0 |
| ADMIN-02 | 全域專案管理 | 搜尋、過濾、逐案調查、停止／隔離異常服務；敏感操作二次確認 | P0 |
| ADMIN-03 | 配額策略 | 每帳號專案數、執行 CPU/RAM、建置併發、磁碟與流量限制；超限阻擋或隔離 | P0 |
| ADMIN-04 | 主機管理 | 維護核准主機／環境、容量及健康狀態；禁止開發者自行指定伺服器 UUID | P0 |
| ADMIN-05 | 稽核 | 記錄 actor、action、target、result、時間、request ID；禁止一般開發者修改 | P0 |
| DATA-01 | 資料庫申請 | 選擇後端資料庫服務；按核准政策分配獨立 database／role 或受限 schema | P2 |
| DATA-02 | Supabase 串接 | 個別權限、金鑰、RLS、API/Auth/Storage 隔離；禁止共用全域 service role | P2 |
| TEAM-01 | 共同開發 | 專案成員邀請、Owner／Maintainer／Viewer；支援移轉及撤銷，所有操作可稽核 | P2 |

## 4. 專案建立表單

| 欄位 | 型態 | 必填／預設 | 驗證與規則 |
|---|---|---|---|
| project_name | 文字 | 必填 | 1–80 字，避免控制字元 |
| description | 文字 | 選填 | 長度限制，不在 UI 注入 HTML |
| repository | 選擇器／網址 | 必填 | 核對 GitHub repository ID、安裝授權、許可來源 |
| branch | 選擇器 | 必填 | 必須存在及符合政策 |
| slug | DNS label | 必填 | 1–63 字、小寫英數及連字號，首尾不能為連字號；保留名／全域查重 |
| build_template | 列舉 | 必填 | 首版僅核准模板，不允許前端自行指定任意 Docker Compose／執行旗標 |
| root_directory | 相對路徑 | 選填／根目錄 | 禁止 ..、絕對路徑及越界 |
| port | 整數 | 依模板 | 只接受經核准的應用容器埠；不暴露任意 host port |
| environment_variables | key/value | 選填 | 敏感值加密／遮罩，系統 key 不能覆寫 |
| auto_deploy | 布林 | true | 只部署選定分支；變更先通過平台策略 |
| access_policy | 列舉 | 預設限制存取 | 公開需平台政策允許 |
| plan | 列舉 | 預設試用 | 後端解析配額，不採信使用者提供的資源限制 |

## 5. 完整部署流程

```mermaid
flowchart TD
  A[開發者註冊與資格審核] --> B[GitHub Repo 授權]
  B --> C[選取專案與設定自訂子網域]
  C --> D{驗證權限、名稱、配額、安全策略}
  D -->|未通過| E[提示補正或拒絕]
  D -->|通過| F[預留網域與建立平台記錄]
  F --> G[部署工作佇列]
  G --> H[Coolify API 建立資源]
  H --> I[配置環境變數與路由]
  I --> J[觸發部署與健康檢查]
  J --> K{健康檢查成功}
  K -->|是| L[顯示網址及可用狀態]
  K -->|否| M[記錄失敗及補償或回復]
  L --> N[Git Push / 手動重新部署]
  N --> D
```

| 階段 | 規則 |
|---|---|
| 1. 審核 | 只需一次開發者准入；高風險專案額外審查 |
| 2. 授權 | GitHub App 安裝／repository selection 為開發者必要的一次性或新增 repository 授權，不需要 Coolify 帳號 |
| 3. 預留 | DB transaction + unique constraint 防止同名並行搶占 |
| 4. 建立 | 使用平台指定的 Coolify team/server/project/env；存下回傳 UUID；禁止重複建立 |
| 5. 部署 | 環境變數與資源策略設定完成才觸發首次部署 |
| 6. 上線 | 透過 DNS、HTTPS、應用健康檢查確認可用；依 access policy 啟用路由 |
| 7. 更新 | Git webhook 驗簽、去重、比對 repo／branch，排隊部署；更新失敗保留前一健康版（須驗證部署機制） |
| 8. 刪除 | 凍結新部署、停流量、停止服務、清理或保留資料、最後回收名稱 |

## 6. 系統開發架構

```mermaid
flowchart TB
  U[開發者／管理員] --> CF[Cloudflare DNS / Tunnel / Access]
  CF --> UI[WF Launch Web]
  UI --> API[WF Launch Backend API]
  API --> DB[(PostgreSQL / Supabase 控制資料)]
  API --> Q[(部署工作佇列)]
  GH[GitHub App / Webhook] --> API
  Q --> W[Deployment Worker]
  W --> C[Coolify 私有 API]
  W --> DNS[DNS / 路由控制]
  C --> B[隔離建置環境]
  C --> R[隔離應用執行環境]
  CF --> P[受控反向代理]
  P --> R
  W --> OBS[狀態 / 監控 / 稽核]
  API --> OBS
```

| 層級 | 建議技術 | 責任 |
|---|---|---|
| 前端 | Next.js + TypeScript + Tailwind CSS | 開發者及管理者入口、表單、部署頁、專案狀態 |
| API | Next.js server-side API/BFF（可獨立為 Fastify/NestJS） | 登入、RBAC、驗證、業務規則、不可直接由瀏覽器呼叫 Coolify |
| 控制資料庫 | PostgreSQL；可使用現有 Supabase 的專用 DB/role 或獨立 instance | 租戶、應用、配額、部署記錄、網域預留、稽核 |
| 登入 | Supabase Auth 或既有核准 IdP | Email 驗證、Session、角色及 MFA |
| Job Queue | PostgreSQL + pg-boss（建議簡化首版），獨立 Node.js worker | 非同步部署、重試、取消、鎖定、狀態同步 |
| Git | GitHub App | 安裝授權、最小 repo 權限、Webhook 驗證 |
| 部署引擎 | Self-hosted Coolify | Project/Application、建置、容器、部署及生命週期 |
| DNS/TLS | Cloudflare + 受控反向代理 | DNS／Tunnel、HTTPS、存取政策 |
| 計算隔離 | 獨立 Linux VM 或部署主機；視信任等級使用每租戶 VM/沙箱 | 隔離控制面、建置面、執行面及正式服務 |
| Secret 管理 | 伺服器端 secrets store／加密欄位 | Coolify & Cloudflare API 憑證、GitHub App 私鑰、專案環境變數 |
| 可觀測性 | 結構化 log、健康檢查，後續 Prometheus/Grafana | 監控、錯誤排查、稽核、容量與故障警示 |
| CI / CD | GitHub Actions；WF Launch 自身獨立部署 | lint、typecheck、單元/整合測試、migration、人工核准正式上線 |

### 6.1 建議 GitHub 程式碼結構

```text
WF-Launch/
  README.md
  apps/
    web/                 # Next.js portal / server API
    worker/              # deployment jobs
  packages/
    policy/              # tenant, RBAC, quota, input validation
    coolify-client/       # server-side API adapter
    github-client/        # webhook and App adapter
    dns-client/           # managed DNS/routing adapter
    database/             # migrations, models, transactions
    shared/               # common types and validation schemas
  infra/                  # configuration examples, no real credentials
  docs/                   # ADR, runbooks, API specification
  tests/                  # integration/security/e2e
  .github/workflows/
  .env.example            # names only; never actual secrets
```

此規格採 TypeScript monorepo 與 PostgreSQL queue 為建議起點；後續可因現有基礎設施修改。首次開發前先盤點實際 Coolify 版本、Linux 主機、DNS/Tunnel 設定及 API 權限。

## 7. 平台 API（建議自行實作）

| Method / Path | 用途 | 授權 |
|---|---|---|
| GET /api/me | 取得登入者、角色、審核狀態 | 本人 |
| GET /api/github/repositories | 取得已授權 repositories/branches | 本人 |
| POST /api/github/webhook | 接收 GitHub 事件 | 驗證原始 body 的 HMAC 簽章；event ID 去重 |
| GET /api/domains/availability?slug= | 網域預查（不是正式保留） | 開發者 |
| GET /api/projects | 專案列表 | tenant scoped |
| POST /api/projects | 驗證、預留域名、建立記錄／job | 開發者，回傳 202 + job ID |
| GET /api/projects/:id | 專案詳情 | 專案權限 |
| PATCH /api/projects/:id | 修改可允許設定 | Owner |
| POST /api/projects/:id/deploy | 排隊部署 | Owner／Maintainer |
| POST /api/projects/:id/stop | 停止應用 | Owner／Maintainer |
| POST /api/projects/:id/restart | 重新啟動 | Owner／Maintainer |
| DELETE /api/projects/:id | 請求移除、二次確認 | Owner |
| GET /api/projects/:id/deployments | 部署紀錄 | 專案權限 |
| GET /api/deployments/:id/logs | 過濾敏感資料後的日誌 | 專案權限 |
| GET /api/projects/:id/env | 列出 key/遮罩值 | Owner |
| PUT /api/projects/:id/env | 更新秘密值 | Owner |
| DELETE /api/projects/:id/env/:key | 移除環境變數 | Owner |
| GET /api/jobs/:id | 查詢 job 狀態 | Job 擁有者 |
| GET /api/admin/users | 使用者審核列表 | Admin |
| PATCH /api/admin/users/:id | 審核、停權 | Admin |
| PUT /api/admin/users/:id/quota | 修改核准配額 | Admin |
| GET /api/admin/audit | 稽核紀錄 | Admin |

所有 write API 做 CSRF/會話驗證（依認證設計）、rate limiting、嚴格 schema 驗證；部署／建立使用 idempotency key。禁止透過公開 API 傳入任意目標 URL、server UUID、private key UUID 或 Coolify team ID。

### 7.1 外部 API 對接

| 服務 | 介面／功能 | 注意事項 |
|---|---|---|
| Coolify | POST /api/v1/projects | 建立 Project，視平台策略決定每租戶或每應用 project |
| Coolify | POST /api/v1/applications/public | 建立公開 Repo 應用 |
| Coolify | POST /api/v1/applications/private-github-app | 建立私有 Repo 應用；需有效 github_app_uuid |
| Coolify | POST /api/v1/applications/private-deploy-key | 私有 repo 備援；需已註冊且限定 repo 的 key |
| Coolify | POST /api/v1/applications/:uuid/envs | 設定環境變數 |
| Coolify | /api/v1/deploy | 觸發部署，HTTP 方法及參數依目標版本驗證 |
| Coolify | Application、Deployment、Logs API | 查詢狀態、控制操作；實作前確認版本及權限、分頁、回滾能力 |
| GitHub | App 安裝與 repository API | 每次查證 installation/repo 授權；驗證 webhook 簽章與 delivery id |
| Cloudflare | DNS／Tunnel／Access API（如需要） | 只開放後端，最小權限與限定 zone；不可讓租戶直接操作 |
| Supabase | Auth、PostgreSQL 等 | 本平台控制資料與租戶應用資料分離；不回傳 service role key |

先以測試 instance 驗證完整「登入授權→建立→部署→更改→刪除」流程。GitHub App 安裝與 Coolify 內 github_app_uuid 的自動關聯是整合驗證重點，不能假設貼上私有網址即可部署。

## 8. 控制資料庫規格

| Table | 主要欄位 | 規則 |
|---|---|---|
| profiles | id, email, role, approval_status | 對應 Auth user；不可自行提升角色 |
| github_installations | id, user_id, installation_id, account_id, status | 憑證不明文儲存；記錄撤銷 |
| repositories | id, installation_id, github_repo_id, full_name, visibility | Repo ID 為穩定識別 |
| projects | id, owner_id, repository_id, name, branch, config, state, coolify_project_uuid, coolify_app_uuid | 租戶隔離；UUID 唯一與正確對應 |
| domains | id, project_id, hostname, state, reserved_at, released_at | 正規化 hostname 的唯一約束；回收保留 |
| deployment_jobs | id, project_id, actor_id, idempotency_key, state, lease_until, retry_count | 每專案併發控制，工作可安全重試 |
| deployments | id, project_id, job_id, commit_sha, provider_deployment_id, started_at, ended_at, result | 不保存含敏感資訊的原始 log |
| quotas | user_id, project_limit, cpu_limit, memory_limit, build_limit, disk_limit | 後端事務核對；執行層落實 |
| audit_events | id, actor_id, action, object_id, result, request_id, created_at | append-only 設計、限制存取 |
| webhook_deliveries | delivery_id, provider, received_at, state | 唯一約束防止重放 |
| env_metadata | project_id, key, scope, last_updated | 只存 key/中繼資料或 secret reference，禁止明文秘密 |

PostgreSQL 資料隔離採最小權限與 RLS（如使用），服務端每次查詢仍須驗證 tenant。後端 service role 不可出現在前端。資料庫 migration 在測試環境通過才推正式環境。

## 9. 網域與 DNS 規格

| 項目 | 規格 |
|---|---|
| 平台入口 | launch.wfhai.org（建議，保留） |
| 應用網址 | <slug>.wfhai.org（依需求）；隔離方案可使用 <slug>.apps.wfhai.org 或另購獨立租戶網域 |
| DNS | 先核對已有正式服務與 DNS 設定；設定適當 wildcard DNS record 與 ingress route；如跨主機則使用受控動態 DNS |
| Tunnel | 若採 Cloudflare Tunnel，另外配置 wildcard hostname 路由至正確代理；DNS record 自身不等於路由完成 |
| TLS | 驗證每個網域公開路徑的有效 HTTPS；多層子網域需要檢查方案與憑證涵蓋範圍 |
| 保留名稱 | launch, www, admin, api, coolify, mail 等系統名稱及所有既有服務；由管理員維護保留表 |
| 查重 | 同時查平台登記、已配置的 Coolify 網域及既有外部路由；以 DB 唯一鍵防止併發衝突 |
| 修改 | 預留新名稱→建立路由→驗證健康及憑證→切換→停舊路由→依政策回收 |
| 回收 | 先確認路由、服務及 DNS 已解除／指向安全 fallback，舊名稱禁用一段管理員設定時間 |
| 同站點風險 | 不允許跨所有 wfhai.org 子網域的共享 Session Cookie；入口使用 host-only cookies。若承載不可信租戶，優先用獨立 registrable domain 及獨立執行環境 |

## 10. 資安與多租戶

| 風險 | 強制防護 | 驗收方式 |
|---|---|---|
| 越權及 IDOR | 每次 API 以登入人與 project owner/membership scope 驗證；管理員動作稽核 | A 帳號不得存取 B 的設定、日誌、部署或資源 |
| API Token 外洩 | 僅控制面/worker 可讀；分離權限、定期輪替、Secret 不入 repo/log；避免公開管理頁 | 瀏覽器封包、原始碼、log 無管理憑證 |
| GitHub Webhook 偽造／重放 | HMAC 驗簽（raw body）、delivery id 去重、repo/branch 比對、事件類型 allowlist | 偽造與重複事件不觸發新部署 |
| 任意惡意程式 | 將使用者 repo 視為不可信；隔離建置/執行，不直接操作 Docker socket；嚴格限制模板、禁止 privileged/host mount/host networking | 惡意測試不能讀取主機檔、控制面或其他租戶秘密 |
| 資源耗盡 | CPU/RAM/pids/磁碟/建置併發、timeout、queue、部署速率及必要的網路流量限制 | 壓力測試不影響控制面及正式服務 |
| 網路橫向移動 | 開發租戶分區；控制網路不可由租戶連線；阻擋敏感內網/metadata 目標；必要的 egress allowlist | 測試租戶不能連上其他租戶私有服務或內部管理網 |
| SSRF／輸入濫用 | 僅允許核准 GitHub 資源、建置設定、網域與內部服務；禁止任意 URL、host 路徑、指令拼接 | 惡意 repo URL/port/slug/path 被拒 |
| 網域衝突／冒用 | 全域唯一鍵、保留名、路由所有權驗證、刪除安全隔離 | 並行同名僅一人成功，既有服務不受影響 |
| 供應鏈風險 | 依賴掃描、映像掃描、安全更新、最小權限；高風險結果阻擋或人工審查 | 測試不符合政策的版本不部署 |
| 醫療用途與個資 | 首版僅測試／經明確核准之低風險服務，不含真實病人資料；正式臨床用途須另行資訊安全及治理審查 | 用途與資料分級紀錄；禁用不合規資源 |
| 稽核及資料保留 | 事件及錯誤記錄遮罩、加密備份、保留期限、備份還原演練 | 可追溯並可回復；不透過 logs 洩漏秘密 |

**隔離底線：** Docker 容器並非對任意不可信程式碼的完整安全邊界。任意 build script 也是程式碼執行。未知／外部開發者應在隔離 VM、專用主機或具適當沙箱的執行環境運作；不要與正式院內服務、管理面、共享秘密同主機或同網路。開放自助部署前必須通過此項評估。

## 11. 非功能性規格與營運

| 項目 | 草案目標（試辦後調整） |
|---|---|
| 測試試辦規模 | 3–5 位經審核開發者，低風險測試專案 |
| 建置模板 | 先 Static / Node.js；其他語言、任意 Dockerfile/Compose 待隔離與政策驗證 |
| 初始資源配置 | 每使用者最多 2 個測試應用；每 app 0.5–1 vCPU、512MB–1GB RAM；全域同時建置 1 個；依實測及主機可用容量調整 |
| 互動響應 | 建立與部署採非同步；立即回 job id；輪詢或 SSE 顯示進度 |
| 狀態一致性 | retry/backoff、idempotency key、lease、定期對帳；失敗不遺留未追蹤資源 |
| 備份 | 控制 DB 每日備份；保留 7–30 日為初步建議；做還原測試，正式時另訂 RPO/RTO |
| 日誌／稽核 | 試辦建議部署日誌 7 日、管理稽核 90 日；實際依資料分類與政策 |
| 可維護性 | 版本鎖定、變更紀錄、API adapter、測試環境、runbook |
| 緊急停止 | 管理員能封鎖新部署、停止異常租戶及撤回對外路由，不必關閉整個服務 |
| 正式上線門檻 | 安全測試、容量壓測、憑證與 DNS 驗證、備份復原、業務核准 |

## 12. 開發里程碑

| 階段 | 工作 | 完成條件 |
|---|---|---|
| M0 技術驗證 | 盤點現有 Coolify 版本、權限，獨立測試主機；公開/私有 Repo 與 API、DNS/TLS 驗證 | 不從 Coolify 頁面手動建新 app 即可完成一次測試部署 |
| M1 MVP | 登入審核、專案管理、自助建立、slug 預留、worker、靜態及 Node 模板、環境變數、日誌 | 3–5 人各自建立及更新測試專案；無需管理員逐案操作 |
| M2 安全與運維 | 併發/配額、回收、權限測試、異常復原、監控、通知、備份與稽核完善 | 通過隔離、越權、資源壓測及回復測試；才擴大使用 |
| M3 擴充 | 團隊協作、PR Preview、版本回滾、多台主機、受控網域與存取政策 | 全部功能按隔離與資安規範驗收 |
| M4 開發者服務 | DB 自助配置、Supabase 分租戶策略、AI/API 服務整合 | 完成各服務的安全與成本管理評估後分批推出 |

M0/M1 不預設已具備任何真實部署授權或安全配置，須先完成技術驗證。精確時程待確認人力、既有設備、API 能力及資安需求後估算。

## 13. 核心驗收測試

| ID | 驗收場景 | 預期結果 |
|---|---|---|
| AC-01 | 已核准開發者申請全新 Repo 專案 | 自助建立 Coolify 資源，無須手動建立專案；回傳版本與有效 HTTPS |
| AC-02 | 未核准帳號建立專案 | 回傳拒絕，無任何 Coolify 資源 |
| AC-03 | 私有 repo 未授權／授權撤銷 | 阻擋新的部署，不洩漏憑證 |
| AC-04 | A 存取 B 的 project ID | 403/404，不洩漏設定、狀態或 secrets |
| AC-05 | A/B 同時選取相同子網域 | 僅一筆成功預留，另一筆提示已占用 |
| AC-06 | 申請保留名或既有服務名稱 | 拒絕且不改現有 DNS／路由 |
| AC-07 | 正確 GitHub Push | 僅部署指定分支，記錄 commit SHA；重送不重複觸發 |
| AC-08 | 錯誤分支、偽造 webhook | 不部署 |
| AC-09 | 建置失敗／Coolify API 暫時不可用 | 狀態及錯誤可見，安全重試，無重複或孤兒資源 |
| AC-10 | App 無健康回應／TLS 失敗 | 不顯示公開上線成功，維持安全路由 |
| AC-11 | 超過配額／連續部署 | 依政策排隊或拒絕，控制面不被耗盡 |
| AC-12 | 容器嘗試跨租戶／存取控制網路 | 被拒且可稽核；未達成隔離則不開放使用 |
| AC-13 | 環境變數更新與 log 讀取 | 正常注入且秘密不出現在 UI、log、API response |
| AC-14 | 刪除專案／修改域名 | 停止、清理與安全回收，重試不破壞其他資源 |
| AC-15 | 備份還原／Worker 中斷 | 狀態可對帳與復原，工作不被永久遺失 |

## 14. 待確認事項

- wfhai.org 現行 DNS 管理者、Cloudflare Tunnel 是否已啟用、現有網域及路由清單。
- 是否採用直接子網域或另外為外部租戶準備獨立網域。
- Coolify 目前版本、API 使用權限、可用 Linux 部署主機及實際隔離方式。
- GitHub App 多開發者 installation 接入及 Coolify API 自動註冊能力；若版本限制，先用被核准的公開 Repo 或唯讀 Deploy Key 流程。
- 使用者准入政策、測試/正式用途界線、配額、資料保留與通知管道。
- Supabase 管理平台與租戶資料庫服務是否須同時開發（建議先不納入 MVP）。
- 院內存取、臨床系統使用須另行資安／資訊治理核准。

## 15. 官方技術參考

- [Coolify Applications](https://coolify.io/docs/applications)
- [Coolify Create Public Application](https://coolify.io/docs/api/endpoints/applications/create-public-application)
- [Coolify Create Private GitHub App Application](https://coolify.io/docs/api/endpoints/applications/create-private-github-app-application)
- [Coolify Create Private Deploy Key Application](https://coolify.io/docs/api/endpoints/applications/create-private-deploy-key-application)
- [Coolify Create Project](https://coolify.io/docs/api/endpoints/projects/create-project)
- [Coolify Automatic Deployments](https://coolify.io/docs/applications/deployments/automatic-deployments)
- [Coolify Domains](https://coolify.io/docs/core/networking/domains)
- [Coolify DNS](https://coolify.io/docs/core/networking/dns)
- [Docker Engine Security](https://docs.docker.com/engine/security/)

以上參考文件用於確認技術可行性；所有實際 API 欄位、權限、回傳與部署安全機制應以目標安裝版本驗證。本規格不包含真實憑證、內部 IP、臨床資料或營運秘密。
