<template>
  <div class="p-4 space-y-4">
    <!-- Header / Controls -->
    <div class="flex flex-wrap items-end gap-3">
      <div>
        <label class="block text-sm font-medium">{{ keyFieldLabel }}</label>
        <input
            v-model="piKey"
            @keyup.enter="run"
            :placeholder="keyFieldPlaceholder"
            class="border rounded px-3 py-2 w-64"
        />
      </div>

      <button
          @click="run"
          class="px-4 py-2 rounded bg-black text-white disabled:opacity-60"
          :disabled="loading"
      >
        {{ loading ? 'Loading…' : 'Fetch effort' }}
      </button>
      <!-- Actions row additions -->
      <button
          v-if="data"
          @click="refresh"
          class="px-3 py-1.5 rounded border text-sm hover:bg-gray-50"
      >
        {{ refreshButtonLabel }}
      </button>

      <!-- Source chip -->
      <div v-if="data?.meta?.source" class="text-xs text-gray-500">
        source: {{ data.meta.source }}
        <span v-if="data.meta.cachedAt">
    ({{ new Date(data.meta.cachedAt).toLocaleString() }})
  </span>
      </div>

      <!-- Live timer chip -->
      <div
          class="ml-auto px-2 py-1 rounded border text-xs tabular-nums min-w-[210px] text-center"
          v-if="loading || data"
      >
        <template v-if="loading">
          Running… {{ prettyElapsed(elapsedMs) }}
        </template>
        <template v-else-if="data">
          Completed in {{ prettyElapsed(data.meta?.durationMs ?? 0) }}
          <span v-if="data?.meta?.nodeCounts" class="text-gray-500">
            · nodes: {{ data.meta.nodeCounts.total }}
          </span>
        </template>
      </div>
    </div>

    <!-- Error -->
    <p v-if="error" class="text-red-600">{{ error }}</p>

    <!-- Result -->
    <div v-if="data" class="space-y-4">
      <!-- Epic / PI header -->
      <div class="flex items-center justify-between">
        <a
            :href="issueUrl(data.piKey)"
            target="_blank"
            rel="noopener"
            class="flex items-center gap-2 group"
        >
          <img
              :src="`/images/${headerIcon}.png`"
              :alt="headerAlt"
              class="w-5 h-5"
          />
          <span class="font-medium group-hover:underline">{{ data.piKey }}</span>
          <span class="text-gray-600">— {{ data.piSummary }}</span>
        </a>

        <div class="text-sm text-gray-500">
          Generated at {{ generatedAt }}
        </div>
      </div>

      <!-- Totals table -->
      <div class="overflow-x-auto rounded border">
        <table class="min-w-[840px] text-sm w-full">
          <colgroup>
            <col />                     <!-- Category -->
            <col style="width: 110px" /><!-- Hours -->
            <col style="width: 110px" /><!-- Days -->
          </colgroup>
          <thead>
          <tr class="bg-gray-50">
            <th class="text-left p-2 border">Category</th>
            <th class="text-right p-2 border">Hours</th>
            <th class="text-right p-2 border">Days</th>
          </tr>
          </thead>
          <tbody>
          <tr v-for="row in rows" :key="row.key">
            <td class="p-2 border">
              <div class="flex items-center gap-2">
                <img
                    :src="`/images/${categoryIcon(row.key)}.png`"
                    alt=""
                    class="w-4 h-4"
                />
                <span>{{ row.label }}</span>
              </div>
            </td>
            <td class="p-2 border text-right tabular-nums">{{ toHours(row.seconds) }}</td>
            <td class="p-2 border text-right tabular-nums">{{ toDays(row.seconds) }}</td>
          </tr>
          <tr class="font-semibold">
            <td class="p-2 border">Total</td>
            <td class="p-2 border text-right tabular-nums">
              {{ toHours(data.totalSeconds) }}
            </td>
            <td class="p-2 border text-right tabular-nums">
              {{ toDays(data.totalSeconds) }}
            </td>
          </tr>
          </tbody>
        </table>
      </div>

      <p class="text-xs text-gray-600">{{ effortFootnote }}</p>

      <!-- Actions -->
      <div class="flex items-center gap-3">
        <button
            class="px-3 py-1.5 rounded border text-sm hover:bg-gray-50"
            @click="detailsOpen = !detailsOpen"
        >
          {{ detailsOpen ? 'Hide details' : 'Show details' }}
        </button>

        <button
            class="px-3 py-1.5 rounded border text-sm hover:bg-gray-50"
            @click="explainOpen = !explainOpen"
        >
          {{ explainOpen ? 'Hide explanation' : 'Show explanation' }}
        </button>

        <div class="text-xs text-gray-500 ml-auto tabular-nums">
          Nodes:
          <span v-if="data.meta?.nodeCounts">
            total {{ data.meta.nodeCounts.total }},
            initiatives {{ data.meta.nodeCounts.initiatives }},
            epics {{ data.meta.nodeCounts.epics }},
            epic-children {{ data.meta.nodeCounts.epicChildren }}
          </span>
        </div>
      </div>

      <!-- Details (lists per bucket) -->
      <div v-if="detailsOpen" class="space-y-3">
        <DetailsSection
            v-for="def in visibleDetailBuckets"
            :key="def.key"
            :title="def.detail!.title"
            :items="detailItemsForBucket(def)"
            :sum-seconds="spendSecondsForBucket(data.spendSeconds, def.key)"
        />
      </div>

      <!-- Explanation text -->
      <div v-if="explainOpen" class="rounded border p-3 space-y-2 bg-white">
        <template v-if="isRedmineMode">
          <h4 class="font-semibold">How we calculate the totals (Easy 8)</h4>
          <p>
            We load logged time from Easy 8 <code>time_entries</code> for the selected
            <strong>Epic</strong> and each <strong>Feature request</strong> child in the
            Portfolio project. Each issue uses its own logged hours only (no roll-up field).
          </p>
          <ul class="list-disc ml-5">
            <li><strong>Epic (own)</strong>: time booked directly on the epic issue.</li>
            <li><strong>Feature request</strong>: time booked on each FR under that epic.</li>
            <li><strong>Tasks / Bugs / …</strong>: shown when execution issues exist under the epic (mock or future delivery linking).</li>
          </ul>
        </template>
        <template v-else>
          <h4 class="font-semibold">How we calculate the totals</h4>
          <p>
            We start from the selected Product Initiative (PI), then include any linked
            Initiatives via <em>drives / is driven by</em> and <em>in development as</em>.
            From these seeds, we traverse children recursively (Advanced Roadmaps
            “Parent Link”, ScriptRunner <code>portfolioChildrenOf</code>, classic
            <code>Epic Link</code>, and <code>parent = KEY</code>).
            We de-duplicate all visited issues by key.
          </p>
          <p><strong>Counting rules:</strong></p>
          <ul class="list-disc ml-5">
            <li><strong>PI (own)</strong>: only the root PI’s <code>timespent</code>.</li>
            <li><strong>Initiatives (own)</strong>: each Initiative’s <code>timespent</code>.</li>
            <li><strong>Epics (own)</strong>: each Epic’s <code>timespent</code>.</li>
            <li>
              <strong>Epic children</strong> (Stories, Improvements, Tasks, Bugs, Incidents, Misc):
              we use each child’s <code>aggregatetimespent</code> (or <code>timespent</code> fallback)
              and bucket by issuetype. Subtasks are never counted directly.
            </li>
            <li>Anything not under an Epic but encountered goes to <strong>Misc</strong> (aggregate).</li>
          </ul>
        </template>
        <p class="text-gray-600 text-sm">
          All summations are in seconds; hours and days are shown for convenience (sec ÷ 3600; sec ÷ 3600 ÷ 8).
        </p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue'
import {processData} from '@/composables/processData'
import type {EffortIncluded, EffortResponse} from '@/classes/businessObjects'
import {Initiative} from "../classes/businessObjects";
import { trackerIssueUrl } from '@/config/env';
import { useTrackerProvider } from '@/composables/useTrackerProvider';
import {
  getEffortBucketDefs,
  getEffortDisplayMode,
  spendSecondsForBucket,
  type EffortBucketDef,
} from '@/constants/effortDisplay';

const props = withDefaults(defineProps<{
  allInitiatives?: Initiative[]
}>(), {
  allInitiatives: () => []
})

const emit = defineEmits<{
  (e: 'update-initiative', initiative: any): void
}>()

const pd = processData()
const { fetchEffort, seedEffortCache } = pd
const { provider, loadTrackerProvider } = useTrackerProvider()

onMounted(() => {
  void loadTrackerProvider()
})

const displayMode = computed(() => getEffortDisplayMode(provider.value))
const isRedmineMode = computed(() => displayMode.value === 'redmine')
const bucketDefs = computed(() => getEffortBucketDefs(displayMode.value))

const keyFieldLabel = computed(() =>
    isRedmineMode.value ? 'Epic ID' : 'Product Initiative Key'
)
const keyFieldPlaceholder = computed(() =>
    isRedmineMode.value ? '11275' : 'DEMO-123'
)
const refreshButtonLabel = computed(() =>
    isRedmineMode.value ? 'Refresh from Easy 8' : 'Refresh from Jira'
)
const headerIcon = computed(() => (isRedmineMode.value ? 'epic' : 'product_initiative'))
const headerAlt = computed(() => (isRedmineMode.value ? 'Epic' : 'Product Initiative'))
const effortFootnote = computed(() =>
    isRedmineMode.value
        ? 'Time is summed from Easy 8 time entries on the epic and its feature requests (own logs per issue).'
        : 'Subtasks are excluded; Epic children use aggregatetimespent. “Epics” / “Initiatives” are own logs only.'
)

const piKey = ref<string>('')
const loading = ref(false)
const error = ref<string | null>(null)
const data = ref<EffortResponse | null>(null)

const detailsOpen = ref(false)
const explainOpen = ref(false)

// Timer
const elapsedMs = ref(0)
let _timer: number | null = null

function startTimer() {
  stopTimer()
  elapsedMs.value = 0
  _timer = window.setInterval(() => {
    elapsedMs.value += 100
  }, 100)
}

function stopTimer() {
  if (_timer != null) {
    clearInterval(_timer)
    _timer = null
  }
}

onBeforeUnmount(stopTimer)

// Generated at label
const generatedAt = computed(() => new Date().toLocaleString())
const toWholeHours = (s: number) => Math.round(s / 3600)

const rows = computed(() => {
  if (!data.value) return []
  const buckets = data.value.spendSeconds as Record<string, number | undefined>
  return bucketDefs.value
      .filter((def) => def.showInTable)
      .map((def) => ({
        key: def.key,
        label: def.label,
        icon: def.icon,
        seconds: spendSecondsForBucket(buckets, def.key),
      }))
      .filter(
          (row) =>
              bucketDefs.value.find((d) => d.key === row.key)?.alwaysShowInTable ||
              row.seconds > 0
      )
})

type CardItem = { key: string; summary: string; seconds?: number; type?: string; statusName?: string }

function detailItemsForBucket(def: EffortBucketDef): CardItem[] {
  return resolveDetailItems(def, data.value?.included)
}

const visibleDetailBuckets = computed(() =>
    bucketDefs.value.filter((def) => def.detail && shouldShowDetailSection(def, data.value?.included))
)

function resolveDetailItems(def: EffortBucketDef, included?: EffortIncluded): CardItem[] {
  if (!included || !def.detail) return []
  const { source, ticketType } = def.detail

  if (source.kind === 'single' && included.pi) {
    return [asTicket(included.pi, ticketType)]
  }

  if (source.kind === 'list') {
    const list = (included as Record<string, unknown>)[source.path]
    if (!Array.isArray(list)) return []
    return list.map((i) => asTicket(i, i?.type || ticketType))
  }

  if (source.kind === 'children' && included.children) {
    const list = included.children[source.path]
    if (!Array.isArray(list)) return []
    return list.map((i) => asTicket(i, i?.type || ticketType))
  }

  return []
}

function shouldShowDetailSection(def: EffortBucketDef, included?: EffortIncluded): boolean {
  if (!def.detail) return false
  if (resolveDetailItems(def, included).length > 0) return true
  if (!def.alwaysShowInTable || !included) return false
  if (def.detail.source.kind === 'single') return !!included.pi
  if (def.detail.source.path === 'featureRequests') {
    return Array.isArray(included.featureRequests)
  }
  return false
}

// Helpers
function toHours(s: number) {
  return Math.round((s / 3600) * 100) / 100
}

function toDays(s: number) {
  return Math.round((s / 3600 / 8) * 100) / 100
}

function prettyElapsed(ms: number) {
  if (!ms || ms < 1000) return `${(ms / 1000).toFixed(1)}s`
  const sec = Math.floor(ms / 1000)
  const remMs = ms % 1000
  const m = Math.floor(sec / 60)
  const s = sec % 60
  const tenths = Math.floor(remMs / 100)
  if (m > 0) return `${m}:${String(s).padStart(2, '0')}.${tenths}`
  return `${s}.${tenths}s`
}

function categoryIcon(key: string) {
  return bucketDefs.value.find((d) => d.key === key)?.icon || 'misc'
}

// Card mapping helpers
function asTicket(i: any, type: string): CardItem {
  return {
    key: i.key,
    summary: i.summary || i.key,
    seconds: i.seconds || 0,
    type,
    statusName: i.statusName || ''
  }
}

// Jira browse base
const issueUrl = (key: string) => trackerIssueUrl(key)

// Run
// Run
async function run() {
  console.log('[Effort] props.allInitiatives length =', props.allInitiatives.length)
  error.value = null
  data.value = null
  detailsOpen.value = false
  explainOpen.value = false

  if (!piKey.value) {
    error.value = isRedmineMode.value ? 'Enter an Epic ID' : 'Enter a PI key'
    return
  }

  loading.value = true
  startTimer()

  try {
    const res = await fetchEffort(piKey.value.trim()) // prefer cache
    data.value = res
    seedEffortCache(res.piKey, res);

    // hydrate roadmap initiative so other views see spent/timeSpent
    const i = props.allInitiatives.find(x => x.link === res.piKey)
    if (i) {
      const updated: Initiative = {
        ...i,
        spent: toWholeHours(res.totalSeconds),
        timeSpent: {
          totalSeconds: res.totalSeconds,
          buckets: res.spendSeconds,
          included: res.included,
          meta: res.meta
        }
      }
      emit('update-initiative', updated)   // let the parent own the write
    }
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Failed to fetch effort'
  } finally {
    loading.value = false
    stopTimer()
  }
}

async function refresh() {
  console.log('[Effort] props.allInitiatives length =', props.allInitiatives.length)
  if (!piKey.value) return
  error.value = null
  loading.value = true
  startTimer()
  try {
    const res = await fetchEffort(piKey.value.trim(), { refresh: true }) // force recompute
    data.value = res

    const i = props.allInitiatives.find(x => x.link === res.piKey)
    if (i) {
      const updated: Initiative = {
        ...i,
        spent: toWholeHours(res.totalSeconds),
        timeSpent: {
          totalSeconds: res.totalSeconds,
          buckets: res.spendSeconds,
          included: res.included,
          meta: res.meta
        }
      }
      emit('update-initiative', updated)   // let the parent own the write
    }
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Failed to refresh effort'
  } finally {
    loading.value = false
    stopTimer()
  }

}
</script>

<script lang="ts">
/* Local components (table-based, no JSX) */
import {defineComponent, PropType, computed} from 'vue'
import { trackerIssueUrl } from '@/config/env'

function typeToIconName(type?: string) {
  const t = (type || '').toLowerCase().trim()
  if (!t) return 'misc'
  const normalized = t.replace(/[\/\s-]+/g, '_')
  if (normalized.includes('product_initiative')) return 'product_initiative'
  return normalized
}

function statusClass(name?: string) {
  const n = (name || '').toLowerCase();
  if (!n) return 'bg-gray-200 text-gray-700';
  if (n.includes('done') || n.includes('closed') || n.includes('resolved'))
    return 'bg-emerald-100 text-emerald-800';
  if (n.includes('progress') || n.includes('doing'))
    return 'bg-blue-100 text-blue-800';
  if (n.includes('todo') || n.includes('to do') || n.includes('open'))
    return 'bg-gray-100 text-gray-800';
  return 'bg-slate-100 text-slate-800';
}

export default {}

/** Table-based details section for perfect alignment with the top summary */
export const DetailsSection = defineComponent({
  name: 'DetailsSection',
  props: {
    title: {type: String, required: true},
    items: {
      type: Array as PropType<
        { key: string; summary: string; seconds?: number; type?: string; statusName?: string }[]
      >,
      required: true,
    },
    sumSeconds: {type: Number, required: true},
  },
  setup(props) {
    const sortedItems = computed(() =>
        [...props.items].sort((a, b) => (a.key || '').localeCompare(b.key || ''))
    );

    const toHours = (s: number) => Math.round((s / 3600) * 100) / 100;
    const toDays = (s: number) => Math.round((s / (3600 * 8)) * 100) / 100;
    const issueLink = (key: string) => trackerIssueUrl(key);

    return { issueLink, sortedItems, toHours, toDays, typeToIconName, statusClass };
  },
  template: `
    <div class="rounded border">
    <div class="overflow-x-auto ">
      <table class="details-table w-full text-sm">
        <!-- Fixed column widths for perfect alignment -->
        <colgroup>
          <col/>                     <!-- Issue (auto) -->
          <col style="width: 110px"/><!-- Hours -->
          <col style="width: 110px"/><!-- Days -->
        </colgroup>

        <thead>
        <tr class="bg-gray-50 text-[11px] text-gray-600">
          <th class="p-2 border text-left"><span class="text-[14px]">{{ title }}</span></th>
          <th class="p-2 border text-right">Hours</th>
          <th class="p-2 border text-right">Days</th>
        </tr>
        </thead>

        <tbody>
        <tr v-for="it in sortedItems" :key="it.key">
          <!-- Issue cell -->
          <td class="p-2 border">
            <div class="flex items-center gap-2 min-w-0">
              <img
                  :src="('/images/' + typeToIconName(it.type) + '.png')"
                  alt=""
                  class="w-5 h-5 shrink-0"
              />
              <a
                  :href="issueLink(it.key)"
                  target="_blank"
                  rel="noopener"
                  class="flex items-center gap-2 group min-w-0"
              >
                <span class="font-medium group-hover:underline shrink-0">{{ it.key }}</span>
                <span class="text-gray-600 truncate">— {{ it.summary }}</span>
              </a>

              <!-- Status pill -->
              <span
                  v-if="it.statusName"
                  class="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] border"
                  :class="statusClass(it.statusName)"
                  :title="it.statusName"
              >
    {{ it.statusName }}
  </span>
            </div>
          </td>

          <!-- Hours -->
          <td class="p-2 border text-right tabular-nums">
            {{ toHours(it.seconds ?? 0) }}
          </td>
          <!-- Days -->
          <td class="p-2 border text-right tabular-nums">
            {{ toDays(it.seconds ?? 0) }}
          </td>
        </tr>
        </tbody>

        <tfoot>
        <tr class="bg-gray-50 font-medium">
          <td class="p-2 border">Total</td>
          <td class="p-2 border text-right tabular-nums">{{ toHours(sumSeconds) }}</td>
          <td class="p-2 border text-right tabular-nums">{{ toDays(sumSeconds) }}</td>
        </tr>
        </tfoot>
      </table>
    </div>
    </div>
  `
})
</script>

<style scoped>
.issue-grid {
  display: grid;
  grid-template-columns: minmax(320px, 1fr) 120px 100px 100px;
  gap: 0.5rem;
}

.cell-right {
  text-align: right;
}

.tabular-nums {
  font-variant-numeric: tabular-nums;
}

/* Make numbers align nicely and tables behave predictably */
.tabular-nums {
  font-variant-numeric: tabular-nums;
}

.details-table {
  table-layout: fixed; /* ensures colgroup widths are respected */
  border-collapse: separate;
  border-spacing: 0;
}

.details-table th,
.details-table td {
  vertical-align: middle;
}

/* Subtle border contrast when using bg utility classes */
[class*="bg-"][class*="text-"].rounded-full {
  border-color: rgba(0, 0, 0, 0.06);
}
</style>