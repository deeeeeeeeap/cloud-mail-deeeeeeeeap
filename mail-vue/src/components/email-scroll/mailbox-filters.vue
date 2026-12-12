<template>
  <form role="search" class="mailbox-search" @submit.prevent="apply()">
    <el-input v-model="query" clearable :maxlength="120" :aria-label="placeholder"
              :placeholder="placeholder" @input="onInput" @keydown.esc="clear">
      <template #suffix>
        <button type="submit" class="search-button" :title="$t('ux.searchAction')" :aria-label="$t('ux.searchAction')">
          <Icon icon="iconoir:search" width="19" height="19" />
        </button>
      </template>
    </el-input>
  </form>
  <div class="filter-actions">
    <button v-if="!sent" type="button" class="action-icon" :aria-pressed="!!filters.unreadOnly"
            :aria-label="$t('ux.unreadOnly')" :title="$t('ux.unreadOnly')" @click="apply('unreadOnly')">
      <Icon icon="mdi:email-outline" width="20" height="20" />
    </button>
    <button type="button" class="action-icon" :aria-pressed="!!filters.hasAttachment"
            :aria-label="$t('ux.hasAttachment')" :title="$t('ux.hasAttachment')" @click="apply('hasAttachment')">
      <Icon icon="iconamoon:attachment-fill" width="20" height="20" />
    </button>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Icon } from '@iconify/vue/offline'

const props = defineProps({ filters: { type: Object, required: true }, sent: Boolean })
const emit = defineEmits(['change'])
const { t } = useI18n()
const placeholder = computed(() => t(props.sent ? 'ux.sentSearch' : 'ux.inboxSearch'))
const query = ref(props.filters.q || '')
watch(() => props.filters, value => { query.value = value.q || '' })

function apply(toggle) {
  const filters = { ...props.filters, q: query.value.trim() }
  if (toggle) filters[toggle] = !filters[toggle]
  emit('change', filters)
}

function onInput(value) {
  if (!value && props.filters.q) clear()
}

function clear() {
  query.value = ''
  if (props.filters.q) apply()
}
</script>

<style scoped>
.mailbox-search { min-width: 0; }
.mailbox-search :deep(.el-input__wrapper) {
  padding-right: 2px;
  min-height: 36px;
  background: var(--extra-light-fill);
  box-shadow: 0 0 0 1px var(--el-border-color-light) inset;
}
.mailbox-search :deep(.el-input__wrapper.is-focus) {
  background: var(--el-bg-color);
  box-shadow: 0 0 0 1px var(--el-color-primary) inset, 0 0 0 3px var(--el-color-primary-light-9);
}
.search-button, .filter-actions {
  display: flex;
  align-items: center;
  color: var(--regular-text-color);
}
.search-button {
  justify-content: center;
  width: 32px;
  height: 30px;
  cursor: pointer;
}
.search-button:hover, .filter-actions .action-icon[aria-pressed="true"] {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: var(--radius-sm);
}
.filter-actions { gap: 2px; }
</style>
