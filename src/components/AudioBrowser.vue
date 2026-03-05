<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ActiveTrack, AudioFileEntry, AudioMeta, CollectionEntry } from '@/types/soundboard'

const props = defineProps<{
  selectedCollection: CollectionEntry | null
  allCollections: CollectionEntry[]
  audioIconUrls: Record<string, string>
  activeTracks: ActiveTrack[]
}>()

const emit = defineEmits<{
  playAudio: [audio: AudioFileEntry]
  updateMeta: [audioId: string, patch: Partial<AudioMeta>]
  setAudioIcon: [audioId: string, file: File | null]
  deleteAudio: [audioId: string]
  importFiles: [collectionName: string, files: File[]]
}>()

const selectedAudioId = ref<string | null>(null)
const searchQuery = ref('')
const isDropOver = ref(false)

const allAudioFiles = computed(() => props.allCollections.flatMap((collection) => collection.audioFiles))
const isSearchActive = computed(() => searchQuery.value.trim().length > 0)
const filteredAudioFiles = computed(() => {
  if (!isSearchActive.value) {
    return props.selectedCollection?.audioFiles ?? []
  }

  const query = searchQuery.value.trim().toLowerCase()
  return allAudioFiles.value.filter((audio) => {
    const title = audioDisplayTitle(audio).toLowerCase()
    const collectionName = audio.collectionName.toLowerCase()
    return title.includes(query) || audio.name.toLowerCase().includes(query) || collectionName.includes(query)
  })
})
const selectedAudio = computed(() => allAudioFiles.value.find((audio) => audio.id === selectedAudioId.value) ?? null)
const playingAudioIds = computed(() => new Set(props.activeTracks.map((track) => track.audioId)))

function audioDisplayTitle(audio: AudioFileEntry): string {
  return audio.metadata.title?.trim() || audio.name
}

function isPlaying(audioId: string): boolean {
  return playingAudioIds.value.has(audioId)
}

function updateSelectedAudioMeta(patch: Partial<AudioMeta>): void {
  if (!selectedAudio.value) {
    return
  }
  emit('updateMeta', selectedAudio.value.id, patch)
}

function updateSelectedAudioCategory(value: string): void {
  if (value !== 'music' && value !== 'effect' && value !== 'sound') {
    return
  }
  updateSelectedAudioMeta({ category: value })
}

function onSelectedAudioIconChange(event: Event): void {
  if (!selectedAudio.value) {
    return
  }
  onAudioIconChange(selectedAudio.value.id, event)
}

function resolveCollectionTitle(collectionName: string): string {
  const collection = props.allCollections.find((entry) => entry.name === collectionName)
  return collection?.title ?? collectionName
}

watch(
  () => props.selectedCollection?.name,
  () => {
    selectedAudioId.value = null
  },
)

function onAudioIconChange(audioId: string, event: Event): void {
  const input = event.target as HTMLInputElement
  emit('setAudioIcon', audioId, input.files?.[0] ?? null)
  input.value = ''
}

function onImportChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (props.selectedCollection && files.length > 0) {
    emit('importFiles', props.selectedCollection.name, files)
  }
  input.value = ''
}

function onCardDragStart(audio: AudioFileEntry, event: DragEvent): void {
  if (!event.dataTransfer) {
    return
  }
  event.dataTransfer.effectAllowed = 'copyMove'
  event.dataTransfer.setData('application/x-audio-id', audio.id)
}

function selectAudioForEdit(audioId: string): void {
  selectedAudioId.value = audioId
}

function closeAudioProperties(): void {
  selectedAudioId.value = null
}

function deleteSelectedAudio(): void {
  if (!selectedAudio.value) {
    return
  }

  const shouldDelete = window.confirm(
    `Delete "${audioDisplayTitle(selectedAudio.value)}"?\n\nThis will permanently remove the audio file and its metadata.`,
  )
  if (!shouldDelete) {
    return
  }

  emit('deleteAudio', selectedAudio.value.id)
  closeAudioProperties()
}

function onDrop(event: DragEvent): void {
  event.preventDefault()
  isDropOver.value = false
  if (!props.selectedCollection || !event.dataTransfer?.files?.length) {
    return
  }
  const files = Array.from(event.dataTransfer.files)
  emit('importFiles', props.selectedCollection.name, files)
}

function onDragOver(event: DragEvent): void {
  event.preventDefault()
  isDropOver.value = true
}

function onDragLeave(): void {
  isDropOver.value = false
}
</script>

<template>
  <section class="bg-slate-800/90 rounded-2xl border border-slate-700 p-4 flex flex-col gap-4">
    <header class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-xl font-semibold text-slate-100">
          {{ props.selectedCollection?.title ?? 'Select a collection' }}
        </h3>
        <p class="text-sm text-slate-300">Tap to play instantly, drag cards to the track deck.</p>
      </div>
      <input
        v-model="searchQuery"
        type="search"
        class="w-64 max-w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100"
        placeholder="Search audio in all collections"
      />
      <label class="px-3 py-2 rounded-lg bg-indigo-400 hover:bg-indigo-300 text-slate-900 text-sm font-semibold cursor-pointer">
        Import Audio
        <input type="file" accept="audio/*" multiple class="hidden" @change="onImportChange" />
      </label>
    </header>

    <div
      class="flex-1 min-h-0 overflow-y-auto rounded-xl border border-dashed p-3"
      :class="isDropOver ? 'border-emerald-400 bg-emerald-400/10' : 'border-slate-700'"
      @drop="onDrop"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
    >
      <div
        v-if="!props.selectedCollection && !isSearchActive"
        class="h-full grid place-items-center text-slate-400 text-sm"
      >
        Create or select a collection to view audio files.
      </div>

      <div v-else-if="filteredAudioFiles.length > 0" class="grid grid-cols-6 gap-3">
        <article
          v-for="audio in filteredAudioFiles"
          :key="audio.id"
          class="rounded-xl border p-3 transition-all duration-200"
          :class="[
            selectedAudioId === audio.id ? 'bg-slate-700' : 'bg-slate-900 hover:bg-slate-700/70',
            isPlaying(audio.id)
              ? 'border-emerald-300 shadow-[0_0_0_2px_rgba(110,231,183,0.35),0_0_22px_rgba(16,185,129,0.45)] animate-pulse'
              : selectedAudioId === audio.id
                ? 'border-cyan-400'
                : 'border-slate-700',
          ]"
          draggable="true"
          @dragstart="(event) => onCardDragStart(audio, event)"
        >
          <button
            type="button"
            class="w-full text-left"
            @click="emit('playAudio', audio)"
            @auxclick="selectAudioForEdit(audio.id)"
          >
            <div class="aspect-square rounded-lg mb-2 bg-slate-700 overflow-hidden grid place-items-center">
              <img
                v-if="props.audioIconUrls[audio.id]"
                :src="props.audioIconUrls[audio.id]"
                :alt="audioDisplayTitle(audio)"
                class="w-full h-full object-cover"
              />
              <span v-else class="text-xs text-slate-300 uppercase">{{ audio.metadata.category }}</span>
            </div>
            <div class="text-sm font-medium text-slate-100 truncate">{{ audioDisplayTitle(audio) }}</div>
            <div class="text-xs text-slate-300 mt-1">
              {{ audio.metadata.category }}
              <span v-if="isSearchActive" class="text-slate-400">• {{ resolveCollectionTitle(audio.collectionName) }}</span>
            </div>
          </button>
          <button
            type="button"
            class="mt-2 w-full rounded-lg border border-cyan-500/60 bg-cyan-500/10 px-2 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
            @click="selectAudioForEdit(audio.id)"
          >
            Edit properties
          </button>
        </article>
      </div>

      <div v-else class="h-full grid place-items-center text-slate-400 text-sm">
        <span v-if="isSearchActive">No audio files found for "{{ searchQuery.trim() }}".</span>
        <span v-else-if="props.selectedCollection">This collection has no audio files yet.</span>
        <span v-else>Create or select a collection to view audio files.</span>
      </div>
    </div>

    <div v-if="selectedAudio" class="rounded-xl border border-slate-700 bg-slate-900/80 p-3 grid grid-cols-2 gap-3 text-sm text-slate-100">
      <div class="col-span-2 flex items-center justify-between">
        <p class="font-semibold truncate">Edit: {{ audioDisplayTitle(selectedAudio) }}</p>
        <div class="flex items-center gap-3">
          <label class="text-xs text-cyan-300 cursor-pointer">
            Change icon
            <input type="file" accept="image/*" class="hidden" @change="onSelectedAudioIconChange" />
          </label>
          <button
            type="button"
            class="rounded-md border border-rose-500/70 bg-rose-500/10 px-2 py-1 text-xs text-rose-200 hover:bg-rose-500/20"
            @click="deleteSelectedAudio"
          >
            Delete
          </button>
          <button
            type="button"
            class="rounded-md border border-slate-600 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
            @click="closeAudioProperties"
          >
            Close
          </button>
        </div>
      </div>

      <label class="col-span-2 space-y-1">
        <span class="text-xs text-slate-300">Title</span>
        <input
          type="text"
          class="w-full rounded-lg bg-slate-800 border border-slate-700 px-2 py-1"
          :value="selectedAudio.metadata.title ?? ''"
          :placeholder="selectedAudio.name"
          @input="
            updateSelectedAudioMeta({
              title: ($event.target as HTMLInputElement).value || null,
            })
          "
        />
      </label>

      <label class="space-y-1">
        <span class="text-xs text-slate-300">Category</span>
        <select
          class="w-full rounded-lg bg-slate-800 border border-slate-700 px-2 py-1"
          :value="selectedAudio.metadata.category"
          @change="updateSelectedAudioCategory(($event.target as HTMLSelectElement).value)"
        >
          <option value="music">music</option>
          <option value="effect">effect</option>
          <option value="sound">sound</option>
        </select>
      </label>

      <label class="space-y-1">
        <span class="text-xs text-slate-300">Volume ({{ selectedAudio.metadata.volume }}%)</span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          :value="selectedAudio.metadata.volume"
          class="w-full"
          @input="updateSelectedAudioMeta({ volume: Number(($event.target as HTMLInputElement).value) })"
        />
      </label>

      <label class="col-span-2 inline-flex items-center gap-2 text-slate-200">
        <input
          type="checkbox"
          :checked="selectedAudio.metadata.infiniteLoop"
          @change="updateSelectedAudioMeta({ infiniteLoop: ($event.target as HTMLInputElement).checked })"
        />
        Infinite loop
      </label>

      <label class="space-y-1">
        <span class="text-xs text-slate-300">Trim start (seconds)</span>
        <input
          type="number"
          min="0"
          step="0.1"
          class="w-full rounded-lg bg-slate-800 border border-slate-700 px-2 py-1"
          :value="selectedAudio.metadata.trimStart ?? ''"
          @input="
            updateSelectedAudioMeta({
              trimStart: ($event.target as HTMLInputElement).value
                ? Number(($event.target as HTMLInputElement).value)
                : null,
            })
          "
        />
      </label>

      <label class="space-y-1">
        <span class="text-xs text-slate-300">Trim end (seconds)</span>
        <input
          type="number"
          min="0"
          step="0.1"
          class="w-full rounded-lg bg-slate-800 border border-slate-700 px-2 py-1"
          :value="selectedAudio.metadata.trimEnd ?? ''"
          @input="
            updateSelectedAudioMeta({
              trimEnd: ($event.target as HTMLInputElement).value
                ? Number(($event.target as HTMLInputElement).value)
                : null,
            })
          "
        />
      </label>
    </div>
  </section>
</template>
