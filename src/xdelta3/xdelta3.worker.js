import createXdelta3Module from './xdelta3.js'

const bufferSize = 4 * 1024 * 1024
const cacheSize = 32

let module = undefined
const state = {
  sourceFile: undefined,
  patchFile: undefined,
  errorMessage: undefined,
}

// eslint-disable-next-line no-undef
const reader = new FileReaderSync()

function readSource(buffer, offset, size) {
  return readFile(state.sourceFile, buffer, Number(offset), size)
}

function readPatch(buffer, offset, size) {
  return readFile(state.patchFile, buffer, Number(offset), size)
}

function readFile(file, buffer, offset, size) {
  const end = Math.min(file.size, offset + size)
  const blob = file.slice(offset, end)
  const read = end - offset
  const data = reader.readAsArrayBuffer(blob)
  module.HEAP8.set(new Uint8Array(data), buffer)
  return read
}

let syncHandle = null
let writeOffset = 0
let useOpfs = false
const OPFS_TEMP_NAME = "p2_patched_temp.bin"

function outputFile(buffer, size) {
  if (useOpfs && syncHandle) {
    const chunk = new Uint8Array(module.HEAP8.buffer, buffer, size)
    syncHandle.write(chunk, { at: writeOffset })
    writeOffset += size
    postMessage({ final: false, bytesWritten: size, totalWritten: writeOffset })
  } else {
    // Transfer buffer ownership to main thread with ZERO memory duplication
    const chunk = module.HEAP8.slice(buffer, buffer + size)
    postMessage({ final: false, bytes: chunk.buffer }, [chunk.buffer])
  }
}

function reportError(buffer) {
  state.errorMessage = module.UTF8ToString(buffer)
}

onmessage = async function (event) {
  if (!event.data) {
    return
  }
  const { command, sourceFile, patchFile, disableChecksum } = event.data
  if (command !== "start") {
    return
  }

  state.sourceFile = sourceFile
  state.patchFile = patchFile
  state.errorMessage = undefined
  syncHandle = null
  writeOffset = 0
  useOpfs = false

  // Try initializing OPFS (Origin Private File System) for streaming directly to disk
  if (typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.getDirectory === "function") {
    try {
      const root = await navigator.storage.getDirectory()
      try { await root.removeEntry(OPFS_TEMP_NAME) } catch (_) {}
      const fileHandle = await root.getFileHandle(OPFS_TEMP_NAME, { create: true })
      if (typeof fileHandle.createSyncAccessHandle === "function") {
        syncHandle = await fileHandle.createSyncAccessHandle()
        syncHandle.truncate(0)
        useOpfs = true
      }
    } catch (opfsErr) {
      syncHandle = null
      useOpfs = false
    }
  }

  try {
    module = await createXdelta3Module()
    module.readPatch = readPatch
    module.readSource = readSource
    module.outputFile = outputFile
    module.reportError = reportError
    const result = module.callMain([bufferSize.toString(), cacheSize.toString(), disableChecksum.toString()])

    if (syncHandle) {
      syncHandle.flush()
      syncHandle.close()
      syncHandle = null
    }

    if (result !== 0) {
      postMessage({ final: true, error: true, errorCode: result, errorMessage: state.errorMessage })
    } else {
      postMessage({ final: true, error: false, opfs: useOpfs, opfsFileName: OPFS_TEMP_NAME, totalSize: writeOffset })
    }
  } catch (e) {
    console.error(e)
    if (syncHandle) {
      try { syncHandle.close() } catch (_) {}
      syncHandle = null
    }
    postMessage({ final: true, error: true, errorMessage: state.errorMessage || (e && e.message) })
  }
  module = undefined
}
