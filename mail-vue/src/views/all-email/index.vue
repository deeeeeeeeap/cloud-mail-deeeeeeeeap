<template>
  <div class="email-list-box">
    <emailScroll ref="sysEmailScroll"
                 :get-emailList="getEmailList"
                 :get-email-detail="allEmailDetail"
                 :email-delete="allEmailDelete"
                 :star-add="starAdd"
                 :star-cancel="starCancel"
                 :show-star="false"
                 show-user-info
                 show-status
                 :show-account-icon="false"
                 :time-sort="params.timeSort"
                 @jump="jumpContent"
                 @refresh-before="refreshBefore"
                 @right-search="rightSearch"
                 :type="'all-email'"

    >
      <template #first>
        <div class="mail-search-field">
          <UiSelect v-model="params.searchType" class="search-kind-select" :aria-label="$t('select')"
            :options="searchOptions" :placeholder="$t('select')"/>
          <el-input v-model="searchValue" :placeholder="$t('searchByContent')" class="search-input" clearable
            :aria-label="$t('searchByContent')" @keyup.enter="search" @clear="search"/>
          <button type="button" class="search-submit" :aria-label="$t('ux.searchAction')" :title="$t('ux.searchAction')" @click="search">
            <Icon icon="cloud-mail:search" width="20" height="20"/>
          </button>
        </div>
        <el-select v-model="params.type" :aria-label="$t('tabStatus')" class="status-select" @change="typeSelectChange">
          <el-option key="1" :label="$t('all')" value="all"/>
          <el-option key="3" :label="$t('received')" value="receive"/>
          <el-option key="2" :label="$t('sent')" value="send"/>
          <el-option key="4" :label="$t('selectDeleted')" value="delete"/>
          <el-option key="noone" :label="$t('noRecipientTitle')" value="noone"/>
        </el-select>
      </template>
      <template #order="{ compact }">
        <button type="button" :class="compact ? 'action-icon' : 'time-order'" :aria-label="$t('date') + ' ' + $t('order')" :title="$t('order')" @click="changeTimeSort">
          <span v-if="!compact">{{ $t('date') }}</span>
          <Icon :icon="params.timeSort === 0 ? 'material-symbols-light:timer-arrow-down-outline' : 'material-symbols-light:timer-arrow-up-outline'" :width="compact ? 24 : 20"/>
        </button>
      </template>
      <template #actions="{ selectedCount }">
        <button v-if="!selectedCount" v-perm="'all-email:delete'" type="button" class="action-icon" :aria-label="$t('clearEmail')" :title="$t('clearEmail')" @click="openBathDelete">
          <Icon icon="fluent:broom-sparkle-16-regular" width="20" height="20"/>
        </button>
      </template>
    </emailScroll>
    <el-dialog v-model="showBathDelete" :title="$t('clearEmail')" width="335"
               @closed="closedClear">
      <div class="clear-email">
        <el-input v-model="clearParams.sendName" :placeholder="$t('sender')"/>
        <el-input v-model="clearParams.subject" :placeholder="$t('subject')"/>
        <el-input v-model="clearParams.sendEmail" :placeholder="$t('sendEmailAddress')"/>
        <el-input v-model="clearParams.toEmail" :placeholder="$t('toEmail')"/>
        <el-date-picker popper-class="my-date-picker"
                        v-model="clearTime"
                        type="daterange"
                        :teleported="false"
                        unlink-panels
                        :range-separator="t('to')"
                        size="default"
        />
        <div class="clear-button">
          <el-select v-model="clearParams.type" style="width: 200px">
            <el-option key="eq" :label="t('equal')" value="eq"/>
            <el-option key="left" :label="t('leading')" value="left"/>
            <el-option key="include" :label="t('include')" value="include"/>
          </el-select>
          <el-button :loading="clearLoading" type="primary" @click="batchDelete">{{ t('clear') }}</el-button>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import UiSelect from "@/components/ui-select/index.vue";
import {starAdd, starCancel} from "@/request/star.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {computed, defineOptions, reactive, ref, watch, onActivated, onDeactivated, onUnmounted} from "vue";
import {useEmailStore} from "@/store/email.js";
import {
  allEmailList,
  allEmailDelete,
  allEmailBatchDelete,
  allEmailLatest,
  allEmailDetail
} from "@/request/all-email.js";
import {Icon} from "@iconify/vue/offline";
import router from "@/router/index.js";
import {useI18n} from 'vue-i18n';
import {toUtc} from "@/utils/day.js";
import {waitUntilVisible} from "@/utils/time-utils.js";
import {createPollBackoff, trackUserActivity} from "@/utils/poll-backoff.js";
import {createActiveTask} from "@/utils/active-task.js";
import {useSettingStore} from "@/store/setting.js";
import { useRoute } from 'vue-router'

defineOptions({
  name: 'all-email'
})

const route = useRoute()
const {t} = useI18n();
const emailStore = useEmailStore();
const settingStore = useSettingStore();
const clearTime = ref('')
const sysEmailScroll = ref({})
const searchValue = ref('')
const showBathDelete = ref(false)
const clearLoading = ref(false)


const params = reactive({
  timeSort: 0,
  type: 'receive',
  userEmail: null,
  accountEmail: null,
  name: null,
  subject: null,
  searchText: null,
  searchType: 'name'
})

const clearParams = reactive({
  subject: '',
  sendEmail: '',
  sendName: '',
  startTime: '',
  toEmail: '',
  endTime: '',
  type: 'eq',
})

function resetClearParams() {
  clearParams.subject = ''
  clearParams.sendEmail = ''
  clearParams.sendName = ''
  clearParams.startTime = ''
  clearParams.toEmail = ''
  clearParams.endTime = ''
}

function closedClear() {
  resetClearParams()
  clearParams.type = 'eq'
  clearParams.endTime = ''
  clearTime.value = null
}

const searchOptions = computed(() => [
  {value: 'name', label: t('sender')},
  {value: 'subject', label: t('subject')},
  {value: 'user', label: t('user')},
  {value: 'account', label: t('selectEmail')},
  {value: 'content', label: t('searchByContent')}
])

const paramsStar = localStorage.getItem('all-email-params')
if (paramsStar) {
  const locaParams = JSON.parse(paramsStar)
  params.type = locaParams.type
  params.timeSort = locaParams.timeSort
  params.status = locaParams.status
  params.searchType = locaParams.searchType
}

watch(() => params, () => {
  localStorage.setItem('all-email-params', JSON.stringify(params))
}, {
  deep: true
})

function openBathDelete() {
  showBathDelete.value = true
}

function batchDelete() {

  if (clearTime.value) {
    clearParams.startTime = toUtc(clearTime.value[0]).format("YYYY-MM-DD HH:mm:ss")
    clearParams.endTime = toUtc(clearTime.value[1]).add(1, 'day').format("YYYY-MM-DD HH:mm:ss")
  }

  if (!clearParams.sendEmail && !clearParams.sendName && !clearParams.subject && !clearParams.toEmail && !clearTime.value) {
    showBathDelete.value = false
    return
  }

  ElMessageBox.confirm(
      t('delAllConfirm'),
      {
        confirmButtonText: t('confirm'),
        cancelButtonText: t('cancel'),
        type: 'warning',
      }
  ).then(() => {
    clearLoading.value = true

    allEmailBatchDelete(clearParams).then(() => {
      ElMessage({
        message: t('clearSuccess'),
        type: "success",
        plain: true
      })
      resetClearParams()
      sysEmailScroll.value.refreshList();
    }).finally(() => {
      clearLoading.value = false
    })
  })
}

function rightSearch(type, value) {
  params.searchType = type;
  searchValue.value = value;
  search();
}

function refreshBefore() {
  searchValue.value = null
  params.timeSort = 0
  params.type = 'receive'
  params.userEmail = null
  params.accountEmail = null
  params.name = null
  params.subject = null
  params.searchText = null
  params.searchType = 'name'
}

function search() {

  params.userEmail = null
  params.accountEmail = null
  params.name = null
  params.subject = null
  params.searchText = null

  if (params.searchType === 'user') {
    params.userEmail = searchValue.value
  }

  if (params.searchType === 'account') {
    params.accountEmail = searchValue.value
  }

  if (params.searchType === 'name') {
    params.name = searchValue.value
  }

  if (params.searchType === 'subject') {
    params.subject = searchValue.value
  }

  if (params.searchType === 'content') {
    params.searchText = searchValue.value
  }

  sysEmailScroll.value.refreshList();
}

function changeTimeSort() {
  params.timeSort = params.timeSort ? 0 : 1
  search()
}

function typeSelectChange() {
  search()
}

function jumpContent(email) {
  emailStore.contentData.email = email
  emailStore.contentData.delType = 'physics'
  emailStore.contentData.showStar = false
  emailStore.contentData.showReply = false
  router.push({name: 'content'})
}


function getEmailList(emailId, size, withTotal = 1, options) {
  return allEmailList({
    emailId,
    size,
    withTotal,
    withLatest: options?.withLatest ?? 1,
    ...params
  }, options)
}

// 组件卸载(如登出)时终止轮询循环，避免重复登录后累积多个常驻循环
const latestTask = createActiveTask(latest)
onActivated(() => latestTask.activate())
onDeactivated(() => latestTask.deactivate())
onUnmounted(() => {
  latestTask.deactivate()
})

// 没有新邮件时逐步放慢轮询；用户操作、切回或聚焦页面、收到新邮件时立即恢复设置的间隔
async function latest(signal) {
  const backoff = createPollBackoff()
  const stopTracking = trackUserActivity(() => backoff.activity())
  try {
    await pollLatest(signal, backoff)
  } finally {
    stopTracking()
  }
}

async function pollLatest(signal, backoff) {

  while (!signal.aborted) {

    let autoRefresh = settingStore.settings.autoRefresh;

    //自动刷新关闭时拉长空转间隔
    if (!await waitUntilVisible(signal)) return
    if (!await backoff.wait(autoRefresh > 1 ? autoRefresh * 1000 : 30000, signal)) return

    //页面在后台时暂停轮询
    if (!await waitUntilVisible(signal)) return

    if (signal.aborted) {
      return;
    }

    const cursor = sysEmailScroll.value.latestEmail
    const latestId = cursor?.emailId

    if (autoRefresh < 2) {
      continue
    }

    if (!latestId && latestId !== 0) {
      continue
    }

    if (route.name !== 'all-email') {
      continue
    }


    if (params.type !== 'receive' || params.name || params.subject || params.userEmail || params.accountEmail || params.searchText) {
      continue
    }

    try {

      const curTimeSort = params.timeSort
      let list = await allEmailLatest(latestId, {signal})
      backoff.settle(list.length)

      if (list.length === 0) {
        continue
      }

      if (params.type !== 'receive') {
        continue
      }

      // 确保回来之后条件没变
      if (signal.aborted || sysEmailScroll.value.latestEmail !== cursor || params.timeSort !== curTimeSort) {
        continue
      }

      for (let email of list) {

        sysEmailScroll.value.addItem(email)

      }

    } catch (e) {
      if (signal.aborted) return
      backoff.settle(0)
      if (e.code === 401 || e.code === 403) {
        settingStore.settings.autoRefresh = 0;
      }
      console.error(e)
    }

  }
}

</script>
<style>

/* 手机端范围选择器：双月面板从左右并排改为上下堆叠，
   避免窄屏下两个面板互相挤压、表头错位遮挡 */
@media (max-width: 767px) {
  .my-date-picker .el-picker-panel__body {
    display: flex;
    flex-direction: column;
    min-width: 0 !important;
  }

  .my-date-picker .el-date-range-picker {
    width: min(322px, calc(100vw - 40px)) !important;
  }

  .my-date-picker .el-date-range-picker__content {
    width: 100% !important;
    float: none !important;
  }

  .my-date-picker .el-date-range-picker__content.is-left {
    border-right: 0 !important;
    border-bottom: 1px solid var(--el-border-color-light);
  }
}

</style>
<style scoped lang="scss">
.email-list-box {
  height: 100%;
  width: 100%;
  overflow: hidden;
}


.mail-search-field {
  display: flex;
  align-items: center;
  min-width: 0;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px var(--el-border-color);
  transition: box-shadow var(--transition-fast);

  &:focus-within {
    box-shadow: inset 0 0 0 1px var(--el-color-primary), 0 0 0 3px var(--el-color-primary-light-9);
  }

  .search-kind-select { flex: 0 0 116px; }
  .search-input { min-width: 0; flex: 1; height: 38px; }
  .search-kind-select :deep(.el-select__wrapper),
  .search-input :deep(.el-input__wrapper) {
    background: transparent;
    box-shadow: none;
    font-size: 14px;
  }
  .search-kind-select :deep(.el-select__wrapper) {
    gap: 6px;
    padding-inline: 12px;
    border-radius: 8px 0 0 8px;
    &:hover { background: var(--light-fill); }
  }
  .search-input::before { content: ''; height: 18px; margin: auto 0; border-left: 1px solid var(--el-border-color); }
}

.search-submit, .time-order {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 5px;
  color: var(--regular-text-color);
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: color var(--transition-fast), background-color var(--transition-fast);
  &:hover { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
}
.search-submit { width: 34px; height: 32px; margin-right: 4px; color: var(--el-color-primary); }
.time-order { justify-self: end; padding: 0 4px; margin-right: -4px; min-height: 32px; font: inherit; }
.status-select { width: 128px; }
.status-select :deep(.el-select__wrapper) { min-height: 38px; }

@container (max-width: 599px) {
  .mail-search-field { grid-area: filters; margin-left: 9px; }
  .mail-search-field .search-kind-select { flex-basis: 98px; }
  .status-select { grid-area: status; width: 100%; }
}
@media (pointer: coarse) {
  .mail-search-field .search-input, .status-select :deep(.el-select__wrapper) { min-height: 44px; }
  .search-submit { width: 40px; height: 40px; }
}

.clear-email {
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.clear-button {
  display: flex;
  align-items: center;
  gap: 15px;

  .el-button {
    width: 100%;
  }
}

.clear-email :deep(.el-select__wrapper) {
  padding: 2px 10px;
  min-height: 36px;
}

:deep(.el-date-editor.el-input__wrapper) {
  width: 303px;
}
</style>
