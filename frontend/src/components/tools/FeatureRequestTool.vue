<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { appColor, trackerIssueUrl } from '@/config/env';
import {
  analyzeFeatureRequest,
  fetchFeatureRequestCriteria,
  fetchPortfolioEpicsForPicker,
  submitFeatureRequest,
  validateFeatureRequestDraft,
  type PortfolioEpicOption,
} from '@/composables/useFeatureRequestTool';
import HtmlRichEditor from '@/components/tools/HtmlRichEditor.vue';
import { formatFeatureRequestNotes } from '@/utils/formatFeatureRequestNotes';

const rawText = ref('');
const subject = ref('');
const descriptionHtml = ref('');
const missing = ref<string[]>([]);
const notes = ref('');
const maxChars = ref(12000);
const analyzing = ref(false);
const submitting = ref(false);
const analyzeError = ref('');
const submitError = ref('');
const submitSuccess = ref<{ id: number; url: string } | null>(null);
const validationErrors = ref<string[]>([]);
const validationOk = ref(false);
const epicId = ref<number | ''>('');
const epics = ref<PortfolioEpicOption[]>([]);
/** Snapshot from last analyze — gaps stay until the user edits the draft. */
const analyzedDescription = ref('');

const charCount = computed(() => rawText.value.length);
const charOver = computed(() => charCount.value > maxChars.value);
const canAnalyze = computed(() => rawText.value.trim().length > 0 && !charOver.value && !analyzing.value);
const gapsRemain = computed(() => missing.value.length > 0);
const hasQualityWarnings = computed(
    () => gapsRemain.value || validationErrors.value.length > 0
);

const canSubmit = computed(
    () =>
        subject.value.trim().length > 0 &&
        descriptionHtml.value.trim().length > 0 &&
        !submitting.value
);

let validateTimer: ReturnType<typeof setTimeout> | null = null;

async function runValidation() {
  if (!subject.value.trim() && !descriptionHtml.value.trim()) {
    validationOk.value = false;
    validationErrors.value = [];
    return;
  }
  try {
    const r = await validateFeatureRequestDraft({
      subject: subject.value,
      descriptionHtml: descriptionHtml.value,
    });
    validationOk.value = r.ok;
    validationErrors.value = r.errors || [];
  } catch (e: unknown) {
    validationOk.value = false;
    validationErrors.value = [e instanceof Error ? e.message : 'Validation failed'];
  }
}

watch([subject, descriptionHtml], () => {
  if (descriptionHtml.value !== analyzedDescription.value) {
    missing.value = [];
  }
  if (validateTimer) clearTimeout(validateTimer);
  validateTimer = setTimeout(() => void runValidation(), 400);
});

function clearForm() {
  rawText.value = '';
  subject.value = '';
  descriptionHtml.value = '';
  missing.value = [];
  analyzedDescription.value = '';
  notes.value = '';
  epicId.value = '';
  analyzeError.value = '';
  submitError.value = '';
  submitSuccess.value = null;
  validationOk.value = false;
  validationErrors.value = [];
}

async function onAnalyze() {
  analyzeError.value = '';
  submitSuccess.value = null;
  analyzing.value = true;
  try {
    const result = await analyzeFeatureRequest(rawText.value);
    subject.value = result.subject || '';
    descriptionHtml.value = result.descriptionHtml || '';
    missing.value = result.missing || [];
    analyzedDescription.value = descriptionHtml.value;
    notes.value = result.notes || '';
    await runValidation();
  } catch (e: unknown) {
    analyzeError.value = e instanceof Error ? e.message : 'Analysis failed';
  } finally {
    analyzing.value = false;
  }
}

async function onSubmit() {
  submitError.value = '';
  submitSuccess.value = null;
  if (!subject.value.trim() || !descriptionHtml.value.trim()) {
    submitError.value = 'Subject and description are required.';
    return;
  }
  await runValidation();
  submitting.value = true;
  try {
    const result = await submitFeatureRequest({
      subject: subject.value.trim(),
      descriptionHtml: descriptionHtml.value.trim(),
      epicId: epicId.value === '' ? null : Number(epicId.value),
    });
    const url = result.redmineUrl || trackerIssueUrl(result.id!);
    const createdId = result.id!;
    clearForm();
    submitSuccess.value = { id: createdId, url };
  } catch (e: unknown) {
    submitError.value = e instanceof Error ? e.message : 'Submit failed';
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  try {
    const meta = await fetchFeatureRequestCriteria();
    maxChars.value = meta.maxInputChars;
  } catch {
    /* keep default */
  }
  try {
    epics.value = await fetchPortfolioEpicsForPicker();
  } catch {
    epics.value = [];
  }
});
</script>

<template>
  <div class="max-w-4xl mx-auto space-y-6">
    <header>
      <h2 class="text-xl font-bold text-gray-900">Feature request intake</h2>
      <p class="text-sm text-gray-600 mt-1">
        Paste a rough idea in any language. Polaris rewrites it in English using the Portfolio
        template and highlights gaps. You can submit at any time once you have a subject and
        description — gaps are warnings, not blockers. You remain responsible for the final FR;
        incomplete requests may be sent back during review (e.g. add evidence such as screenshots
        directly in Easy 8).
      </p>
    </header>

    <section class="rounded-lg border border-gray-200 bg-gray-50/80 p-4 space-y-2">
      <label class="block text-sm font-semibold text-gray-800" for="fr-raw">
        Your attempt
      </label>
      <textarea
          id="fr-raw"
          v-model="rawText"
          rows="8"
          class="w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-mono bg-white focus:ring-2 focus:ring-offset-1"
          :class="charOver ? 'border-red-400' : ''"
          placeholder="Describe the problem, who needs it, and why it matters — any language is fine."
      />
      <div class="flex items-center justify-between text-xs">
        <span :class="charOver ? 'text-red-600 font-semibold' : 'text-gray-500'">
          {{ charCount.toLocaleString() }} / {{ maxChars.toLocaleString() }} characters
        </span>
        <button
            type="button"
            class="px-4 py-2 rounded-md text-white text-sm font-semibold disabled:opacity-50"
            :style="{ backgroundColor: appColor }"
            :disabled="!canAnalyze"
            @click="onAnalyze"
        >
          {{ analyzing ? 'Analyzing…' : 'Analyze with AI' }}
        </button>
      </div>
      <p v-if="analyzeError" class="text-sm text-red-600">{{ analyzeError }}</p>
      <div
          v-if="notesHtml"
          class="fr-notes text-sm text-gray-700 bg-white rounded border border-blue-100 px-3 py-2"
          v-html="notesHtml"
      />
    </section>

    <section
        v-if="subject || descriptionHtml"
        class="rounded-lg border border-gray-200 bg-white p-4 space-y-4 shadow-sm"
    >
      <h3 class="text-sm font-bold uppercase tracking-wide text-gray-500">Draft (editable)</h3>

      <div v-if="gapsRemain" class="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">
        <p class="font-semibold">Suggested improvements:</p>
        <ul class="list-disc ml-5 mt-1">
          <li v-for="(m, i) in missing" :key="i">{{ m }}</li>
        </ul>
        <p class="text-xs mt-2 text-amber-800">
          You can still submit — address these in the description or add attachments in Easy 8.
        </p>
      </div>

      <label class="block text-sm font-semibold text-gray-800" for="fr-subject">Subject</label>
      <input
          id="fr-subject"
          v-model="subject"
          type="text"
          maxlength="255"
          class="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
      />

      <label class="block text-sm font-semibold text-gray-800 mb-1" for="fr-html">
        Description
      </label>
      <p class="text-xs text-gray-500 mb-2">
        Edit the formatted draft below. Section headers stay bold; lists and paragraphs are supported.
      </p>
      <HtmlRichEditor
          id="fr-html"
          v-model="descriptionHtml"
          placeholder="Analyze your attempt to generate a draft description."
      />

      <div
          v-if="validationErrors.length"
          class="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900"
      >
        <p class="font-semibold">Template quality check:</p>
        <ul class="list-disc ml-5 mt-1">
          <li v-for="(err, i) in validationErrors" :key="i">{{ err }}</li>
        </ul>
        <p class="text-xs mt-2 text-amber-800">
          Submitting anyway is allowed — the PO may request changes during intake review.
        </p>
      </div>
      <p v-else-if="validationOk && !gapsRemain" class="text-sm text-green-700 font-medium">
        Looks good against the template — ready to submit.
      </p>
      <p v-else-if="validationOk && gapsRemain" class="text-sm text-amber-800 font-medium">
        Template structure looks fine; see suggested improvements above.
      </p>

      <div>
        <label class="block text-sm font-semibold text-gray-800 mb-1" for="fr-epic">
          Link to epic (optional)
        </label>
        <select
            id="fr-epic"
            v-model="epicId"
            class="w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">— Unlinked intake —</option>
          <option v-for="ep in epics" :key="ep.id" :value="ep.id">
            {{ ep.id }} — {{ ep.subject }}
          </option>
        </select>
        <p class="text-xs text-gray-500 mt-1">
          Uses Epic link in Easy 8 (not parent). Milestone stays empty for the PO to assign.
        </p>
      </div>

      <div class="flex items-center gap-3 pt-2">
        <button
            type="button"
            class="px-5 py-2 rounded-md text-white text-sm font-semibold disabled:opacity-50"
            :style="{ backgroundColor: appColor }"
            :disabled="!canSubmit"
            @click="onSubmit"
        >
          {{ submitting ? 'Submitting…' : hasQualityWarnings ? 'Submit anyway' : 'Submit to Easy 8' }}
        </button>
        <button
            type="button"
            class="px-4 py-2 rounded-md border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
            @click="clearForm"
        >
          Clear
        </button>
      </div>
      <p v-if="submitError" class="text-sm text-red-600">{{ submitError }}</p>
    </section>

    <div
        v-if="submitSuccess"
        class="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900"
    >
      Feature request
      <a
          :href="submitSuccess.url"
          target="_blank"
          rel="noopener"
          class="font-semibold underline"
      >#{{ submitSuccess.id }}</a>
      created in Easy 8.
    </div>
  </div>
</template>

<style scoped>
.fr-notes :deep(p) {
  margin: 0.35em 0;
}

.fr-notes :deep(ul) {
  margin: 0.35em 0;
  padding-left: 1.25rem;
  list-style: disc;
}

.fr-notes :deep(li) {
  margin: 0.2em 0;
}

.fr-notes :deep(strong) {
  font-weight: 600;
}
</style>
