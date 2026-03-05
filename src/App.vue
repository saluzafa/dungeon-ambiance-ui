<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AudioBrowser from '@/components/AudioBrowser.vue'
import CollectionSidebar from '@/components/CollectionSidebar.vue'
import TrackDeck from '@/components/TrackDeck.vue'
import { useSoundboard } from '@/composables/useSoundboard'

const {
  rootHandle,
  collections,
  selectedCollectionName,
  selectedCollection,
  allAudioFiles,
  activeTracks,
  status,
  loading,
  restoring,
  isFileSystemAccessSupported,
  connectFolder,
  tryRestoreLastFolder,
  createCollection,
  importAudioFiles,
  setCollectionIcon,
  playAudio,
  stopTrack,
  stopAllTracks,
  updateAudioMeta,
  setAudioIcon,
  resolveAudioIconUrl,
} = useSoundboard()

const audioIconUrls = ref<Record<string, string>>({})

const rootFolderName = computed(() => rootHandle.value?.name ?? null)
const canInteract = computed(() => isFileSystemAccessSupported && !!rootHandle.value)

async function refreshAudioIconUrls(): Promise<void> {
  for (const url of Object.values(audioIconUrls.value)) {
    URL.revokeObjectURL(url)
  }

  const next: Record<string, string> = {}
  for (const audio of allAudioFiles.value) {
    const url = await resolveAudioIconUrl(audio)
    if (url) {
      next[audio.id] = url
    }
  }

  audioIconUrls.value = next
}

onMounted(async () => {
  await tryRestoreLastFolder()
})

watch(
  () => allAudioFiles.value.map((audio) => `${audio.id}-${audio.metadata.iconImage}`).join('|'),
  async () => {
    await refreshAudioIconUrls()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  for (const url of Object.values(audioIconUrls.value)) {
    URL.revokeObjectURL(url)
  }
})
</script>

<template>
  <main class="min-h-screen w-full bg-[radial-gradient(circle_at_top,_#1f2a44_0%,_#0b1020_45%,_#05070f_100%)] text-slate-100 p-4 md:p-6">
    <div class="mx-auto w-full max-w-[1280px] h-[calc(100vh-2rem)] md:h-[calc(100vh-3rem)] grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4">
      <CollectionSidebar
        :collections="collections"
        :selected-collection-name="selectedCollectionName"
        :root-folder-name="rootFolderName"
        @connect-folder="connectFolder"
        @select-collection="(name) => (selectedCollectionName = name)"
        @create-collection="(name, iconFile) => createCollection(name, iconFile)"
        @update-collection-icon="(collectionName, file) => setCollectionIcon(collectionName, file)"
      />

      <section class="min-h-0 grid grid-rows-[1fr_auto] gap-4">
        <AudioBrowser
          :selected-collection="selectedCollection"
          :audio-icon-urls="audioIconUrls"
          @play-audio="playAudio"
          @update-meta="(audioId, patch) => updateAudioMeta(audioId, patch)"
          @set-audio-icon="(audioId, file) => setAudioIcon(audioId, file)"
          @import-files="(collectionName, files) => importAudioFiles(collectionName, files)"
        />

        <TrackDeck
          :active-tracks="activeTracks"
          :all-audio-files="allAudioFiles"
          @play-audio="playAudio"
          @stop-track="stopTrack"
          @stop-all="stopAllTracks"
        />
      </section>
    </div>

    <div class="fixed bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full border border-slate-600 bg-slate-900/80 text-xs backdrop-blur">
      {{ status }}
      <span v-if="loading || restoring" class="ml-2 text-sky-300">Loading…</span>
      <span v-if="!canInteract" class="ml-2 text-amber-300">File System Access API required.</span>
    </div>
  </main>
</template>
