<template>
  <div class="box">
    <div class="header-actions">
      <button type="button" class="icon-button" :aria-label="$t('back')" :title="$t('back')" @click="handleBack">
        <Icon aria-hidden="true" icon="material-symbols-light:arrow-back-ios-new" width="20" height="20"/>
      </button>
      <button v-perm="emailStore.contentData.delType === 'physics' ? 'all-email:delete' : 'email:delete'" type="button" class="icon-button" :disabled="deleting || !detailReady" :aria-label="$t('delete')" :title="$t('delete')" @click="handleDelete">
        <Icon aria-hidden="true" icon="uiw:delete" width="16" height="16"/>
      </button>
      <span class="star" v-if="emailStore.contentData.showStar">
        <button type="button" class="icon-button" :disabled="!detailReady" :aria-pressed="!!email.isStar" :aria-label="$t('star')" :title="$t('star')" @click="changeStar">
          <Icon aria-hidden="true" v-if="email.isStar" icon="fluent-color:star-16" width="20" height="20"/>
          <Icon aria-hidden="true" v-else icon="solar:star-line-duotone" width="18" height="18"/>
        </button>
      </span>
      <button type="button" class="icon-button" v-if="emailStore.contentData.showReply" v-perm="'email:send'" :aria-label="$t('reply')" :title="$t('reply')" @click="openReply">
        <Icon aria-hidden="true" icon="la:reply" width="21" height="21"/>
      </button>
      <button type="button" class="icon-button" v-if="emailStore.contentData.showReply" v-perm="'email:send'" :aria-label="$t('forward')" :title="$t('forward')" @click="openForward">
        <Icon aria-hidden="true" icon="iconoir:arrow-up-right" width="20" height="20"/>
      </button>
    </div>
    <el-empty v-if="detailFailed" :description="$t('ux.messageLoadFailed')">
      <el-button type="primary" @click="loadDetail">{{ $t('retry') }}</el-button>
    </el-empty>
    <el-scrollbar v-else class="scrollbar" :aria-busy="!detailReady">
      <div class="container">
        <div class="email-title">
          {{ email.subject || (detailReady ? $t('noSubject') : '') }}
        </div>
        <div class="content">
          <div class="email-info" v-if="email.sendEmail || detailReady">
            <div>
              <div class="send"><span class="send-source">{{$t('from')}}</span>
                <div class="send-name">
                  <span class="send-name-title">{{ email.name }}</span>
                  <span><{{ email.sendEmail }}></span>
                </div>
              </div>
              <div class="receive"><span class="source">{{$t('recipient')}}</span><span class="receive-email">{{  formateReceive(email.recipient) }}</span></div>
              <div class="date">
                <div v-if="email.createTime">{{ formatDetailDate(email.createTime) }}</div>
              </div>
            </div>
            <el-alert v-if="email.status === 3" :closable="false" :title="toMessage(email.message)" class="email-msg" type="error" show-icon />
            <el-alert v-if="email.status === 4" :closable="false" :title="$t('complained')" class="email-msg" type="warning" show-icon />
            <el-alert v-if="email.status === 5" :closable="false" :title="$t('delayed')" class="email-msg" type="warning" show-icon />
          </div>
          <el-skeleton v-if="!detailReady" animated :rows="4" />
          <el-scrollbar v-else class="htm-scrollbar" :class="email.attList.length === 0 ? 'bottom-distance' : ''">
            <ShadowHtml class="shadow-html" :html="email.content" :email-id="email.emailId" :scope="emailStore.contentData.delType === 'physics' ? 'all' : 'user'" v-if="email.content" />
            <pre v-else class="email-text" >{{email.text}}</pre>
          </el-scrollbar>
          <div class="att" v-if="email.attList.length > 0">
            <div class="att-title">
              <span>{{$t('attachments')}}</span>
              <span>{{$t('attCount',{total: email.attList.length})}}</span>
            </div>
            <div class="att-box">

              <div class="att-item" v-for="att in email.attList" :key="att.attId">
                <button type="button" class="att-icon attachment-button" :disabled="!isImage(att.filename)" :aria-label="$t('preview') + ': ' + att.filename" @click="showImage(att)">
                  <Icon v-bind="getIconByName(att.filename)" />
                </button>
                <button type="button" class="att-name attachment-button" :disabled="!isImage(att.filename)" :aria-label="$t('preview') + ': ' + att.filename" @click="showImage(att)">
                  {{ att.filename }}
                </button>
                <div class="att-size">{{ formatBytes(att.size) }}</div>
                <div class="opt-icon att-icon">
                  <button v-if="isImage(att.filename)" type="button" class="attachment-button" :aria-label="$t('preview') + ': ' + att.filename" :title="$t('preview')" @click="showImage(att)">
                    <Icon aria-hidden="true" icon="hugeicons:view" width="22" height="22"/>
                  </button>
                  <button type="button" class="attachment-button" :aria-label="$t('download') + ': ' + att.filename" :title="$t('download')" @click="downloadAttachment(att)">
                    <Icon aria-hidden="true" icon="system-uicons:push-down" width="22" height="22"/>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-scrollbar>
    <el-image-viewer
        v-if="showPreview"
        :url-list="srcList"
        show-progress
        @close="showPreview = false; clearPreviewUrls()"
    />
  </div>
</template>
<script setup>
import ShadowHtml from '@/components/shadow-html/index.vue'
import {reactive, ref, watch, onMounted, onUnmounted} from "vue";
import {useRouter} from 'vue-router'
import {ElMessage, ElMessageBox} from 'element-plus'
import {emailDelete, emailDetail, emailRead} from "@/request/email.js";
import {Icon} from "@iconify/vue/offline";
import {useEmailStore} from "@/store/email.js";
import {useAccountStore} from "@/store/account.js";
import {formatDetailDate} from "@/utils/day.js";
import {starAdd, starCancel} from "@/request/star.js";
import {getExtName, formatBytes} from "@/utils/file-utils.js";
import {getIconByName} from "@/utils/icon-utils.js";
import {allEmailDelete, allEmailDetail} from "@/request/all-email.js";
import {useUiStore} from "@/store/ui.js";
import {useI18n} from "vue-i18n";
import {EmailUnreadEnum} from "@/enums/email-enum.js";
import {getSessionGeneration} from "@/session/auth-session.js";
import {
  invalidateEmailDetails,
  loadEmailDetail
} from "@/components/email-scroll/email-detail-session.js";
import {
  createEmailDetailView,
  synchronizeEmailReadState,
  toLiteEmailListItem
} from "@/components/email-scroll/email-detail-view.js";

const uiStore = useUiStore();
const accountStore = useAccountStore();
const emailStore = useEmailStore();
const router = useRouter()
const sourceEmail = emailStore.contentData.email
const email = reactive(createEmailDetailView({ attList: [], recipient: '[]', ...sourceEmail }))
const shouldMarkAsRead = emailStore.contentData.showUnread
    && email.unread === EmailUnreadEnum.UNREAD
const showPreview = ref(false)
const srcList = reactive([])
const detailReady = ref(false)
const detailFailed = ref(false)
const deleting = ref(false)
const generation = getSessionGeneration()
let active = true
let detailPromise = null
let previewObjectUrls = []

const { t } = useI18n()
watch(() => accountStore.currentAccountId, () => {
  handleBack()
})

onMounted(() => {
  if (!email.emailId) router.replace({name: 'email'})
  else loadDetail()
})

onUnmounted(() => {
  active = false
  emailStore.contentData.showUnread = false;
  clearPreviewUrls();
})

async function openReply() {
  if (await loadDetail() && active) uiStore.writerRef?.openReply(email)
}

async function openForward() {
  if (await loadDetail() && active) uiStore.writerRef?.openForward(email)
}

async function loadDetail() {
  if (!email.emailId) {
    return;
  }
  if (detailPromise) {
    return detailPromise;
  }

  detailFailed.value = false
  detailPromise = (async () => {
    const physics = emailStore.contentData.delType === 'physics'
    const detail = await loadEmailDetail({
      accountId: accountStore.currentAccountId,
      sessionGeneration: getSessionGeneration(),
      emailId: email.emailId,
      scope: physics ? 'physics' : 'logic',
      load: signal => physics
          ? allEmailDetail(email.emailId, { signal })
          : emailDetail(email.emailId, { signal })
    });

    if (!active || generation !== getSessionGeneration()) return false
    if (!detail) throw new Error('Detail unavailable')
    Object.assign(email, detail)
    detailReady.value = true
    if (shouldMarkAsRead) {
      emailRead([email.emailId]).then(() => {
        if (generation !== getSessionGeneration()) return
        synchronizeEmailReadState({source: sourceEmail, view: email, detail, readValue: EmailUnreadEnum.READ})
        emailStore.emailScroll?.localRead([email.emailId])
      }).catch(() => {}) // Keep unread on failure; Axios shows the error.
    }
    return true
  })().catch(() => {
    detailFailed.value = true
    detailPromise = null;
    return false
  });

  return detailPromise;
}

function toMessage(message) {
  if (!message) return '';
  try { return JSON.parse(message).message || String(message); } catch { return String(message); }
}

async function showImage(att) {
  if (!isImage(att.filename)) return;
  try {
    const url = await fetchAttachmentObjectUrl(att)
    if (!active) return clearPreviewUrls()
    srcList.length = 0
    srcList.push(url)
    showPreview.value = true
  } catch (e) {
    ElMessage({
      message: e.message || t('reqFailErrorMsg'),
      type: 'error',
      plain: true,
      grouping: true,
      repeatNum: -4
    })
  }
}

async function downloadAttachment(att) {
  try {
    const blob = await fetchAttachmentBlob(att)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = att.filename || 'attachment'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  } catch (e) {
    ElMessage({
      message: e.message || t('reqFailErrorMsg'),
      type: 'error',
      plain: true,
      grouping: true,
      repeatNum: -4
    })
  }
}

async function fetchAttachmentObjectUrl(att) {
  const blob = await fetchAttachmentBlob(att)
  clearPreviewUrls()
  const url = URL.createObjectURL(blob)
  previewObjectUrls.push(url)
  return url
}

async function fetchAttachmentBlob(att) {
  const response = await fetch(attachmentDownloadUrl(att.attId), {
    headers: {
      Authorization: `${localStorage.getItem('token') || ''}`
    }
  })

  if (!response.ok) {
    throw new Error(await response.text() || t('reqFailErrorMsg'))
  }

  const contentType = response.headers.get('Content-Type') || ''
  const hasDownloadHeader = !!response.headers.get('Content-Disposition')
  if (contentType.includes('application/json') && !hasDownloadHeader) {
    const data = await response.clone().json().catch(() => null)
    if (data?.code && data.code !== 200) {
      throw new Error(data.message || t('reqFailErrorMsg'))
    }
  }

  return response.blob()
}

function attachmentDownloadUrl(attId) {
  const path = emailStore.contentData.delType === 'physics'
      ? '/allEmail/attachment/download'
      : '/email/attachment/download'
  const baseUrl = (import.meta.env.VITE_BASE_URL || '/api').replace(/\/$/, '')
  return `${baseUrl}${path}?attId=${encodeURIComponent(attId)}`
}

function clearPreviewUrls() {
  previewObjectUrls.forEach(url => URL.revokeObjectURL(url))
  previewObjectUrls = []
}

function isImage(filename) {
  return ['png', 'jpg', 'jpeg', 'bmp', 'gif','jfif'].includes(getExtName(filename))
}

function formateReceive(recipient) {
  try {
    const list = typeof recipient === 'string' ? JSON.parse(recipient) : recipient;
    return Array.isArray(list) ? list.map(item => item?.address || '').filter(Boolean).join(', ') : '';
  } catch { return ''; }
}

function changeStar() {
  if (email.isStar) {
    email.isStar = 0;
    starCancel(email.emailId).then(() => {
      email.isStar = 0;
      sourceEmail.isStar = 0;
      invalidateEmailDetails({ emailIds: [email.emailId] })
      emailStore.cancelStarEmailId = email.emailId
      setTimeout(() => emailStore.cancelStarEmailId = 0)
      emailStore.starScroll?.deleteEmail([email.emailId])
    }).catch((e) => {
      console.error(e)
      email.isStar = 1;
    })
  } else {
    email.isStar = 1;
    starAdd(email.emailId).then(() => {
      email.isStar = 1;
      sourceEmail.isStar = 1;
      invalidateEmailDetails({ emailIds: [email.emailId] })
      emailStore.addStarEmailId = email.emailId
      setTimeout(() => emailStore.addStarEmailId = 0)
      emailStore.starScroll?.addItem(toLiteEmailListItem(sourceEmail, {isStar: 1}))
    }).catch((e) => {
      console.error(e)
      email.isStar = 0;
    })
  }
}

const handleBack = () => {
  if (window.history.state?.back) router.back()
  else router.replace({name: 'email'})
}

async function handleDelete() {
  if (deleting.value) return
  deleting.value = true
  try {
    await ElMessageBox.confirm(t('delEmailConfirm'), {
      confirmButtonText: t('confirm'),
      cancelButtonText: t('cancel'),
      type: 'warning'
    })
    if (!active || generation !== getSessionGeneration()) return
    const remove = emailStore.contentData.delType === 'physics' ? allEmailDelete : emailDelete
    await remove(email.emailId)
    if (generation !== getSessionGeneration()) return
    invalidateEmailDetails({ emailIds: [email.emailId] })
    emailStore.deleteIds = [email.emailId]
    ElMessage({message: t('delSuccessMsg'), type: 'success', plain: true})
    if (active) handleBack()
  } catch {
    // A dismissed confirmation or a failed request leaves the message open.
  } finally {
    deleting.value = false
  }
}
</script>
<style scoped lang="scss">
.box {
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.header-actions {
  padding: 8px 14px;
  display: flex;
  align-items: center;
  gap: 6px;
  > :first-child { margin-right: 12px; }
  box-shadow: var(--header-actions-border);
  font-size: 18px;
  .star {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 21px;
  }
}

.icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  color: inherit;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: color var(--transition-fast), background-color var(--transition-fast), transform var(--transition-fast);

  &:hover { color: var(--el-color-primary); background: var(--light-fill); }
  &:disabled { cursor: default; opacity: .5; }
  &:active { transform: translateY(1px); }
}

.attachment-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  min-height: 36px;
  padding: 0;
  border-radius: var(--radius-sm);
  color: inherit;
  cursor: pointer;

  &:hover:not(:disabled) { color: var(--el-color-primary); background: var(--light-fill); }
  &:disabled { cursor: default; opacity: .72; }
}


.scrollbar {
  flex: 1;
  min-height: 0;
  width: 100%;
}

.container {
  font-size: 14px;
  max-width: 980px;
  margin: 0 auto;
  padding: 28px 36px;
  overflow-wrap: anywhere;
  @media (max-width: 1023px) {
    padding-left: 15px;
    padding-right: 15px;
  }

  .email-title {
    font-size: 22px;
    font-weight: 650;
    margin-bottom: 18px;
    @media (max-width: 767px) { font-size: 19px; }
  }

  .htm-scrollbar {
  }

  .content {
    display: flex;
    flex-direction: column;

    .att {
      margin-top: 30px;
      margin-bottom: 30px;
      border: 1px solid var(--light-border-color);
      padding: 14px;
      border-radius: 6px;
      width: min(628px, 100%);
      .att-box {
        min-width: 0;
        width: 100%;
        display: grid;
        gap: 12px;
        grid-template-rows: 1fr;
      }

      .att-title {
        margin-bottom: 8px;
        display: flex;
        justify-content: space-between;
        span:first-child {
          font-weight: bold;
        }
      }

      .att-item {
        div {
          align-self: center;
        }
        background: var(--light-fill);
        padding: 5px 7px;
        border-radius: 4px;
        align-self: start;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto auto;
        @media (max-width: 600px) {
          grid-template-columns: auto minmax(0, 1fr) auto;
          .att-icon { grid-row: 1 / span 2; }
          .att-name { min-height: 24px; }
          .att-size { grid-area: 2 / 2; font-size: 12px; padding-left: 8px; }
          .opt-icon { grid-column: 3; gap: 0; padding: 0; }
        }
        .att-icon {
          display: grid;
        }

        .att-size {
          color: var(--secondary-text-color);
        }

        .att-name {
          display: block;
          min-width: 0;
          margin-left: 8px;
          margin-right: 8px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          word-break: break-all;
          text-align: left;
          font: inherit;
        }

        .att-image {
          width: 60px;
          height: 60px;
          object-fit: contain;
        }

        .opt-icon {
          padding-left: 10px;
          color: var(--secondary-text-color);
          align-items: center;
          display: flex;
          gap: 8px;
          cursor: pointer;
          a {
            color: var(--secondary-text-color);
            align-items: center;
            display: flex;
          }
        }
      }
    }

    .email-info {

      border-bottom: 1px solid var(--light-border-color);
      margin-bottom: 20px;
      padding-bottom: 14px;
      font-size: 13px;
      @media (max-width: 1024px) {
        margin-bottom: 15px;
      }
      .date {
        color: var(--secondary-text-color);
        margin-bottom: 6px;
      }

      .email-msg {
        max-width: 400px;
        width: fit-content;
        margin-bottom: 15px;
      }

      .send {
        display: flex;
        margin-bottom: 6px;

        .send-name {
          min-width: 0;
          color: var(--regular-text-color);
          display: flex;
          flex-wrap: wrap;
        }

        .send-name-title {
          font-weight: 600;
          color: var(--el-text-color-primary);
          padding-right: 5px;
        }
      }

      .receive {
        margin-bottom: 6px;
        display: flex;
        .receive-email {
          max-width: 700px;
          word-break: break-word;
        }
        span:nth-child(2) {
          color: var(--regular-text-color);
        }
      }

      .send-source {
        white-space: nowrap;
        font-weight: bold;
        padding-right: 10px;
      }

      .source {
        white-space: nowrap;
        font-weight: bold;
        padding-right: 10px;
      }
    }
  }
}

.shadow-html::after  {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--message-block-color); /* 半透明黑色蒙层 */
  pointer-events: none; /* 不影响点击 */
}

.email-text {
  font-family: inherit;
  font-size: 15px;
  line-height: 1.85;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
}

.bottom-distance {
  margin-bottom: 30px;
}


</style>
