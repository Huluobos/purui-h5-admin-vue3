-- 迁移 007：用户表新增「营销人员微信二维码」字段
--
-- 背景：后台「用户管理」需要维护每位营销人员的微信二维码图片，
--       图片由自建图片 CDN 接口 /admin/upload/image 上传，此处仅存站点内相对路径 /cdn/...。
-- 幂等：可重复执行。

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS wechat_qrcode_url VARCHAR(500) NOT NULL DEFAULT '';

COMMENT ON COLUMN users.wechat_qrcode_url IS '营销人员微信二维码图片地址（自建 CDN 相对路径，空串表示未设置）';
