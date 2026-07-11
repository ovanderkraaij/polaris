<template>
  <div ref="chartWrapper" class="w-full flex flex-col items-center justify-center relative p-4 bg-white rounded">

    <!-- Title and Team inside the wrapper -->
    <div class="text-center mb-4">
      <h2 class="text-lg font-semibold">{{ release.title }}</h2>
      <p class="text-sm text-gray-500">{{ teamTitle }}</p>
    </div>

    <!-- Chart with Total in Center -->
    <div class="w-full flex justify-center items-center relative">
      <Doughnut
          :key="renderKey"
          ref="chartRef"
          :data="chartConfig"
          :options="chartOptions"
      />
      <div class="absolute inset-0 mb-[50px] flex flex-col items-center justify-center text-center text-sm font-semibold pointer-events-none">
        <div
            :class="(totals.capacity - totals.effort) < 0 ? 'text-[#ff4d4d]' : ''"
        >
          {{ totals.capacity - totals.effort }}
        </div>
      </div>
    </div>
  </div>
  <div class="flex justify-center mt-4">
    <button
        @click="downloadChart"
        class="p-2 bg-gray-700 hover:bg-gray-800 text-xs font-bold text-white rounded w-[100px] uppercase shadow-lg"
    >
      Download
    </button>
  </div>

</template>

<script setup lang="ts">
import { Doughnut } from 'vue-chartjs';
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  Title,
  ChartOptions
} from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { computed, nextTick, ref, watch } from 'vue';
import html2canvas from 'html2canvas';

ChartJS.register(ArcElement, Tooltip, Legend, Title, ChartDataLabels);

const props = defineProps<{
  data: { name: string; value: number }[];
  release: any,
  team: any,
  teamTitle: any,
  visible: boolean;
  totalEffort: number;
}>();

const chartRef = ref();
const renderKey = ref(0);
const chartWrapper = ref(null);

function downloadChart() {
  if (!chartWrapper.value) return;

  html2canvas(chartWrapper.value).then(canvas => {
    const link = document.createElement('a');
    link.download = 'team-capacity-chart.png';
    link.href = canvas.toDataURL();
    link.click();
  });
}

watch(() => props.visible, async (visible) => {
  if (visible) {
    await nextTick();
    setTimeout(() => {
      renderKey.value++;
    }, 100);
  }
});

const totals = computed(() => {
  const effort = props.data.reduce((acc, item) => acc + (item.value || 0), 0);
  const capacity = props.totalEffort;

  return {
    effort: effort,
    capacity
  };
});

const total = computed(() =>
    props.data.reduce((sum, item) => sum + (item.value || 0), 0)
);

const chartConfig = computed(() => ({
  labels: props.data.map(d => d.name),
  datasets: [
    {
      data: props.data.map(d => d.value),
      backgroundColor: ['#ff4d4d', '#f5b011', '#54994b', '#999'],
      borderWidth: 1
    }
  ]
}));

const chartOptions: ChartOptions<'doughnut'> = {
  responsive: true,
  maintainAspectRatio: false,
  cutout: '65%',
  layout: {
    padding: {
      top: 0 // adds spacing between pie and legend
    }
  },
  plugins: {
    datalabels: {
      color: '#000',
      font: {
        weight: 'bold'
      },
      formatter: value => value
    },
    legend: {
      position: 'bottom',
      labels: {
        padding: 20, // more space between legend items and chart
        boxWidth: 12
      }
    },
    tooltip: {
      callbacks: {
        label: context => `${context.label}: ${context.formattedValue}`
      }
    }
  }
};
</script>