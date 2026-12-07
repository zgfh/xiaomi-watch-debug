return test('background.app-context.multi-vibration', function () {
  var runId = 'app-bg-multi-' + Date.now();
  log('background.download.multi.start', {
    runId: runId,
    source: 'app.ux',
    vibrationOffsets: [60, 90, 180],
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
    seconds: 180,
    timerOffsets: [60000, 90000, 180000],
    onArmed: function (result) {
      log('background.app-context.multi.armed', result);
      log('MANUAL', '收到 armed 后不要退出应用，让手环自然息屏；第60、90、180秒依次长震。息屏保持到第180秒，亮屏后查看日志。');
    }
  });
});
