import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { ActiveTrack, AudioCategory, AudioFileEntry, AudioMeta, CollectionEntry } from '@/types/soundboard'
import { loadFolderHandle, saveFolderHandle } from '@/utils/folderHandleStore'

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'])
const COLLECTION_META_FILE = 'collection.json'

interface CollectionMeta {
  title?: string | null
  iconImage?: string | null
}

const defaultAudioMeta: AudioMeta = {
  title: null,
  iconImage: null,
  category: 'sound',
  infiniteLoop: false,
  trimStart: null,
  trimEnd: null,
  volume: 100,
}

function extname(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.')
  return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : ''
}

function metadataFileNameForAudio(fileName: string): string {
  return `${fileName}.json`
}

function sanitizeAudioMeta(meta: Partial<AudioMeta> | null | undefined): AudioMeta {
  const category: AudioCategory =
    meta?.category === 'music' || meta?.category === 'effect' || meta?.category === 'sound'
      ? meta.category
      : defaultAudioMeta.category

  return {
    title: typeof meta?.title === 'string' && meta.title.trim().length > 0 ? meta.title.trim() : null,
    iconImage: typeof meta?.iconImage === 'string' ? meta.iconImage : null,
    category,
    infiniteLoop: Boolean(meta?.infiniteLoop),
    trimStart: typeof meta?.trimStart === 'number' ? Math.max(0, meta.trimStart) : null,
    trimEnd: typeof meta?.trimEnd === 'number' ? Math.max(0, meta.trimEnd) : null,
    volume:
      typeof meta?.volume === 'number' && Number.isFinite(meta.volume)
        ? Math.min(100, Math.max(0, Math.round(meta.volume)))
        : defaultAudioMeta.volume,
  }
}

function getAudioDisplayTitle(audio: AudioFileEntry): string {
  return audio.metadata.title?.trim() || audio.name
}

function getCollectionDisplayTitle(metaTitle: string | null | undefined, fallbackName: string): string {
  const trimmed = metaTitle?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : fallbackName
}

async function getTextFileJson<T>(
  dirHandle: FileSystemDirectoryHandle,
  fileName: string,
): Promise<T | null> {
  try {
    const handle = await dirHandle.getFileHandle(fileName)
    const file = await handle.getFile()
    const text = await file.text()
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

async function writeTextFileJson(
  dirHandle: FileSystemDirectoryHandle,
  fileName: string,
  value: unknown,
): Promise<void> {
  const handle = await dirHandle.getFileHandle(fileName, { create: true })
  const writable = await handle.createWritable()
  await writable.write(JSON.stringify(value, null, 2))
  await writable.close()
}

async function ensureDirectory(
  parent: FileSystemDirectoryHandle,
  name: string,
  create = true,
): Promise<FileSystemDirectoryHandle> {
  return parent.getDirectoryHandle(name, { create })
}

async function hasFolderPermission(
  handle: FileSystemDirectoryHandle,
  shouldRequest: boolean,
): Promise<boolean> {
  const opts: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' }
  if (!handle.queryPermission || !handle.requestPermission) {
    return true
  }

  const queried = await handle.queryPermission(opts)
  if (queried === 'granted') {
    return true
  }
  if (!shouldRequest) {
    return false
  }
  const requested = await handle.requestPermission(opts)
  return requested === 'granted'
}

function createTrackId(audioId: string): string {
  return `${audioId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function useSoundboard() {
  const rootHandle = ref<FileSystemDirectoryHandle | null>(null)
  const collections = ref<CollectionEntry[]>([])
  const selectedCollectionName = ref<string | null>(null)
  const activeTracks = ref<ActiveTrack[]>([])
  const globalVolume = ref(100)
  const loading = ref(false)
  const restoring = ref(false)
  const status = ref<string>('Connect a local folder to start.')

  const isFileSystemAccessSupported =
    typeof window !== 'undefined' &&
    'showDirectoryPicker' in window &&
    'indexedDB' in window &&
    'FileSystemDirectoryHandle' in window

  const selectedCollection = computed(() =>
    collections.value.find((collection) => collection.name === selectedCollectionName.value) ?? null,
  )

  const allAudioFiles = computed(() =>
    collections.value.flatMap((collection) => collection.audioFiles.map((audio) => audio)),
  )

  function clampVolume(volume: number): number {
    if (!Number.isFinite(volume)) {
      return 100
    }
    return Math.max(0, Math.min(100, Math.round(volume)))
  }

  function applyTrackOutputVolume(track: ActiveTrack): void {
    track.audioElement.volume = (track.volume / 100) * (globalVolume.value / 100)
  }

  function syncTrackTiming(trackId: string, element: HTMLAudioElement): void {
    const track = activeTracks.value.find((item) => item.id === trackId)
    if (!track) {
      return
    }

    track.currentSeconds = Math.max(0, element.currentTime || 0)
    const duration = Number.isFinite(element.duration) ? element.duration : 0
    track.totalSeconds = Math.max(0, duration)
  }

  async function writeCollectionMeta(collection: CollectionEntry): Promise<void> {
    await writeTextFileJson(collection.dirHandle, COLLECTION_META_FILE, {
      title: collection.title,
      iconImage: collection.iconImage,
    } satisfies CollectionMeta)
  }

  async function writeAudioMeta(audio: AudioFileEntry): Promise<void> {
    await writeTextFileJson(audio.audioDirHandle, audio.metadataFileName, audio.metadata)
  }

  async function loadCollections(handle: FileSystemDirectoryHandle): Promise<void> {
    const collectionsDir = await ensureDirectory(handle, 'collections', true)
    const nextCollections: CollectionEntry[] = []

    for await (const [, entry] of collectionsDir.entries()) {
      if (entry.kind !== 'directory') {
        continue
      }

      const dirHandle = entry as FileSystemDirectoryHandle
      const meta = await getTextFileJson<CollectionMeta>(dirHandle, COLLECTION_META_FILE)
      const audioDirHandle = await ensureDirectory(dirHandle, 'audio_files', true)
      const audioFiles: AudioFileEntry[] = []

      for await (const [, child] of audioDirHandle.entries()) {
        if (child.kind !== 'file') {
          continue
        }
        const fileHandle = child as FileSystemFileHandle
        if (!AUDIO_EXTENSIONS.has(extname(fileHandle.name))) {
          continue
        }

        const metadataFileName = metadataFileNameForAudio(fileHandle.name)
        const rawMeta = await getTextFileJson<Partial<AudioMeta>>(audioDirHandle, metadataFileName)
        const metadata = sanitizeAudioMeta(rawMeta)

        audioFiles.push({
          id: `${dirHandle.name}/${fileHandle.name}`,
          name: fileHandle.name,
          collectionName: dirHandle.name,
          fileHandle,
          audioDirHandle,
          metadataFileName,
          metadata,
        })
      }

      audioFiles.sort((a, b) => a.name.localeCompare(b.name))

      nextCollections.push({
        name: dirHandle.name,
        title: getCollectionDisplayTitle(meta?.title, dirHandle.name),
        iconImage: meta?.iconImage ?? null,
        dirHandle,
        audioDirHandle,
        audioFiles,
      })
    }

    nextCollections.sort((a, b) => a.name.localeCompare(b.name))
    collections.value = nextCollections

    if (!selectedCollectionName.value && nextCollections.length > 0) {
      selectedCollectionName.value = nextCollections[0]?.name ?? null
    } else if (
      selectedCollectionName.value &&
      !nextCollections.some((collection) => collection.name === selectedCollectionName.value)
    ) {
      selectedCollectionName.value = nextCollections[0]?.name ?? null
    }
  }

  async function loadFromDirectoryHandle(
    handle: FileSystemDirectoryHandle,
    options?: { restored?: boolean },
  ): Promise<boolean> {
    loading.value = true
    try {
      const granted = await hasFolderPermission(handle, true)
      if (!granted) {
        status.value = 'Folder permission was denied.'
        return false
      }

      rootHandle.value = handle
      await saveFolderHandle(handle)
      await loadCollections(handle)

      status.value = options?.restored
        ? `Reopened folder: ${handle.name}`
        : `Connected folder: ${handle.name}`
      return true
    } catch (error) {
      console.error(error)
      status.value = 'Unable to read folder. Verify permissions and folder structure.'
      return false
    } finally {
      loading.value = false
    }
  }

  async function connectFolder(): Promise<void> {
    if (!isFileSystemAccessSupported) {
      status.value = 'File System Access API is not supported in this browser.'
      return
    }

    const picker = window.showDirectoryPicker
    if (!picker) {
      status.value = 'Directory picker is not available.'
      return
    }

    try {
      const handle = await picker({ mode: 'readwrite' })
      await loadFromDirectoryHandle(handle)
    } catch {
      status.value = 'Folder selection cancelled.'
    }
  }

  async function tryRestoreLastFolder(): Promise<void> {
    if (!isFileSystemAccessSupported) {
      return
    }

    restoring.value = true
    try {
      const handle = await loadFolderHandle()
      if (!handle) {
        return
      }

      const granted = await hasFolderPermission(handle, true)
      if (!granted) {
        status.value = `Reconnect folder "${handle.name}" to restore access.`
        return
      }

      await loadFromDirectoryHandle(handle, { restored: true })
    } catch (error) {
      console.error(error)
      status.value = 'Could not restore previous folder. Connect it again.'
    } finally {
      restoring.value = false
    }
  }

  async function createCollection(name: string, iconFile?: File | null): Promise<void> {
    if (!rootHandle.value) {
      throw new Error('No root folder connected')
    }

    const trimmed = name.trim()
    if (!trimmed) {
      throw new Error('Collection name is required')
    }

    const collectionsDir = await ensureDirectory(rootHandle.value, 'collections', true)
    const dirHandle = await ensureDirectory(collectionsDir, trimmed, true)
    await ensureDirectory(dirHandle, 'audio_files', true)

    const newCollection: CollectionEntry = {
      name: trimmed,
      title: trimmed,
      iconImage: null,
      dirHandle,
      audioDirHandle: await ensureDirectory(dirHandle, 'audio_files', true),
      audioFiles: [],
    }

    if (iconFile) {
      const iconExt = extname(iconFile.name) || '.png'
      const iconName = `collection-icon${iconExt}`
      const iconHandle = await dirHandle.getFileHandle(iconName, { create: true })
      const writable = await iconHandle.createWritable()
      await writable.write(await iconFile.arrayBuffer())
      await writable.close()
      newCollection.iconImage = iconName
    }

    await writeCollectionMeta(newCollection)
    await loadCollections(rootHandle.value)
    selectedCollectionName.value = trimmed
  }

  async function importAudioFiles(collectionName: string, files: File[]): Promise<void> {
    const collection = collections.value.find((item) => item.name === collectionName)
    if (!collection || files.length === 0) {
      return
    }

    for (const file of files) {
      if (!AUDIO_EXTENSIONS.has(extname(file.name))) {
        continue
      }
      const handle = await collection.audioDirHandle.getFileHandle(file.name, { create: true })
      const writable = await handle.createWritable()
      await writable.write(await file.arrayBuffer())
      await writable.close()

      const metaFileName = metadataFileNameForAudio(file.name)
      await writeTextFileJson(collection.audioDirHandle, metaFileName, defaultAudioMeta)
    }

    if (rootHandle.value) {
      await loadCollections(rootHandle.value)
    }
  }

  async function setCollectionIcon(collectionName: string, iconFile: File | null): Promise<void> {
    const collection = collections.value.find((item) => item.name === collectionName)
    if (!collection) {
      return
    }

    if (iconFile) {
      const iconExt = extname(iconFile.name) || '.png'
      const iconName = `collection-icon${iconExt}`
      const handle = await collection.dirHandle.getFileHandle(iconName, { create: true })
      const writable = await handle.createWritable()
      await writable.write(await iconFile.arrayBuffer())
      await writable.close()
      collection.iconImage = iconName
    } else {
      collection.iconImage = null
    }

    await writeCollectionMeta(collection)
    if (rootHandle.value) {
      await loadCollections(rootHandle.value)
    }
  }

  async function setCollectionTitle(collectionName: string, title: string): Promise<void> {
    const collection = collections.value.find((item) => item.name === collectionName)
    if (!collection) {
      return
    }

    collection.title = getCollectionDisplayTitle(title, collection.name)
    await writeCollectionMeta(collection)

    if (rootHandle.value) {
      await loadCollections(rootHandle.value)
    }
  }

  async function deleteCollection(collectionName: string): Promise<void> {
    if (!rootHandle.value) {
      throw new Error('No root folder connected')
    }

    const collection = collections.value.find((item) => item.name === collectionName)
    if (!collection) {
      return
    }

    const activeTrackIds = activeTracks.value
      .filter((track) => track.audioId.startsWith(`${collectionName}/`))
      .map((track) => track.id)
    for (const trackId of activeTrackIds) {
      stopTrack(trackId)
    }

    const collectionsDir = await ensureDirectory(rootHandle.value, 'collections', true)
    await collectionsDir.removeEntry(collectionName, { recursive: true })
    await loadCollections(rootHandle.value)
    status.value = `Deleted collection: ${collection.title}`
  }

  function stopTrack(trackId: string): void {
    const track = activeTracks.value.find((item) => item.id === trackId)
    if (!track) {
      return
    }

    track.audioElement.pause()
    track.cleanup()
    activeTracks.value = activeTracks.value.filter((item) => item.id !== trackId)
  }

  function stopAllTracks(): void {
    for (const track of [...activeTracks.value]) {
      stopTrack(track.id)
    }
  }

  function updateTrackVolume(trackId: string, volume: number): void {
    const track = activeTracks.value.find((item) => item.id === trackId)
    if (!track) {
      return
    }

    track.volume = clampVolume(volume)
    applyTrackOutputVolume(track)
  }

  function setGlobalVolume(volume: number): void {
    globalVolume.value = clampVolume(volume)
  }

  async function playAudio(audio: AudioFileEntry): Promise<void> {
    if (
      audio.metadata.category === 'music' &&
      activeTracks.value.some((track) => track.audioId === audio.id)
    ) {
      return
    }

    const file = await audio.fileHandle.getFile()
    const sourceUrl = URL.createObjectURL(file)
    const element = new Audio(sourceUrl)
    const trackId = createTrackId(audio.id)

    const start = audio.metadata.trimStart ?? 0
    const boundedStart = Math.max(0, start)
    const trackVolume = clampVolume(audio.metadata.volume ?? 100)

    const onLoadedMetadata = () => {
      element.currentTime = Math.min(boundedStart, element.duration || boundedStart)
      syncTrackTiming(trackId, element)
      void element.play()
    }

    const onTimeUpdate = () => {
      syncTrackTiming(trackId, element)
      const end = audio.metadata.trimEnd
      if (end === null || end === undefined) {
        return
      }
      if (element.currentTime < end) {
        return
      }

      if (audio.metadata.infiniteLoop) {
        element.currentTime = boundedStart
        void element.play()
      } else {
        stopTrack(trackId)
      }
    }

    const onEnded = () => {
      if (audio.metadata.infiniteLoop && (audio.metadata.trimEnd === null || audio.metadata.trimEnd === undefined)) {
        element.currentTime = boundedStart
        void element.play()
        return
      }
      stopTrack(trackId)
    }

    element.addEventListener('loadedmetadata', onLoadedMetadata)
    element.addEventListener('timeupdate', onTimeUpdate)
    element.addEventListener('ended', onEnded)

    const cleanup = () => {
      element.removeEventListener('loadedmetadata', onLoadedMetadata)
      element.removeEventListener('timeupdate', onTimeUpdate)
      element.removeEventListener('ended', onEnded)
      URL.revokeObjectURL(sourceUrl)
    }

    activeTracks.value.push({
      id: trackId,
      audioId: audio.id,
      title: `${
        collections.value.find((collection) => collection.name === audio.collectionName)?.title ??
        audio.collectionName
      } / ${getAudioDisplayTitle(audio)}`,
      category: audio.metadata.category,
      volume: trackVolume,
      currentSeconds: boundedStart,
      totalSeconds: 0,
      audioElement: element,
      sourceUrl,
      startedAt: Date.now(),
      cleanup,
    })

    const createdTrack = activeTracks.value.find((track) => track.id === trackId)
    if (createdTrack) {
      applyTrackOutputVolume(createdTrack)
    }
  }

  async function updateAudioMeta(
    audioId: string,
    patch: Partial<AudioMeta>,
  ): Promise<void> {
    const audio = allAudioFiles.value.find((entry) => entry.id === audioId)
    if (!audio) {
      return
    }

    audio.metadata = sanitizeAudioMeta({ ...audio.metadata, ...patch })

    if (
      audio.metadata.trimStart !== null &&
      audio.metadata.trimEnd !== null &&
      audio.metadata.trimStart > audio.metadata.trimEnd
    ) {
      audio.metadata.trimEnd = audio.metadata.trimStart
    }

    await writeAudioMeta(audio)
  }

  async function setAudioIcon(audioId: string, iconFile: File | null): Promise<void> {
    const audio = allAudioFiles.value.find((entry) => entry.id === audioId)
    if (!audio) {
      return
    }

    if (iconFile) {
      const iconExt = extname(iconFile.name) || '.png'
      const iconName = `${audio.name}.icon${iconExt}`
      const iconHandle = await audio.audioDirHandle.getFileHandle(iconName, { create: true })
      const writable = await iconHandle.createWritable()
      await writable.write(await iconFile.arrayBuffer())
      await writable.close()
      audio.metadata.iconImage = iconName
    } else {
      audio.metadata.iconImage = null
    }

    await writeAudioMeta(audio)
  }

  async function resolveCollectionIconUrl(collection: CollectionEntry): Promise<string | null> {
    if (!collection.iconImage) {
      return null
    }
    try {
      const handle = await collection.dirHandle.getFileHandle(collection.iconImage)
      const file = await handle.getFile()
      return URL.createObjectURL(file)
    } catch {
      return null
    }
  }

  async function resolveAudioIconUrl(audio: AudioFileEntry): Promise<string | null> {
    const iconName = audio.metadata.iconImage
    if (!iconName) {
      return null
    }
    try {
      const handle = await audio.audioDirHandle.getFileHandle(iconName)
      const file = await handle.getFile()
      return URL.createObjectURL(file)
    } catch {
      return null
    }
  }

  onBeforeUnmount(() => {
    stopAllTracks()
  })

  watch(globalVolume, () => {
    for (const track of activeTracks.value) {
      applyTrackOutputVolume(track)
    }
  })

  return {
    rootHandle,
    collections,
    selectedCollectionName,
    selectedCollection,
    allAudioFiles,
    activeTracks,
    globalVolume,
    status,
    loading,
    restoring,
    isFileSystemAccessSupported,
    connectFolder,
    tryRestoreLastFolder,
    createCollection,
    importAudioFiles,
    setCollectionIcon,
    setCollectionTitle,
    deleteCollection,
    playAudio,
    stopTrack,
    stopAllTracks,
    updateTrackVolume,
    setGlobalVolume,
    updateAudioMeta,
    setAudioIcon,
    resolveCollectionIconUrl,
    resolveAudioIconUrl,
  }
}
