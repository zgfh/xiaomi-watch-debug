import { initializeJournal, journal } from './logger.js'
import nativeRequest from '@system.request'
import nativeVibrator from '@system.vibrator'
import nativeFile from '@system.file'

let activeTest = null

function load(name) {
  try {
    const module = require('@system.' + name)
    return module && (module.default || module)
  } catch (error) {
    return null
  }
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
  const request = options.request && typeof options.request.download === 'function'
    ? options.request : importedRequest && typeof importedRequest.download === 'function' ? importedRequest : load('request')
  const vibrator = options.vibrator && typeof options.vibrator.vibrate === 'function'
    ? options.vibrator : importedVibrator && typeof importedVibrator.vibrate === 'function' ? importedVibrator : load('vibrator')
  const file = options.file && typeof options.file.delete === 'function'
    ? options.file : importedFile && typeof importedFile.delete === 'function' ? importedFile : load('file')
  if (!request || typeof request.download !== 'function') {
    return Promise.reject(new Error('APP_SYSTEM_REQUEST_UNAVAILABLE'))
  }
  if (!vibrator || typeof vibrator.vibrate !== 'function') {
    return Promise.reject(new Error('APP_SYSTEM_VIBRATOR_UNAVAILABLE'))
  }

  const runId = String(options.runId || Date.now())
  const seconds = Math.max(1, Math.min(180, Number(options.seconds) || 90))
  const timerMs = Math.max(5000, Math.min(300000, Number(options.timerMs) || 60000))
  const startedAt = Date.now()
  activeTest = { runId, startedAt, timer: null }

  return initializeJournal().then(() => new Promise((resolve, reject) => {
    let timerDone = false
    let downloadDone = false
    let downloadResult = { state: 'PENDING' }
    let timerResult = null
    let timeout = null
    function finishIfReady() {
      if (!timerDone || !downloadDone) return
      if (timeout) clearTimeout(timeout)
      if (activeTest && activeTest.runId === runId) activeTest = null
      resolve({ state: 'FINISHED', runId, timer: timerResult, download: downloadResult })
    }

    record(runId, 'background.app.request.begin', { startedAt, seconds, timerMs })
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

          const targetAt = Date.now() + timerMs
          record(runId, 'background.app.request.started', { tokenReceived: true, targetAt, timerMs })
          try {
            if (typeof options.onArmed === 'function') {
              options.onArmed({ state: 'ARMED', runId, startedAt, targetAt, seconds, timerMs })
            }
          } catch (error) {
            record(runId, 'background.app.armed.callback.error', { error: String(error) })
          }
          timeout = setTimeout(() => {
            record(runId, 'background.app.timeout', {
              elapsedMs: Date.now() - startedAt, timerDone, downloadDone
            })
            if (activeTest && activeTest.runId === runId) activeTest = null
            resolve({ state: 'TIMEOUT', runId, timer: timerResult, download: downloadResult })
          }, 120000)
          current.timer = setTimeout(() => {
            const actualAt = Date.now()
            timerResult = { targetAt, actualAt, delayMs: actualAt - targetAt }
            record(runId, 'background.app.timer.callback', timerResult)
            try {
              const returned = vibrator.vibrate({ mode: 'long' })
              timerResult.vibration = { result: 'called', returned }
              record(runId, 'background.app.vibration.call', timerResult.vibration)
            } catch (error) {
              timerResult.vibration = { result: 'error', error: String(error) }
              record(runId, 'background.app.vibration.call', timerResult.vibration)
            }
            timerDone = true
            finishIfReady()
          }, timerMs)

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

export default { startRequestTimerTest }
