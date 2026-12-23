import cors, { type CorsOptions } from 'cors'
import express, { type Express } from 'express'
import { env } from './config/env'
import { errorHandler, notFoundHandler } from './middleware/error-handler'
import { requestLogger } from './middleware/request-logger'
import adminActivitiesRouter from './routes/admin-activities.routes'
import adminAuthRouter from './routes/admin-auth.routes'
import adminStatsRouter from './routes/admin-stats.routes'
import adminSubmissionsRouter from './routes/admin-submissions.routes'
import adminUsersRouter from './routes/admin-users.routes'
import adminUploadRouter from './routes/admin-upload.routes'
import entryRouter from './routes/entry.routes'
import recognitionRouter from './routes/recognition.routes'
import adminRecognitionRouter from './routes/admin-recognition.routes'
import { ApiError, ErrorCode } from './utils/errors'
import { sendSuccess } from './utils/response'

/**
 * 跨域配置
 * 生产环境建议两个前端与接口同域反向代理（不产生跨域）；
 * 需要跨域时通过 CORS_ORIGINS 配置来源白名单，留空表示不限制来源。
 */
const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin || env.corsOrigins.length === 0) {
      callback(null, true)
      return
    }
    if (env.corsOrigins.includes(origin)) {
      callback(null, true)
      return
    }
    callback(new ApiError(ErrorCode.FORBIDDEN, '该来源未被允许跨域访问'))
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  // 导出接口需要前端读取文件名，登录失效需要读取响应头
  exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
  maxAge: 600
}

/**
 * 组装 Express 应用
 * 路由按前端实际调用的路径挂载，Nginx 只负责去掉 /api 前缀。
 */
export function createApp(): Express {
  const app = express()

  // 隐藏框架标识，减少指纹信息泄露
  app.disable('x-powered-by')
  // 位于 Nginx 之后时按 TRUST_PROXY 解析 X-Forwarded-For，保证来源 IP 正确
  app.set('trust proxy', env.trustProxy)

  app.use(cors(corsOptions))
  // 验光单上传走 base64 图片（约 1-3MB），单独放宽该路由的 body 限制；
  // 必须注册在全局 100KB 限制之前，否则会先被全局中间件拦截。
  app.use('/entry/recognition/recognize', express.json({ limit: '5mb' }))
  // 提交与登录请求体都很小，限制 100KB 防止大包攻击
  app.use(express.json({ limit: '100kb' }))
  app.use(requestLogger)

  // 健康检查：供负载均衡 / systemd / 监控探活
  app.get('/health', (_req, res) => {
    sendSuccess(res, { status: 'ok', serverTime: new Date().toISOString() })
  })

  // H5 接口（无需登录）
  app.use('/entry', entryRouter)
  // H5 验光单识别接口（无需登录，凭用户 id 关联）
  app.use('/entry/recognition', recognitionRouter)
  // 后台接口（鉴权在各自路由内部）
  app.use('/admin/auth', adminAuthRouter)
  app.use('/admin/submissions', adminSubmissionsRouter)
  app.use('/admin/stats', adminStatsRouter)
  app.use('/admin/users', adminUsersRouter)
  app.use('/admin/activities', adminActivitiesRouter)
  // 后台验光识别结果（鉴权在路由内部）
  app.use('/admin/recognition', adminRecognitionRouter)
  // 自建图片 CDN 上传（鉴权在路由内部）
  app.use('/admin/upload', adminUploadRouter)

  // 404 与统一错误处理必须放在所有路由之后
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
