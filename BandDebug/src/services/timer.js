import vibrator from '@system.vibrator'
import storage from '@system.storage'

const KEY = 'banddebug_service_result'

let timer = null
let task = null
let events = []

function record(event, data) {
  const item = {
    event,
    timestamp: Date.now(),
    data
  }

  events.push(item)
  console.log(JSON.stringify(item))
}

function save() {
  return new Promise((resolve, reject) => {
    try {
      storage.set({
        key: KEY,
        value: JSON.stringify({
          task,
          events
        }),
        success: resolve,
        fail: (data, code) => {
          reject({data, code})
        }
      })
    } catch (e) {
      reject(e)
    }
  })
}

function terminate() {
  try {
    serviceManager.terminate()
  } catch (e) {
    console.log('terminate failed', String(e))
  }
}

function reply(clientId, params) {
  try {
    serviceManager.postMessage({
      clientId,
      params
    })
  } catch (e) {
    record('reply.error', String(e))
  }
}

function cancelTimer() {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

async function finish() {
  timer = null

  const actual = Date.now()

  task.callbackTime = actual
  task.delayMs = actual - task.targetTime
  task.state = 'FINISHED'

  record('timer.callback', {
    target: task.targetTime,
    actual,
    delayMs: task.delayMs
  })

  try {
    vibrator.vibrate({
      mode: 'long'
    })

    record('vibrator.called', {
      mode: 'long'
    })
  } catch (e) {
    record('vibrator.error', String(e))
  }

  try {
    await save()
  } catch (e) {
    console.log('save failed', String(e))
  }

  terminate()
}

export default {
  onCreate(params) {
    record('service.create', params)
  },

  onConnect(clientId, params) {
    record('service.connect', {
      clientId,
      params
    })
  },

  onDisConnect(clientId) {
    record('service.disconnect', {
      clientId
    })
  },

  async onMessage(clientId, params) {
    if (!params) return

    record('service.message', params)

    if (params.action === 'start') {
      const duration = Number(params.durationMs)

      if (
        !isFinite(duration) ||
        duration < 5000 ||
        duration > 300000
      ) {
        reply(clientId, {
          state: 'INVALID_DURATION'
        })
        return
      }

      cancelTimer()

      const start = Date.now()

      task = {
        runId: params.runId || String(start),
        state: 'ARMED',
        startTime: start,
        targetTime: start + duration,
        durationMs: duration
      }

      record('timer.armed', task)

      try {
        await save()
      } catch (e) {
        record('storage.error', String(e))
      }

      timer = setTimeout(
        finish,
        Math.max(0, task.targetTime - Date.now())
      )

      reply(clientId, {
        state: 'ARMED',
        task
      })

      return
    }

    if (params.action === 'status') {
      reply(clientId, {
        state: task ? task.state : 'IDLE',
        task
      })

      return
    }

    if (params.action === 'cancel') {
      cancelTimer()

      if (task) {
        task.state = 'CANCELLED'
      }

      record('timer.cancelled', {})

      try {
        await save()
      } finally {
        terminate()
      }
    }
  },

  onDestroy() {
    cancelTimer()
    record('service.destroy', {})
  }
}