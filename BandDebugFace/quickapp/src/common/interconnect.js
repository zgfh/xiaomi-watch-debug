// Adapted from ResonaUI interconnect.js (MIT). See simpleFetch.js for the license.
export function attachInterconnect(connection, receive, opened, lost, observe) {
  connection.onopen = opened
  connection.onclose = () => lost('BLE closed')
  connection.onerror = () => lost('BLE error')
  connection.onmessage = event => {
    try {
      const message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
      if (message && typeof message.type === 'string' && message.type.startsWith('SF_')) receive(message)
    } catch (e) { observe('无效的互联消息', {}) }
  }
  return (frame, failed) => {
    try {
      connection.send({data:frame, success(){}, fail:(_, code) => failed('BLE send ' + code)})
    } catch (e) { failed('BLE send failed') }
  }
}
