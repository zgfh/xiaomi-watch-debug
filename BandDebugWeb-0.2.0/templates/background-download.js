return test('background.app-context', function () {
  var runId = 'app-bg-' + Date.now();
  log('background.download.test.start', {
    runId: runId,
    source: 'app.ux',
    requestedAt: Date.now()
  });

  if (!api.appBackground ||
      typeof api.appBackground.startRequestTimerTest !== 'function') {
    throw new Error('APP_BACKGROUND_API_UNAVAILABLE');
  }

  return api.appBackground.startRequestTimerTest({
    runId: runId,
    request: api.request,
    vibrator: api.vibrator,
    file: api.file,
    seconds: 90,
    timerMs: 60000,
    onArmed: function (result) {
      log('background.app-context.armed', result);
      log('MANUAL', '收到 armed 后不要退出应用，让手环自然息屏；60秒附近观察长震，90秒后可亮屏查看日志。');
    }
  });
});
