-- ===========================================================================
-- 验光单 OCR 识别结果子表
-- 适用：PostgreSQL 14+
--
-- 设计要点：
--   1. 通过 entry_id 与 entries.id 关联（entries 一条用户报名 = 一个"用户"）；
--      一个用户可以多次上传识别，保留历史，通过 id 倒序取最新；
--   2. 识别结果整体以 JSONB 存入 result_json，既便于后台 Popover 直接展示，
--      也保留百度原始返回，日后解析规则升级可重解析；
--   3. status 预留：success / need_review，未来可平滑升级为"先落库+异步轮询"；
--   4. 不设置外键级联删除：entries 是软删除，识别结果随主记录一起保留。
-- ===========================================================================

CREATE TABLE IF NOT EXISTS ocr_results (
  id            BIGSERIAL PRIMARY KEY,
  /** 关联 entries.id（用户 id），必填 */
  entry_id      BIGINT NOT NULL,
  /** 冗余存 record_id，便于排查与后台按记录号查询 */
  record_id     VARCHAR(32) NOT NULL DEFAULT '',
  /** 识别状态：success 成功 / need_review 低置信度待复核 */
  status        VARCHAR(16) NOT NULL DEFAULT 'success',
  /** 结构化识别结果（含 right/left/pd/date 及置信度），后台 Popover 展示用 */
  result_json   JSONB NOT NULL,
  /** 百度 OCR 原始返回（words_result + 坐标），便于日后重解析 */
  raw_json      JSONB,
  /** 整体最低置信度，用于筛选需要复核的记录 */
  confidence    NUMERIC(5, 4),
  /** 图片来源文件名（仅展示用，不存原图） */
  image_name    VARCHAR(255) NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ocr_results_status_check CHECK (status IN ('success', 'need_review'))
);

COMMENT ON TABLE ocr_results IS '验光单 OCR 识别结果（entries 子表，一个用户可多条历史）';
COMMENT ON COLUMN ocr_results.entry_id IS '关联 entries.id，用户 id';
COMMENT ON COLUMN ocr_results.record_id IS '冗余 entries.record_id，便于后台按记录号查询';
COMMENT ON COLUMN ocr_results.result_json IS '结构化结果：{right,left,pd,date,confidence,summary}';
COMMENT ON COLUMN ocr_results.raw_json IS '百度通用文字识别含位置版原始返回，供重解析';
COMMENT ON COLUMN ocr_results.confidence IS '整体最低置信度 0-1，低于阈值标记 need_review';

-- 常用查询索引：按用户取最新一条、按记录号查
CREATE INDEX IF NOT EXISTS ocr_results_entry_id_idx ON ocr_results (entry_id, id DESC);
CREATE INDEX IF NOT EXISTS ocr_results_record_id_idx ON ocr_results (record_id);
