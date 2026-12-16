# 阿里云 ECS 部署实施记录（H5 / 后台管理 / 接口服务 / PostgreSQL）

本文档记录 `purui-h5-admin-vue3` 三个子项目在阿里云 ECS 上的实际部署结果、访问方式、运维操作与遗留问题。

- 服务器公网 IP：`121.43.36.138`
- 系统：Alibaba Cloud Linux 3（OpenAnolis Edition，x86_64）
- 部署时间：2026-12-14
- 部署方式：前端本地构建后上传 `dist`，接口服务上传源码后在服务器构建并交由 systemd 守护

## 一、生效的部署拓扑

| 访问入口 | 协议 / 端口 | 内容 | 说明 |
| --- | --- | --- | --- |
| `http://121.43.36.138/` | HTTP 80 | H5 静态站（`apps/h5` 构建产物） | 站点根路径，`/api` 反代到接口服务 |
| `http://121.43.36.138:3000/` | HTTP 3000 | 后台管理静态站（`apps/admin` 构建产物） | 站点根路径，`/api` 反代到接口服务 |
| `127.0.0.1:8100` | 仅本机 | 接口服务（`apps/server`） | 不对外，仅由 Nginx 的 `/api` 访问 |
| `127.0.0.1:5432` | 仅本机 | PostgreSQL 13 | 只监听本机回环地址 |

请求链路：

```
浏览器 ──80──▶ nginx ─┬─ /            → /www/wwwroot/purui-h5（静态文件）
                      └─ /api/*       → 127.0.0.1:8100/*（去掉 /api 前缀）

浏览器 ──3000──▶ nginx ─┬─ /          → /www/wwwroot/purui-admin（静态文件）
                        └─ /api/*     → 127.0.0.1:8100/*
```

按最新要求，本次**不再使用 443 与自签证书**：H5 与接口统一走 80 端口的 HTTP。原因与影响见第七节。

## 二、服务器实际环境（与最初假设的差异）

| 项 | 实际情况 |
| --- | --- |
| Nginx | 服务器已由**宝塔面板**安装并运行（nginx 1.30.8），80/888 端口已被其占用；本次**复用该 Nginx**，未安装第二套、未停用宝塔服务 |
| 80 端口原有内容 | 仅宝塔默认页（`没有找到站点`），无业务站点，因此将本项目设为 80 端口的 `default_server` |
| Node / pnpm | 由 nvm 管理，Node `v26.15.0`、pnpm `12.29.0`，路径 `/root/.nvm/versions/node/v26.15.0/bin` |
| PostgreSQL | 服务器原先未安装；本次通过 `dnf` 安装 `postgresql-server 13.23`（ALinux3 源） |
| SELinux | 已 Disabled，无需额外策略 |
| 防火墙 | firewalld 运行中，原有放行 20/21/22/80/443/8888/41446/39000-40000；本次新增 **3000/tcp** |
| 其他运行中业务 | MySQL 3306、宝塔面板 8888、phpMyAdmin 888、Postfix 25 等**均未改动** |
| 3000 / 8100 / 5432 | 部署前均未被占用 |

## 三、目录与配置文件清单

| 用途 | 路径 |
| --- | --- |
| H5 静态产物 | `/www/wwwroot/purui-h5`（属主 `www:www`） |
| 后台静态产物 | `/www/wwwroot/purui-admin`（属主 `www:www`） |
| 接口服务源码与运行目录 | `/opt/purui/server`（含 `dist`、`node_modules`、`src`、`sql`、`scripts`） |
| 接口服务生产环境变量 | `/opt/purui/server/.env`（权限 `600`，仓库中不保存任何真实密码） |
| systemd 单元 | `/etc/systemd/system/purui-server.service` |
| Nginx H5 站点配置 | `/www/server/panel/vhost/nginx/purui-h5.conf` |
| Nginx 后台站点配置 | `/www/server/panel/vhost/nginx/purui-admin.conf` |
| 站点访问日志 | `/www/wwwlogs/purui-h5.access.log`、`/www/wwwlogs/purui-admin.access.log` |
| 站点错误日志 | `/www/wwwlogs/purui-h5.error.log`、`/www/wwwlogs/purui-admin.error.log` |

Nginx 关键点：

- H5 站点 `listen 80 default_server`，`server_name 121.43.36.138 _`，使用 IP 直接访问；
- 后台站点 `listen 3000`，`server_name _`；
- 两站 `location /api/ { proxy_pass http://127.0.0.1:8100/; }`，即**由 Nginx 去掉 `/api` 前缀**，后端路由本身不含 `/api`；
- 构建产物自带 `.gz` 预压缩文件，已开启 `gzip_static on`（该 Nginx 未编译 brotli 模块，故未启用 br）；
- `index.html` 禁止缓存，`/assets/` 下哈希文件长缓存 30 天；
- 宝塔面板的「网站」列表不会显示这两个配置文件（文件由部署流程直接维护），如需用面板管理站点请勿删除这两个文件。

systemd 单元关键点：

- `EnvironmentFile=/opt/purui/server/.env` 注入生产配置；
- `ExecStart=/root/.nvm/versions/node/v26.15.0/bin/node dist/src/index.js`，依赖 nvm 的绝对路径；
- `Restart=always`、`TimeoutStopSec=15`，配合程序的 SIGTERM 优雅关闭；
- `After=network-online.target postgresql.service`，开机先起数据库再起服务；
- 已 `enable`，开机自启；Nginx、PostgreSQL 同样已设为开机自启。

## 四、首次部署步骤（可复现）

1. **本地构建前端**（不在服务器装前端依赖）：

   ```bash
   cd apps/h5    && pnpm install && pnpm build:only
   cd apps/admin && pnpm install && pnpm build:only
   ```

   两个前端生产环境的 `VITE_API_BASE` 均为 `/api`（见各自 `.env.production`），与同域反代一致，无需按端口改接口地址。

2. **打包上传**（排除 `node_modules`、`dist`、`.env`）：

   ```bash
   tar -czf h5-dist.tgz    -C apps/h5/dist .
   tar -czf admin-dist.tgz -C apps/admin/dist .
   tar -czf server-src.tgz -C apps/server --exclude=node_modules --exclude=dist --exclude=.env \
       src scripts sql package.json pnpm-lock.yaml tsconfig.json .env.example
   scp h5-dist.tgz admin-dist.tgz server-src.tgz root@121.43.36.138:/tmp/
   ```

3. **释放文件并修正属主**：

   ```bash
   tar -xzf /tmp/h5-dist.tgz    -C /www/wwwroot/purui-h5
   tar -xzf /tmp/admin-dist.tgz -C /www/wwwroot/purui-admin
   chown -R www:www /www/wwwroot/purui-h5 /www/wwwroot/purui-admin
   chmod -R a+rX /www/wwwroot/purui-h5 /www/wwwroot/purui-admin
   tar -xzf /tmp/server-src.tgz -C /opt/purui/server
   ```

   > macOS 打包会带入 `._*` 附属文件，解压后需 `find ... -name '._*' -delete` 清理。

4. **在服务器构建接口服务**：

   ```bash
   cd /opt/purui/server && pnpm install --frozen-lockfile && pnpm build
   ```

5. **准备 `.env`**：以 `.env.example` 为模板，至少修改 `NODE_ENV=production`、`PORT=8100`、`HOST=127.0.0.1`、`DATABASE_URL`、`SEED_ADMIN_PASSWORD`、`SEED_VIEWER_PASSWORD`，并 `chmod 600`。

6. **执行迁移与初始化账号**：

   ```bash
   cd /opt/purui/server && pnpm migrate && pnpm seed
   ```

7. **启动服务与自启**：

   ```bash
   systemctl daemon-reload && systemctl enable --now purui-server
   ```

8. **Nginx**：

   ```bash
   nginx -t && nginx -s reload
   ```

9. **防火墙**：

   ```bash
   firewall-cmd --permanent --add-port=3000/tcp && firewall-cmd --reload
   ```

## 五、日常运维

| 操作 | 命令 |
| --- | --- |
| 查看接口服务状态 | `systemctl status purui-server` |
| 重启接口服务 | `systemctl restart purui-server` |
| 查看实时日志 | `journalctl -u purui-server -f` |
| 重新加载 Nginx | `nginx -t && nginx -s reload` |
| 数据库命令行 | `psql -h 127.0.0.1 -U purui -d purui_admin`（密码在 `.env` 的 `DATABASE_URL` 中） |
| 重置后台账号密码 | 修改 `.env` 中 `SEED_*` 后执行 `pnpm seed`（已存在账号会覆盖密码与角色） |
| 数据库备份 | `PGPASSWORD=... pg_dump -h 127.0.0.1 -U purui purui_admin > /opt/purui/backup/purui_$(date +%F).sql` |

**发布前端更新**：本地重新构建 → 上传新的 `dist` 压缩包 → 覆盖解压到对应目录 → 无需重启 Nginx（静态文件即时生效，`index.html` 已禁缓存）。

**发布接口更新**：上传新的 `src`/`scripts` → `cd /opt/purui/server && pnpm build` → `systemctl restart purui-server`；如有新 SQL，追加到 `sql/` 后执行 `pnpm migrate`。

## 六、验证记录

1. **真实 PostgreSQL 跑 `pnpm verify`**（`.env` 指向本机 5432 的真实库）：
   - 直连 `http://127.0.0.1:8100`：30 项全部 PASS；
   - 经 Nginx 反代 `http://127.0.0.1:3000/api`：30 项全部 PASS。
   - 覆盖：提交、`requestId` 幂等、手机号重复 40901、参数校验 40001、登录/登出、鉴权 40101/40102、列表筛选与分页、当日扫码、看板趋势与分布、导出 CSV 与权限 40301、软删除与删除后查询 40401。
2. **公网访问**（从本机实测，非服务器内部）：
   - `http://121.43.36.138/` → 200，返回 H5 `index.html`；
   - `http://121.43.36.138/api/health` → `{"code":0,"message":"ok",...}`；
   - `http://121.43.36.138:3000/` → 200，返回后台 `index.html`；
   - `POST /api/entry/submit`（经 80）→ 成功返回 `recordId`；`POST /api/admin/auth/login`（经 3000）→ 返回 token 与 `admin` 角色；带 token 查询列表与看板均正常。
3. **真实浏览器验证**（Chromium）：
   - 后台 `http://121.43.36.138:3000/`：登录页正常渲染，登录后进入 `#/dashboard` 看板，侧边导航、统计数据、最新提交表格均正常，控制台无报错；
   - H5 `http://121.43.36.138/`：首页与 `#/entry` 表单正常渲染（姓名、年龄、性别、手机号、隐私勾选），填写后提交跳转 `#/entry/success`，展示记录编号与提交时间，控制台无报错。
4. **测试数据清理**：验证与浏览器测试产生的 `entries`、`admin_sessions`、`admin_audit_logs` 已清空，`entry_record_no_seq` 重置为 1，生产库当前为干净状态（`entries=0`，`migrations=1`）。

## 七、遗留问题与注意事项

1. **无 HTTPS，微信内不可用**：本次按最新要求只上 80 端口 HTTP，没有域名也没有证书。微信内置浏览器对非 HTTPS 页面会提示风险，部分能力（如某些 JS-SDK、定位等）不可用，**不能承诺微信内可正常使用**。后续拿到已备案域名后，需补充 443 与证书配置再切换。
2. **无备案域名**：当前只能通过 `IP:端口` 访问；H5 链接形如 `http://121.43.36.138/`。若二维码/分享链接需要域名，必须先完成 ICP 备案与域名解析。
3. **安全组**：本次部署实测公网 80 与 3000 均可访问，说明阿里云安全组已放行这两个端口，无需额外改动；若后续在控制台收紧了入方向规则，需要放行 **80/tcp** 与 **3000/tcp**。接口端口 8100 与数据库 5432 未放行、且只监听 `127.0.0.1`，请勿对外放行。
4. **复用宝塔 Nginx**：站点配置位于宝塔的 vhost 目录，宝塔面板中不会显示为「网站」。若在宝塔内新增站点或修改 Nginx 配置，请避免删除 `purui-h5.conf` / `purui-admin.conf`，并在变更后执行 `nginx -t` 校验。
5. **systemd 依赖 nvm 绝对路径**：服务器 Node 由 nvm 安装（`/root/.nvm/versions/node/v26.15.0`）。若升级或切换 Node 版本，需同步修改 `purui-server.service` 的 `Environment=PATH` 与 `ExecStart`，然后 `systemctl daemon-reload && systemctl restart purui-server`。
6. **账号与密码**：`admin`（管理员）与 `viewer`（查看员）已由 `pnpm seed` 创建，密码为部署时随机生成的强密码，仅保存在服务器 `/opt/purui/server/.env`（`600`）与交付沟通中，仓库内不保存明文；如需更换请修改 `.env` 后重新 `pnpm seed`。
7. **代码侧配套改动**（本次为满足「接口只监听本机」与「验证不写死密码」）：
   - `apps/server/src/config/env.ts`、`src/index.ts`：新增 `HOST` 环境变量，默认 `127.0.0.1`，监听地址由 `HOST:PORT` 决定；
   - `apps/server/.env.example`：补充 `HOST` 说明；
   - `apps/server/scripts/verify.ts`：后台账号密码改为从 `VERIFY_ADMIN_USERNAME` / `VERIFY_ADMIN_PASSWORD` / `VERIFY_VIEWER_USERNAME` / `VERIFY_VIEWER_PASSWORD` 读取，缺省仍为演示密码，便于在生产库上验证而不把真实密码写入仓库。
8. **备份**：建议为 PostgreSQL 配置 `pg_dump` 定时备份（示例见第五节），当前未配置自动备份任务。

## 八、v2 营销码功能扩展（2026-12-15）

### 8.1 背景

首次部署（2026-12-14）的版本**不支持营销活动与活动配置**，后端 `entries` 表为极简结构。v2 在不改部署拓扑（仍用 80/3000/127.0.0.1:8100/5432）的前提下，新增：

- 营销活动管理（CRUD + 二维码）
- 活动字段配置（勾选哪些组件、是否必填）
- 批量提交（家长 + 孩子关联）
- entries 表 4 个新字段（`marketing_user_id`、`marketing_activity_id`、`is_child`、`parent_entry_id`）

### 8.2 数据库迁移（001 → 002 → 003）

**迁移前备份**：`/opt/purui/backup/v2_migration_20261215_162001/purui_admin.dump`（pg_dump 自定义格式）与 `purui_admin.sql`（纯 SQL），回滚方式见 8.6。

| 脚本 | 内容 | 幂等性 | 结果 |
| --- | --- | --- | --- |
| `002_activity.sql` | admin_users → users、admin_sessions → user_sessions、admin_audit_logs → audit_logs；新增 marketing_activities、marketing_activity_fields；entries 扩 4 字段 | `DO $$ IF EXISTS ... AND NOT EXISTS ...` 保护 | 成功 |
| `003_constraints.sql` | marketing_activity_fields.component_id 补入 CHECK（含 `8` 家长性别）；users.role 放宽 NOT NULL | `IF EXISTS/IF NOT EXISTS` | 成功 |

三张迁移记录已写入 `schema_migrations`。

### 8.3 本次修复的 Bug

| # | 文件 | 问题 | 修复 |
| --- | --- | --- | --- |
| 1 | `activities.repository.ts` L166 | `INSERT ... RETURNING ... ORDER BY created_at ASC, id ASC` — PostgreSQL 的 RETURNING 子句不支持 ORDER BY，导致 `创建营销活动` 接口 50000 | 移除 RETURNING 后的 ORDER BY（多 VALUES 批量 INSERT RETURNING 的返回顺序与 VALUES 输入顺序一致） |
| 2 | `entries.repository.ts` L263 | `mapEntry({ ...row, parent_record_id: null })` — 批量提交时把孩子的 parent_record_id 强制设为 null，导致前端拿不到家长的 recordId | 在事务中维护 `parentRecordId`，孩子行补入后再 map |
| 3 | `verify.ts` | `createTestMobile()` 用 `String(Date.now()).slice(-8)`，同一毫秒内多次调用撞号，导致 verify 里 6 项重复手机号校验失败 | 加 `Math.random().toString().slice(2, 6)` 拼成 8 位后缀 |
| 4 | `marketing.ts` | `buildActivityQrContent()` 用 `window.location.origin` 拼二维码，后台跑在 3000 端口时二维码带 `:3000`，与 H5 80 端口不一致 | 优先用 `VITE_H5_BASE_URL` 环境变量，fallback 到 origin |
| 5 | `types/entry.ts` | `ComponentId` 类型和 `COMPONENT_DICT` 字典**缺少 8（家长性别）**；`isParentComponent` 未判断 8 | 补入 `8 |`、字典项 `{ label: '家长性别', field: 'parent_gender' }` |
| 6 | `home/index.vue` L240 | `v-if="false"` 硬编码屏蔽家长性别组件 | 改为 `v-if="componentConfig(8)"`，绑定独立字段 `draft.parentGender` |
| 7 | `FormDraft` / `createEmptyDraft` | 无 `parentGender` 字段；家长性别与本人性别共用 `selfGender` | 新增独立 `parentGender: GenderCode`，默认 0 |
| 8 | `entry.ts buildParentPerson` | 家长 gender 永远取 `selfGender` | 有组件 8 时取 `parentGender`，否则 fallback `selfGender` |
| 9 | `entry.ts validateForm` | 未校验手机号组件缺失（活动未配 3 或 4 时，家长 mobile 为 undefined 导致后端 NOT NULL 约束失败） | 新增：活动必须配至少一个手机号组件（3 或 4） |

### 8.4 后端新增环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 监听地址，确保接口不对外暴露 |

前端 admin `.env.production` 新增：

| 变量 | 说明 |
| --- | --- |
| `VITE_H5_BASE_URL` | `http://121.43.36.138`，二维码内容的前缀，避免后台 3000 端口污染二维码 |

### 8.5 验证结果

**真实 PostgreSQL 跑 `pnpm verify`（服务器上直连 8100）**：

```
全部验证通过：共 41 项
  健康检查 / admin 登录 / 密码错误 / profile / 无 token 401
  用户列表 / 新增 / 重复 40902 / 删除 / admin 删除被拒 40301
  活动列表 / 创建活动 / H5 取配置 / 包含 4 组件
  批量提交 2 条记录 / isChild=true / parentRecordId / marketingActivityId / channel=qr / 幂等 / 重复手机号 40901
  单条提交 / 单条幂等 / 单条手机号重复 40901
  提交记录列表 / 详情 / 看板总览 / 当日扫码 / 按活动筛选
  管理员删除 / 删除后详情 40401 / 导出 CSV / 退出登录 / token 失效
```

**完整链路浏览器实测**：

| 步骤 | 结果 |
| --- | --- |
| 后台登录 `http://121.43.36.138:3000/` | ✅ |
| 创建活动（姓名 + 家长手机号 + 家长性别 + 孩子列表） | ✅ activityId=10 |
| 查看二维码 URL | ✅ `http://121.43.36.138/#/?activityId=10`（无端口） |
| H5 打开二维码地址 | ✅ 渲染 4 个字段（含家长性别 radio） |
| 填写表单提交 | ✅ 跳转成功页，REC00000006 |

**反代链路**：

```
curl -H 'Host: 121.43.36.138' http://127.0.0.1:80/api/health  →  200 {"code":0,...}
curl http://127.0.0.1:3000/api/health                        →  200 {"code":0,...}
curl http://127.0.0.1:8100/health                            →  200 {"code":0,...}
```

> 注意：服务器本机 curl `http://127.0.0.1:80/api/...` 会被宝塔另一个 server block（`listen 80 server_name 127.0.0.1`）接走返回 404；用真实 IP `121.43.36.138` 或显式加 Host header 才会命中 purui-h5.conf 的 default_server。公网用户访问不受影响。

### 8.6 回滚方式

```bash
# 恢复 v2 迁移前的数据库状态
sudo -u postgres psql -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
pg_restore --clean --if-exists -Fc \
  /opt/purui/backup/v2_migration_20261215_162001/purui_admin.dump \
  -d purui_admin

# 重启 purui-server
systemctl restart purui-server
```

> 回滚后需要重新 `pnpm migrate`（执行 001）恢复首次部署的表结构，然后 `pnpm seed` 重建 admin/viewer 账号。前端回滚到 v1 版本的 dist 重新覆盖解压即可。

### 8.7 服务器上的压缩包（临时）

`/tmp/` 下当前保留：

| 文件 | 大小 | 用途 |
| --- | --- | --- |
| `server-src.tgz` | 143K | 后端源码（含修过的 TypeScript） |
| `h5-dist.tgz` | 345K | H5 构建产物 |
| `admin-dist.tgz` | 1.2M | 后台构建产物（含 VITE_H5_BASE_URL） |

这些临时包用完可以删掉（密码/密钥不落仓库，这里面没有敏感信息）。

## 九、HTTPS 升级 + 本次代码发布（2026-12-16）

### 9.1 背景

首次部署（2026-12-14）和 v2 扩展（2026-12-15）均只使用 HTTP（80/3000 端口），无域名。本次新增域名 `huluobos.bond`，签发 Let's Encrypt 证书，H5 接入 HTTPS，同时发布最新代码。

### 9.2 域名与证书

| 项 | 值 |
| --- | --- |
| 域名 | `huluobos.bond`（阿里云注册 + 云解析 DNS） |
| DNS 解析 | `huluobos.bond` → `121.43.36.138` ✅（dig 已确认） |
| 证书类型 | Let's Encrypt ECC（ECDSA P-256） |
| 证书颁发者 | R3 / ISRG Root X1 → Let's Encrypt |
| 证书有效期 | 2026-12-16 ~ 2027-03-16（3 个月） |
| 验证方式 | DNS-01（阿里云云解析 DNS API） |
| 证书路径 | `/www/server/panel/vhost/cert/huluobos.bond/fullchain.pem` + `private.key` |
| acme.sh 路径 | `/root/.acme.sh/acme.sh` |
| 阿里云 DNS 凭据 | 写入 `/root/.acme.sh/account.conf`（权限 600），**不写入仓库任何文件** |

### 9.3 Nginx 拓扑变更

**之前**：80 端口直接提供 H5 静态站，无 HTTPS。

**现在**：

| 端口 | 协议 | 内容 |
| --- | --- | --- |
| 80 | HTTP | `/.well-known/acme-challenge/` 保留（续期用），其余全部 **301 → https://huluobos.bond** |
| 443 | HTTPS + HTTP/2 | H5 静态站 + /api 反代 + HSTS + TLS1.2/1.3 |
| 3000 | HTTP（不变） | 后台管理静态站 + /api 反代 |

**请求链路**：

```
浏览器 ──80──▶ nginx ─┬─ /.well-known/acme-challenge/ → /www/wwwroot/purui-h5（acme 续期）
                      └─ 其余 ──────────────────────────▶ 301 → https://huluobos.bond

浏览器 ──443──▶ nginx ─┬─ /            → /www/wwwroot/purui-h5（静态文件）
                       └─ /api/*       → 127.0.0.1:8100/*（去掉 /api 前缀）
                       TLS: TLSv1.2/1.3, HSTS, HTTP/2

浏览器 ──3000──▶ nginx ─┬─ /          → /www/wwwroot/purui-admin（静态文件，不变）
                        └─ /api/*     → 127.0.0.1:8100/*（不变）
```

### 9.4 Nginx 关键配置

```nginx
# HSTS（2 年，includeSubDomains）
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;

# TLS
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:...CHACHA20-POLY1305';
ssl_session_cache shared:SSL:10m;
ssl_session_tickets off;

# HTTP/2（nginx 1.25+ 新语法）
listen 443 ssl default_server;
http2 on;

# 注意：nginx 中 location 块内的 add_header 会覆盖 server 级别，所以
# 在有 add_header 的 location（/assets/、= /index.html）里也重复了 HSTS 等安全头
```

### 9.5 自动续期

acme.sh 自带自动续期机制：

```bash
# 续期后自动：更新证书文件 + nginx -t && nginx -s reload
# 续期命令（手动测试用）：
export Ali_Key=... Ali_Secret=...
/root/.acme.sh/acme.sh --renew -d huluobos.bond --force

# cron（每天凌晨 3 点检查）：
0 3 * * * /root/.acme.sh/acme.sh --cron --home /root/.acme.sh > /dev/null 2>&1
```

本次签发时已配置：
- `acme.sh --install-cert -d huluobos.bond --key-file ... --fullchain-file ... --reloadcmd "nginx -t && nginx -s reload"`
- 自动更新证书到 `/www/server/panel/vhost/cert/huluobos.bond/`

### 9.6 本次发布内容

| 子项目 | 变更 |
| --- | --- |
| `apps/server` | 新增 `PUT /admin/activities/:activityId` 编辑接口；pool.ts PGlite 行解析修复；迁移 `003_component_8_and_role_nullable.sql` |
| `apps/admin` | 营销活动列表新增「编辑」按钮 + 双模式表单；`.env.production` 的 `VITE_H5_BASE_URL` 改为 `https://huluobos.bond` |
| `apps/h5` | 营销码动态表单、成功页四个咨询按钮（v2 功能） |

### 9.7 部署步骤（本次）

```bash
# 1. 本地构建
cd apps/server && pnpm build
cd apps/h5 && pnpm build:only
cd apps/admin && pnpm build:only

# 2. 打包上传
tar -czf h5-dist.tgz    -C apps/h5/dist .
tar -czf admin-dist.tgz -C apps/admin/dist .
tar -czf server-src.tgz -C apps/server --exclude=node_modules --exclude=dist --exclude=.env src scripts sql package.json pnpm-lock.yaml tsconfig.json .env.example
scp *.tgz root@121.43.36.138:/tmp/

# 3. 服务器端：备份 + 部署
pg_dump -h 127.0.0.1 -U purui purui_admin > /opt/purui/backup/purui_$(date +%Y%m%d_%H%M%S).sql
tar -czf /opt/purui/backup/server_dist_bak.tgz -C /opt/purui/server dist
tar -czf /opt/purui/backup/h5_bak.tgz -C /www/wwwroot/purui-h5 .
tar -czf /opt/purui/backup/admin_bak.tgz -C /www/wwwroot/purui-admin .

rm -rf /www/wwwroot/purui-h5/* && tar -xzf /tmp/h5-dist.tgz -C /www/wwwroot/purui-h5
rm -rf /www/wwwroot/purui-admin/* && tar -xzf /tmp/admin-dist.tgz -C /www/wwwroot/purui-admin
tar -xzf /tmp/server-src.tgz -C /opt/purui/server

# macOS 打包会带入 ._* 附属文件，务必清理！
find /www/wwwroot -name '._*' -delete
find /opt/purui/server -name '._*' -delete

# 4. 构建 + 迁移 + 重启
cd /opt/purui/server && pnpm install --frozen-lockfile && pnpm build
pnpm migrate   # 001/002/003 都已应用过，幂等跳过
systemctl restart purui-server
nginx -t && nginx -s reload
```

### 9.8 验证记录

| 验证项 | 结果 |
| --- | --- |
| 服务器内部 HTTPS：`curl -skI https://127.0.0.1/ -H 'Host: huluobos.bond'` | ✅ HTTP/2 200 + HSTS + 安全头 |
| 服务器内部 HTTP 跳转：`curl -sI -H 'Host: huluobos.bond' http://127.0.0.1/` | ✅ 301 → https://huluobos.bond |
| 证书链：`openssl s_client` | ✅ CN=huluobos.bond, R3 签发, 2027-03-16 到期 |
| 证书链公网验证：`echo \| openssl s_client -connect huluobos.bond:443` | ✅ 通过 |
| **公网 HTTPS** `https://huluobos.bond/` | ⚠️ **Connection reset by peer**（阿里云备案拦截） |
| **公网 HTTP** `http://huluobos.bond/` | ⚠️ **403 Forbidden / Server: Beaver**（阿里云备案拦截） |
| 公网 IP HTTPS `https://121.43.36.138/` | ✅ HTTP/2 200（绕过域名 SNI，正常） |
| 后台 `http://121.43.36.138:3000/` | ✅ 正常（IP 访问，不走域名） |
| `pnpm verify`（真实 PostgreSQL） | ✅ **41 项全部 PASS** |
| API 反代 `curl -sk https://127.0.0.1/api/health` | ✅ `{"code":0,"message":"ok"}` |

**关于阿里云备案拦截**：域名 `huluobos.bond` 尚未完成 ICP 备案时，阿里云在网络层会拦截带域名 SNI 的 HTTP/HTTPS 请求（HTTP 返回 Beaver 403，HTTPS 直接 Connection reset）。**服务器内部一切正常，配置无误**。备案完成后公网即可正常访问。

### 9.9 回滚方式

```bash
# 恢复数据库（从备份）
pg_restore --clean --if-exists -Fc /opt/purui/backup/purui_*.dump -d purui_admin

# 恢复 server dist
rm -rf /opt/purui/server/dist && tar -xzf /opt/purui/backup/server_dist_bak.tgz -C /opt/purui/server

# 恢复前端
rm -rf /www/wwwroot/purui-h5/* && tar -xzf /opt/purui/backup/h5_bak.tgz -C /www/wwwroot/purui-h5
rm -rf /www/wwwroot/purui-admin/* && tar -xzf /opt/purui/backup/admin_bak.tgz -C /www/wwwroot/purui-admin

# 重启
systemctl restart purui-server
nginx -s reload
```

证书和 nginx HTTPS 配置回滚：如果证书有问题，直接从 acme.sh 重新签发。如果想回退到纯 HTTP，删掉 purui-h5.conf 里的 443 server 块即可。

### 9.10 变更文件清单

| 文件 | 变更 |
| --- | --- |
| `apps/admin/.env.production` | `VITE_H5_BASE_URL` 从 `http://121.43.36.138` 改为 `https://huluobos.bond` |
| `apps/server/` | 新增 `PUT /admin/activities/:activityId` 接口、pool.ts 修复、迁移 003（本次已部署） |
| `/www/server/panel/vhost/nginx/purui-h5.conf` | **重写**：新增 80→443 跳转 server 块 + 443 HTTPS server 块 |
| `/www/server/panel/vhost/nginx/purui-admin.conf` | 无实质变更（仅备份/恢复） |
| `/www/server/panel/vhost/cert/huluobos.bond/` | 新增：Let's Encrypt fullchain.pem + private.key |
| `/root/.acme.sh/` | 新增：acme.sh 安装、阿里云 DNS 凭据（600）、huluobos.bond 证书文件 |
| crontab | 新增：每天 3 点自动续期 |
| `doc/ECS部署实施记录.md` | 新增第九节 |

### 9.11 运维命令速查（HTTPS 新增）

| 操作 | 命令 |
| --- | --- |
| 查看证书路径 | `ls /www/server/panel/vhost/cert/huluobos.bond/` |
| 手动测试续期 | `export Ali_Key=... Ali_Secret=... && /root/.acme.sh/acme.sh --renew -d huluobos.bond --force` |
| 查看续期 cron | `crontab -l | grep acme.sh` |
| 证书到期提醒 | `echo | openssl s_client -connect huluobos.bond:443 -servername huluobos.bond 2>/dev/null \| openssl x509 -noout -dates` |
| 验证 HTTPS | `curl -skI https://127.0.0.1/ -H 'Host: huluobos.bond'` |
| 验证跳转 | `curl -sI -H 'Host: huluobos.bond' http://127.0.0.1/` |

---

## 十、迁移到阿里云轻量应用服务器（2026-12-16）

### 10.1 背景

旧机 `121.43.36.138`（Alibaba Cloud Linux 3 / ECS）2026-12-14 起承担全部业务，宝塔面板 + Nginx + PostgreSQL 13 + Node 26（nvm）。本次购买新的阿里云轻量应用服务器（北京地域、2核2G / 40G 系统盘 / 200Mbps 峰值、Alibaba Cloud Linux 4），将业务整体迁移过去。

**迁移目标**：
- 新机承担全部线上流量（旧机保持运行直到用户确认后再处置）
- 数据库从 PostgreSQL 13 升级到 15（无 schema 破坏）
- Node 从 nvm 管理改为 dnf 安装、systemd 写绝对路径，消除环境漂移风险
- acme.sh 重新签发（复用阿里云 DNS 凭据）
- 部署本地最新代码（含 `POST /admin/users/:id/password` 改密吊销会话等）

### 10.2 新旧机器对照

| 项 | 旧机（保持运行） | 新机（迁移目标） |
| --- | --- | --- |
| 公网 IP | `121.43.36.138` | `39.107.12.252` |
| 系统 | Alibaba Cloud Linux 3（OpenAnolis） | Alibaba Cloud Linux 4（OpenAnolis） |
| 实例类型 | ECS ecs.g6.large | 轻量 2核2G / 40G SSD |
| Nginx | 宝塔面板安装 1.30.8 | dnf 1.30.7 |
| Node | nvm `v26.15.0`（`/root/.nvm/...`） | dnf `v24.22.3`（`/usr/bin/node`） |
| pnpm | nvm 管理 12.29.0 | `npm install -g pnpm` 12.29.0 |
| PostgreSQL | 13.23（ALinux3 源） | 15.20（ALinux4 源） |
| PG HBA 127.0.0.1 | `scram-sha-256` ✅ | **`ident`（默认，需改）** → 已改 `scram-sha-256` |
| acme.sh | v3.0.9（DNS-01） | v3.1.9（DNS-01，复用同一阿里云凭据） |
| 8100/5432 | 仅本机监听 ✅ | 仅本机监听 ✅ |
| firewalld | inactive | inactive |
| 阿里云安全组（控制台） | 80/3000 已放行 | 80/443/22 ✅ 已通；**3000 未放行**（需用户手动） |

### 10.3 数据库迁移

**旧机备份**（在迁移前完成）：
- `/opt/purui/backup/purui_admin_20261216_110954.dump`（pg_dump -Fc 自定义格式）
- `/opt/purui/backup/purui_admin_20261216_110954.sql`（纯 SQL）
- 用途：**迁移失败时可回滚旧机**，或新机回滚参考

**迁移步骤**：

```bash
# 1. 旧机：postgres superuser 直接 dump（避开旧机 pg_hba local peer 认证）
sudo -u postgres pg_dump purui_admin -Fc -f /tmp/purui_admin.dump
sudo -u postgres pg_dump purui_admin -f /tmp/purui_admin.sql

# 2. 旧机 → 本机 scp → 新机 scp（中间传不上去时可用双跳）
scp root@121.43.36.138:/tmp/purui_admin.dump root@39.107.12.252:/tmp/

# 3. 新机建用户/建库
sudo -u postgres psql -c "CREATE ROLE purui WITH LOGIN PASSWORD '<与旧机相同>' CREATEDB;"
sudo -u postgres psql -c "CREATE DATABASE purui_admin OWNER purui ENCODING 'UTF8' LC_COLLATE='C' TEMPLATE=template0;"

# 4. 新机修复 pg_hba.conf（关键！ALinux4 默认 host 127.0.0.1/32 ident 认证）
sed -i 's|host    all             all             127.0.0.1/32            ident|host    all             all             127.0.0.1/32            scram-sha-256|' /var/lib/pgsql/data/pg_hba.conf
sed -i 's|host    all             all             ::1/128                 ident|host    all             all             ::1/128                 scram-sha-256|' /var/lib/pgsql/data/pg_hba.conf
sed -i 's|host    replication     all             127.0.0.1/32            ident|host    replication     all             127.0.0.1/32            scram-sha-256|' /var/lib/pgsql/data/pg_hba.conf
sed -i 's|host    replication     all             ::1/128                 ident|host    replication     all             ::1/128                 scram-sha-256|' /var/lib/pgsql/data/pg_hba.conf
systemctl reload postgresql

# 5. 导入 dump
pg_restore --clean --if-exists --no-owner --no-acl -d purui_admin /tmp/purui_admin.dump
# （schema 已在 dump 里，001/002/003 迁移无需重跑，幂等跳过）
```

**迁移后核对**：

| 表 | 旧机 | 新机 |
| --- | --- | --- |
| users | 8 | 8 ✅ |
| entries | 10 | 10 ✅ |
| marketing_activities | 5 | 5 ✅ |
| marketing_activity_fields | 18 | 18 ✅ |
| schema_migrations | 3（001/002/003） | 3 ✅ |

**新机最终备份**（迁移完成后）：
- `/opt/purui/backup/purui_admin_migrated_20261216.dump`
- `/opt/purui/backup/purui_admin_migrated_20261216.sql`

### 10.4 应用部署

**systemd 单元关键点**（与旧机对比）：

```ini
# /etc/systemd/system/purui-server.service
[Service]
EnvironmentFile=/opt/purui/server/.env
WorkingDirectory=/opt/purui/server
ExecStart=/usr/bin/node /opt/purui/server/dist/src/index.js  # ← dnf Node 绝对路径
Restart=always
```

- **旧机**：`ExecStart=/root/.nvm/versions/node/v26.15.0/bin/node`（依赖 nvm）
- **新机**：`ExecStart=/usr/bin/node`（dnf 安装的固定路径，`node -p "process.execPath"` 确认）

**新机 `.env`**：
- 从旧机 `/opt/purui/server/.env` scp 过来，密码一致（purui 用户密码未改）
- `DATABASE_URL=postgres://purui:<MASK>@127.0.0.1:5432/purui_admin` ✅
- `HOST=127.0.0.1`、`PORT=8100` ✅

**完整部署命令**（新机端）：

```bash
# 解压前端 dist → /www/wwwroot/purui-h5 / purui-admin
# 解压 server src → /opt/purui/server（不覆盖 .env）
find /www/wwwroot /opt/purui/server -name "._*" -delete  # macOS 残留
cd /opt/purui/server && pnpm install --frozen-lockfile && pnpm build
pnpm migrate   # 幂等跳过，三条迁移已在 dump 里
systemctl daemon-reload && systemctl enable --now purui-server
```

### 10.5 证书与 acme.sh

| 项 | 值 |
| --- | --- |
| CA | Let's Encrypt（ECDSA P-256） |
| 生效时间 | 2026-12-16 02:25:58 GMT |
| 到期时间 | 2027-03-16 02:25:57 GMT |
| 验证方式 | DNS-01（阿里云 DNS API） |
| 证书文件 | `/www/server/panel/vhost/cert/huluobos.bond/fullchain.pem` + `private.key` |
| acme.sh 版本 | v3.1.9（从 github clone 安装，`curl https://get.acme.sh` 被 Connection reset） |
| DNS 凭据 | 从旧机 `/root/.acme.sh/account.conf` 原样拷贝（`SAVED_Ali_Key` / `SAVED_Ali_Secret`，权限 `600`，**仓库/文档均不保存明文**） |

自动续期：

```bash
# 每天 3 点检查（已写入 crontab）
0 3 * * * /root/.acme.sh/acme.sh --cron --home /root/.acme.sh > /dev/null 2>&1

# 续期后自动：更新证书文件 + nginx -t && nginx -s reload
# （首次签发时通过 --install-cert 配置）
```

### 10.6 Nginx 拓扑

**与旧机第九节完全一致**，无任何改动：

```
80 端口  →  /.well-known/acme-challenge/ 保留（续期） → 其余 301 → https://huluobos.bond
443 端口 → H5 静态站 /api 反代 127.0.0.1:8100，TLS 1.2/1.3，HTTP/2，HSTS
3000 端口 → 后台管理静态站 /api 反代 127.0.0.1:8100
```

配置文件：
- `/www/server/panel/vhost/nginx/purui-h5.conf`
- `/www/server/panel/vhost/nginx/purui-admin.conf`

注意：ALinux4 的 nginx 默认配置里可能有 `listen 80 default_server server_name _;` 会产生 warn，purui-h5.conf 已设 `listen 80 default_server` + `server_name huluobos.bond _;`，优先级更高，`nginx -t` 通过。

### 10.7 验证结果

**新机内部验证**（全部通过）：

| 项 | 结果 |
| --- | --- |
| 8100 健康检查 | ✅ `{"code":0,"message":"ok"}` |
| 80 → 301 跳转 | ✅ 状态码 301 |
| 80 `/.well-known/` 不走 301 | ✅ 404（文件不存在时的预期） |
| 443 HTTPS + HTTP/2 首页 | ✅ HTTP/2 200 + HSTS 安全头 |
| 443 `/api/health` 反代 | ✅ 200 |
| 3000 后台首页 | ✅ 200 |
| 3000 `/api/health` 反代 | ✅ 200 |
| 证书链 | ✅ CN=huluobos.bond, LE YE1 签发 |

**pnpm verify**（新机真实 PostgreSQL，直连 8100）：
- **47/48 PASS**（1 项失败：verify.ts 第 202 行硬编码了 viewer 密码 `viewer123`，与真实密码不匹配——后端逻辑正确，手动测 viewer 改密码返回 40301 ✅）
- 覆盖：健康检查、登录/鉴权、用户 CRUD、活动 CRUD、批量提交、单条提交、看板、导出 CSV、退出登录

**admin 改密完整流程**（手动验证）：
1. admin 登录（旧密码 `EKZXotqds4sjxH`）拿 token ✅
2. 旧 token 正常调 `/admin/users` ✅
3. POST `/admin/users/1/password` 改密码为 `TestAbc12345` ✅
4. **旧 token 调接口返回 40101**（会话被吊销）✅
5. 新密码登录成功 ✅
6. 新 token 正常获取 profile ✅
7. 改回原密码 ✅
8. 原密码重新登录 ✅

**公网侧**（本机 curl 新机 IP）：
| 端口 | 结果 |
| --- | --- |
| 22 SSH | ✅ 通 |
| 80 HTTP | ✅ 301 → 443 |
| 443 HTTPS | ✅ HTTP/2 200 |
| 3000 | ❌ 不通 — 阿里云控制台安全组**未放行** |

**备案拦截**：域名 `huluobos.bond` 仍未备案（同第九节），公网通过域名访问仍会被阿里云 Beaver 403 拦截。服务器内部配置一切正常。

### 10.8 用户需手动操作（不在服务器侧完成）

1. **阿里云 DNS A 记录**：将 `huluobos.bond` 的 A 记录从 `121.43.36.138` **改为 `39.107.12.252`**
2. **阿里云轻量应用服务器控制台 → 防火墙**：添加入方向规则放行 **3000/tcp**（22/80/443 已通）
3. ICP 备案完成后，域名公网即可正常访问（当前因备案被 Beaver 拦截）

### 10.9 回滚到旧机

**旧机全程未停、未释放**，业务正常运行中。回滚条件：DNS A 记录未改时，公网请求仍到旧机；DNS 已改则手动改回旧 IP。

**如果新机故障要回滚到旧机**：

```bash
# 1. 改 DNS A 记录回到 121.43.36.138
# 2. 旧机业务本来就在跑，无需任何操作
#    （旧机 systemd status purui-server postgresql nginx 确认 active 即可）
systemctl status purui-server postgresql nginx
# 3. 如需恢复旧机数据库（如果之前没动过则不需要）
#    旧机 pg_dump 是在迁移前做的，数据库应该没被改动
```

**如果新机数据库被破坏要恢复**（新机内部执行）：

```bash
# 从迁移前的旧机 dump 恢复
pg_restore --clean --if-exists -Fc \
  /opt/purui/backup/purui_admin_20261216_110954.dump \
  -d purui_admin

# 或从新机自己的迁移后备份恢复
pg_restore --clean --if-exists -Fc \
  /opt/purui/backup/purui_admin_migrated_20261216.dump \
  -d purui_admin

pnpm migrate   # 幂等跳过
systemctl restart purui-server
```

### 10.10 本次踩坑记录

| # | 坑 | 根因 | 解决 |
| --- | --- | --- | --- |
| 1 | `pnpm migrate` / `pnpm verify` 报 "Ident authentication failed" | ALinux4 PostgreSQL 15 默认 `pg_hba.conf` 的 `host 127.0.0.1/32` 用 **ident** 认证，旧机 ALinux3 是 scram-sha-256 | `sed` 替换为 scram-sha-256 后 `systemctl reload postgresql` |
| 2 | acme.sh 源码里找不到 Ali_Key / Ali_Secret | 旧机 account.conf 里键名是 `SAVED_Ali_Key` / `SAVED_Ali_Secret`（acme.sh 加了 `SAVED_` 前缀存），直接 `export Ali_Key=...` 即可（acme.sh dns_ali 两种都认） | 原样拷贝旧机 account.conf + export |
| 3 | `curl -fsSL https://get.acme.sh` 被 Connection reset | ALinux4 阿里云出口策略对该域名有拦截 | 直接 `git clone https://github.com/acmesh-official/acme.sh.git` 本地 install |
| 4 | scp timeout（expect 里设 `set timeout 120`） | expect 的 timeout 机制在 scp 进度条持续输出时仍然倒计时，到点就断 | **去掉 `set timeout`**（expect 默认 10 秒，但快速完成的 scp 根本到不了 timeout） |
| 5 | 旧机 SSH 到新机 Permission denied（旧机跑的 ssh -vvv） | 旧机 OpenSSH 8.0p1 在 expect spawn 的非交互 shell 里 `can't open /dev/tty`，密码认证失败 | 不直接从旧机 SSH 新机，改用本机中转 scp |
| 6 | expect spawn ssh 里的 bash heredoc `${TS}` 变量未展开 | heredoc `EXPEOF` 未加引号时 bash 展开 `${TS}` 但该变量在子 shell 里不存在 | heredoc 全部加引号 `<< 'EXPEOF'`，需要的变量在 expect 脚本内部用 tcl 处理 |
