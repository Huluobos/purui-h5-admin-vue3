<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Delete, Picture, UploadFilled, ZoomIn } from '@element-plus/icons-vue'
import { uploadImage } from '@/api/upload'

/**
 * 通用图片上传组件（对接自建图片 CDN）
 *
 * 替代原先手填图片 URL 的输入框：本地选图 → 上传到服务器 → 绑定返回的 /cdn/... 路径。
 * 仅允许 JPG / PNG / WEBP / GIF，默认单张上限 2MB，与后端校验规则保持一致。
 */
const props = withDefaults(
  defineProps<{
    modelValue: string
    /** 字段中文名，用于预览弹窗标题与提示 */
    label?: string
    /** 补充说明 */
    tip?: string
    /** 单张大小上限（MB） */
    maxSizeMb?: number
  }>(),
  {
    label: '图片',
    tip: '',
    maxSizeMb: 2
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

const fileInputRef = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const previewVisible = ref(false)

/** 点击上传区域触发文件选择 */
function chooseFile(): void {
  if (uploading.value) return
  fileInputRef.value?.click()
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 立即清空，保证同一张图片可重复选择
  input.value = ''
  if (!file) return

  if (!ALLOWED_TYPES.includes(file.type)) {
    ElMessage.error('仅支持 JPG / PNG / WEBP / GIF 图片')
    return
  }
  if (file.size > props.maxSizeMb * 1024 * 1024) {
    ElMessage.error(`图片大小不能超过 ${props.maxSizeMb}MB`)
    return
  }

  uploading.value = true
  try {
    const result = await uploadImage(file)
    emit('update:modelValue', result.url)
    ElMessage.success(`${props.label}上传成功`)
  } catch (error) {
    ElMessage.error((error as Error).message || '图片上传失败')
  } finally {
    uploading.value = false
  }
}

function removeImage(): void {
  emit('update:modelValue', '')
}
</script>

<template>
  <div class="image-upload">
    <input
      ref="fileInputRef"
      type="file"
      class="image-upload__input"
      :accept="ALLOWED_TYPES.join(',')"
      @change="handleFileChange"
    />

    <div v-if="modelValue" class="image-upload__preview" @click="previewVisible = true">
      <img :src="modelValue" :alt="label" />
      <span class="image-upload__zoom"><el-icon><ZoomIn /></el-icon></span>
    </div>

    <div class="image-upload__body">
      <div class="image-upload__actions">
        <el-button
          size="small"
          type="primary"
          plain
          :icon="modelValue ? UploadFilled : Picture"
          :loading="uploading"
          @click="chooseFile"
        >
          {{ uploading ? '上传中…' : modelValue ? '更换图片' : '上传图片' }}
        </el-button>
        <el-button
          v-if="modelValue"
          size="small"
          type="danger"
          plain
          :icon="Delete"
          @click="removeImage"
        >
          移除
        </el-button>
      </div>
      <p class="image-upload__hint">
        {{ tip || `支持 JPG / PNG / WEBP / GIF，单张不超过 ${maxSizeMb}MB` }}
      </p>
    </div>

    <!-- 大图预览 -->
    <el-dialog v-model="previewVisible" :title="`${label}预览`" width="520px" align-center>
      <div class="image-upload__dialog-body">
        <img :src="modelValue" :alt="label" />
      </div>
    </el-dialog>
  </div>
</template>

<style scoped>
.image-upload {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
}

.image-upload__input {
  display: none;
}

.image-upload__preview {
  position: relative;
  flex: 0 0 auto;
  width: 84px;
  height: 56px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  overflow: hidden;
  cursor: zoom-in;
  background: #f8fafc;
}

.image-upload__preview img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

.image-upload__zoom {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 12px;
}

.image-upload__body {
  min-width: 0;
}

.image-upload__actions {
  display: flex;
  gap: 8px;
}

.image-upload__hint {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-text-secondary);
}

.image-upload__dialog-body {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 160px;
}

.image-upload__dialog-body img {
  max-width: 100%;
  max-height: 65vh;
  object-fit: contain;
}
</style>
