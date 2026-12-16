-- ===========================================================================
-- 迁移 003：组件字典补 id=8（家长性别）+ users.role 放宽（兜底）
-- 适用：PostgreSQL 14+
--
-- 触发背景：
--   002 迁移最初版本遗漏了 component_id = 8（家长性别）的 CHECK 约束，
--   也遗漏了 users.role 列的 NOT NULL 放宽。已执行过旧版 002 的环境
--   需要跑本迁移补齐；新建环境直接跑新版 002 即可跳过本迁移。
--
-- 安全幂等：所有语句都带 IF EXISTS / IF NOT EXISTS 保护。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 一、确保 users.role 列允许 NULL 并有 DEFAULT NULL
--   （新版 002 已包含该操作，本迁移作为兜底）
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'role'
  ) THEN
    ALTER TABLE users ALTER COLUMN role DROP NOT NULL;
    ALTER TABLE users ALTER COLUMN role SET DEFAULT NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 二、重建 marketing_activity_fields 的 CHECK 约束，补上 component_id = 8
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  -- 仅当表已存在时才处理
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_name = 'marketing_activity_fields'
  ) AND EXISTS (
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

-- 更新字段注释（无论约束是否重建都同步）
COMMENT ON COLUMN marketing_activity_fields.component_id IS
  '组件字典：1 姓名 / 2 家长姓名 / 3 手机号 / 4 家长手机号 / 5 年龄 / 6 家长年龄 / 7 性别 / 8 家长性别 / 10 孩子列表';
