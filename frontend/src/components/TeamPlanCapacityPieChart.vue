<template>
  <div v-if="visible" class="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center">
    <div class="bg-white rounded-lg shadow-lg p-4 w-11/12 md:w-1/2 relative">

      <!-- Close button -->
      <button
          @click="$emit('close')"
          class="absolute top-2 right-2 text-gray-500 hover:text-gray-700"
      >
        &times;
      </button>

      <div ref="chartWrapper" class="w-full flex flex-col items-center justify-center relative p-4 bg-white rounded">
    <!-- Title and Team inside the wrapper -->
    <div class="text-center mb-4">
      <h2 class="text-lg font-semibold">{{ chartTitle }}</h2>
      <p class="text-sm text-gray-500">{{ chartSubtitle }}</p>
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

        >
          {{ Number(totalCapacity).toFixed(1) }}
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
    </div>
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
import { ref, computed, nextTick, watch } from 'vue';
import html2canvas from 'html2canvas';

ChartJS.register(ArcElement, Tooltip, Legend, Title, ChartDataLabels);

// PROPS
const props = defineProps<{
  frontendSum: number;
  backendSum: number;
  bugReservation: number;
  miscReservation: number;
  totalCapacity: number;
  chartTitle: string;
  chartSubtitle: string;
  visible: boolean;
}>();

const chartRef = ref();
const renderKey = ref(0);
const chartWrapper = ref<HTMLDivElement | null>(null);

function downloadChart() {
  if (!chartWrapper.value) return;
  html2canvas(chartWrapper.value).then(canvas => {
    const link = document.createElement('a');
    link.download = 'team-capacity-chart.png';
    link.href = canvas.toDataURL();
    link.click();
  });
}

// Watch for modal opening to trigger redraw
watch(() => props.visible, async (visible) => {
  if (visible) {
    await nextTick();
    setTimeout(() => {
      renderKey.value++;
    }, 100);
  }
});

// CALCULATIONS
const totalEffort = computed(() => {
  return props.frontendSum + props.backendSum + props.bugReservation + props.miscReservation;
});

// CHART CONFIG
const chartConfig = computed(() => ({
  labels: ['Frontend', 'Backend', 'Bugs', 'Misc'],
  datasets: [
    {
      data: [
        Number(props.frontendSum).toFixed(1),
        Number(props.backendSum).toFixed(1),
        Number(props.bugReservation).toFixed(1),
        Number(props.miscReservation).toFixed(1)
      ],
      backgroundColor: ['#54994b', '#2196F3', '#f5b011', '#9C27B0'],
      borderWidth: 1
    }
  ]
}));

const chartOptions: ChartOptions<'doughnut'> = {
  responsive: true,
  maintainAspectRatio: false,
  cutout: '65%',
  plugins: {
    datalabels: {
      color: '#000',
      font: { weight: 'bold' },
      formatter: value => value
    },
    legend: {
      position: 'bottom',
      labels: { padding: 20, boxWidth: 12 }
    },
    tooltip: {
      callbacks: {
        label: context => `${context.label}: ${context.formattedValue}`
      }
    }
  }
};
</script>