<template>
  <emailScroll ref="scroll"
               :cancel-success="cancelStar"
               :star-success="addStar"
               :getEmailList="getEmailList"
               :getEmailDetail="emailDetail"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :time-sort="params.timeSort"
               :email-read="emailRead"
               :show-unread="true"
               :unread-only="!!filters.unreadOnly"
               :filtered="!!(filters.q || filters.unreadOnly || filters.hasAttachment)"
               @clear-filters="changeFilters({})"
               actionLeft="4px"
               @jump="jumpContent"
  >
    <template #first>
      <MailboxFilters :filters="filters" @change="changeFilters" />
    </template>
    <template #actions>
      <button type="button" class="icon action-icon" :aria-label="$t('order')" :title="$t('order')" @click="changeTimeSort">
        <Icon :icon="params.timeSort === 0 ? 'material-symbols-light:timer-arrow-down-outline' : 'material-symbols-light:timer-arrow-up-outline'" width="28" height="28"/>
      </button>
    </template>

  </emailScroll>
</template>

<script setup>
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import {useSettingStore} from "@/store/setting.js";
import emailScroll from "@/components/email-scroll/index.vue"
import MailboxFilters from "@/components/email-scroll/mailbox-filters.vue"
import {emailList, emailDelete, emailDetail, emailLatest, emailRead} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {defineOptions, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, watch} from "vue";
import {waitUntilVisible} from "@/utils/time-utils.js";
import {createPollBackoff, trackUserActivity} from "@/utils/poll-backoff.js";
import {createActiveTask} from "@/utils/active-task.js";
import router from "@/router/index.js";
import {Icon} from "@iconify/vue/offline";
import { useRoute } from 'vue-router'

defineOptions({
  name: 'email'
})

const route = useRoute();
const emailStore = useEmailStore();
const accountStore = useAccountStore();
const settingStore = useSettingStore();
const scroll = ref({})
const filters = ref({})
const params = reactive({
  timeSort: 0,
})

onMounted(() => {
  emailStore.emailScroll = scroll;
})

// 组件卸载(如登出)时终止轮询循环，避免重复登录后累积多个常驻循环
const latestTask = createActiveTask(latest)
onActivated(() => latestTask.activate())
onDeactivated(() => latestTask.deactivate())
onUnmounted(() => {
  latestTask.deactivate()
})

watch(() => accountStore.currentAccountId, () => {
  scroll.value.refreshList();
})

function changeFilters(next) {
  filters.value = next
  scroll.value.refreshList()
}

function changeTimeSort() {
  params.timeSort = params.timeSort ? 0 : 1
  scroll.value.refreshList();
}

function jumpContent(email) {
  emailStore.contentData.email = email
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.showUnread = true
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  router.push('/message')
}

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

    if (route.name !== 'email') {
      continue;
    }

    const cursor = scroll.value.latestEmail
    if (cursor && !scroll.value.firstLoad && autoRefresh > 1) {
      try {
        const accountId = accountStore.currentAccountId
        const {allReceive} = cursor
        if (accountId !== cursor.reqAccountId || allReceive !== accountStore.currentAccount.allReceive) continue
        const list = await emailLatest(cursor.emailId, accountId, allReceive, {signal, filters: filters.value})
        // A refresh invalidates the cursor synchronously, even for the same account.
        if (signal.aborted || scroll.value.latestEmail !== cursor
            || accountId !== accountStore.currentAccountId || allReceive !== accountStore.currentAccount.allReceive) continue
        backoff.settle(list.length)
        for (const email of list) {
          email.reqAccountId = accountId
          email.allReceive = allReceive
          scroll.value.addItem(email)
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
}

function addStar(email) {
  emailStore.starScroll?.addItem(email)
}

function cancelStar(email) {
  emailStore.starScroll?.deleteEmail([email.emailId])
}

function getEmailList(emailId, size, withTotal = 1, options) {
  const accountId =  accountStore.currentAccountId;
  const allReceive = accountStore.currentAccount.allReceive;
  return emailList(accountId, allReceive, emailId, params.timeSort, size, 0, withTotal, {...options, filters: filters.value}).then(data => {
    if (data.latestEmail) {
      data.latestEmail.reqAccountId = accountId;
      data.latestEmail.allReceive = allReceive;
    }
    return data;
  })
}

</script>
<style>
.icon {
  cursor: pointer;
}
</style>
