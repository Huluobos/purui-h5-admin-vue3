-- ===========================================================================
-- 普瑞 H5 / 数据管理后台接口服务：初始化表结构
-- 适用：PostgreSQL 14+
--
-- 设计要点：
--   1. 业务字段、提交元数据（记录号/渠道/场景/requestId/来源 IP/UA）、
--      隐私同意标记、软删除与审计时间一次性建齐；
--   2. 幂等键 request_id 全局唯一；手机号在「未删除记录」范围内唯一，
--      删除后允许同一手机号重新提交；
--   3. 常用筛选字段（手机号、渠道、场景、性别、提交时间、姓名）建立索引。
-- ===========================================================================

-- 迁移版本记录（由 scripts/migrate.ts 维护）
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 记录编号序列：对外编号形如 REC00000001
CREATE SEQUENCE IF NOT EXISTS entry_record_no_seq
  AS BIGINT START WITH 1 INCREMENT BY 1;

-- ---------------------------------------------------------------------------
-- H5 表单提交记录
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS entries (
  id           BIGSERIAL PRIMARY KEY,
  record_id    VARCHAR(32) NOT NULL DEFAULT ('REC' || lpad(nextval('entry_record_no_seq')::text, 8, '0')),
  name         VARCHAR(50) NOT NULL,
  mobile       VARCHAR(20) NOT NULL,
  gender       SMALLINT NOT NULL DEFAULT 0,
  age          SMALLINT,
  channel      VARCHAR(32) NOT NULL,
  scene        VARCHAR(64) NOT NULL DEFAULT '',
  request_id   VARCHAR(64) NOT NULL,
  agree_policy BOOLEAN NOT NULL,
  source_ip    VARCHAR(64),
  user_agent   VARCHAR(512),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ,
  deleted_by   VARCHAR(64),
  CONSTRAINT entries_record_id_key UNIQUE (record_id),
  CONSTRAINT entries_request_id_key UNIQUE (request_id),
  CONSTRAINT entries_gender_check CHECK (gender IN (0, 1, 2)),
  CONSTRAINT entries_age_check CHECK (age IS NULL OR (age BETWEEN 1 AND 120)),
  CONSTRAINT entries_agree_policy_check CHECK (agree_policy)
);

COMMENT ON TABLE entries IS 'H5 表单提交记录（软删除）';
COMMENT ON COLUMN entries.record_id IS '对外记录编号，形如 REC00000001，前端按此查询详情';
COMMENT ON COLUMN entries.name IS '姓名（≤20 字，服务端已 trim）';
COMMENT ON COLUMN entries.mobile IS '手机号，11 位，未删除记录内唯一';
COMMENT ON COLUMN entries.gender IS '性别：0 未知 / 1 男 / 2 女';
COMMENT ON COLUMN entries.age IS '年龄（选填，1-120）';
COMMENT ON COLUMN entries.channel IS '来源渠道：qr/menu/link/sms/other';
COMMENT ON COLUMN entries.scene IS '二维码场景值，区分投放点位';
COMMENT ON COLUMN entries.request_id IS '幂等键，一次表单会话一个，全局唯一';
COMMENT ON COLUMN entries.agree_policy IS '是否同意个人信息处理规则（同意凭证）';
COMMENT ON COLUMN entries.source_ip IS '提交来源 IP（审计与风控用，按合规要求控制留存）';
COMMENT ON COLUMN entries.user_agent IS '提交来源 UA';
COMMENT ON COLUMN entries.submitted_at IS '服务端落库时间，不接受前端传入';
COMMENT ON COLUMN entries.deleted_at IS '软删除时间，非空表示已删除';
COMMENT ON COLUMN entries.deleted_by IS '执行删除的后台账号';

-- 手机号唯一：仅约束未删除记录，删除后允许重新提交
CREATE UNIQUE INDEX IF NOT EXISTS entries_mobile_active_key
  ON entries (mobile)
  WHERE deleted_at IS NULL;

-- 后台常用筛选与排序索引
CREATE INDEX IF NOT EXISTS entries_submitted_at_idx ON entries (submitted_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entries_channel_idx ON entries (channel) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entries_scene_idx ON entries (scene) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entries_gender_idx ON entries (gender) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entries_name_idx ON entries (name) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 后台账号
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_users (
  id            BIGSERIAL PRIMARY KEY,
  username      VARCHAR(64) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name          VARCHAR(64) NOT NULL,
  role          VARCHAR(16) NOT NULL,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT admin_users_username_key UNIQUE (username),
  CONSTRAINT admin_users_role_check CHECK (role IN ('admin', 'viewer'))
);

COMMENT ON TABLE admin_users IS '后台账号（与 H5 用户体系无关）';
COMMENT ON COLUMN admin_users.password_hash IS 'scrypt 哈希，格式 scrypt$salt$hash';
COMMENT ON COLUMN admin_users.role IS 'admin 管理员（可删除/导出） / viewer 查看员（只读）';

-- ---------------------------------------------------------------------------
-- 后台登录会话
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_sessions (
  id           BIGSERIAL PRIMARY KEY,
  admin_id     BIGINT NOT NULL REFERENCES admin_users (id) ON DELETE CASCADE,
  token_hash   CHAR(64) NOT NULL,
  ip           VARCHAR(64),
  user_agent   VARCHAR(512),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  CONSTRAINT admin_sessions_token_hash_key UNIQUE (token_hash)
);

COMMENT ON TABLE admin_sessions IS '后台登录会话，仅存令牌哈希';
COMMENT ON COLUMN admin_sessions.revoked_at IS '退出登录时间，非空表示令牌已失效';

CREATE INDEX IF NOT EXISTS admin_sessions_admin_id_idx ON admin_sessions (admin_id);
CREATE INDEX IF NOT EXISTS admin_sessions_expires_at_idx ON admin_sessions (expires_at);

-- ---------------------------------------------------------------------------
-- 后台操作审计（登录、删除、导出）
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id             BIGSERIAL PRIMARY KEY,
  admin_id       BIGINT REFERENCES admin_users (id) ON DELETE SET NULL,
  admin_username VARCHAR(64) NOT NULL,
  action         VARCHAR(32) NOT NULL,
  target_type    VARCHAR(32),
  target_id      VARCHAR(64),
  detail         JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip             VARCHAR(64),
  user_agent     VARCHAR(512),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE admin_audit_logs IS '后台关键操作审计日志';
COMMENT ON COLUMN admin_audit_logs.action IS 'login / logout / delete_record / export_records';

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx ON admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_logs_action_idx ON admin_audit_logs (action);
