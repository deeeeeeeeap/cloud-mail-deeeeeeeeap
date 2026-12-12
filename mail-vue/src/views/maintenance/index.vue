<template>
  <div v-if="loading && first" class="maintenance-loading"><Loading/></div>
  <el-scrollbar v-else class="scrollbar">
    <div class="maintenance" :aria-busy="loading || !!repairing">
      <section class="health-panel">
        <div class="maintenance-heading">
          <div class="health-heading">
            <h2>{{ $t('healthIssues') }}</h2>
            <span v-if="health.checks" class="health-summary" role="status">
              {{ $t('healthSummary', {passed: healthyCount, total: health.checks.length}) }}
            </span>
          </div>
          <el-button type="primary" text :loading="loading" :disabled="!!repairing" @click="refresh">
            <Icon v-if="!loading" icon="ion:reload" width="16" height="16" aria-hidden="true"/>
            {{ $t('setupRefreshStatus') }}
          </el-button>
        </div>
        <el-alert v-if="loadFailed" :title="$t('listLoadFailed')" type="error" :closable="false" show-icon/>
        <div v-if="health.checks" class="health-meter" aria-hidden="true">
          <span v-for="check in orderedChecks" :key="check.key" :class="{'is-failed': !check.ok}"></span>
        </div>
        <ul v-if="health.checks" class="health-checks">
          <li v-for="check in orderedChecks" :key="check.key" class="health-check" :class="{ 'needs-attention-row': !check.ok }">
            <div class="check-heading">
              <h3>{{ checkTitles[check.key] ? $t(checkTitles[check.key]) : check.key }}</h3>
              <span v-if="check.configured === false" class="check-status">{{ $t('setupMissing') }} ({{ $t('optional') }})</span>
              <span v-else class="check-status" :class="check.ok ? 'is-ok' : 'needs-attention'">
                <Icon :icon="check.ok ? 'cloud-mail:check' : 'fe:warning'" width="16" height="16" aria-hidden="true"/>
                {{ check.ok ? $t('normal') : $t('warning') }}
              </span>
            </div>
            <p v-if="!check.ok">{{ checkMessage(check) }}</p>
          </li>
        </ul>
        <details v-if="health.details" class="diagnostics">
          <summary>
            <Icon icon="cloud-mail:chart" width="18" height="18" aria-hidden="true"/>
            {{ $t('diagnosticDetails') }}
            <DropdownChevron class="diagnostic-chevron"/>
          </summary>
          <dl class="diagnostic-grid">
            <div><dt>{{ $t('diagnosticEmailTotal') }}</dt><dd>{{ health.details.emailTotal ?? '—' }}</dd></div>
            <div><dt>{{ $t('diagnosticSearchRows') }}</dt><dd>{{ health.details.emailSearchRows ?? '—' }}</dd></div>
            <div><dt>{{ $t('diagnosticAttempts') }}</dt><dd>{{ health.details.deliveryAttempts?.total ?? '—' }}</dd></div>
            <div><dt>{{ $t('diagnosticUnknown') }}</dt><dd>{{ health.details.deliveryAttempts?.counts?.UNKNOWN ?? '—' }}</dd></div>
            <div><dt>{{ $t('diagnosticPending') }}</dt><dd>{{ health.details.deliveryAttempts?.counts?.PENDING_ACK ?? '—' }}</dd></div>
            <div><dt>{{ $t('diagnosticDuration') }}</dt><dd>{{ health.details.durationMs ?? '—' }} ms</dd></div>
            <div><dt>{{ $t('diagnosticIndex') }}</dt><dd>{{ health.details.usesIndex == null ? '—' : health.details.usesIndex ? $t('yes') : $t('no') }}</dd></div>
            <div><dt>{{ $t('diagnosticColumns') }}</dt><dd>{{ joinList(health.details.missingColumns ?? health.details.missingEmailColumns) }}</dd></div>
            <div><dt>{{ $t('diagnosticIndexes') }}</dt><dd>{{ joinList([...(health.details.missingIndexes || []), ...(health.details.missingSearchIndexes || [])]) }}</dd></div>
          </dl>
          <pre v-if="health.details.queryPlan" class="query-plan">{{ health.details.queryPlan }}</pre>
        </details>
      </section>

      <div class="maintenance-actions">
        <el-alert v-if="failedAction" :title="actionLabel(failedAction) + ': ' + $t('reqFailErrorMsg')" type="error" :closable="false" show-icon/>
        <div v-else-if="health.lastAction && !repairing && !loadFailed" class="action-result" :class="{'has-warning': repairWarning}" role="status">
          <Icon :icon="repairWarning ? 'fe:warning' : 'cloud-mail:check'" width="18" height="18" aria-hidden="true"/>
          {{ repairMessage }}
        </div>
        <section v-for="group in actionGroups" :key="group.title" class="action-panel">
          <span class="action-mark"><Icon :icon="group.icon" width="22" height="22" aria-hidden="true"/></span>
          <h2>{{ $t(group.title) }}</h2>
          <p class="panel-desc">{{ $t(group.description) }}</p>
          <div v-if="canRepair" class="repair-actions">
            <el-button v-for="[action, label] in group.actions" :key="action"
                :loading="repairing === action" :disabled="loading || (!!repairing && repairing !== action)"
                :type="action === 'codes-clear-stale' ? 'danger' : failedCheck(action) ? 'primary' : ''" plain @click="repair(action)">
              {{ $t(label) }}
            </el-button>
          </div>
          <p v-else class="panel-desc">{{ $t('unauthorized') }}</p>
        </section>

        <section v-if="canRepair" class="manual-panel">
          <button
            id="manual-delivery-toggle"
            class="manual-summary"
            type="button"
            :aria-expanded="manualOpen"
            aria-controls="manual-delivery-content"
            @click="manualOpen = !manualOpen"
          >
            <span class="manual-summary-leading">
              <span class="manual-summary-mark"><Icon icon="cloud-mail:send" width="18" height="18"/></span>
              <span class="manual-summary-label">{{ $t('manualDelivery') }}</span>
              <span v-if="unknownCount != null" class="unknown-count">{{ unknownCount }}</span>
            </span>
            <DropdownChevron class="manual-chevron" :expanded="manualOpen"/>
          </button>
          <div id="manual-delivery-content" class="manual-panel-body" :class="{'is-open': manualOpen}" :inert="!manualOpen" :aria-hidden="!manualOpen">
            <div class="manual-panel-inner">
              <p class="panel-desc">{{ $t('manualDeliveryDesc') }}</p>
              <div class="repair-actions">
                <el-button v-for="[action, label] in manualActions" :key="action" type="danger" plain
                    :loading="repairing === action" :disabled="!unknownCount || loadFailed || loading || (!!repairing && repairing !== action)" @click="repair(action)">
                  {{ $t(label) }}
                </el-button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </el-scrollbar>
</template>

<script setup>
import DropdownChevron from "@/components/dropdown-chevron/index.vue";
import {computed, defineOptions, ref} from "vue";
import {Icon} from '@iconify/vue/offline';
import {ElMessage, ElMessageBox} from "element-plus";
import Loading from "@/components/loading/index.vue";
import {maintenanceHealth, maintenanceRepair} from "@/request/maintenance.js";
import {hasPerm} from "@/perm/perm.js";
import {useI18n} from "vue-i18n";

defineOptions({
  name: 'maintenance'
})

const {t} = useI18n()
const loading = ref(false)
const first = ref(true)
const repairing = ref('')
const failedAction = ref('')
const health = ref({})
const loadFailed = ref(false)
const manualOpen = ref(false)
const canRepair = computed(() => hasPerm('maintenance:repair'))

const healthyCount = computed(() => (health.value.checks || []).filter(check => check.ok).length)
const orderedChecks = computed(() => [...(health.value.checks || [])].sort((a, b) => Number(a.ok) - Number(b.ok)))
const actionGroups = [
  {title: 'safeRepair', icon: 'cloud-mail:tools', description: 'safeRepairDesc', actions: [
    ['schema', 'repairSchema'], ['indexes', 'repairIndexes'], ['search', 'rebuildSearch']
  ]},
  {title: 'deliveryMaintenance', icon: 'cloud-mail:send', description: 'deliveryMaintenanceDesc', actions: [
    ['delivery-reconcile', 'reconcileDelivery'], ['receive-recover', 'recoverReceive']
  ]},
  {title: 'codeMaintenance', icon: 'cloud-mail:code', description: 'codeMaintenanceDesc', actions: [
    ['codes-rescan', 'rescanCodes'], ['codes-clean', 'cleanFalseCodes'], ['codes-clear-stale', 'clearStaleCodes']
  ]}
]
const manualActions = [['delivery-ack-unknown', 'ackUnknownDelivery'], ['delivery-fail-unknown', 'failUnknownDelivery']]
const unknownCount = computed(() => health.value.details?.deliveryAttempts?.counts?.UNKNOWN)
const actionLabels = Object.fromEntries([...actionGroups.flatMap(group => group.actions), ...manualActions])
const actionLabel = action => actionLabels[action] ? t(actionLabels[action]) : action
const repairChecks = {schema: 'schema', indexes: 'indexes', search: 'emailSearch'}
const failedCheck = action => health.value.checks?.find(check => check.key === repairChecks[action] && !check.ok)
const repairWarning = computed(() => failedCheck(health.value.lastAction?.action))
const repairMessage = computed(() => {
  const result = health.value.lastAction
  if (!result) return ''
  const message = repairWarning.value
    ? t('warning') + ': ' + checkMessage(repairWarning.value)
    : actionResultText(result) || t('repairSuccess')
  return actionLabel(result.action) + ': ' + message
})
const checkTitles = {
  d1: 'setupCheckD1', kv: 'setupCheckKv', r2: 'oss', cloudflareEmail: 'cloudflareEmailBinding',
  schema: 'databaseSchema', indexes: 'databaseIndexes', emailSearch: 'searchTable',
  deliveryAttempts: 'deliveryMaintenance', settingCache: 'settingsCache'
}

function checkMessage(check) {
  const details = health.value.details
  if (check.key === 'emailSearch' && details?.emailSearchTable && !details.missingSearchIndexes?.length
      && details.emailTotal !== details.emailSearchRows) {
    return t('diagnosticSearchRows') + ': ' + details.emailSearchRows + ' / ' + t('diagnosticEmailTotal') + ': ' + details.emailTotal
  }
  if (check.key === 'schema' && details?.missingColumns?.length) return t('diagnosticColumns') + ': ' + joinList(details.missingColumns)
  if (check.key === 'indexes' && details?.missingIndexes?.length) return t('diagnosticIndexes') + ': ' + joinList(details.missingIndexes)
  if (check.key === 'emailSearch' && details?.missingSearchIndexes?.length) return t('diagnosticIndexes') + ': ' + joinList(details.missingSearchIndexes)
  if (['d1', 'kv', 'settingCache'].includes(check.key)) return t('setupMissing')
  return check.message
}

async function refresh() {
  if (loading.value || repairing.value) return
  loading.value = true
  loadFailed.value = false
  failedAction.value = ''
  try {
    health.value = await maintenanceHealth()
  } catch {
    loadFailed.value = true
  } finally {
    first.value = false
    loading.value = false
  }
}

async function repair(action) {
  if (repairing.value || loading.value || !canRepair.value) return
  const manual = manualActions.some(([key]) => key === action)
  if (manual && (!unknownCount.value || loadFailed.value)) return
  repairing.value = action
  try {
    const title = actionLabel(action) + (manual ? ' (' + unknownCount.value + ')' : '')
    await ElMessageBox.confirm(repairConfirmText(action), title, {type: 'warning', confirmButtonText: actionLabel(action)})
  } catch {
    repairing.value = ''
    return
  }
  failedAction.value = ''
  try {
    const data = await maintenanceRepair(action)
    if (data && typeof data === 'object') health.value = data
    loadFailed.value = false
    ElMessage({message: repairMessage.value || t('repairSuccess'), type: repairWarning.value ? 'warning' : 'success'})
  } catch {
    failedAction.value = action
  } finally {
    repairing.value = ''
  }
}

function repairConfirmText(action) {
  if (action === 'delivery-ack-unknown' || action === 'delivery-fail-unknown') {
    return t('unknownDeliveryConfirm')
  }
  if (action === 'codes-clear-stale') {
    return t('clearStaleCodesConfirm')
  }
  if (action === 'codes-rescan' || action === 'codes-clean') {
    return t('codeMaintenanceConfirm')
  }
  return t('repairConfirm')
}

function actionResultText(result) {
  if (!result) return ''
  if (result.action === 'codes-clear-stale') {
    return t('clearStaleCodesResult', result)
  }
  if (result.action === 'codes-rescan' || result.action === 'codes-clean') {
    return t('codeMaintenanceResult', result)
  }
  if (result.action === 'delivery-ack-unknown' || result.action === 'delivery-fail-unknown') {
    return t('unknownDeliveryResult', result)
  }
  if (result.action === 'receive-recover') {
    return t('receiveRecoverResult', result)
  }
  if (result.action === 'delivery-reconcile') {
    return t('deliveryReconcileResult', result)
  }
  return ''
}

function joinList(list) {
  return Array.isArray(list) && list.length > 0 ? list.join(', ') : '-'
}

refresh()
</script>

<style scoped lang="scss">
.maintenance-loading { height: 100%; display: grid; place-items: center; }
.scrollbar { height: 100%; background: var(--el-bg-color); container-type: inline-size; }
.maintenance {
  --gutter: clamp(24px, 4cqw, 56px);
  max-width: 1200px;
  margin: 0 auto;
  padding: 36px var(--gutter);
  display: grid;
  grid-template-columns: minmax(280px, 30%) minmax(0, 1fr);
  gap: var(--gutter);
  color: var(--el-text-color-primary);
}
h2 { font-size: 16px; font-weight: 600; line-height: 24px; }
.health-panel { min-width: 0; }
.maintenance-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 16px; }
.health-heading { display: grid; gap: 4px; }
.health-summary { font-size: 13px; color: var(--regular-text-color); font-variant-numeric: tabular-nums; }
.maintenance-heading .el-button { flex-shrink: 0; min-height: 36px; padding: 0 10px; margin-right: -10px; }
.maintenance-heading .el-button :deep(svg) { margin-inline-end: 6px; }
.health-meter { display: flex; gap: 4px; margin: 12px 0; }
.health-meter span { height: 5px; flex: 1; border-radius: 2px; background: var(--el-color-primary); }
.health-meter .is-failed { background: var(--el-color-danger); }
.health-checks { display: grid; list-style: none; padding: 0; margin: 0; }
.health-check { min-width: 0; padding: 11px 0; }
.check-heading { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 10px; }
.check-heading h3 { font-size: 14px; font-weight: 400; overflow-wrap: anywhere; }
.check-status { display: inline-flex; align-items: center; gap: 4px; color: var(--secondary-text-color); font-size: 13px; }
.is-ok { color: var(--el-color-primary); }
.needs-attention, .needs-attention-row h3 { color: var(--el-color-danger); font-weight: 600; }
.health-check p { margin-top: 6px; font-size: 12px; line-height: 1.6; color: var(--regular-text-color); overflow-wrap: anywhere; }
.maintenance-actions { padding-left: var(--gutter); border-left: 1px solid var(--el-border-color-lighter); }
.action-panel {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  gap: 5px 14px;
  padding: 24px 0;
  &:first-child { padding-top: 0; }
  & + & { border-top: 1px solid var(--el-border-color-lighter); }
  > :not(.action-mark) { grid-column: 2; }
}
.action-mark { display: grid; place-items: center; grid-row: 1 / 3; height: 38px; border-radius: 8px; background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.panel-desc { color: var(--regular-text-color); font-size: 13px; line-height: 1.65; }
.repair-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.action-panel .repair-actions { margin-top: 10px; }
.repair-actions .el-button { height: auto; min-height: 36px; max-width: 100%; margin: 0; padding: 8px 12px; white-space: normal; text-align: left; font-size: 13px; line-height: 1.4; overflow-wrap: anywhere; }
.manual-panel { padding: 0; overflow: hidden; background: var(--extra-light-fill); border-radius: 8px; }
.unknown-count { font-variant-numeric: tabular-nums; color: var(--regular-text-color); font-size: 13px; }
.manual-summary { display: flex; align-items: center; justify-content: space-between; width: 100%; gap: 16px; min-height: 68px; padding: 16px 20px; border: 0; color: var(--el-text-color-primary); background: transparent; cursor: pointer; text-align: left; transition: background-color 180ms ease; }
.manual-summary:hover { background: var(--el-fill-color-light); }
.manual-summary:focus-visible { outline: 2px solid var(--el-text-color-secondary); outline-offset: -3px; }
.manual-summary-leading { display: inline-flex; align-items: center; gap: 12px; min-width: 0; }
.manual-summary-mark { display: grid; place-items: center; width: 32px; height: 32px; flex-shrink: 0; border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-md); color: var(--el-text-color-secondary); background: var(--el-fill-color-light); }
.manual-summary-label { font-size: 14px; line-height: 1.5; font-weight: 600; overflow-wrap: anywhere; }
.manual-panel-body { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows 300ms cubic-bezier(.22, .75, .2, 1), opacity 180ms ease; }
.manual-panel-body.is-open { grid-template-rows: 1fr; opacity: 1; }
.manual-panel-inner { min-height: 0; overflow: hidden; padding: 0 20px; transition: padding 300ms cubic-bezier(.22, .75, .2, 1); }
.manual-panel-body.is-open .manual-panel-inner { padding: 0 20px 20px; }
.manual-panel-inner .panel-desc { margin: 0 0 14px; padding-top: 16px; border-top: 1px solid var(--el-border-color-lighter); }
.manual-panel .repair-actions .el-button { min-height: 38px; padding: 9px 14px; }
.diagnostics { margin-top: 12px; border-top: 1px solid var(--el-border-color-lighter); }
.diagnostics summary { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 500; padding: 16px 0; cursor: pointer; }
.diagnostics summary::-webkit-details-marker { display: none; }
.diagnostics summary:hover { color: var(--el-color-primary); }
.diagnostic-chevron { margin-left: auto; }
.diagnostics[open] .diagnostic-chevron { transform: rotate(180deg); }
.diagnostic-grid { display: grid; gap: 10px; font-size: 13px; }
.diagnostic-grid div { display: flex; gap: 12px; justify-content: space-between; }
.diagnostic-grid dt { color: var(--regular-text-color); }
.diagnostic-grid dd { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; text-align: right; }
.query-plan { margin-top: 16px; padding: 12px; border-radius: var(--radius-md); background: var(--extra-light-fill); font-size: 12px; color: var(--regular-text-color); white-space: pre-wrap; overflow-wrap: anywhere; }
.action-result { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-radius: 8px; background: var(--el-color-primary-light-9); color: var(--el-color-primary); font-size: 13px; overflow-wrap: anywhere; }
.action-result svg { flex-shrink: 0; }
.action-result.has-warning { background: var(--el-color-warning-light-9); color: var(--el-color-warning-dark-2); }
@container (max-width: 859px) {
  .maintenance { grid-template-columns: minmax(0, 1fr); padding-block: 24px; gap: 20px; }
  .maintenance-actions { padding-left: 0; border: 0; }
  .health-checks { grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); column-gap: 32px; }
  .health-check { padding: 8px 0; }
  .needs-attention-row { grid-column: 1 / -1; }
}
@container (max-width: 540px) {
  .maintenance { padding: 16px; }
  .action-panel { grid-template-columns: 32px minmax(0, 1fr); gap: 10px; padding: 20px 0; }
  .action-panel h2 { align-self: center; }
  .action-mark { height: 32px; grid-row: 1; }
  .action-panel > .panel-desc, .action-panel > .repair-actions { grid-column: 1 / -1; }
  .action-panel .repair-actions { margin-top: 2px; }
  .repair-actions .el-button, .maintenance-heading .el-button { min-height: 44px; }
  .manual-summary { padding: 14px 16px; }
  .manual-panel-inner { padding: 0 16px; }
  .manual-panel-body.is-open .manual-panel-inner { padding: 0 16px 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .manual-panel,
  .manual-summary,
  .manual-chevron,
  .manual-panel-body,
  .manual-panel-inner { transition-duration: 0.01ms; }
}
</style>
