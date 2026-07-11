<template>
  <BoardTabs />
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue';
import { useStore } from '@/composables/useStore';
import BoardTabs from '@/components/BoardTabs.vue';

const store = useStore();

let inactivityTimer: ReturnType<typeof setTimeout>;

const resetInactivityTimer = () => {
  clearTimeout(inactivityTimer);

  if (!store.authenticated) return; // Only run if logged in

  inactivityTimer = setTimeout(() => {
    store.logout();
    // Optional: show a message or redirect
    // router.push('/login');
    console.log('Logged out due to inactivity.');
  }, 15 * 60 * 1000); // 15 minutes
};

const events = ['mousemove', 'keydown', 'mousedown', 'touchstart'];

onMounted(() => {
  events.forEach(event =>
      window.addEventListener(event, resetInactivityTimer)
  );
  resetInactivityTimer(); // Start the timer
});

onBeforeUnmount(() => {
  events.forEach(event =>
      window.removeEventListener(event, resetInactivityTimer)
  );
  clearTimeout(inactivityTimer);
});
</script>