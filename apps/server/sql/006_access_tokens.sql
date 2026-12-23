-- ===========================================================================
-- 迁移 006：数据码访问凭证 + 用户识别凭证 + OCR 结果外键
-- 适用：PostgreSQL 14+（gen_random_uuid() 自 PG13 起内置，基于 CSPRNG）
--
-- 变更概览：
--   1. marketing_activities 新增 data_token：公开「数据码」链接携带的不可猜测凭证，
--      杜绝通过自增 activityId 遍历合作企业获客数据（含姓名、手机号）；
--      该字段只由后台鉴权接口下发，绝不出现在公开活动详情响应里。
--   2. entries 新增 access_token：H5 用户提交后持有的不可猜测凭证，
--      验光单识别上传 / 最新结果 / 历史查询均以此鉴权，取代自增 userId。
--
-- 安全幂等：所有语句都带 IF NOT EXISTS / DO $$ 保护，重复执行安全。
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 一、数据码访问凭证（marketing_activities.data_token）
-- ---------------------------------------------------------------------------
ALTER TABLE marketing_activities ADD COLUMN IF NOT EXISTS data_token VARCHAR(64);

-- 存量活动回填 64 位十六进制随机串（两次 gen_random_uuid 拼接，等价于 256bit 随机）
UPDATE marketing_activities
   SET data_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
 WHERE data_token IS NULL;

ALTER TABLE marketing_activities
  ALTER COLUMN data_token SET NOT NULL,
  ALTER COLUMN data_token SET DEFAULT (
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  );

CREATE UNIQUE INDEX IF NOT EXISTS marketing_activities_data_token_key
  ON marketing_activities (data_token);

COMMENT ON COLUMN marketing_activities.data_token IS
  '数据码访问凭证（64位随机hex），仅后台鉴权接口可读取，公开数据接口须校验';

-- ---------------------------------------------------------------------------
-- 二、H5 用户识别凭证（entries.access_token）
-- ---------------------------------------------------------------------------
ALTER TABLE entries ADD COLUMN IF NOT EXISTS access_token VARCHAR(64);

-- 存量报名记录回填；H5 端旧缓存无此凭证，需重新扫码提交后获取
UPDATE entries
   SET access_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
 WHERE access_token IS NULL;

ALTER TABLE entries
  ALTER COLUMN access_token SET NOT NULL,
  ALTER COLUMN access_token SET DEFAULT (
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  );

CREATE UNIQUE INDEX IF NOT EXISTS entries_access_token_key
  ON entries (access_token);

COMMENT ON COLUMN entries.access_token IS
  'H5 用户访问凭证（64位随机hex），验光识别上传与历史查询以此为身份依据，不对外暴露于后台列表';

-- 注：ocr_results.entry_id 暂不强制加外键。生产环境存在 4 条历史孤儿识别结果
-- （entry_id=24，对应 entries 记录已不存在），待确认清理这些测试数据后再补外键约束。
