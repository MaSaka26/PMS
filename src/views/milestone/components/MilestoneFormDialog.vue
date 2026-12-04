/**
 * src/views/milestone/components/MilestoneFormDialog.vue
 * 里程碑新建/编辑弹窗：标题、编号、负责人、计划日期、工期、承诺截止与描述。
 * status 不在表单里——它由子任务汇总推导，接口不允许手改。
 */
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { todayLocal } from '@/utils/date'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // null 表示新建，里程碑对象表示编辑
  milestone: { type: Object, default: null },
  members: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue', 'submit'])

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v)
})
const isEdit = computed(() => !!props.milestone)
const formRef = ref(null)

/**
 * 生成新建里程碑时的表单初始值：默认从今天起、工期 3 天、无承诺截止。
 *
 * @returns {object} 一份全新的表单对象。
 */
const emptyForm = () => ({
  title: '',
  code: '',
  owner: '',
  desc: '',
  startDate: todayLocal(),
  duration: 3,
  commitmentDue: ''
})
const form = ref(emptyForm())

watch(() => [props.modelValue, props.milestone], ([open]) => {
  if (!open) return
  const m = props.milestone
  form.value = m ? {
    title: m.title || '',
    code: m.code || '',
    owner: m.owner || '',
    desc: m.desc || '',
    startDate: m.startDate || todayLocal(),
    duration: Number(m.duration) || 3,
    commitmentDue: m.commitment?.dueDate || ''
  } : emptyForm()
  nextTick(() => formRef.value?.clearValidate())
})

const rules = {
  title: [{ required: true, message: '请输入里程碑标题', trigger: 'blur' }],
  startDate: [{ required: true, message: '请选择计划开始', trigger: 'change' }],
  duration: [
    { required: true, message: '请输入计划工期', trigger: 'blur' },
    {
      validator: (rule, value, callback) => {
        if (!Number.isInteger(value) || value < 1 || value > 365) return callback(new Error('工期必须是 1-365 的整数（天）'))
        callback()
      },
      trigger: 'blur'
    }
  ]
}

/** 关闭弹窗，不做提交。 */
const handleCancel = () => { visible.value = false }
/**
 * 校验表单并把里程碑数据转成接口结构提交。
 *
 * 承诺截止不能早于计划开始；commitment 保持 { dueDate, confirmedAt } 结构，
 * 编辑时日期没变就保留原确认时间，只有真正改了承诺才刷新为当前时间。
 *
 * @sideEffect 校验失败或承诺截止非法时不提交（后者弹 warning）；通过后 emit('submit', payload)。
 */
const handleConfirm = async () => {
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  if (form.value.commitmentDue && form.value.commitmentDue < form.value.startDate) {
    ElMessage.warning('承诺截止不能早于计划开始')
    return
  }
  // 转成接口字段：commitment 保持 { dueDate, confirmedAt } 结构；新建时写入确认时间
  const payload = {
    title: form.value.title.trim(),
    code: form.value.code.trim(),
    owner: form.value.owner,
    desc: form.value.desc,
    startDate: form.value.startDate,
    duration: form.value.duration,
    commitment: form.value.commitmentDue
      ? {
          dueDate: form.value.commitmentDue,
          // 编辑时日期没变就保留原确认时间，只有真正改承诺才算重新确认
          confirmedAt: (isEdit.value && props.milestone?.commitment?.dueDate === form.value.commitmentDue)
            ? props.milestone.commitment.confirmedAt
            : new Date().toISOString()
        }
      : null
  }
  emit('submit', payload)
}
</script>

<template>
  <el-dialog :title="isEdit ? '编辑里程碑' : '新建里程碑'" v-model="visible" width="520px" destroy-on-close>
    <el-form ref="formRef" :model="form" :rules="rules" label-width="90px">
      <el-form-item label="标题" prop="title">
        <el-input v-model="form.title" placeholder="请输入里程碑标题" maxlength="60" show-word-limit />
      </el-form-item>
      <el-form-item label="编号">
        <el-input v-model="form.code" placeholder="选填，如 M1 / M2" maxlength="20" />
      </el-form-item>
      <el-form-item label="负责人">
        <el-select v-model="form.owner" clearable placeholder="默认当前登录人" style="width: 100%">
          <el-option v-for="m in members" :key="m.id" :label="m.name" :value="m.id" :disabled="m.active === false" />
        </el-select>
      </el-form-item>
      <el-form-item label="计划开始" prop="startDate">
        <el-date-picker v-model="form.startDate" type="date" value-format="YYYY-MM-DD" placeholder="必填" style="width: 100%" />
      </el-form-item>
      <el-form-item label="计划工期" prop="duration">
        <el-input-number v-model="form.duration" :min="1" :max="365" :step="1" style="width: 100%" />
        <span class="form-hint">1-365/天</span>
      </el-form-item>
      <el-form-item label="承诺截止">
        <el-date-picker v-model="form.commitmentDue" type="date" value-format="YYYY-MM-DD" clearable placeholder="选填，看板上的黑色截止线" style="width: 100%" />
      </el-form-item>
      <el-form-item label="描述">
        <el-input v-model="form.desc" type="textarea" :rows="3" placeholder="选填，写交付物与验收判据" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="handleCancel">取消</el-button>
      <el-button type="primary" @click="handleConfirm">确定</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.form-hint { margin-left: 8px; color: #909399; font-size: 12px; }
</style>
