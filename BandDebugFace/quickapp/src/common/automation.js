import { api } from './native.js'
import { connect, currentMode } from './transport.js'
import { getScript, sendLogs } from './debug-api.js'
import { invoke, validateScript } from './core.js'
import { runRemote, isRunning } from './runtime.js'
import { initializeJournal, journal } from './logger.js'
import { config } from './config.js'
import { reason } from './errors.js'

const taskKey = 'bd.auto.last-task'
const pollMilliseconds = 5000
const uploadMilliseconds = 10000
let started = false
let pollTimer = null
let uploadTimer = null
let polling = false
let executing = false
let connected = false
let pausePollingForTest = false
let queuedTaskId = ''
let lastTaskId = ''
let storageReady = false
let currentStatus = { state: '', task_id: '' }
let uploadPromise = null
let uploadReturnStatus = null
let lastErrorKey = ''
let lastErrorAt = 0
let appBackground = null
let backgroundPollState = 'disabled'
let automationMode = 'foreground'

function reportStatus(state, taskId = '', detail = '') {
  if (currentStatus.state === state && currentStatus.task_id === taskId && currentStatus.detail === detail) return
  currentStatus = { state, task_id: taskId, detail }
  journal.add('INFO', 'device.status', {
    state,
    task_id: taskId || null,
    detail,
    at: Date.now(),
    mode: currentMode(),
    app_version: config.versionName,
    version_code: config.versionCode,
    build_flavor: config.buildFlavor
  })
}

async function readLastTask() {
  const result = await invoke(api.storage, 'get', { key: taskKey, default: '' }, config.requestTimeout)
  return typeof result === 'string' ? result : result && (result.value || result.data) || ''
}

async function saveLastTask(taskId) {
  await invoke(api.storage, 'set', { key: taskKey, value: taskId }, config.requestTimeout)
  lastTaskId = taskId
  storageReady = true
}

async function executeTask(task) {
  try {
    const result = await runRemote(task, appBackground ? { appBackground } : {})
    reportStatus('completed', task.script_id, String(result == null ? '完成' : result).slice(0, 160))
    await uploadPendingLogs()
  } catch (error) {
    const message = reason(error)
    reportStatus('error', task.script_id, message)
    journal.add('ERROR', 'automation.task.error', { task_id: task.script_id, reason: message })
    await uploadPendingLogs()
  } finally {
    executing = false
    pausePollingForTest = false
    if (appBackground && typeof appBackground.resumeBackgroundKeepalive === 'function') {
      appBackground.resumeBackgroundKeepalive()
    }
  }
}

async function pollOnce(fromForeground = false) {
  if (!started || polling || pausePollingForTest && !fromForeground) return
  const running = isRunning() || executing
  polling = true
  let taskId = ''
  try {
    await initializeJournal()
    if (!storageReady) {
      try {
        lastTaskId = await readLastTask()
        storageReady = true
      } catch (error) {
        reportStatus('storage-error', '', reason(error))
        return
      }
    }
    if (!connected) {
      reportStatus('connecting')
      await connect()
      connected = true
      reportStatus('connected')
    }

    reportStatus('checking', '', '检查远程任务')
    const script = await getScript('js')
    if (!script || !script.script_id) {
      if (!running) reportStatus('waiting')
      return
    }
    const task = validateScript(script, config.maxScriptChars)
    taskId = task.script_id
    if (running && queuedTaskId === taskId) {
      reportStatus('queued', taskId, '当前测试结束后再执行')
      return
    }
    if (taskId === lastTaskId) {
      if (running) reportStatus('executing', taskId, '任务运行中')
      if (!running && currentStatus.state !== 'completed') reportStatus('waiting', taskId, '已执行，跳过重复任务')
      return
    }
    reportStatus('downloading', taskId, task.name)
    if (running || isRunning()) {
      queuedTaskId = taskId
      reportStatus('queued', taskId, '当前测试结束后再执行')
      return
    }
    queuedTaskId = ''
    await saveLastTask(taskId)
    executing = true
    pausePollingForTest = task.code.indexOf('background.download.test.start') !== -1 || task.code.indexOf('background.download.multi.start') !== -1
    if (pausePollingForTest && appBackground && typeof appBackground.pauseBackgroundKeepalive === 'function') {
      appBackground.pauseBackgroundKeepalive()
    }
    reportStatus('executing', taskId, task.name)
    executeTask(task)
  } catch (error) {
    const message = reason(error)
    if (/HTTP 401|凭据|Native Fetch|network|timeout|interconnect/i.test(message)) connected = false
    const state = /HTTP 401|凭据/.test(message) ? 'pairing-required' : 'error'
    reportStatus(state, taskId, message)
    const errorKey = state + ':' + message
    if (errorKey !== lastErrorKey || Date.now() - lastErrorAt >= 30000) {
      journal.add('ERROR', 'automation.error', { stage: state, task_id: taskId || null, reason: message })
      lastErrorKey = errorKey
      lastErrorAt = Date.now()
    }
  } finally {
    polling = false
  }
}

export async function uploadPendingLogs(propagateFailure = false) {
  if (!journal.ready || !journal.records.length) return 0
  if (uploadPromise) return uploadPromise
  const pending = journal.records.some(record => record.message !== 'device.status')
  const prior = currentStatus
  if (pending) {
    if (prior.state !== 'upload-error') uploadReturnStatus = prior
    reportStatus('uploading', prior.task_id, '上传本地日志')
  }
  uploadPromise = journal.upload(sendLogs)
    .then(count => {
      if (pending) {
        const resume = uploadReturnStatus || prior
        reportStatus(resume.state || 'waiting', resume.task_id, '已确认上传 ' + count + ' 条日志')
        uploadReturnStatus = null
      } else if (prior.state === 'upload-error' && uploadReturnStatus) {
        reportStatus(uploadReturnStatus.state, uploadReturnStatus.task_id, '日志重试上传成功')
        uploadReturnStatus = null
      }
      return count
    })
    .catch(error => {
      reportStatus('upload-error', prior.task_id, reason(error))
      if (propagateFailure) throw error
      return 0
    })
    .finally(() => { uploadPromise = null })
  return uploadPromise
}

export function startAutomation(backgroundApi = null, backgroundMode = false) {
  if (started) return
  appBackground = backgroundApi
  automationMode = backgroundMode ? 'background' : 'foreground'
  started = true
  initializeJournal().then(async () => {
    try {
      lastTaskId = await readLastTask()
      storageReady = true
    } catch (error) {
      reportStatus('storage-error', '', reason(error))
    }
    if (backgroundMode && appBackground && typeof appBackground.startBackgroundPolling === 'function') {
      const result = appBackground.startBackgroundPolling({
        request: api.request,
        file: api.file,
        onPoll: () => pollOnce()
      })
      backgroundPollState = result && result.started ? 'active' : 'failed'
      journal.add('INFO', 'automation.background.poll.started', result)
    } else backgroundPollState = backgroundMode ? 'unavailable' : 'disabled'
    pollTimer = setInterval(() => pollOnce(), pollMilliseconds)
    uploadTimer = setInterval(() => uploadPendingLogs(), uploadMilliseconds)
    pollOnce()
    uploadPendingLogs()
  }).catch(error => {
    reportStatus('journal-error', '', reason(error))
    pollTimer = setInterval(() => pollOnce(), pollMilliseconds)
    uploadTimer = setInterval(() => uploadPendingLogs(), uploadMilliseconds)
  })
}

export function setAutomationForeground(value) {
  if (value) {
    if (!executing) pausePollingForTest = false
    pollOnce(true)
    uploadPendingLogs()
  }
}

export function isAutomationActive() {
  return started
}

export function startBackgroundAutomation(backgroundApi = null) {
  startAutomation(backgroundApi, true)
}

export function getAutomationStatus() {
  return { ...currentStatus, background_poll: backgroundPollState, automation_mode: automationMode }
}

export function stopAutomation() {
  started = false
  if (pollTimer) clearInterval(pollTimer)
  if (uploadTimer) clearInterval(uploadTimer)
  pollTimer = null
  uploadTimer = null
  backgroundPollState = 'disabled'
  if (appBackground && typeof appBackground.stopBackgroundPolling === 'function') {
    appBackground.stopBackgroundPolling()
  }
}
