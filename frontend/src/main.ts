// frontend/src/main.ts
import { createApp } from 'vue'
import App from './App.vue'
import { createPinia } from 'pinia'
import { TippyPlugin } from 'tippy.vue';
import 'tippy.js/dist/tippy.css';
import { appColor, appColorHover } from '@/config/env';
import { useStore } from '@/composables/useStore';

document.documentElement.style.setProperty('--app-color', appColor);
document.documentElement.style.setProperty('--app-color-hover', appColorHover);

const app = createApp(App)
const pinia = createPinia()
app.use(TippyPlugin);
app.use(pinia)

// Resolve the auth mode + session BEFORE mounting so there is no post-OIDC
// redirect flash and no stale-cache privilege. initAuth never rejects (falls
// back to file/ldap on config failure/timeout); mount on every outcome.
const store = useStore()
store.initAuth().finally(() => app.mount('#app'))