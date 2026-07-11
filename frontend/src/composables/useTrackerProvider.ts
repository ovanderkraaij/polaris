import { ref } from 'vue';

const provider = ref<string | null>(null);
let loadPromise: Promise<string | null> | null = null;

/** Cached tracker provider from `GET /api/` (`mock` | `easyredmine`). */
export function useTrackerProvider() {
    async function loadTrackerProvider(): Promise<string | null> {
        if (provider.value) return provider.value;
        if (loadPromise) return loadPromise;

        loadPromise = (async () => {
            try {
                const res = await fetch('/api/');
                if (!res.ok) return null;
                const body = await res.json();
                const p = body?.tracker?.provider;
                provider.value = typeof p === 'string' ? p : null;
                return provider.value;
            } catch {
                return null;
            } finally {
                loadPromise = null;
            }
        })();

        return loadPromise;
    }

    return { provider, loadTrackerProvider };
}
