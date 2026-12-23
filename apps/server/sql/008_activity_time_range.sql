-- ===========================================================================
-- 迁移 008：营销活动开始 / 结束时间
-- 适用：PostgreSQL 14+
--
-- 变更概览：
--   marketing_activities 新增 start_time / end_time（TIMESTAMPTZ，NULL 表示不限制）。
--   存量活动两列均为 NULL，按业务规则视为「正在进行」，保证既有活动码不受影响。
--
-- 状态口径（以服务端 now() 为准，与业务时区无关，仅比较绝对时间点）：
--   - 待开始 pending ：start_time 非空且 now() < start_time
--   - 已过期 expired ：end_time 非空且 now() > end_time
--   - 正在进行 ongoing：其余情况（含 start_time / end_time 为空的存量活动）
--
-- 安全幂等：所有语句都带 IF NOT EXISTS / DO $$ 保护，可重复执行。
-- ===========================================================================

ALTER TABLE marketing_activities
  ADD COLUMN IF NOT EXISTS start_time TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS end_time TIMESTAMPTZ;

COMMENT ON COLUMN marketing_activities.start_time IS '活动开始时间（NULL 表示不限制，即已开始）';
COMMENT ON COLUMN marketing_activities.end_time IS '活动结束时间（NULL 表示不限制，即未过期）';

-- 结束时间不得早于开始时间（两列任一为空时不校验）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'marketing_activities_time_range_check'
       AND conrelid = 'marketing_activities'::regclass
  ) THEN
    ALTER TABLE marketing_activities
      ADD CONSTRAINT marketing_activities_time_range_check
      CHECK (start_time IS NULL OR end_time IS NULL OR end_time >= start_time);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS marketing_activities_time_range_idx
  ON marketing_activities (start_time, end_time)
  WHERE deleted_at IS NULL;
