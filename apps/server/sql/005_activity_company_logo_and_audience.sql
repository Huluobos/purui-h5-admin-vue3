-- ===========================================================================
-- 迁移 005：营销活动扩展（合作企业 logo + 活动人数预估）
-- 适用：PostgreSQL 14+
--
-- 变更概览：
--   1. marketing_activities 新增 company_logo_url：合作企业 logo 图片 URL（选填）；
--   2. marketing_activities 新增 expected_audience：活动人数预估（选填整数，>= 0）。
--
-- 安全幂等：所有语句都带 IF NOT EXISTS / DO $$ 保护，重复执行安全。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 一、合作企业 logo
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'marketing_activities' AND column_name = 'company_logo_url'
  ) THEN
    ALTER TABLE marketing_activities
      ADD COLUMN company_logo_url VARCHAR(500) NOT NULL DEFAULT '';
  END IF;
END $$;

COMMENT ON COLUMN marketing_activities.company_logo_url IS '合作企业 logo 图片 URL（选填，空串表示未设置）';

-- ---------------------------------------------------------------------------
-- 二、活动人数预估
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'marketing_activities' AND column_name = 'expected_audience'
  ) THEN
    ALTER TABLE marketing_activities
      ADD COLUMN expected_audience INTEGER;
  END IF;
END $$;

COMMENT ON COLUMN marketing_activities.expected_audience IS '活动人数预估（选填正整数，NULL 表示未填写）';

-- ---------------------------------------------------------------------------
-- 三、约束：预估人数不得为负
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'marketing_activities_expected_audience_check'
       AND conrelid = 'marketing_activities'::regclass
  ) THEN
    ALTER TABLE marketing_activities
      ADD CONSTRAINT marketing_activities_expected_audience_check
      CHECK (expected_audience IS NULL OR expected_audience >= 0);
  END IF;
END $$;
