<script setup lang="ts">
interface Point { t: number; remaining: number; baseline?: number }
const props = defineProps<{
  points: Point[]          // ascending by t; remaining ≥ 0
  width?: number
  height?: number
  pad?: number
}>()

const w = props.width ?? 260
const h = props.height ?? 80
const pad = props.pad ?? 8

const minT = props.points[0]?.t ?? 0
const maxT = props.points.at(-1)?.t ?? 1
const maxY = Math.max(...props.points.map(p => p.remaining), ...(props.points.map(p => p.baseline ?? 0)))

const x = (t:number) => pad + (w - 2*pad) * ((t - minT) / Math.max(1, maxT - minT))
const y = (v:number) => h - pad - (h - 2*pad) * (v / Math.max(1, maxY))

const path = (vals: number[]) => {
  if (!props.points.length) return ''
  const cmds = [`M ${x(props.points[0].t)} ${y(vals[0])}`]
  for (let i=1;i<props.points.length;i++) cmds.push(`L ${x(props.points[i].t)} ${y(vals[i])}`)
  return cmds.join(' ')
}
const remainingPath = path(props.points.map(p => p.remaining))
const baselinePath  = path(props.points.map(p => p.baseline ?? p.remaining))
</script>

<template>
  <svg :width="w" :height="h" class="block">
    <rect :x="0" :y="0" :width="w" :height="h" rx="6" class="fill-gray-100" />
    <!-- baseline (planned burn) -->
    <path :d="baselinePath" class="stroke-gray-400" fill="none" stroke-width="1.5" stroke-dasharray="3,3" />
    <!-- actual -->
    <path :d="remainingPath" class="stroke-gray-800" fill="none" stroke-width="2" />
  </svg>
</template>