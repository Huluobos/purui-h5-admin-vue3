<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Popup as VanPopup } from 'vant/es/popup'
import { showToast } from 'vant/es/toast'
import 'vant/es/popup/style'
import 'vant/es/toast/style'
import { getMarketingQrcode } from '@/api/entry'
import { isLimitedDownloadEnv } from '@/utils/env'

/**
 * 营销人员微信二维码弹窗（H5 咨询入口统一使用）
 *
 * - 已提交场景：凭用户随机 accessToken 向后端查询所属营销人员的微信二维码，不信任自增 userId；
 * - 活动未开始/已过期引流场景：直接传活动详情下发的 qrUrl / marketerName，无需提交凭证；
 * - 按咨询类型展示差异化的引导文案；
 * - 支持微信内长按识别，也支持点击「保存二维码图片」保存到本地后用微信扫一扫。
 */
const props = withDefaults(
  defineProps<{
    show: boolean
    /** 已提交用户的随机访问凭证（与 qrUrl 二选一） */
    accessToken?: string
    /** 活动详情直接下发的营销人员微信二维码（无需登录/提交，用于引流弹窗） */
    qrUrl?: string
    /** 与 qrUrl 配套的营销人员姓名 */
    marketerName?: string
    /** 咨询类型：咨询医生 / 近视手术咨询 / 眼病咨询 / 军警院校体检咨询 */
    consultType?: string
  }>(),
  { consultType: '咨询医生' }
)

const emit = defineEmits<{ 'update:show': [value: boolean] }>()

const loading = ref(false)
const loadError = ref('')
const marketerName = ref('')
const qrUrl = ref('')
const saving = ref(false)

/** 按 token 缓存，避免同一用户多次点击重复请求 */
const cache = new Map<string, { marketerName: string; wechatQrcodeUrl: string }>()

/** 咨询主题文案：不同咨询类型给到对应的引导 */
const consultTopic = computed(() => {
  const type = props.consultType || '咨询医生'
  switch (type) {
    case '近视手术咨询':
      return '近视手术相关咨询'
    case '眼病咨询':
      return '眼病相关咨询'
    case '军警院校体检咨询':
      return '军警院校体检相关咨询'
    default:
      return '视力与验光相关咨询'
  }
})

const guideText = computed(
  () => `长按识别二维码添加营销人员，或保存到本地使用微信扫一扫，进行${consultTopic.value}。`
)

function close(): void {
  emit('update:show', false)
}

async function loadQrcode(): Promise<void> {
  loadError.value = ''
  // 引流场景：活动详情已下发二维码地址，无需用户提交凭证
  if (props.qrUrl) {
    marketerName.value = props.marketerName || '营销人员'
    qrUrl.value = props.qrUrl
    return
  }
  const token = props.accessToken
  if (!token) {
    loadError.value = '暂未配置营销人员微信二维码，请联系现场工作人员'
    return
  }
  const cached = cache.get(token)
  if (cached) {
    marketerName.value = cached.marketerName
    qrUrl.value = cached.wechatQrcodeUrl
    return
  }
  loading.value = true
  try {
    const res = await getMarketingQrcode(token)
    cache.set(token, res)
    marketerName.value = res.marketerName
    qrUrl.value = res.wechatQrcodeUrl
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '二维码加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.show, props.qrUrl, props.accessToken],
  ([visible]) => {
    if (visible) void loadQrcode()
  },
  { immediate: true }
)

/** 保存二维码图片到本地，便于在微信中「扫一扫」 */
async function saveQrcode(): Promise<void> {
  if (!qrUrl.value || saving.value) return
  if (isLimitedDownloadEnv()) {
    window.open(qrUrl.value, '_blank')
    showToast('请长按图片保存后使用微信扫一扫')
    return
  }
  saving.value = true
  try {
    const resp = await fetch(qrUrl.value)
    if (!resp.ok) throw new Error('图片下载失败')
    const blob = await resp.blob()
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = `${marketerName.value || '营销人员'}-微信二维码.jpg`
    document.body.appendChild(link)
    link.click()
    link.remove()
    // 延迟释放：部分 Android WebView 在下载真正开始前就会读取 blob
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 3000)
    showToast('已保存，可在微信中扫一扫')
  } catch {
    // 部分浏览器不支持 a.download，退而打开原图供长按保存
    window.open(qrUrl.value, '_blank')
    showToast('请长按图片保存后使用微信扫一扫')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <VanPopup
    :show="show"
    position="center"
    round
    :close-on-click-overlay="true"
    class="qr-popup"
    @update:show="emit('update:show', $event)"
  >
    <div class="qr-card">
      <!-- 顶部品牌渐变头 -->
      <div class="qr-card__hero">
        <div class="qr-card__hero-glow" />
        <span class="qr-card__badge">专属服务</span>
        <h2 class="qr-card__title">{{ consultType }}</h2>
        <p class="qr-card__subtitle">添加营销人员，获取一对一专业解答</p>
        <button type="button" class="qr-card__close" aria-label="关闭" @click="close">
          <van-icon name="cross" />
        </button>
      </div>

      <div class="qr-card__body">
        <!-- 加载中 -->
        <div v-if="loading" class="qr-card__state">
          <van-loading size="24px" vertical>二维码加载中…</van-loading>
        </div>

        <!-- 加载失败 / 未配置 -->
        <div v-else-if="loadError || !qrUrl" class="qr-card__state">
          <van-icon name="wechat" class="qr-card__state-icon" />
          <p class="qr-card__state-text">
            {{ loadError || '暂未配置营销人员微信二维码，请联系现场工作人员' }}
          </p>
        </div>

        <template v-else>
          <!-- 顾问身份条 -->
          <div class="advisor">
            <div class="advisor__avatar">
              <van-icon name="user-o" />
            </div>
            <div class="advisor__info">
              <span class="advisor__name">{{ marketerName || '营销人员' }}</span>
              <span class="advisor__role">视力健康服务顾问</span>
            </div>
            <span class="advisor__tag">微信</span>
          </div>

          <!-- 二维码展示区：四角装饰 + 保留长按识别能力 -->
          <div class="qr-frame">
            <span class="qr-frame__corner qr-frame__corner--tl" />
            <span class="qr-frame__corner qr-frame__corner--tr" />
            <span class="qr-frame__corner qr-frame__corner--bl" />
            <span class="qr-frame__corner qr-frame__corner--br" />
            <div class="qr-frame__inner">
              <img
                :src="qrUrl"
                alt="营销人员微信二维码"
                class="qr-frame__img"
                @click="showToast('长按二维码可识别，或点击下方按钮保存')"
              />
            </div>
          </div>

          <!-- 引导文案 -->
          <div class="qr-guide">
            <van-icon name="info-o" class="qr-guide__icon" />
            <p class="qr-guide__text">{{ guideText }}</p>
          </div>
          <div class="qr-steps">
            <span class="qr-steps__item">① 长按识别 / 保存图片</span>
            <span class="qr-steps__arrow">→</span>
            <span class="qr-steps__item">② 微信扫一扫添加</span>
          </div>

          <!-- 操作按钮 -->
          <van-button
            type="primary"
            block
            round
            class="qr-card__save"
            :loading="saving"
            @click="saveQrcode"
          >
            保存二维码图片
          </van-button>
          <p class="qr-card__footnote">保存后打开微信「扫一扫 → 相册」即可添加</p>
        </template>
      </div>
    </div>
  </VanPopup>
</template>

<style scoped>
.qr-popup {
  width: min(86vw, 336px);
  max-width: 336px;
  /* 小屏/横屏下允许弹窗滚动，避免保存按钮被裁切且无法触达 */
  max-height: calc(var(--vh, 1vh) * 100 - 24px);
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
  overflow-x: hidden;
  background: transparent;
  -webkit-overflow-scrolling: touch;
}

.qr-card {
  overflow: hidden;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 12px 40px rgba(15, 36, 66, 0.18);
}

.qr-card__hero {
  position: relative;
  padding: 22px 20px 26px;
  background: linear-gradient(135deg, #1677ff 0%, #1989fa 48%, #22b8cf 100%);
  color: #fff;
  text-align: center;
  overflow: hidden;
}

.qr-card__hero-glow {
  position: absolute;
  width: 160px;
  height: 160px;
  right: -50px;
  top: -70px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  pointer-events: none;
}

.qr-card__badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.22);
  border: 1px solid rgba(255, 255, 255, 0.32);
  font-size: 11px;
  letter-spacing: 1px;
}

.qr-card__title {
  margin: 10px 0 4px;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0.5px;
}

.qr-card__subtitle {
  margin: 0;
  font-size: 12px;
  opacity: 0.9;
}

.qr-card__close {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
  font-size: 15px;
  cursor: pointer;
}

.qr-card__body {
  padding: 0 18px 18px;
  margin-top: -12px;
  position: relative;
  border-radius: 14px 14px 0 0;
  background: #fff;
}

.qr-card__state {
  padding: 44px 12px 36px;
  text-align: center;
}

.qr-card__state-icon {
  font-size: 40px;
  color: #07c160;
}

.qr-card__state-text {
  margin: 12px 0 0;
  font-size: 13px;
  color: var(--color-text-secondary);
  line-height: 1.6;
}

.advisor {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 10px 10px;
  margin-bottom: 10px;
  border-radius: 10px;
  background: #f5f8ff;
}

.advisor__avatar {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: linear-gradient(135deg, #1989fa, #22b8cf);
  color: #fff;
  font-size: 18px;
}

.advisor__info {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.advisor__name {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text);
}

.advisor__role {
  font-size: 11px;
  color: var(--color-text-secondary);
}

.advisor__tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: #07c160;
  color: #fff;
  font-size: 11px;
}

.qr-frame {
  position: relative;
  padding: 10px;
  border-radius: 12px;
  background: linear-gradient(180deg, #f8fafd, #fff);
  border: 1px solid #e6eef9;
}

.qr-frame__corner {
  position: absolute;
  width: 14px;
  height: 14px;
  border-color: #1989fa;
  border-style: solid;
  pointer-events: none;
}

.qr-frame__corner--tl {
  top: 4px;
  left: 4px;
  border-width: 2px 0 0 2px;
  border-radius: 4px 0 0 0;
}

.qr-frame__corner--tr {
  top: 4px;
  right: 4px;
  border-width: 2px 2px 0 0;
  border-radius: 0 4px 0 0;
}

.qr-frame__corner--bl {
  bottom: 4px;
  left: 4px;
  border-width: 0 0 2px 2px;
  border-radius: 0 0 0 4px;
}

.qr-frame__corner--br {
  bottom: 4px;
  right: 4px;
  border-width: 0 2px 2px 0;
  border-radius: 0 0 4px 0;
}

.qr-frame__inner {
  padding: 8px;
  background: #fff;
  border-radius: 8px;
}

.qr-frame__img {
  width: 100%;
  max-height: 262px;
  object-fit: contain;
  margin: 0 auto;
  /* 保留微信内置浏览器的长按识别菜单 */
  -webkit-touch-callout: default;
  user-select: none;
}

.qr-guide {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f0f7ff;
}

.qr-guide__icon {
  flex: 0 0 auto;
  margin-top: 2px;
  color: #1989fa;
  font-size: 15px;
}

.qr-guide__text {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: #1d4b7a;
}

.qr-steps {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 11px;
  color: var(--color-text-secondary);
}

.qr-steps__arrow {
  color: #1989fa;
}

.qr-card__save {
  margin-top: 14px;
  height: 40px;
  font-size: 14px;
  font-weight: 600;
  background: linear-gradient(135deg, #1989fa, #1677ff);
  border: none;
}

.qr-card__footnote {
  margin: 8px 0 0;
  text-align: center;
  font-size: 11px;
  color: var(--color-text-placeholder);
}
</style>
