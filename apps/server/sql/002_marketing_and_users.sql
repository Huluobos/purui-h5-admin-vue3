-- ===========================================================================
-- 迁移 002：用户表改造 + 营销活动主副表 + entries 扩展
-- 适用：PostgreSQL 14+
--
-- 变更概览：
--   1. admin_users → users（改名为通用用户表），添加软删除字段，
--      权限简化为 username='admin' 即管理员，其余为普通用户；
--   2. 新增 marketing_activities（营销活动主表）；
--   3. 新增 marketing_activity_fields（营销活动表单组件配置副表）；
--   4. entries 表扩展：营销用户/活动关联、is_child/parent_entry_id 支持孩子-家长关系。
--
-- 与迁移 001 的衔接：
--   - 001 已建好 admin_users / admin_sessions / entries，本迁移在其基础上扩展；
--   - 迁移脚本会在每个语句前做 IF NOT EXISTS / IF EXISTS 保护，确保重复执行安全。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 一、用户表改造：admin_users → users（添加软删除）
-- ---------------------------------------------------------------------------

-- 1.1 添加软删除字段（若已存在则跳过）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'admin_users' AND column_name = 'deleted_at'
  ) THEN
    ALTER TABLE admin_users ADD COLUMN deleted_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN admin_users.deleted_at IS '软删除时间，非空表示已删除';

-- 1.2 创建索引便于按软删除状态筛选活跃账号
CREATE INDEX IF NOT EXISTS admin_users_deleted_at_idx
  ON admin_users (deleted_at)
  WHERE deleted_at IS NULL;

-- 1.3 重命名 admin_users → users
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'admin_users')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'users')
  THEN
    ALTER TABLE admin_users RENAME TO users;
  END IF;
END $$;

-- 1.4 放宽 role 列
-- 后端不再依赖 role 列做权限判定（统一按 username === 'admin' 判断），
-- 新用户 INSERT 不再传入 role；旧 admin_users 表的 role 列可能 NOT NULL，
-- 这里把它放宽为允许 NULL 并给 DEFAULT NULL，避免新增用户时触发约束。
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'role') THEN
    ALTER TABLE users ALTER COLUMN role DROP NOT NULL;
    ALTER TABLE users ALTER COLUMN role SET DEFAULT NULL;
  END IF;
END $$;

-- 1.5 把 marketing_activity_fields 的 CHECK 约束扩展到包含 component_id = 8
--   （家长性别）。为避免 marketing_activity_fields 还未创建时触发 DROP CONSTRAINT，
--   把这段移到 CREATE TABLE 之后（脚本靠顺序执行天然保证）。

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'admin_sessions')
  THEN
    ALTER TABLE admin_sessions RENAME COLUMN admin_id TO user_id;
    ALTER TABLE admin_sessions RENAME TO user_sessions;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'admin_audit_logs')
  THEN
    ALTER TABLE admin_audit_logs RENAME COLUMN admin_id TO user_id;
    ALTER TABLE admin_audit_logs RENAME COLUMN admin_username TO username;
    ALTER TABLE admin_audit_logs RENAME TO audit_logs;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 二、营销活动主表
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS marketing_activities (
  id            BIGSERIAL PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  user_id       BIGINT NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  logo_url      VARCHAR(500) NOT NULL DEFAULT '',
  company_name  VARCHAR(200) NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);

COMMENT ON TABLE marketing_activities IS '营销活动主表';
COMMENT ON COLUMN marketing_activities.name IS '营销活动名称';
COMMENT ON COLUMN marketing_activities.user_id IS '所属营销人员用户 ID';
COMMENT ON COLUMN marketing_activities.logo_url IS '宣发 logo 图片 URL';
COMMENT ON COLUMN marketing_activities.company_name IS '宣发企业名称';
COMMENT ON COLUMN marketing_activities.deleted_at IS '软删除时间，非空表示已删除';

CREATE INDEX IF NOT EXISTS marketing_activities_user_id_idx
  ON marketing_activities (user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS marketing_activities_created_at_idx
  ON marketing_activities (created_at DESC) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 三、营销活动表单组件配置副表
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS marketing_activity_fields (
  id            BIGSERIAL PRIMARY KEY,
  activity_id   BIGINT NOT NULL REFERENCES marketing_activities (id) ON DELETE CASCADE,
  component_id  SMALLINT NOT NULL,
  is_required   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT marketing_activity_fields_component_check
    CHECK (component_id IN (1, 2, 3, 4, 5, 6, 7, 8, 10))
);

-- 已存在该表（跑过旧版 002）时，重建 CHECK 约束补上 component_id = 8
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'marketing_activity_fields_component_check'
       AND conrelid = 'marketing_activity_fields'::regclass
  ) THEN
    ALTER TABLE marketing_activity_fields
      DROP CONSTRAINT marketing_activity_fields_component_check;
    ALTER TABLE marketing_activity_fields
      ADD CONSTRAINT marketing_activity_fields_component_check
      CHECK (component_id IN (1, 2, 3, 4, 5, 6, 7, 8, 10));
  END IF;
END $$;

COMMENT ON TABLE marketing_activity_fields IS '营销活动表单组件配置';
COMMENT ON COLUMN marketing_activity_fields.activity_id IS '所属营销活动 ID';
COMMENT ON COLUMN marketing_activity_fields.component_id IS
  '组件字典：1 姓名 / 2 家长姓名 / 3 手机号 / 4 家长手机号 / 5 年龄 / 6 家长年龄 / 7 性别 / 8 家长性别 / 10 孩子列表';
COMMENT ON COLUMN marketing_activity_fields.is_required IS '是否必填';

CREATE INDEX IF NOT EXISTS marketing_activity_fields_activity_idx
  ON marketing_activity_fields (activity_id) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 四、entries 表扩展：营销活动关联 + 孩子-家长关系支持
-- ---------------------------------------------------------------------------

-- 4.1 营销活动关联字段
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'entries' AND column_name = 'marketing_user_id'
  ) THEN
    ALTER TABLE entries ADD COLUMN marketing_user_id BIGINT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'entries' AND column_name = 'marketing_activity_id'
  ) THEN
    ALTER TABLE entries ADD COLUMN marketing_activity_id BIGINT;
  END IF;
END $$;

COMMENT ON COLUMN entries.marketing_user_id IS '营销人员用户 ID（取自活动所属用户）';
COMMENT ON COLUMN entries.marketing_activity_id IS '营销活动 ID';

-- 4.2 孩子-家长关系字段
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'entries' AND column_name = 'is_child'
  ) THEN
    ALTER TABLE entries ADD COLUMN is_child BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'entries' AND column_name = 'parent_entry_id'
  ) THEN
    ALTER TABLE entries ADD COLUMN parent_entry_id BIGINT REFERENCES entries (id) ON DELETE SET NULL;
  END IF;
END $$;

COMMENT ON COLUMN entries.is_child IS '是否为孩子记录（TRUE 表示孩子，FALSE 表示家长）';
COMMENT ON COLUMN entries.parent_entry_id IS '孩子记录关联的家长记录 ID';

-- 4.3 添加外键约束（允许已存在 NULL 数据通过）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'entries_marketing_activity_fkey'
  ) THEN
    ALTER TABLE entries
      ADD CONSTRAINT entries_marketing_activity_fkey
      FOREIGN KEY (marketing_activity_id) REFERENCES marketing_activities (id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'entries_marketing_user_fkey'
  ) THEN
    ALTER TABLE entries
      ADD CONSTRAINT entries_marketing_user_fkey
      FOREIGN KEY (marketing_user_id) REFERENCES users (id) ON DELETE SET NULL;
  END IF;
END $$;

-- 4.4 新增索引
CREATE INDEX IF NOT EXISTS entries_activity_id_idx
  ON entries (marketing_activity_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entries_marketing_user_idx
  ON entries (marketing_user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entries_parent_entry_idx
  ON entries (parent_entry_id);
