<script setup lang="ts">
import type {Ticket} from "../classes/businessObjects";
import {computed, ref} from 'vue';
import {nanoid} from "nanoid";

// Define prop
//const props = defineProps<{ isCommercial: boolean }>();

const emit = defineEmits<{
  (e: "add", payload: Ticket): void;
}>();
const focused = ref(false);
const summary = ref("");

function createTask(e: Event) {
  e.preventDefault(); // Ensure event prevention happens at the start
  if (!summary.value.trim()) return; // Exit if title is empty

  emit("add", {
    summary: summary.value.trim(),
    createdAt: new Date(),
    id: nanoid(),
    description: '',
    parent: '',
    assignee: ''
  } as Ticket);
  summary.value = "";
}</script>
<template>
  <div>
    <textarea
        style="outline: none !important"
        placeholder="+ New task"
        class="focus:bg-white focus:shadow resize-none rounded w-full border-none bg-transparent p-2 cursor-pointer"
        v-model="summary"
        @focus="focused = true"
        @blur="focused = false"
        @keydown.tab="createTask($event)"
        @keyup.enter="createTask($event)"
        :class="{
        'h-7': !focused,
        'h-20': focused,
      }"
    />
  </div>
</template>