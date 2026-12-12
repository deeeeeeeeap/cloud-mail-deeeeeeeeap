<template>
  <el-container class="layout">
    <el-aside
        id="app-navigation"
        class="aside"
        @keydown.esc="closeNavigation"
        :inert="!uiStore.asideShow"
        :class="{ 'is-collapsed': !uiStore.asideShow }">
      <Aside />
    </el-aside>
    <div class="navigation-overlay"
        :class="{ 'is-open': uiStore.asideShow && isMobile }"
        @click="closeNavigation"
    ></div>
    <el-container class="main-container" :inert="isMobile && uiStore.asideShow">
      <el-main>
        <el-header>
            <Header />
        </el-header>
        <Main />
      </el-main>
    </el-container>
  </el-container>
  <component :is="WriterComponent" v-if="writerMounted && WriterComponent" ref="writerRef" />
</template>

<script setup>
import Aside from '@/layout/aside/index.vue'
import Header from '@/layout/header/index.vue'
import Main from '@/layout/main/index.vue'
import { ref, onMounted, onBeforeUnmount, nextTick, shallowRef } from 'vue'
import {useUiStore} from "@/store/ui.js";
import {createWriterIntentLoader} from '@/layout/writer-intent-loader.js'
import {getSessionGeneration} from '@/session/auth-session.js'
import {createBreakpointTransition} from '@/layout/responsive-navigation.js'

const uiStore = useUiStore();
const WriterComponent = shallowRef(null)
const writerMounted = ref(false)
const writerRef = ref(null)
const isMobile = ref(window.innerWidth < 1025)
function closeNavigation() {
  uiStore.asideShow = false
  nextTick(() => document.querySelector('.menu-toggle')?.focus())
}
const writerIntentLoader = createWriterIntentLoader({
  loadShell: () => import('@/layout/write/index.vue').then(module => {
    WriterComponent.value = module.default
    return module.default
  }),
  loadEditor: () => import('@/components/tiny-editor/loader.js')
    .then(module => module.loadTinyMCE())
})

const writerApi = {
  preload: () => writerIntentLoader.preload(),
  open: (...args) => callWriter('open', ...args),
  openReply: (...args) => callWriter('openReply', ...args),
  openForward: (...args) => callWriter('openForward', ...args),
  openDraft: (...args) => callWriter('openDraft', ...args),
  hasUnsavedContent: () => Boolean(writerRef.value?.hasUnsavedContent?.())
}

const applyLayoutMode = createBreakpointTransition(mobile => {
  isMobile.value = mobile
  uiStore.asideShow = !mobile
})
const handleResize = () => applyLayoutMode(window.innerWidth)

async function loadWriter() {
  if (!WriterComponent.value) {
    await writerIntentLoader.loadShell()
  }

  writerMounted.value = true
  await nextTick()
  return writerRef.value
}

async function callWriter(method, ...args) {
  const generation = getSessionGeneration()
  writerIntentLoader.loadEditor().catch(() => {})
  const writer = await loadWriter()
  if (generation !== getSessionGeneration()) return null
  writer?.[method]?.(...args)
}

onMounted(() => {
  uiStore.writerRef = writerApi

  window.addEventListener('resize', handleResize)
  handleResize()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
})
</script>

<style lang="scss" scoped>
.el-aside {
  --rail-width: 216px;
  width: var(--rail-width);
  flex: 0 0 var(--rail-width);
  z-index: 101;
  background: var(--aside-background);
  // Keep the rail full-sized while the same flex layout moves both edges.
  transition: margin-left var(--panel-slide);
  &.is-collapsed { margin-left: calc(-1 * var(--rail-width)); }
  @media (max-width: 1024px) {
    position: fixed;
    inset: 0 auto 0 0;
    transition: transform var(--panel-slide);
    &.is-collapsed {
      margin-left: 0;
      transform: translateX(-100%);
    }
  }
}

.layout {
  background: var(--aside-background);
  height: 100%;
  position: fixed;
  width: 100%;
  top: 0;
  left: 0;
  overflow: hidden;
}

.main-container {
  min-width: 0;
  height: 100%;
  background: var(--el-bg-color);
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
}

.el-main {
  padding: 0;
  min-width: 0;
  overflow: hidden;
}

.el-header {
  --el-header-height: var(--header-height);
  background: var(--el-bg-color);
  border-bottom: solid 1px var(--el-border-color-light);
  padding: 0;
}

.navigation-overlay {
  position: fixed;
  inset: 0;
  background: rgb(13 25 46 / 42%);
  z-index: 100;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--panel-slide);
  &.is-open { pointer-events: auto; opacity: 1; }
}
</style>
