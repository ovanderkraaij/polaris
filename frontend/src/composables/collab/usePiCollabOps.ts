import { computed, type Ref } from 'vue';
import { useStore } from '@/composables/useStore';
import type { CollabOp } from '@/composables/collab/types';
import {
  collabConnected,
  dispatchCollabOp,
  isCollabEnabledForVersion,
} from '@/composables/collab/useCollab';

export function usePiCollabDispatch(focusReleaseId: Ref<string | undefined>) {
  const store = useStore();

  const collabPiActive = computed(
    () =>
      isCollabEnabledForVersion(store.version?.value || 'roadmaps')
      && collabConnected.value,
  );

  function releaseId() {
    return focusReleaseId.value ? String(focusReleaseId.value) : undefined;
  }

  function dispatchPi(op: CollabOp, opts?: { optimistic?: boolean }) {
    if (!collabPiActive.value) return;
    const rid = releaseId();
    if (!rid) return;
    const withRelease = { ...op, releaseId: (op as { releaseId?: string }).releaseId ?? rid };
    dispatchCollabOp(withRelease as CollabOp, { optimistic: opts?.optimistic ?? false });
  }

  return { collabPiActive, dispatchPi, releaseId };
}
