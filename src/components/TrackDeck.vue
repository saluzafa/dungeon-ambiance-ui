<script setup lang="ts">
import { ref } from 'vue'
import type { ActiveTrack, AudioFileEntry } from '@/types/soundboard'

const props = defineProps<{
  activeTracks: ActiveTrack[]
  allAudioFiles: AudioFileEntry[]
}>()

const emit = defineEmits<{
  playAudio: [audio: AudioFileEntry]
  stopTrack: [trackId: string]
  stopAll: []
}>()

const isDropOver = ref(false)

function onDrop(event: DragEvent): void {
  event.preventDefault()
  isDropOver.value = false

  const audioId = event.dataTransfer?.getData('application/x-audio-id')
  if (!audioId) {
    return
  }

  const audio = props.allAudioFiles.find((item) => item.id === audioId)
  if (audio) {
    emit('playAudio', audio)
  }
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
  <section
    class="rounded-2xl border p-4 bg-slate-950/90"
    :class="isDropOver ? 'border-cyan-400' : 'border-slate-700'"
    @drop="onDrop"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
  >
    <header class="flex items-center justify-between mb-3">
      <div>
        <h3 class="text-slate-100 text-lg font-semibold">Active Tracks</h3>
        <p class="text-xs text-slate-300">Drop cards here or click audio to play.</p>
      </div>
      <button
        class="px-3 py-2 rounded-lg text-sm font-semibold bg-rose-500 hover:bg-rose-400 text-slate-950"
        :disabled="props.activeTracks.length === 0"
        @click="emit('stopAll')"
      >
        Stop All
      </button>
    </header>

    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
      <article
        v-for="track in props.activeTracks"
        :key="track.id"
        class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 flex items-center justify-between gap-2"
      >
        <div>
          <div class="text-sm text-slate-100 truncate">{{ track.title }}</div>
          <div class="text-[11px] uppercase text-slate-400">{{ track.category }}</div>
        </div>
        <button
          class="px-2 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-xs text-slate-100"
          @click="emit('stopTrack', track.id)"
        >
          Stop
        </button>
      </article>
    </div>
  </section>
</template>
