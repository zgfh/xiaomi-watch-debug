import { initializeJournal, journal } from './logger.js'
import nativeRequest from '@system.request'
import nativeVibrator from '@system.vibrator'
import nativeFile from '@system.file'

let activeTest = null
let backgroundPolling = null
const moduleErrors = {}

function describeModule(value) {
  if (!value) return { loaded: false, keys: [] }
  try {
    return { loaded: true, keys: Object.keys(value).sort() }
  } catch (error) {
    return { loaded: true, keys: [], inspectError: String(error) }
  }
}

function load(name) {
  try {
    const module = require('@system.' + name)
    if (!module) moduleErrors[name] = 'MODULE_RETURNED_EMPTY'
    return module && (module.default || module)
  } catch (error) {
    moduleErrors[name] = String(error)
    return null
  }
}

function methodTypes(value, names) {
  const result = {}
  names.forEach(name => {
    try { result[name] = typeof (value && value[name]) } catch (error) { result[name] = 'throws: ' + String(error) }
  })
  return result
}

function record(runId, message, data) {
  journal.add('INFO', message, { source: 'app.ux', value: data }, {
    run_id: runId,
    script_id: 'background.app-context'
  })
}

function releaseFile(file, uri, runId) {
  if (!file || typeof file.delete !== 'function' || !uri) {
    record(runId, 'background.app.request.cleanup', { result: 'unavailable', uri: uri || null })
    return
  }
  try {
    file.delete({
      uri,
      success() { record(runId, 'background.app.request.cleanup', { result: 'deleted' }) },
      fail(data, code) { record(runId, 'background.app.request.cleanup', { result: 'failed', data, code }) }
    })
  } catch (error) {
    record(runId, 'background.app.request.cleanup', { result: 'error', error: String(error) })
  }
}

function startRequestTimerTest(options) {
  options = options || {}
  if (activeTest) return Promise.reject(new Error('APP_BACKGROUND_TEST_ACTIVE'))

  const importedRequest = nativeRequest && (nativeRequest.default || nativeRequest)
  const importedVibrator = nativeVibrator && (nativeVibrator.default || nativeVibrator)
  const importedFile = nativeFile && (nativeFile.default || nativeFile)
  const dynamicRequest = load('request')
  const dynamicVibrator = load('vibrator')
  const dynamicFile = load('file')
  const request = options.request && typeof options.request.download === 'function'
    ? options.request : importedRequest && typeof importedRequest.download === 'function' ? importedRequest : dynamicRequest
  const vibrator = options.vibrator && typeof options.vibrator.vibrate === 'function'
    ? options.vibrator : importedVibrator && typeof importedVibrator.vibrate === 'function' ? importedVibrator : dynamicVibrator
  const file = options.file && typeof options.file.delete === 'function'
    ? options.file : importedFile && typeof importedFile.delete === 'function' ? importedFile : dynamicFile
  const runId = String(options.runId || Date.now())
  record(runId, 'background.app.api.probe', {
    request: describeModule(options.request),
    importedRequest: describeModule(importedRequest),
    dynamicRequest: describeModule(dynamicRequest),
    vibrator: describeModule(options.vibrator),
    importedVibrator: describeModule(importedVibrator),
    dynamicVibrator: describeModule(dynamicVibrator),
    file: describeModule(options.file),
    importedFile: describeModule(importedFile),
    dynamicFile: describeModule(dynamicFile),
    methods: {
      request: methodTypes(request, ['download', 'onDownloadComplete']),
      vibrator: methodTypes(vibrator, ['vibrate']),
      file: methodTypes(file, ['delete'])
    },
    moduleErrors: { ...moduleErrors },
    selected: {
      request: request === options.request ? 'page-api' : request === importedRequest ? 'static-import' : 'dynamic-require',
      vibrator: vibrator === options.vibrator ? 'page-api' : vibrator === importedVibrator ? 'static-import' : 'dynamic-require',
      file: file === options.file ? 'page-api' : file === importedFile ? 'static-import' : 'dynamic-require'
    }
  })
  if (!request || typeof request.download !== 'function') {
    return Promise.reject(new Error('APP_SYSTEM_REQUEST_UNAVAILABLE'))
  }
  if (!vibrator || typeof vibrator.vibrate !== 'function') {
    return Promise.reject(new Error('APP_SYSTEM_VIBRATOR_UNAVAILABLE'))
  }

  const seconds = Math.max(1, Math.min(180, Number(options.seconds) || 90))
  const timerMs = Math.max(5000, Math.min(300000, Number(options.timerMs) || 60000))
  const timerOffsets = Array.isArray(options.timerOffsets)
    ? options.timerOffsets.slice(0, 8).map(value => Math.max(5000, Math.min(300000, Number(value) || 0)))
    : [timerMs]
  if (!timerOffsets.length || timerOffsets.some(value => !Number.isFinite(value))) {
    return Promise.reject(new Error('APP_BACKGROUND_TIMER_OFFSETS_INVALID'))
  }
  const startedAt = Date.now()
  activeTest = { runId, startedAt, timers: [] }

  return initializeJournal().then(() => new Promise((resolve, reject) => {
    let timersDone = 0
    let downloadDone = false
    let downloadResult = { state: 'PENDING' }
    const timerResults = new Array(timerOffsets.length)
    let timeout = null
    function finishIfReady() {
      if (timersDone !== timerOffsets.length || !downloadDone) return
      if (timeout) clearTimeout(timeout)
      if (activeTest && activeTest.runId === runId) activeTest = null
      resolve({ state: 'FINISHED', runId, timer: timerResults[0], timers: timerResults, download: downloadResult })
    }

    record(runId, 'background.app.request.begin', { startedAt, seconds, timerOffsets })
    try {
      request.download({
        url: 'http://xiaomi-watch.t.daozzg.com/debug/data?seconds=' + seconds,
        filename: 'banddebug-app-background-stream.txt',
        success(response) {
          const current = activeTest
          if (!current || current.runId !== runId) return
          const token = response && response.token
          if (!token) {
            record(runId, 'background.app.request.start.failed', { reason: 'NO_DOWNLOAD_TOKEN', response })
            activeTest = null
            reject(new Error('APP_DOWNLOAD_TOKEN_MISSING'))
            return
          }

          const armedAt = Date.now()
          const timerTargets = timerOffsets.map(offset => ({ offsetMs: offset, targetAt: armedAt + offset }))
          record(runId, 'background.app.request.started', { tokenReceived: true, armedAt, timerTargets })
          try {
            if (typeof options.onArmed === 'function') {
              options.onArmed({ state: 'ARMED', runId, startedAt, armedAt, timerTargets, seconds })
            }
          } catch (error) {
            record(runId, 'background.app.armed.callback.error', { error: String(error) })
          }
          timeout = setTimeout(() => {
            record(runId, 'background.app.timeout', {
              elapsedMs: Date.now() - startedAt, timersDone, timerCount: timerOffsets.length, downloadDone
            })
            activeTest.timers.forEach(timer => clearTimeout(timer))
            if (activeTest && activeTest.runId === runId) activeTest = null
            resolve({ state: 'TIMEOUT', runId, timer: timerResults[0], timers: timerResults, download: downloadResult })
          }, seconds * 1000 + 120000)
          timerTargets.forEach((target, index) => {
            const timer = setTimeout(() => {
              if (!activeTest || activeTest.runId !== runId) return
              const actualAt = Date.now()
              const timerResult = { index: index + 1, offsetMs: target.offsetMs, targetAt: target.targetAt, actualAt, delayMs: actualAt - target.targetAt }
              record(runId, 'background.app.timer.callback', timerResult)
              try {
                const returned = vibrator.vibrate({ mode: 'long' })
                timerResult.vibration = { mode: 'long', result: 'called', returned }
              } catch (error) {
                timerResult.vibration = { mode: 'long', result: 'error', error: String(error) }
              }
              timerResults[index] = timerResult
              record(runId, 'background.app.vibration.call', timerResult)
              timersDone++
              finishIfReady()
            }, target.offsetMs)
            current.timers.push(timer)
          })

          if (typeof request.onDownloadComplete === 'function') {
            try {
              request.onDownloadComplete({
                token,
                success(result) {
                  const uri = result && result.uri || null
                  record(runId, 'background.app.request.complete', {
                    completedAt: Date.now(), elapsedMs: Date.now() - startedAt, uri
                  })
                  releaseFile(file, uri, runId)
                  downloadResult = { state: 'COMPLETE', completedAt: Date.now(), uri }
                  downloadDone = true
                  finishIfReady()
                },
                fail(data, code) {
                  record(runId, 'background.app.request.complete.failed', {
                    completedAt: Date.now(), elapsedMs: Date.now() - startedAt, data, code
                  })
                  downloadResult = { state: 'FAILED', completedAt: Date.now(), data, code }
                  downloadDone = true
                  finishIfReady()
                }
              })
            } catch (error) {
              record(runId, 'background.app.request.listener.error', { error: String(error) })
            }
          } else {
            record(runId, 'background.app.request.listener.unavailable', {})
            downloadResult = { state: 'LISTENER_UNAVAILABLE' }
            downloadDone = true
          }

          finishIfReady()
        },
        fail(data, code) {
          record(runId, 'background.app.request.start.failed', {
            elapsedMs: Date.now() - startedAt, data, code
          })
          if (activeTest) activeTest.timers.forEach(timer => clearTimeout(timer))
          activeTest = null
          reject(new Error('APP_DOWNLOAD_START_FAILED ' + code + ' ' + String(data)))
        }
      })
    } catch (error) {
      record(runId, 'background.app.request.start.error', { error: String(error) })
      activeTest = null
      reject(error)
    }
  }))
}

function startBackgroundPolling(options) {
  options = options || {}
  if (backgroundPolling) return { started: true, alreadyRunning: true }
  const request = options.request && typeof options.request.download === 'function'
    ? options.request : nativeRequest && (nativeRequest.default || nativeRequest)
  const file = options.file && typeof options.file.delete === 'function'
    ? options.file : nativeFile && (nativeFile.default || nativeFile)
  if (!request || typeof request.download !== 'function' || typeof options.onPoll !== 'function') {
    record('background-poll', 'background.poll.unavailable', {
      requestDownload: !!(request && typeof request.download === 'function'),
      onPoll: typeof options.onPoll
    })
    return { started: false, error: 'BACKGROUND_POLL_API_UNAVAILABLE' }
  }

  const state = { request, file, onPoll: options.onPoll, stopped: false, keepAlivePaused: false, keepAliveActive: false, pollTimer: null, retryTimer: null, pollBusy: false }
  backgroundPolling = state
  function tick() {
    if (state.stopped || state.pollBusy) return
    state.pollBusy = true
    try {
      const result = state.onPoll()
      Promise.resolve(result).catch(error => {
        record('background-poll', 'background.poll.callback.error', { error: String(error) })
      }).finally(() => { state.pollBusy = false })
    } catch (error) {
      state.pollBusy = false
      record('background-poll', 'background.poll.callback.error', { error: String(error) })
    }
  }
  function retry() {
    if (state.stopped || state.keepAlivePaused || state.retryTimer) return
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null
      keepAlive()
    }, 5000)
  }
  function keepAlive() {
    if (state.stopped || state.keepAlivePaused || state.keepAliveActive) return
    state.keepAliveActive = true
    record('background-poll', 'background.poll.keepalive.start', { at: Date.now(), seconds: 180 })
    try {
      request.download({
        url: 'http://xiaomi-watch.t.daozzg.com/debug/data?seconds=180',
        filename: 'banddebug-background-poll-stream.txt',
        success(response) {
          const token = response && response.token
          if (!token) {
            state.keepAliveActive = false
            record('background-poll', 'background.poll.keepalive.failed', { reason: 'NO_DOWNLOAD_TOKEN' })
            retry()
            return
          }
          record('background-poll', 'background.poll.keepalive.active', { at: Date.now() })
          if (typeof request.onDownloadComplete !== 'function') {
            state.keepAliveActive = false
            record('background-poll', 'background.poll.keepalive.listener-unavailable', {})
            retry()
            return
          }
          try {
            request.onDownloadComplete({
              token,
              success(result) {
                const uri = result && result.uri
                state.keepAliveActive = false
                record('background-poll', 'background.poll.keepalive.complete', { at: Date.now() })
                releaseFile(file, uri, 'background-poll')
                retry()
              },
              fail(data, code) {
                record('background-poll', 'background.poll.keepalive.complete-failed', { data, code })
                state.keepAliveActive = false
                retry()
              }
            })
          } catch (error) {
            record('background-poll', 'background.poll.keepalive.listen-error', { error: String(error) })
            state.keepAliveActive = false
            retry()
          }
        },
        fail(data, code) {
          state.keepAliveActive = false
          record('background-poll', 'background.poll.keepalive.start-failed', { data, code })
          retry()
        }
      })
    } catch (error) {
      state.keepAliveActive = false
      record('background-poll', 'background.poll.keepalive.start-error', { error: String(error) })
      retry()
    }
  }
  state.keepAlive = keepAlive
  state.pollTimer = setInterval(tick, Math.max(3000, Math.min(30000, Number(options.intervalMs) || 5000)))
  tick()
  keepAlive()
  record('background-poll', 'background.poll.started', { at: Date.now(), intervalMs: options.intervalMs || 5000 })
  return { started: true, intervalMs: options.intervalMs || 5000 }
}

function stopBackgroundPolling() {
  if (!backgroundPolling) return
  const state = backgroundPolling
  state.stopped = true
  if (state.pollTimer) clearInterval(state.pollTimer)
  if (state.retryTimer) clearTimeout(state.retryTimer)
  backgroundPolling = null
  record('background-poll', 'background.poll.stopped', { at: Date.now() })
}

function pauseBackgroundKeepalive() {
  if (!backgroundPolling) return
  backgroundPolling.keepAlivePaused = true
  if (backgroundPolling.retryTimer) clearTimeout(backgroundPolling.retryTimer)
  backgroundPolling.retryTimer = null
  record('background-poll', 'background.poll.keepalive.paused', { at: Date.now() })
}

function resumeBackgroundKeepalive() {
  if (!backgroundPolling || backgroundPolling.stopped) return
  backgroundPolling.keepAlivePaused = false
  record('background-poll', 'background.poll.keepalive.resumed', { at: Date.now() })
  backgroundPolling.keepAlive()
}

function onLifecycle(event) {
  if (activeTest) record(activeTest.runId, 'background.app.lifecycle', { event, at: Date.now() })
  if (backgroundPolling) record('background-poll', 'background.poll.lifecycle', { event, at: Date.now() })
}

export default { startRequestTimerTest, startBackgroundPolling, stopBackgroundPolling, pauseBackgroundKeepalive, resumeBackgroundKeepalive, onLifecycle }
