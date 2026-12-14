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
