<template>
  <div v-if="store.authenticated" class="flex gap-2">
    <div
        v-for="user in users"
        :key="user"
        :style="{ backgroundColor: collabUserColor(user) }"
        class="w-6 h-6 rounded-full flex items-center justify-center text-white font-bold uppercase text-sm relative border-2 shadow-sm"
        :class="isCurrentUser(user) ? 'border-black z-10' : 'border-white ring-1 ring-black/10'"
        v-tippy="isCurrentUser(user) ? `${user} (you)` : user"
    >
      {{ user[0] }}
    </div>
    <img src="/images/logout.png" class="w-[14px] h-[14px] mt-1 cursor-pointer" @click="handleLogout"
        v-tippy="'Log out'"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useStore } from "@/composables/useStore";
import { collabUserColor } from "@/composables/collab/collabUserColor";

const users = ref<string[]>([]);
const store = useStore();

function isCurrentUser(user: string) {
  return String(user).toLowerCase() === store.username.toLowerCase();
}

// Explicit logout: clear the session, then (OIDC only) redirect to Keycloak's
// end-session URL if the server returned one.
const handleLogout = async () => {
  const { endSessionUrl } = await store.logout();
  if (endSessionUrl) {
    window.location.href = endSessionUrl;
  }
};

const fetchUsers = async () => {
  const res = await fetch("/api/active-users");
  const data = await res.json();
  users.value = data.online;
};

onMounted(() => {
  fetchUsers();
  setInterval(fetchUsers, 30000);
});
</script>