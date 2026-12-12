import {ref} from 'vue'

export function createAdminPage(request) {
  const rows = ref([])
  const total = ref(0)
  const loading = ref(false)
  const failed = ref(false)
  let current

  function reset() {
    current?.abort()
    current = null
    rows.value = []
    total.value = 0
    failed.value = loading.value = false
  }

  async function load(params) {
    current?.abort()
    current = new AbortController()
    const {signal} = current
    const query = {...params}
    loading.value = true
    failed.value = false
    try {
      let page = await request(query, {signal})
      if (signal.aborted) return false
      // A deletion or a saved page number may point beyond the new last page.
      const last = Math.max(1, Math.ceil(page.total / query.size))
      if (query.num > last) {
        query.num = last
        if (page.total > 0) page = await request(query, {signal})
        if (signal.aborted) return false
      }
      params.num = query.num
      rows.value = page.list
      total.value = page.total
      return true
    } catch {
      if (!signal.aborted) {
        // Axios shows the error; never leave destructive actions attached to a stale page.
        rows.value = []
        total.value = 0
        failed.value = true
      }
      return false
    } finally {
      if (!signal.aborted) {
        loading.value = false
        current = null
      }
    }
  }

  return {rows, total, loading, failed, load, reset}
}
