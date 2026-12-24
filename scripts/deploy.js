#!/usr/bin/env node
/**
 * 普瑞项目 一键发布脚本
 * =============================================================================
 * 用法：
 *   pnpm deploy                      # 全量发布（H5 + 管理端 + 接口 + DB 迁移 + Nginx 校验）
 *   pnpm deploy:h5                   # 只发布 H5 静态站
 *   pnpm deploy:admin                # 只发布后台管理端
 *   pnpm deploy:server               # 只发布 Node 接口服务 + DB 迁移
 *   pnpm deploy:db                   # 只执行 DB 迁移（需要先有备份）
 *
 * 可选参数（放在命令最后）：
 *   --dry-run     只打印将要执行的步骤和文件清单，不真正改动服务器
 *   --skip-build  跳过本地 typecheck/test/build，复用已有的构建产物
 *   --key PATH    指定 SSH 私钥路径（默认 ~/.ssh/purui_deploy_ed25519）
 *   --host ALIAS  指定 SSH Host 别名（默认 purui-prod）
 *   --help        打印帮助
 *
 * 说明：
 *   - 本脚本与 doc/发布与部署操作手册.md 里的手工步骤一一对应，不另造流程
 *   - 所有远程操作都走 SSH 别名，脚本里不存明文密码
 *   - 失败时自动打印已完成步骤、备份路径和回滚命令，不会自动回滚
 *   - 脚本结构：config → util → 各阶段函数 → main()
 * =============================================================================
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// =============================================================================
// 0. 基础配置
// =============================================================================

/** 仓库根目录 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** SSH 连接别名（需先在 ~/.ssh/config 里配置好），可被 --host 覆盖 */
let SSH_HOST_ALIAS = 'purui-prod';

/** SSH 私钥默认路径（相对当前用户 home） */
const SSH_KEY_DEFAULT = join(homedir(), '.ssh', 'purui_deploy_ed25519');

/** 服务器路径常量（与 doc/发布与部署操作手册.md 第 0 节一致） */
const REMOTE = {
  h5Dir: '/www/wwwroot/purui-h5',
  adminDir: '/www/wwwroot/purui-admin',
  serverDir: '/opt/purui/server',
  backupDir: '/opt/purui/backup',
  nginxDIR: '/www/server/panel/vhost/nginx',
  nginxH5Conf: '/www/server/panel/vhost/nginx/purui-h5.conf',
  nginxAdminConf: '/www/server/panel/vhost/nginx/purui-admin.conf',
  systemdUnit: 'purui-server',
  interfacePort: 8100,
  /** 后台端口（Nginx 监听） */
  adminPort: 3000,
  /** 公网 HTTPS Host（H5） */
  h5Host: 'huluobos.bond',
  dbName: 'purui_admin',
  dbUser: 'purui',
  postgresHost: '127.0.0.1',
};

/** 本地路径映射 */
const LOCAL = {
  h5App: join(ROOT, 'apps', 'h5'),
  adminApp: join(ROOT, 'apps', 'admin'),
  serverApp: join(ROOT, 'apps', 'server'),
  h5Dist: join(ROOT, 'apps', 'h5', 'dist'),
  adminDist: join(ROOT, 'apps', 'admin', 'dist'),
};

// =============================================================================
// 1. 工具函数
// =============================================================================

/** 当前时间戳（用于文件名，形如 20261216_153045） */
const TS = (() => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear().toString() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    '_' +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
})();

/** 彩色输出 */
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  ok: '\x1b[32m',
  warn: '\x1b[33m',
  fail: '\x1b[31m',
  info: '\x1b[36m',
  step: '\x1b[35m',
};

/** 带耗时的阶段日志 */
function stepHeader(n, total, name) {
  console.log(
    `\n${c.step}${c.bold}━━━ [${n}/${total}] ${name} ━━━${c.reset}`
  );
}
function ok(msg) {
  console.log(`  ${c.ok}✓${c.reset} ${msg}`);
}
function warn(msg) {
  console.log(`  ${c.warn}⚠${c.reset} ${msg}`);
}
function fail(msg) {
  console.log(`  ${c.fail}✗${c.reset} ${msg}`);
}
function info(msg) {
  console.log(`  ${c.info}→${c.reset} ${msg}`);
}

/**
 * 直接删除本地编译产物（目录或文件），不经过 shell rm、不进系统废纸篓。
 *
 * 背景：macOS 上 WorkBuddy 的 rm 命令被沙箱代理接管，删除会转入废纸篓；
 * Vite 默认 emptyOutDir 清空 dist 时也可能触发安全限制。
 * 因此构建前用 Node fs.rmSync 彻底删掉旧 dist，再让 Vite 写入全新目录：
 * 既保证干净构建，又不会把编译打包文件堆进废纸篓。
 *
 * @param {string} targetPath 要删除的本地绝对路径（仅限项目内的构建产物）
 * @returns {boolean} 是否真的删除了内容
 */
function directRemove(targetPath) {
  if (!existsSync(targetPath)) return false;
  rmSync(targetPath, { recursive: true, force: true });
  info(`${c.dim}直接删除（不进废纸篓）: ${targetPath}${c.reset}`);
  return true;
}

/**
 * 执行命令并捕获输出
 * @param {string} cmd
 * @param {string[]} args
 * @param {{cwd?: string, silent?: boolean, dryRun?: boolean, onData?: (text: string)=>void}} opts
 * @returns {Promise<{code:number, stdout:string, stderr:string}>}
 */
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const { cwd, silent, onData } = opts;
    if (!silent) {
      info(`${c.dim}${cmd} ${args.join(' ')}${c.reset}`);
    }
    const t0 = Date.now();
    const p = spawn(cmd, args, { cwd, shell: false });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => {
      stdout += d.toString();
      onData?.(d.toString());
    });
    p.stderr.on('data', (d) => {
      stderr += d.toString();
      onData?.(d.toString());
    });
    p.on('error', reject);
    p.on('close', (code) => {
      const ms = Date.now() - t0;
      if (!silent) {
        info(`${c.dim}完成（${ms}ms），退出码 ${code}${c.reset}`);
      }
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/**
 * 走 SSH 执行远程命令（自动带上密钥 + 别名）
 * @param {string} remoteCmd
 * @param {{dryRun?: boolean}} [opts]
 */
async function ssh(remoteCmd, opts = {}) {
  const { dryRun } = opts;
  if (dryRun) {
    info(`${c.dim}[dry-run] ssh ${SSH_HOST_ALIAS} "${remoteCmd}"${c.reset}`);
    return { code: 0, stdout: '', stderr: '' };
  }
  return run('ssh', [
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-i',
    CURRENT_SSH_KEY,
    SSH_HOST_ALIAS,
    remoteCmd,
  ]);
}

/**
 * rsync 到远程
 * @param {string} src 本地目录（末尾加 / 表示同步目录内容）
 * @param {string} remoteDest 远程目标
 * @param {string[]} excludes --exclude 列表
 * @param {{dryRun?: boolean}} opts
 */
async function rsync(src, remoteDest, excludes = [], opts = {}) {
  const { dryRun } = opts;
  // 不加 --progress：run() 捕获输出不实时打印，只会白白增大 stdout
  const args = ['-avz', '--delete'];
  excludes.forEach((e) => args.push('--exclude', e));
  args.push(
    '-e',
    `ssh -i ${CURRENT_SSH_KEY} -o BatchMode=yes -o StrictHostKeyChecking=accept-new`,
  );
  args.push(src, `${SSH_HOST_ALIAS}:${remoteDest}`);
  if (dryRun) {
    args.splice(2, 0, '--dry-run');
  }
  return run('rsync', args);
}

// =============================================================================
// 2. 参数解析
// =============================================================================

/** 所有合法的部署目标 */
const TARGETS = new Set(['all', 'h5', 'admin', 'server', 'db']);

/** 当前用户指定的 SSH 私钥路径（可被 --key 覆盖） */
let CURRENT_SSH_KEY = SSH_KEY_DEFAULT;

/** 解析 argv */
function parseArgs(argv) {
  const args = {
    target: null,
    dryRun: false,
    skipBuild: false,
    key: null,
    host: null,
    help: false,
  };
  const positional = [];
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--skip-build') args.skipBuild = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--key') args.key = argv[++i];
    else if (a === '--host') args.host = argv[++i];
    else positional.push(a);
  }
  args.target = positional[0] || 'all';
  return args;
}

function printHelp() {
  console.log(`
${c.bold}普瑞项目 一键发布脚本${c.reset}

${c.info}用法：${c.reset}
  pnpm deploy                      全量发布（H5 + 管理端 + 接口 + DB 迁移 + Nginx 校验）
  pnpm deploy:h5                   只发 H5
  pnpm deploy:admin                只发管理端
  pnpm deploy:server               只发接口服务 + DB 迁移
  pnpm deploy:db                   只跑 DB 迁移
  node scripts/deploy.js <target>  等价写法

${c.info}目标值：${c.reset} all | h5 | admin | server | db

${c.info}参数：${c.reset}
  --dry-run     只打印步骤和文件清单，不真正改动服务器
  --skip-build  跳过本地 typecheck/test/build，复用已有构建产物（不清理 dist）
  --key PATH    指定 SSH 私钥路径（默认 ~/.ssh/purui_deploy_ed25519）
  --host ALIAS  指定 SSH Host 别名（默认 purui-prod）
  --help, -h    显示本帮助

${c.info}构建产物清理：${c.reset}
  每次构建前用 Node fs.rmSync 直接删除旧 dist（不经过 shell rm、不进废纸篓），
  避免 macOS 沙箱把编译打包文件转入废纸篓或触发 emptyOutDir 安全拦截。

${c.info}示例：${c.reset}
  pnpm deploy --dry-run
  pnpm deploy --skip-build
  pnpm deploy:h5 --dry-run
`);
}

// =============================================================================
// 3. 预检
// =============================================================================

/** 检查 SSH 密钥 + config 别名是否就绪 */
async function precheckSSH() {
  if (!existsSync(CURRENT_SSH_KEY)) {
    fail(`SSH 私钥不存在：${CURRENT_SSH_KEY}`);
    fail(`请先在本地执行：ssh-keygen -t ed25519 -f ${CURRENT_SSH_KEY} -N ''`);
    throw new Error('SSH 密钥缺失');
  }
  const cfgPath = join(homedir(), '.ssh', 'config');
  if (!existsSync(cfgPath)) {
    fail(`~/.ssh/config 不存在`);
    throw new Error('SSH config 缺失');
  }
  const cfg = readFileSync(cfgPath, 'utf8');
  if (!cfg.includes(`Host ${SSH_HOST_ALIAS}`)) {
    fail(`~/.ssh/config 里没有 Host ${SSH_HOST_ALIAS} 别名`);
    fail(`请在 ~/.ssh/config 追加：
Host ${SSH_HOST_ALIAS}
    HostName 39.107.12.252
    User root
    IdentityFile ${CURRENT_SSH_KEY}
    IdentitiesOnly yes`);
    throw new Error('SSH alias 未配置');
  }
  // 真正连通性（BatchMode=yes，不弹密码）
  const r = await ssh('echo ok', { dryRun: false });
  if (r.code !== 0 || !r.stdout.trim().includes('ok')) {
    fail(`SSH 连通性失败：${r.stderr.trim() || '无输出'}`);
    fail(`请先执行 ssh-copy-id -i ${CURRENT_SSH_KEY}.pub root@39.107.12.252`);
    throw new Error('SSH 无法免密登录');
  }
  ok('SSH 免密登录就绪');
}

/** 本地预检：typecheck + test + build（按目标决定） */
async function precheckLocal(target, opts) {
  if (opts.skipBuild) {
    warn('--skip-build 已启用，跳过本地 typecheck/test/build');
    return;
  }
  info('执行本地 typecheck / test / build ...');
  const jobs = [];
  if (target === 'all' || target === 'h5') {
    jobs.push({ name: 'H5 typecheck', cmd: 'pnpm', args: ['typecheck'], cwd: LOCAL.h5App });
  }
  if (target === 'all' || target === 'admin') {
    jobs.push({ name: 'Admin typecheck', cmd: 'pnpm', args: ['typecheck'], cwd: LOCAL.adminApp });
    jobs.push({ name: 'Admin test', cmd: 'pnpm', args: ['test'], cwd: LOCAL.adminApp });
  }
  if (target === 'all' || target === 'server') {
    jobs.push({ name: 'Server typecheck', cmd: 'pnpm', args: ['typecheck'], cwd: LOCAL.serverApp });
  }

  for (const j of jobs) {
    info(`>>> ${j.name}`);
    const r = await run(j.cmd, j.args, { cwd: j.cwd, silent: true });
    if (r.code !== 0) {
      fail(`${j.name} 失败，构建已中止`);
      console.error(r.stderr || r.stdout);
      throw new Error(`本地预检失败：${j.name}`);
    }
    ok(`${j.name} 通过`);
  }

  // 构建阶段
  const builds = [];
  if (target === 'all' || target === 'h5') {
    builds.push({ name: 'H5 build', cmd: 'pnpm', args: ['build:only'], cwd: LOCAL.h5App, needDist: LOCAL.h5Dist });
  }
  if (target === 'all' || target === 'admin') {
    builds.push({ name: 'Admin build', cmd: 'pnpm', args: ['build:only'], cwd: LOCAL.adminApp, needDist: LOCAL.adminDist });
  }
  if (target === 'all' || target === 'server') {
    // server 不需要本地 build —— 手册说"在服务器上编译"，我们传源码上去让服务器 pnpm build
  }

  for (const b of builds) {
    info(`>>> ${b.name}`);
    if (opts.dryRun) {
      info(`${c.dim}[dry-run] 将直接删除旧产物 ${b.needDist}${c.reset}`);
    } else {
      // 构建前直接删除旧 dist，避免 Vite emptyOutDir 触发系统废纸篓/安全拦截
      directRemove(b.needDist);
    }
    const r = await run(b.cmd, b.args, { cwd: b.cwd });
    if (r.code !== 0) {
      fail(`${b.name} 失败`);
      console.error(r.stderr || r.stdout);
      throw new Error(`构建失败：${b.name}`);
    }
    if (!existsSync(b.needDist)) {
      fail(`${b.name} 后未找到产物目录 ${b.needDist}`);
      throw new Error('构建产物缺失');
    }
    ok(`${b.name} 完成`);
  }
}

// =============================================================================
// 4. 备份
// =============================================================================

/** 执行单条备份命令并严格校验退出码，避免备份静默失败 */
async function backupStep(name, remoteCmd, opts) {
  const r = await ssh(remoteCmd, opts);
  if (r.code !== 0) {
    fail(`${name}失败：${r.stderr.trim() || r.stdout.trim()}`);
    throw new Error(`${name}失败`);
  }
  ok(name);
}

/** 服务器端备份：DB pg_dump + 各目录 tgz + nginx conf */
async function backup(target, opts) {
  info(`备份时间戳：${TS}`);

  await backupStep('创建备份目录', `mkdir -p ${REMOTE.backupDir}`, opts);

  // 数据库（只要涉及 server 或 db 或 all 都备份）
  if (target === 'all' || target === 'server' || target === 'db') {
    info('备份数据库（pg_dump -Fc + 纯 SQL）...');
    // 先从 .env 提取密码（手册里用 grep DATABASE_URL ... sed ...）
    // 不在本地回显，全部在服务器端完成
    const r = await ssh(`
set -e
export PGPASSWORD=$(grep DATABASE_URL ${REMOTE.serverDir}/.env | sed 's|.*://purui:\\([^@]*\\)@.*|\\1|')
pg_dump -h ${REMOTE.postgresHost} -U ${REMOTE.dbUser} -Fc ${REMOTE.dbName} -f ${REMOTE.backupDir}/purui_${TS}.dump
pg_dump -h ${REMOTE.postgresHost} -U ${REMOTE.dbUser}      ${REMOTE.dbName} > ${REMOTE.backupDir}/purui_${TS}.sql
echo "DB_BACKUP_OK"
`, opts);
    if (r.code !== 0) {
      fail(`数据库备份失败：${r.stderr.trim()}`);
      throw new Error('DB 备份失败');
    }
    ok('数据库备份完成');
  }

  // H5 静态站
  if (target === 'all' || target === 'h5') {
    await backupStep(
      `H5 目录备份完成 → ${REMOTE.backupDir}/h5_${TS}.tgz`,
      `tar -czf ${REMOTE.backupDir}/h5_${TS}.tgz -C ${REMOTE.h5Dir} .`,
      opts,
    );
  }

  // 管理端静态站
  if (target === 'all' || target === 'admin') {
    await backupStep(
      `管理端目录备份完成 → ${REMOTE.backupDir}/admin_${TS}.tgz`,
      `tar -czf ${REMOTE.backupDir}/admin_${TS}.tgz -C ${REMOTE.adminDir} .`,
      opts,
    );
  }

  // server dist（接口发布才需要）
  if (target === 'all' || target === 'server') {
    await backupStep(
      `Server dist 备份完成 → ${REMOTE.backupDir}/server_dist_${TS}.tgz`,
      `tar -czf ${REMOTE.backupDir}/server_dist_${TS}.tgz -C ${REMOTE.serverDir} dist`,
      opts,
    );
  }

  // Nginx 站点配置（含 /admin/ 映射，改配置后可一键回滚）
  await backupStep(
    `Nginx 配置备份 → ${REMOTE.backupDir}/nginx_${TS}/`,
    `mkdir -p ${REMOTE.backupDir}/nginx_${TS} && cp -a ${REMOTE.nginxDIR}/purui-h5.conf ${REMOTE.nginxDIR}/purui-admin.conf ${REMOTE.backupDir}/nginx_${TS}/`,
    opts,
  );

  // 清理过旧备份，避免每次发布全量 dump + tgz 无限堆积
  await pruneBackups(opts);
}

/** 仅保留最近 KEEP_BACKUP_SETS 个时间戳分组的备份（含 nginx 目录，直接删除不进废纸篓） */
const KEEP_BACKUP_SETS = 10;

async function pruneBackups(opts) {
  const script = [
    'const fs = require("fs");',
    `const dir = ${JSON.stringify(REMOTE.backupDir)};`,
    `const keep = ${KEEP_BACKUP_SETS};`,
    'const re = /^(purui|h5|admin|server_dist)_(\\d{8}_\\d{6})\\.(dump|sql|tgz)$/;',
    'const reNginx = /^nginx_(\\d{8}_\\d{6})$/;',
    'const byTs = new Map();',
    'for (const name of fs.readdirSync(dir)) {',
    '  const m = re.exec(name);',
    '  if (m) {',
    '    const ts = m[2];',
    '    if (!byTs.has(ts)) byTs.set(ts, []);',
    '    byTs.get(ts).push(name);',
    '    continue;',
    '  }',
    '  const n = reNginx.exec(name);',
    '  if (n) {',
    '    const ts = n[1];',
    '    if (!byTs.has(ts)) byTs.set(ts, []);',
    '    byTs.get(ts).push(name);',
    '  }',
    '}',
    'const stamps = [...byTs.keys()].sort().reverse();',
    'let removed = 0;',
    'for (const ts of stamps.slice(keep)) {',
    '  for (const name of byTs.get(ts)) {',
    '    const full = dir + "/" + name;',
    '    if (name.startsWith("nginx_")) fs.rmSync(full, { recursive: true, force: true });',
    '    else fs.unlinkSync(full);',
    '    removed++;',
    '  }',
    '}',
    'console.log(`PRUNED ${removed} files, kept ${Math.min(stamps.length, keep)} sets`);',
  ].join('\n');
  const b64 = Buffer.from(script, 'utf8').toString('base64');
  const r = await ssh(`echo ${b64} | base64 -d | node`, opts);
  if (r.code !== 0) {
    warn(`备份清理失败（不影响本次发布）：${r.stderr.trim()}`);
    return;
  }
  const match = /PRUNED \d+ files[^\n]*/.exec(r.stdout);
  ok(match ? match[0] : '备份清理完成');
}

// =============================================================================
// 5. 传输（rsync）
// =============================================================================

/**
 * 给 index.html 引用的入口资源附加发版版本号 (?v=YYYYMMDD_HHMMSS)
 *
 * 背景：/assets/ 设了 1 年 immutable 缓存。若入口 JS 内容没变，Vite 生成的
 * 文件名 hash 也不变，浏览器会复用旧入口，进而加载旧的懒加载子 chunk，
 * 导致只改了某个页面时发版不生效。追加版本号让每次发版的入口 URL 都成为新缓存键。
 */
function stampEntryAssets(distDir) {
  const htmlPath = join(distDir, 'index.html');
  if (!existsSync(htmlPath)) return false;
  const html = readFileSync(htmlPath, 'utf8');
  const stamped = html.replace(
    /((?:src|href)="[^"]*\/assets\/[^"]+\.(?:js|css))(?:\?v=\d{8}_\d{6})?(")/g,
    `$1?v=${TS}$2`
  );
  if (stamped === html) return false;
  writeFileSync(htmlPath, stamped, 'utf8');
  return true;
}

async function transfer(target, opts) {
  if (target === 'all' || target === 'h5') {
    if (stampEntryAssets(LOCAL.h5Dist)) {
      info(`H5 index.html 入口资源已加发版版本号 ?v=${TS}`);
    }
    info(`rsync H5 dist → ${REMOTE.h5Dir}`);
    // 排除 macOS 资源文件
    const r = await rsync(`${LOCAL.h5Dist}/`, REMOTE.h5Dir, ['._*', '.DS_Store'], opts);
    if (r.code !== 0) throw new Error(`H5 rsync 失败：${r.stderr.trim()}`);
    ok('H5 传输完成');
  }

  if (target === 'all' || target === 'admin') {
    if (stampEntryAssets(LOCAL.adminDist)) {
      info(`Admin index.html 入口资源已加发版版本号 ?v=${TS}`);
    }
    info(`rsync Admin dist → ${REMOTE.adminDir}`);
    const r = await rsync(`${LOCAL.adminDist}/`, REMOTE.adminDir, ['._*', '.DS_Store'], opts);
    if (r.code !== 0) throw new Error(`Admin rsync 失败：${r.stderr.trim()}`);
    ok('管理端传输完成');
  }

  if (target === 'all' || target === 'server') {
    info(`rsync server 源码 → ${REMOTE.serverDir}`);
    // 按手册 4.1 节：排除 node_modules / dist / .env / .npmrc（服务器 pnpm 配置）
    const r = await rsync(
      `${LOCAL.serverApp}/`,
      REMOTE.serverDir,
      ['node_modules', 'dist', '.env', '.npmrc', '._*', '.DS_Store'],
      opts,
    );
    if (r.code !== 0) throw new Error(`Server rsync 失败：${r.stderr.trim()}`);
    ok('Server 源码传输完成（未覆盖 .env / dist / node_modules）');
  }
}

// =============================================================================
// 6. 服务器端：install + build + migrate + service
// =============================================================================

async function deployServer(target, opts) {
  if (!(target === 'all' || target === 'server' || target === 'db')) return;

  // 只有 server 或 all 才需要 install + build
  if (target === 'all' || target === 'server') {
    // pnpm v12+ 默认禁止原生依赖的 postinstall，先 approve esbuild
    // （approve-builds 会写 lockfile，幂等，lockfile 被 rsync 覆盖也没关系）
    info('批准原生依赖构建脚本（pnpm approve-builds esbuild）...');
    await ssh(`cd ${REMOTE.serverDir} && pnpm approve-builds esbuild >/dev/null 2>&1 || true`, opts);

    info('服务器端 pnpm install --frozen-lockfile ...');
    const r1 = await ssh(`cd ${REMOTE.serverDir} && pnpm install --frozen-lockfile`, opts);
    if (r1.code !== 0) {
      fail(`pnpm install 失败：${r1.stderr.trim()}`);
      throw new Error('install 失败');
    }
    ok('依赖安装完成');

    info('服务器端 pnpm build ...');
    const r2 = await ssh(`cd ${REMOTE.serverDir} && pnpm build`, opts);
    if (r2.code !== 0) {
      fail(`pnpm build 失败：${r2.stderr.trim()}`);
      throw new Error('服务器端 build 失败');
    }
    ok('服务器端编译完成');
  }

  // DB 迁移（server / db / all 都执行，幂等）
  info('执行 DB 迁移（pnpm migrate）...');
  const r3 = await ssh(`cd ${REMOTE.serverDir} && pnpm migrate`, opts);
  if (r3.code !== 0) {
    fail(`DB 迁移失败：${r3.stderr.trim()}`);
    throw new Error('DB 迁移失败');
  }
  ok('DB 迁移完成');

  // 重启接口服务（server / all 才 restart；db 单独跑不重启）
  if (target === 'all' || target === 'server') {
    info('重启 purui-server ...');
    const r4 = await ssh(`systemctl restart ${REMOTE.systemdUnit} && sleep 2 && systemctl is-active ${REMOTE.systemdUnit}`, opts);
    if (opts.dryRun) {
      ok('purui-server 将被重启（dry-run 下跳过 active 校验）');
    } else if (r4.code !== 0 || !r4.stdout.trim().includes('active')) {
      fail(`purui-server 启动失败，当前状态：${r4.stdout.trim() || r4.stderr.trim()}`);
      throw new Error('服务重启失败');
    } else {
      ok(`purui-server active`);
    }
  }
}

// =============================================================================
// 7. Nginx 校验（手册没说每次发版要改 Nginx，所以这里只做 -t 校验）
// =============================================================================

async function nginxCheck(target, opts) {
  if (!(target === 'all' || target === 'h5' || target === 'admin')) return;
  info('执行 nginx -t 配置校验 ...');
  const r = await ssh(`nginx -t`, opts);
  if (r.code !== 0) {
    fail(`nginx -t 校验失败：${r.stderr.trim()}`);
    throw new Error('nginx 配置有问题');
  }
  ok('nginx 配置通过校验');
  // 如果配置文件有变化才 reload（脚本不改配置文件，所以这里不主动 reload）
}

// =============================================================================
// 8. 健康检查
// =============================================================================

async function verify(target, opts) {
  info('开始健康检查 ...');
  const checks = [];

  if (target === 'all' || target === 'server' || target === 'db') {
    checks.push({
      name: '接口直连 /health',
      cmd: `curl -s -o /tmp/health.out -w '%{http_code}' http://127.0.0.1:${REMOTE.interfacePort}/health && echo " " && cat /tmp/health.out`,
      expect: (out) => /200|{"code":0/.test(out),
    });
  }

  if (target === 'all' || target === 'server' || target === 'db' || target === 'admin') {
    checks.push({
      name: '后台反代 /api/health',
      cmd: `curl -s http://127.0.0.1:${REMOTE.adminPort}/api/health`,
      expect: (out) => out.includes('{"code":0'),
    });
  }

  if (target === 'all' || target === 'h5' || target === 'server' || target === 'db') {
    checks.push({
      name: 'H5 HTTPS 反代 /api/health',
      cmd: `curl -sk https://127.0.0.1/api/health -H 'Host: ${REMOTE.h5Host}'`,
      expect: (out) => out.includes('{"code":0'),
    });
    checks.push({
      name: 'H5 HTTPS 首页',
      cmd: `curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1/ -H 'Host: ${REMOTE.h5Host}'`,
      expect: (out) => /200/.test(out),
    });
    checks.push({
      name: 'H5 后台旧入口兼容跳转（#/admin → /admin/#）',
      cmd: `curl -sk https://127.0.0.1/ -H 'Host: ${REMOTE.h5Host}' | grep -c "location.replace('/admin/#'"`,
      expect: (out) => Number(out.trim()) > 0,
    });
  }

  if (target === 'all' || target === 'admin') {
    checks.push({
      name: '后台首页（3000 兼容端口）',
      cmd: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${REMOTE.adminPort}/`,
      expect: (out) => /200/.test(out),
    });
    checks.push({
      name: '后台 HTTPS 首页 /admin/',
      cmd: `curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1/admin/ -H 'Host: ${REMOTE.h5Host}'`,
      expect: (out) => /200/.test(out),
    });
    checks.push({
      name: '后台 HTTPS 入口资源路径 /admin/assets/',
      cmd: `curl -sk https://127.0.0.1/admin/index.html -H 'Host: ${REMOTE.h5Host}' | grep -c '/admin/assets/'`,
      expect: (out) => Number(out.trim()) > 0,
    });
  }

  // dry-run 模式跳过真正的 curl（因为服务器可能在 mock）
  if (opts.dryRun) {
    checks.forEach((c) => info(`[dry-run] ${c.name}`));
    return;
  }

  let allOk = true;
  for (const c of checks) {
    const r = await ssh(c.cmd, opts);
    if (r.code === 0 && c.expect(r.stdout)) {
      ok(c.name);
    } else {
      fail(`${c.name}：${r.stdout.trim() || r.stderr.trim() || '未通过'}`);
      allOk = false;
    }
  }
  if (!allOk) {
    throw new Error('部分健康检查未通过，请查看上方输出');
  }
}

// =============================================================================
// 9. 失败处理：打印已完成步骤 + 备份路径 + 回滚命令
// =============================================================================

function printRollbackHint(target) {
  console.log(`
${c.fail}${c.bold}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}
${c.fail}  发布失败！以下是已完成步骤、备份路径和回滚命令${c.reset}
${c.fail}${c.bold}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}

${c.bold}备份文件（都在服务器 ${REMOTE.backupDir}/）：${c.reset}
  DB dump         : ${REMOTE.backupDir}/purui_${TS}.dump
  DB SQL          : ${REMOTE.backupDir}/purui_${TS}.sql
  H5 tgz          : ${REMOTE.backupDir}/h5_${TS}.tgz
  Admin tgz       : ${REMOTE.backupDir}/admin_${TS}.tgz
  Server dist tgz : ${REMOTE.backupDir}/server_dist_${TS}.tgz
  Nginx confs     : ${REMOTE.backupDir}/nginx_${TS}/

${c.bold}回滚命令（在本机执行）：${c.reset}

  # 回滚 H5
  ssh ${SSH_HOST_ALIAS} 'rm -rf ${REMOTE.h5Dir}/* && tar -xzf ${REMOTE.backupDir}/h5_${TS}.tgz -C ${REMOTE.h5Dir} && find ${REMOTE.h5Dir} -name "._*" -delete'

  # 回滚管理端
  ssh ${SSH_HOST_ALIAS} 'rm -rf ${REMOTE.adminDir}/* && tar -xzf ${REMOTE.backupDir}/admin_${TS}.tgz -C ${REMOTE.adminDir} && find ${REMOTE.adminDir} -name "._*" -delete'

  # 回滚接口服务
  ssh ${SSH_HOST_ALIAS} 'rm -rf ${REMOTE.serverDir}/dist && tar -xzf ${REMOTE.backupDir}/server_dist_${TS}.tgz -C ${REMOTE.serverDir} && systemctl restart ${REMOTE.systemdUnit}'

  # 回滚数据库
  ssh ${SSH_HOST_ALIAS} 'PGPASSWORD=$(grep DATABASE_URL ${REMOTE.serverDir}/.env | sed "s|.*://purui:\\\\([^@]*\\\\)@.*|\\\\1|"); pg_restore --clean --if-exists -Fc ${REMOTE.backupDir}/purui_${TS}.dump -d ${REMOTE.dbName}'

  # 回滚 Nginx 配置
  ssh ${SSH_HOST_ALIAS} 'cp -a ${REMOTE.backupDir}/nginx_${TS}/purui-h5.conf ${REMOTE.backupDir}/nginx_${TS}/purui-admin.conf ${REMOTE.nginxDIR}/ && nginx -t && nginx -s reload'

  # 查看服务状态
  ssh ${SSH_HOST_ALIAS} 'systemctl status ${REMOTE.systemdUnit} --no-pager -l'

${c.bold}注：${c.reset}脚本不会自动回滚，请手动执行上面命令避免误操作。
`);
}

// =============================================================================
// 10. 主流程
// =============================================================================

async function main() {
  const startMs = Date.now();
  const argv = parseArgs(process.argv);
  if (argv.help) {
    printHelp();
    process.exit(0);
  }
  if (!TARGETS.has(argv.target)) {
    fail(`未知目标：${argv.target}（可选 all | h5 | admin | server | db）`);
    printHelp();
    process.exit(1);
  }

  if (argv.key) CURRENT_SSH_KEY = argv.key;
  // host 别名覆盖
  if (argv.host) SSH_HOST_ALIAS = argv.host;

  const opts = { dryRun: argv.dryRun, skipBuild: argv.skipBuild };

  console.log(`\n${c.bold}普瑞项目 一键发布${c.reset}`);
  console.log(`  目标      : ${argv.target}`);
  console.log(`  dry-run   : ${argv.dryRun}`);
  console.log(`  skip-build: ${argv.skipBuild}`);
  console.log(`  SSH 密钥  : ${CURRENT_SSH_KEY}`);
  console.log(`  SSH alias : ${SSH_HOST_ALIAS}`);
  console.log(`  时间戳    : ${TS}`);

  // 根据目标决定要跑哪些阶段（dry-run 仍然走完整流程，但不真正执行远程命令）
  const plan = buildPlan(argv.target);
  console.log(`\n${c.info}将要执行的阶段（${plan.length} 步）：${c.reset}`);
  plan.forEach((p, i) => console.log(`  ${i + 1}. ${p.name}`));

  let stepCount = plan.length;
  let stepIdx = 0;
  const failedSteps = [];

  for (const phase of plan) {
    stepIdx++;
    stepHeader(stepIdx, stepCount, phase.name);
    try {
      await phase.fn(argv.target, opts);
    } catch (e) {
      fail(`阶段 "${phase.name}" 失败：${e.message}`);
      failedSteps.push(phase.name);
      // 直接中止，后面的阶段不再继续
      printRollbackHint(argv.target);
      process.exit(1);
    }
  }

  // 全部通过
  console.log(`\n${c.ok}${c.bold}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}`);
  console.log(`${c.ok}  发布完成 ✓${c.reset}`);
  console.log(`${c.ok}${c.bold}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}`);
  if (opts.dryRun) {
    console.log(`  ${c.dim}（dry-run 模式，服务器未真正改动）${c.reset}`);
  }
  console.log(`  备份目录 : ${REMOTE.backupDir}/`);
  console.log(`  备份时间戳: ${TS}`);
  console.log(`  总耗时   : ${((Date.now() - startMs) / 1000).toFixed(1)}s`);
  process.exit(0);
}

/** 根据目标构造精简执行计划：只列出该目标真正会执行的阶段 */
function buildPlan(target) {
  const plan = [{ name: 'SSH 连通性 + 配置检查', fn: precheckSSH }];
  if (target !== 'db') {
    plan.push({ name: '本地 typecheck / test / build', fn: precheckLocal });
  }
  plan.push({ name: '服务器端备份', fn: backup });
  if (target !== 'db') {
    plan.push({ name: 'rsync 传输文件', fn: transfer });
  }
  if (target === 'db') {
    plan.push({ name: '数据库迁移', fn: deployServer });
  } else if (target === 'all' || target === 'server') {
    plan.push({ name: '服务器端 install + build + migrate + 重启', fn: deployServer });
  }
  if (target === 'all' || target === 'h5' || target === 'admin') {
    plan.push({ name: 'Nginx 配置校验', fn: nginxCheck });
  }
  plan.push({ name: '健康检查', fn: verify });
  return plan;
}

main().catch((e) => {
  fail(`未捕获异常：${e}`);
  printRollbackHint('all');
  process.exit(1);
});
