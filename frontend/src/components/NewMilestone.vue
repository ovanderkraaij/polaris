<script setup lang="ts">
import type {Milestone} from "../classes/businessObjects";
import {computed, ref} from 'vue';
import {nanoid} from "nanoid";

const emit = defineEmits<{
  (e: "add", payload: Milestone): void;
}>();
const focused = ref(false);
const title = ref("");

function createMilestone(e: Event) {
  if (title.value.trim()) {
    e.preventDefault();
    emit("add", {
      title: title.value.trim(),
      createdAt: new Date(),
      id: nanoid(),
    } as Milestone);
  }
  title.value = "";
}
</script>
<template>
  <div>
    <input
        style="outline: none !important"
        placeholder="+ Add milestone"
        class="focus:bg-white focus:shadow resize-none rounded w-full border-none bg-transparent p-2 cursor-pointer"
        v-model="title"
        @focus="focused = true"
        @blur="focused = false"
        @keydown.tab="createMilestone($event)"
        @keyup.enter="createMilestone($event)"
        :class="{
        'h-7': !focused,
        'h-20': focused,
      }"
    />
  </div>
</template>