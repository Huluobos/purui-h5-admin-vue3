# 后台接口服务实现与 ECS 多端口部署方案

本文档说明 `apps/server` 接口项目的实现细节，以及在同一台 ECS 上按端口部署 H5 静态站点、后台管理静态站点、接口服务与 PostgreSQL 的方案。

适用对象：后端、前端、测试与运维。

## 一、交付内容

### 1.1 技术栈

| 项目 | 选型 |
| --- | --- |
| 运行时 | Node.js 20+（已在 Node 22 验证） |
| Web 框架 | Express 4 |
| 数据库 | PostgreSQL 14+ |
| 数据库访问 | `pg` 连接池 + 手写 SQL（无 ORM） |
| 参数校验 | zod |
| 日志 | pino（JSON 行，便于 journald / 日志服务检索） |
| 语言 | TypeScript（CommonJS 输出） |
| 密码哈希 | Node 内置 scrypt，无原生编译依赖 |
| 会话 | 服务端 opaque token，数据库只存 SHA-256 哈希，可即时吊销 |

### 1.2 目录结构

```
apps/server
├── sql/001_schema.sql          # 建表、约束与索引
├── scripts/
│   ├── migrate.ts              # 迁移执行器（记录 schema_migrations）
│   ├── seed.ts                 # 初始化管理员 / 营销人员账号
│   └── verify.ts               # 端到端链路验证脚本
├── src/
│   ├── index.ts                # 进程入口：监听端口、优雅关闭
│   ├── app.ts                  # 应用装配：CORS、JSON、路由、404、错误处理
│   ├── config/env.ts           # 环境变量解析与校验
│   ├── db/                     # 连接池、事务、PG 错误判断
│   ├── middleware/             # 访问日志、Bearer 鉴权、统一错误处理
│   ├── routes/                 # 路由与参数校验
│   ├── services/               # 业务规则（幂等、权限、导出、统计）
│   ├── repositories/           # SQL 数据访问
│   ├── types/                  # 领域类型（与两个前端字段一致）
│   └── utils/                  # 响应、错误码、日期、CSV、密码、令牌等
├── .env.example
├── package.json
└── tsconfig.json
```

### 1.3 已实现接口

| 接口 | 方法 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `/entry/submit` | POST | 无 | H5 提交表单，含幂等与手机号唯一校验 |
| `/admin/auth/login` | POST | 无 | 账号密码登录，返回 token 与用户信息 |
| `/admin/auth/profile` | GET | 登录 | 获取当前登录用户 |
| `/admin/auth/logout` | POST | 登录 | 吊销当前令牌 |
| `/admin/submissions` | GET | 登录 | 分页 + 关键词 / 性别 / 渠道 / 日期筛选 |
| `/admin/submissions/export` | GET | 仅管理员 | 按筛选条件导出 CSV |
| `/admin/submissions/:recordId` | GET | 登录 | 记录详情 |
| `/admin/submissions/:recordId` | DELETE | 仅管理员 | 软删除单条记录 |
| `/admin/stats/overview` | GET | 登录 | 看板总览（累计 / 今日 / 近 7 天 / 趋势 / 分布） |
| `/admin/stats/today-scan` | GET | 登录 | 当日扫码数量 |
| `/health` | GET | 无 | 健康检查 |

前端请求带 `/api` 前缀（`VITE_API_BASE=/api`），生产由 Nginx 去掉前缀后转发，因此后端路由不含 `/api`。

## 二、与前端契约的对齐

### 2.1 统一响应体

```json
{ "code": 0, "message": "ok", "data": {} }
```

`code === 0` 为成功，非 0 为业务错误；失败时 `data` 为 `null`，前端直接展示 `message`。

### 2.2 错误码（三边统一）

| 错误码 | HTTP | 场景 |
| --- | --- | --- |
| 0 | 200 | 成功 |
| 40001 | 200 | 参数校验失败（姓名、手机号、年龄、日期、分页等） |
| 40901 | 200 | 手机号已存在，禁止重复提交 |
| 40101 | 401 | 未登录或令牌失效 |
| 40102 | 401 | 账号或密码错误 |
| 40301 | 200 | 已登录但无权限（营销人员删除、导出） |
| 40400 | 404 | 接口路径不存在 |
| 40401 | 200 | 记录不存在或已被删除 |
| 50000 | 500 | 服务端内部错误 |

约定说明：

- 业务类错误统一返回 **HTTP 200 + 非 0 code**，与 `apps/admin/doc/接口契约.md` 中「手机号重复 HTTP 状态仍为 200，业务码 40901」一致，两个前端的 axios 拦截器都按 `code` 分支处理；
- 登录失效返回 **HTTP 401**（满足整体需求文档的要求，前端据此清理本地令牌）；
- 未匹配路径返回 404，未捕获异常返回 500，便于 Nginx 与监控按状态码告警。

### 2.3 接口路径的取舍

整体需求文档第十章记录了「H5 提交路径 `/entry/submit` 与旧文档 `/admin/entry/records` 不一致」的问题。本次以**前端真实调用**为准：

- H5 提交：`POST /entry/submit`（`apps/h5/src/api/entry.ts`）；
- 后台查询：`GET /admin/submissions`（`apps/admin/src/api/submissions.ts`）；
- 未实现 `/admin/entry/records`，该路径已废弃。

`apps/admin/doc/接口契约.md` 中提交路径写的是 `POST /api/submissions`，与 H5 实际调用不一致，以 H5 代码为准。

### 2.4 提交接口规则

```json
{
  "name": "张三",
  "mobile": "13800138000",
  "gender": 1,
  "age": 30,
  "channel": "qr",
  "scene": "qr_hall",
  "requestId": "req_m9x2k1_a8f3c2d1",
  "agreePolicy": true
}
```

| 字段 | 规则 |
| --- | --- |
| `name` | 去首尾空格后非空，≤20 字 |
| `mobile` | `^1[3-9]\d{9}$` |
| `gender` | 0 / 1 / 2，缺省 0 |
| `age` | 选填，允许 `null`；填写时必须为 1-120 的整数 |
| `channel` | ≤32 字，空值兜底 `qr` |
| `scene` | ≤64 字，选填 |
| `requestId` | 必填，≤64 字 |
| `agreePolicy` | 必须为 `true` |

幂等与去重：

1. 先按 `requestId` 查记录，命中则**原样返回首次的 `recordId` 与 `submittedAt`**，不新增、不报错；
2. 再按手机号查询未删除记录，存在则返回 40901；
3. 插入时由数据库唯一约束兜底并发：`request_id` 全局唯一、手机号在未删除记录内唯一；
4. 并发冲突按约束名分流：命中 `request_id` 约束回查并返回已有记录，命中手机号约束返回 40901。

提交元数据由服务端写入，前端不可伪造：记录编号（`REC` + 8 位序号）、来源 IP、User-Agent、落库时间。

### 2.5 列表、删除与统计口径

- 列表默认按 `submitted_at` 倒序，`page` 从 1 开始，`pageSize` 默认 20、上限 100；
- 关键词对姓名与手机号模糊匹配，用户输入的 `%`、`_` 会被转义；
- 日期筛选按 `APP_TIMEZONE`（默认 `Asia/Shanghai`）换算自然日，包含起止当天；
- **当日扫码数量** = `channel = 'qr'` 且提交日期为今天的记录数，与列表按「渠道=扫码 + 日期=今天」筛选的 `total` 一致；
- 看板总览：累计、今日、近 7 天、最新提交时间、近 14 天趋势（无数据补 0）、性别分布（固定男/女/未知）、渠道分布（按中文名聚合、数量倒序）；
- 删除为**软删除**：写入 `deleted_at` 与 `deleted_by`，列表、详情、统计、导出均排除已删除记录；删除后看板指标同步减少，同一手机号可重新提交；
- 删除与导出写入 `admin_audit_logs`（操作人、动作、目标、筛选条件、IP、UA、时间）。

> 说明：`apps/admin/doc/接口契约.md` 写的是「物理删除」，本次按需求实现为软删除，更利于审计与误删追溯；前端交互不变（删除后列表与看板刷新，记录不再出现）。

### 2.6 CSV 导出

- 仅管理员可调用，营销人员返回 40301；
- 导出当前筛选条件下的全量记录（不受分页限制）；
- UTF-8 + BOM，Excel 打开中文不乱码；
- 以 `= + - @` 开头的内容加前导单引号，防止 CSV 公式注入；
- 列顺序：记录 ID、姓名、手机号、性别、来源渠道、场景值、提交时间；
- 文件名：`提交记录_YYYYMMDD_HHmm.csv`，通过 `Content-Disposition` 下发。

## 三、数据库设计

### 3.1 表清单

| 表 | 用途 |
| --- | --- |
| `entries` | H5 表单提交记录（含软删除与审计字段） |
| `admin_users` | 后台账号（admin / viewer） |
| `admin_sessions` | 登录会话（只存令牌哈希，可吊销） |
| `admin_audit_logs` | 登录、删除、导出等关键操作审计 |
| `schema_migrations` | 迁移版本记录 |

### 3.2 `entries` 关键设计

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGSERIAL | 自增主键 |
| `record_id` | VARCHAR(32) | 对外记录编号，默认 `REC` + 8 位序号，唯一 |
| `name` | VARCHAR(50) | 姓名 |
| `mobile` | VARCHAR(20) | 手机号，字符串存储 |
| `gender` | SMALLINT | 0/1/2，CHECK 约束 |
| `age` | SMALLINT | 选填，CHECK 1-120 |
| `channel` | VARCHAR(32) | 来源渠道 |
| `scene` | VARCHAR(64) | 场景值 |
| `request_id` | VARCHAR(64) | 幂等键，**全局唯一** |
| `agree_policy` | BOOLEAN | 隐私同意凭证，CHECK 只能为 true |
| `source_ip` | VARCHAR(64) | 来源 IP |
| `user_agent` | VARCHAR(512) | 来源 UA |
| `submitted_at` | TIMESTAMPTZ | 服务端落库时间 |
| `created_at` / `updated_at` | TIMESTAMPTZ | 审计时间 |
| `deleted_at` / `deleted_by` | TIMESTAMPTZ / VARCHAR(64) | 软删除与操作人 |

索引：

| 索引 | 类型 | 作用 |
| --- | --- | --- |
| `entries_record_id_key` | 唯一 | 记录编号唯一 |
| `entries_request_id_key` | 唯一 | 幂等去重的最终保障 |
| `entries_mobile_active_key` | 部分唯一（`WHERE deleted_at IS NULL`） | 未删除记录内手机号唯一，删除后可重新提交 |
| `entries_submitted_at_idx` | 部分索引（倒序） | 列表排序与日期区间 |
| `entries_channel_idx` / `entries_scene_idx` / `entries_gender_idx` / `entries_name_idx` | 部分索引 | 渠道、场景、性别筛选与姓名检索 |

关键词是 `%关键词%` 前后模糊匹配，普通 B-tree 无法完全命中。数据量增大后可选择性启用 `pg_trgm` 扩展与 GIN 索引（需数据库账号有建扩展权限），当前数据量下顺序扫描可接受。

### 3.3 迁移与初始化

```bash
cd apps/server
pnpm install

# 1. 建表（可重复执行，已执行文件自动跳过）
DATABASE_URL='postgres://purui:密码@127.0.0.1:5432/purui_admin' pnpm migrate

# 2. 初始化账号（默认 admin/admin123、viewer/viewer123，可用环境变量覆盖）
SEED_ADMIN_PASSWORD='强密码A' SEED_VIEWER_PASSWORD='强密码B' pnpm seed
```

## 四、环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | 运行环境 |
| `PORT` | `8080` | 接口监听端口（部署建议 8100） |
| `TRUST_PROXY` | `1` | 位于 Nginx 后时信任 1 层代理，正确取客户端 IP |
| `DATABASE_URL` | 必填 | PostgreSQL 连接串 |
| `DB_POOL_MAX` | `10` | 连接池上限 |
| `DB_SSL` | `false` | 本机数据库关闭 SSL |
| `CORS_ORIGINS` | 空 | 跨域白名单，逗号分隔；同域反代时留空 |
| `SESSION_TTL_HOURS` | `12` | 登录令牌有效期 |
| `APP_TIMEZONE` | `Asia/Shanghai` | 统计自然日口径 |
| `TREND_DAYS` | `14` | 看板趋势天数 |
| `LOG_LEVEL` | `info` | 日志级别 |
| `SEED_ADMIN_*` / `SEED_VIEWER_*` | 见 `.env.example` | 初始化账号使用 |

前端部署变量：`VITE_USE_MOCK=false`、`VITE_API_BASE=/api`、`VITE_BASE=/`。

## 五、ECS 多端口部署方案

### 5.1 端口规划

| 端口 | 进程 | 监听地址 | 是否对公网开放 | 说明 |
| --- | --- | --- | --- | --- |
| 8100 | Node（接口服务） | `127.0.0.1` | 否 | 只允许本机 Nginx 反向代理 |
| 8101 | Nginx（H5 静态站点） | `0.0.0.0` | 是 | `/srv/purui/h5`，站点内 `/api` 反代到 8100 |
| 8102 | Nginx（后台静态站点） | `0.0.0.0` | 按需（建议限制来源） | `/srv/purui/admin`，站点内 `/api` 反代到 8100 |
| 5432 | PostgreSQL | `127.0.0.1` | 否 | 仅本机访问 |

说明：微信内置浏览器要求 HTTPS，生产环境的 H5 入口应使用 HTTPS 域名（见 5.5），`http://IP:8101` 只用于内网联调。

目录规划：

```
/srv/purui/
├── h5/          # H5 构建产物（apps/h5/dist 内容）
├── admin/       # 后台构建产物（apps/admin/dist 内容）
└── server/      # 接口服务代码 + dist + .env
```

### 5.2 构建产物

```bash
# H5
cd apps/h5
pnpm install --frozen-lockfile
VITE_USE_MOCK=false VITE_API_BASE=/api pnpm build
rsync -a --delete dist/ /srv/purui/h5/

# 后台
cd apps/admin
pnpm install --frozen-lockfile
VITE_USE_MOCK=false VITE_API_BASE=/api pnpm build
rsync -a --delete dist/ /srv/purui/admin/

# 接口服务
cd apps/server
pnpm install --frozen-lockfile
pnpm build                       # 产物在 dist/src
rsync -a --delete dist/ /srv/purui/server/dist/
rsync -a sql/ /srv/purui/server/sql/
```

两个前端都是 hash 路由，Nginx 用 `try_files ... /index.html` 兜底即可，无需 history 回退。

### 5.3 Nginx 配置

保存为 `/etc/nginx/conf.d/purui.conf`：

```nginx
# 接口服务上游：只监听本机，外部无法直接访问
upstream purui_api {
    server 127.0.0.1:8100;
    keepalive 32;
}

# ---------------------------------------------------------------
# H5 静态站点：8101
# ---------------------------------------------------------------
server {
    listen 8101;
    server_name _;

    root /srv/purui/h5;
    index index.html;
    charset utf-8;

    # 构建已生成 .gz / .br，直接下发预压缩文件
    gzip_static on;
    # 未安装 brotli 模块时删除下面这行（nginx -V | grep brotli 确认）
    brotli_static on;

    client_max_body_size 1m;

    # 接口反向代理：去掉 /api 前缀
    location /api/ {
        proxy_pass http://purui_api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 30s;
    }

    location ~* \.(?:js|css|png|jpe?g|gif|svg|ico|woff2?|ttf)$ {
        expires 30d;
        add_header Cache-Control "public, max-age=2592000, immutable";
        try_files $uri =404;
    }

    # hash 路由兜底，index.html 不缓存
    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}

# ---------------------------------------------------------------
# 后台静态站点：8102（建议限制访问来源）
# ---------------------------------------------------------------
server {
    listen 8102;
    server_name _;

    root /srv/purui/admin;
    index index.html;
    charset utf-8;

    gzip_static on;
    brotli_static on;

    # 仅允许内网与公司出口 IP 访问后台（按实际修改）
    allow 10.0.0.0/8;
    allow 172.16.0.0/12;
    allow 192.168.0.0/16;
    allow 203.0.113.10;
    deny all;

    location /api/ {
        proxy_pass http://purui_api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location ~* \.(?:js|css|png|jpe?g|gif|svg|ico|woff2?|ttf)$ {
        expires 30d;
        add_header Cache-Control "public, max-age=2592000, immutable";
        try_files $uri =404;
    }

    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
```

生效：

```bash
nginx -t && systemctl reload nginx
```

两个站点各自同源访问 `/api`，因此不需要跨域，`CORS_ORIGINS` 可留空。后台也可改用 `auth_basic` 做额外一层保护。

### 5.4 接口服务进程守护（systemd）

```bash
useradd --system --home /srv/purui --shell /usr/sbin/nologin purui
mkdir -p /srv/purui/server
chown -R purui:purui /srv/purui
```

`/srv/purui/server/.env`（权限 `600`，属主 `purui`）：

```ini
NODE_ENV=production
PORT=8100
TRUST_PROXY=1
DATABASE_URL=postgres://purui:数据库密码@127.0.0.1:5432/purui_admin
DB_POOL_MAX=10
DB_SSL=false
CORS_ORIGINS=
SESSION_TTL_HOURS=12
APP_TIMEZONE=Asia/Shanghai
TREND_DAYS=14
LOG_LEVEL=info
```

`/etc/systemd/system/purui-api.service`：

```ini
[Unit]
Description=Purui Admin API (Node + Express)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=purui
Group=purui
WorkingDirectory=/srv/purui/server
EnvironmentFile=/srv/purui/server/.env
ExecStart=/usr/bin/node /srv/purui/server/dist/src/index.js
Restart=always
RestartSec=3
LimitNOFILE=65535
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

启动与排障：

```bash
systemctl daemon-reload
systemctl enable --now purui-api
systemctl status purui-api
journalctl -u purui-api -f
curl -s http://127.0.0.1:8100/health
```

**备选：PM2**

```bash
npm i -g pm2
cd /srv/purui/server
pm2 start dist/src/index.js --name purui-api --update-env
pm2 save
pm2 startup
```

PM2 需自行注入 `.env`；systemd 方式更贴近系统运维，推荐优先使用。

### 5.5 备选：统一 HTTPS 入口

如果希望用域名 + 443（微信环境推荐），可在同一 Nginx 增加：

```nginx
server {
    listen 443 ssl http2;
    server_name h5.example.com;

    ssl_certificate     /etc/letsencrypt/live/h5.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/h5.example.com/privkey.pem;

    root /srv/purui/h5;
    index index.html;
    # 其余 location 与 8101 站点一致
}

server {
    listen 443 ssl http2;
    server_name admin.example.com;

    ssl_certificate     /etc/letsencrypt/live/admin.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/admin.example.com/privkey.pem;

    root /srv/purui/admin;
    index index.html;
    # 其余 location 与 8102 站点一致
}
```

此时 8101 / 8102 可只监听 `127.0.0.1` 或关闭，公网只保留 80/443。若接口要被独立域名直接访问，把 Node 监听改为 `0.0.0.0:8100`，并在 `CORS_ORIGINS` 中配置前端域名白名单。

### 5.6 PostgreSQL 仅本机访问

以 Ubuntu + PostgreSQL 16 为例：

```bash
apt install -y postgresql-16
```

`/etc/postgresql/16/main/postgresql.conf`：

```ini
listen_addresses = 'localhost'
```

`/etc/postgresql/16/main/pg_hba.conf`：

```
local   all  postgres  peer
local   all  all       scram-sha-256
host    all  all       127.0.0.1/32  scram-sha-256
host    all  all       ::1/128       scram-sha-256
```

创建业务账号与数据库（`sudo -u postgres psql`）：

```sql
CREATE ROLE purui LOGIN PASSWORD '替换为强密码';
CREATE DATABASE purui_admin OWNER purui ENCODING 'UTF8';
```

确认只监听本机：

```bash
systemctl restart postgresql
ss -lntp | grep 5432      # 应只看到 127.0.0.1:5432 / [::1]:5432
```

备份建议（每日全量，保留 14 天）：

```bash
# /etc/cron.d/purui-backup
0 3 * * * postgres pg_dump -Fc purui_admin -f /var/backups/purui_admin_$(date +\%F).dump
0 4 * * * postgres find /var/backups -name 'purui_admin_*.dump' -mtime +14 -delete
```

### 5.7 防火墙与安全组

| 端口 | 来源 | 用途 |
| --- | --- | --- |
| 22 | 运维固定 IP | SSH |
| 80 / 443 | 0.0.0.0/0 | HTTPS 站点（如有） |
| 8101 | 0.0.0.0/0 | H5 站点（未使用 443 时） |
| 8102 | 公司出口 IP / VPN | 后台站点 |
| 8100 / 5432 | 不开放 | 仅本机 |

```bash
ufw default deny incoming
ufw allow 22/tcp
ufw allow 80,443/tcp
ufw allow 8101/tcp
ufw allow from 203.0.113.10 to any port 8102 proto tcp
ufw enable
```

### 5.8 发布与回滚

推荐版本目录 + 软链：

```
/srv/purui/releases/20261214_1030/{h5,admin,server}
/srv/purui/current -> /srv/purui/releases/20261214_1030
```

发布：上传产物 → `pnpm migrate`（仅增量）→ 切换软链 → `systemctl reload nginx`、`systemctl restart purui-api` → 验证 `/health`、H5 提交、后台登录与列表。

回滚：把 `current` 指回上一版本并重启 `purui-api`；数据库迁移只做新增，回滚代码无需回滚结构。

## 六、验证记录

### 6.1 验证环境

- macOS，Node v22.15.0，pnpm 10.10.0；
- 本机未安装 Docker，也没有可用的 PostgreSQL 服务端；
- 为完成真实 SQL 与连接池链路验证，使用 **PGlite（PostgreSQL 17 的 WASM 版引擎）** 配合 pg wire 协议适配器，在 `127.0.0.1:55432` 提供标准 PostgreSQL 连接；接口服务通过 `pg` 连接池以真实 TCP 连接执行迁移、初始化与全部接口；
- 迁移 SQL、唯一约束、`AT TIME ZONE`、`generate_series`、JSONB 等均按 PostgreSQL 语法编写，并在该连接上实际执行通过；
- 部署到 ECS 后请使用真实 PostgreSQL 16，按 6.3 的命令重新执行迁移、初始化与验证脚本。

### 6.2 本机实测结果

```
pnpm migrate   -> 001_schema.sql 迁移执行成功
pnpm seed      -> admin（管理员）、viewer（营销人员）初始化成功
pnpm typecheck -> 类型检查通过
pnpm build     -> tsc 编译通过
pnpm verify    -> 全部验证通过：共 30 项
```

覆盖的 30 项断言：

| 分组 | 验证内容 | 结果 |
| --- | --- | --- |
| 健康检查 | `/health` 返回 code=0 | 通过 |
| 提交 | 提交成功、返回 `REC` 编号与 ISO 时间 | 通过 |
| 幂等 | 同一 `requestId` 重复提交返回同一条记录 | 通过 |
| 去重 | 同一手机号换 `requestId` 返回 code=40901（HTTP 200） | 通过 |
| 校验 | 手机号格式错误、未勾选隐私政策返回 40001 | 通过 |
| 鉴权 | 管理员/营销人员登录、密码错误 40102、无令牌 40101、profile 正常 | 通过 |
| 统计 | 当日扫码日期与数量、总览累计/今日/近 7 天/最新提交 | 通过 |
| 统计 | 趋势 14 天且末位为今天、性别三组、渠道中文聚合 | 通过 |
| 列表 | 关键词 + 性别 + 渠道 + 日期组合筛选、分页字段 | 通过 |
| 列表 | 开始日期晚于结束日期返回 40001 | 通过 |
| 详情 | 返回完整手机号与幂等键 | 通过 |
| 导出 | 营销人员被拒 40301；管理员返回带 BOM 的 CSV | 通过 |
| 删除 | 营销人员被拒 40301；管理员软删除成功 | 通过 |
| 删除后 | 详情 40401、列表 total=0、看板累计同步减少 | 通过 |
| 退出 | 退出成功，原令牌立即失效（40101） | 通过 |

### 6.3 ECS 上的复验命令

```bash
cd /srv/purui/server

# 1. 迁移与初始化（首次部署）
pnpm migrate
pnpm seed

# 2. 启动服务
systemctl restart purui-api
curl -s http://127.0.0.1:8100/health

# 3. 全链路验证
#    在包含 scripts/ 与开发依赖的部署目录执行（需要 tsx），
#    也可以直接在仓库的 apps/server 目录执行并指定接口地址
VERIFY_BASE_URL=http://127.0.0.1:8100 pnpm verify
```

验证脚本使用随机手机号提交，随后查询、统计、导出、删除；测试记录会被软删除，可按 `scene = 'verify_flow'` 在 `entries` 表中查到。

## 七、已知限制与后续建议

1. **登录失败限制**：当前为最小可用版本，未实现失败次数锁定、验证码与接口限流。生产建议在 Nginx 对 `/api/admin/auth/login` 做 `limit_req`，或在服务端增加按账号/IP 的失败计数。
2. **令牌存储**：后台前端令牌存在 `localStorage`，有 XSS 读取风险；如需更高安全性可改为 HttpOnly Cookie + CSRF 防护，需要前后端一起调整。
3. **模糊搜索**：关键词为前后模糊匹配，数据量达到百万级时建议启用 `pg_trgm` 与 GIN 索引，或改为独立搜索服务。
4. **导出规模**：当前一次性生成 CSV，适合十万级以内；更大规模建议异步任务 + 下载链接，并设置单次导出上限。
5. **数据留存**：隐私同意凭证已随记录落库（`agree_policy`），数据留存期限、到期清理与用户撤回同意的流程仍需产品与法务确认后补充定时任务。
6. **多实例**：接口服务为无状态设计（会话在数据库），可直接水平扩展；多实例时把 Nginx `upstream` 改为多节点即可。
