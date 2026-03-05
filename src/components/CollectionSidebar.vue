<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { CollectionEntry } from '@/types/soundboard'

const props = defineProps<{
  collections: CollectionEntry[]
  collectionIconUrls: Record<string, string>
  selectedCollectionName: string | null
  rootFolderName: string | null
}>()

const emit = defineEmits<{
  selectCollection: [name: string]
  createCollection: [name: string, iconFile: File | null]
  connectFolder: []
  updateCollectionIcon: [collectionName: string, iconFile: File | null]
  updateCollectionTitle: [collectionName: string, title: string]
}>()

const newCollectionName = ref('')
const newCollectionIconFile = ref<File | null>(null)
const editingCollectionName = ref<string | null>(null)
const editingCollectionTitle = ref('')
const collectionTitleInputs = new Map<string, HTMLInputElement>()

function onCreateCollection(): void {
  const name = newCollectionName.value.trim()
  if (!name) {
    return
  }
  emit('createCollection', name, newCollectionIconFile.value)
  newCollectionName.value = ''
  newCollectionIconFile.value = null
}

function onCollectionIconChange(event: Event): void {
  const input = event.target as HTMLInputElement
  newCollectionIconFile.value = input.files?.[0] ?? null
}

function onExistingCollectionIconChange(collectionName: string, event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  emit('updateCollectionIcon', collectionName, file)
  input.value = ''
}

function startCollectionTitleEdit(collection: CollectionEntry): void {
  editingCollectionName.value = collection.name
  editingCollectionTitle.value = collection.title
  void nextTick(() => {
    const input = collectionTitleInputs.get(collection.name)
    input?.focus()
    input?.select()
  })
}

function cancelCollectionTitleEdit(): void {
  editingCollectionName.value = null
  editingCollectionTitle.value = ''
}

function commitCollectionTitleEdit(collectionName: string): void {
  const nextTitle = editingCollectionTitle.value.trim()
  emit('updateCollectionTitle', collectionName, nextTitle)
  cancelCollectionTitleEdit()
}

function setCollectionTitleInput(collectionName: string, element: HTMLInputElement | null): void {
  if (element) {
    collectionTitleInputs.set(collectionName, element)
    return
  }
  collectionTitleInputs.delete(collectionName)
}
</script>

<template>
  <aside class="bg-slate-900/95 text-slate-100 p-4 rounded-2xl border border-slate-700 flex flex-col gap-4 h-full">
    <div class="flex items-center justify-between">
      <h2 class="text-lg font-semibold tracking-wide">Soundboard</h2>
      <button
        class="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-900 font-semibold text-sm"
        @click="emit('connectFolder')"
      >
        Connect Folder
      </button>
    </div>

    <div class="text-xs text-slate-300 truncate">
      Root: {{ props.rootFolderName ?? 'Not connected' }}
    </div>

    <div class="space-y-2">
      <label class="text-xs uppercase tracking-wider text-slate-300">Create Collection</label>
      <input
        v-model="newCollectionName"
        class="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
        placeholder="Collection name"
      />
      <input
        type="file"
        accept="image/*"
        class="w-full text-xs text-slate-200"
        @change="onCollectionIconChange"
      />
      <button
        class="w-full px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold text-sm"
        @click="onCreateCollection"
      >
        Add Collection
      </button>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
      <button
        v-for="collection in props.collections"
        :key="collection.name"
        class="w-full text-left p-3 rounded-lg border transition"
        :class="
          props.selectedCollectionName === collection.name
            ? 'border-sky-400 bg-slate-800'
            : 'border-slate-700 bg-slate-900/70 hover:bg-slate-800'
        "
        @click="emit('selectCollection', collection.name)"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0 flex items-center gap-2">
            <img
              v-if="props.collectionIconUrls[collection.name]"
              :src="props.collectionIconUrls[collection.name]"
              :alt="`${collection.title} icon`"
              class="h-6 w-6 rounded object-cover border border-slate-600 shrink-0"
            />
            <input
              v-if="editingCollectionName === collection.name"
              :ref="(element) => setCollectionTitleInput(collection.name, element as HTMLInputElement | null)"
              v-model="editingCollectionTitle"
              type="text"
              class="w-full rounded bg-slate-700/80 border border-slate-500 px-2 py-1 text-sm font-medium"
              @click.stop
              @keydown.enter.prevent="commitCollectionTitleEdit(collection.name)"
              @keydown.esc.prevent="cancelCollectionTitleEdit"
              @blur="commitCollectionTitleEdit(collection.name)"
            />
            <span
              v-else
              class="font-medium truncate"
              @dblclick.stop="startCollectionTitleEdit(collection)"
            >
              {{ collection.title }}
            </span>
          </div>
          <span class="text-xs text-slate-300">{{ collection.audioFiles.length }} files</span>
        </div>
        <label class="mt-2 block text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer">
          Update icon
          <input
            type="file"
            accept="image/*"
            class="hidden"
            @change="(event) => onExistingCollectionIconChange(collection.name, event)"
          />
        </label>
      </button>
    </div>
  </aside>
</template>
