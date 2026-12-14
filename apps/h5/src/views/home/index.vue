<script setup lang="ts">
import { onMounted, onUnmounted, reactive } from 'vue'
import { useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { getRootFontSize } from '@/utils/flexible'

/**
 * 首页
 * 作用：① 作为扫码入口的引导页；② 提供多屏适配自检信息，方便真机验收。
 */
const router = useRouter()

/** 设备适配信息（横竖屏切换、折叠屏展开时会实时变化） */
const viewport = reactive({
  width: 0,
  height: 0,
  dpr: 1,
  rem: 0,
  orientation: 'portrait' as 'portrait' | 'landscape'
})

/** 读取当前视口信息 */
function measure(): void {
  viewport.width = window.innerWidth
  viewport.height = window.innerHeight
  viewport.dpr = window.devicePixelRatio || 1
  viewport.rem = Number(getRootFontSize().toFixed(2))
  viewport.orientation = viewport.width >= viewport.height ? 'landscape' : 'portrait'
}

onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
  window.addEventListener('orientationchange', measure)
})

onUnmounted(() => {
  window.removeEventListener('resize', measure)
  window.removeEventListener('orientationchange', measure)
})
</script>

<template>
  <div class="page page--grid">
    <header class="hero card card--full">
      <BrandHeader subtitle="扫码填写个人信息入口" />
      <p class="hero__desc">Vue3 + TypeScript + Vite + Vant，rem 适配多屏，静态部署即可上线。</p>
    </header>

    <!-- 扫码填写入口 -->
    <section class="card card--full">
      <h2 class="card__title">扫码填写入口</h2>
      <p class="text-secondary">
        用户扫描投放二维码进入 H5 填写姓名、年龄、性别、手机号，提交记录统一落库，
        后台管理系统按记录编号读取。二维码链接可携带 channel / scene 参数，用于区分渠道与投放点位。
      </p>
      <van-button type="primary" block class="mt-12" @click="router.push('/entry')">
        填写个人信息
      </van-button>
    </section>

    <!-- 适配自检：真机验收横屏、竖屏、折叠屏时可直接看这里的数值 -->
    <section class="card card--full">
      <h2 class="card__title">多屏适配自检</h2>
      <van-cell-group inset>
        <van-cell title="视口尺寸" :value="`${viewport.width} × ${viewport.height}`" />
        <van-cell title="屏幕朝向" :value="viewport.orientation === 'landscape' ? '横屏' : '竖屏'" />
        <van-cell title="设备像素比" :value="String(viewport.dpr)" />
        <van-cell title="1rem 实际像素" :value="`${viewport.rem}px`" />
      </van-cell-group>
      <p class="text-secondary mt-12">
        根字号 = min(视口宽度, 640) / 10，设计稿按 375px 出图；
        横屏、折叠屏展开时布局宽度被限制在 640px 内并居中，避免元素被过度拉伸。
      </p>
    </section>

    <!-- 使用流程 -->
    <section class="card card--full">
      <h2 class="card__title">使用流程</h2>
      <van-cell-group inset>
        <van-cell title="1" value="扫描投放二维码进入本页" />
        <van-cell title="2" value="手动填写姓名、年龄、性别、手机号" />
        <van-cell title="3" value="提交成功后进入结果页，记录由后台读取" />
      </van-cell-group>
    </section>
  </div>
</template>

<style scoped>
.hero {
  padding: 16px;
}

.hero__desc {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-text-secondary);
}

.mt-12 {
  margin-top: 12px;
}
</style>
