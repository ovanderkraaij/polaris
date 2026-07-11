<template>
  <div class="flex flex-col items-center mt-20">
    <!-- Polaris logo -->
    <img
        src="/images/polaris.png"
        alt="Polaris logo"
        class="w-16 h-16 mb-6"
    />
    <h2 class="text-lg font-bold mb-4">Polaris</h2>

    <!-- OIDC: full-page navigation (NOT fetch) — /api/auth/login is a 302 flow -->
    <button
        v-if="store.oidcEnabled"
        class="bg-brand hover:bg-brand-hover text-white px-4 py-2 rounded w-64 mb-4"
        @click="loginWithKeycloak"
    >
      Sign in with Keycloak
    </button>

    <template v-if="store.passwordLoginEnabled">
      <input
          v-model="username"
          placeholder="Username"
          class="mb-2 p-2 border rounded w-64 text-center"
      />
      <input
          v-model="password"
          type="password"
          placeholder="Password"
          class="mb-4 p-2 border rounded w-64 text-center"
      />
      <button
          class="bg-brand hover:bg-brand-hover text-white px-4 py-2 rounded w-64"
          @click="login"
      >
        Log In
      </button>
    </template>

    <p v-if="error" class="text-red-500 mt-2 text-sm">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import {ref} from 'vue';
import {useStore} from "@/composables/useStore";

const username = ref('');
const password = ref('');
const error = ref('');

const store = useStore();

if (store.username) {
  username.value = store.username;
}

// The auth mode (store.oidcEnabled / store.passwordLoginEnabled) is already
// resolved by store.initAuth() before the app mounts, so no extra fetch here.
const loginWithKeycloak = () => {
  window.location.href = '/api/auth/login';
};

const login = async () => {
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: username.value, password: password.value})
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error);
    }

    console.log(data);

    store.setUser(data.user);
  } catch (err) {
    error.value = err.message;
  }
};
</script>