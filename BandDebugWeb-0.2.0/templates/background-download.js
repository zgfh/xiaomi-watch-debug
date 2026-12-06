return test('background.download', function () {
  log('background.download.test.start', { requestedAt: Date.now() });
  return new Promise(function (resolve) {
    var startedAt = Date.now();
    var vibrationTimer = null;
    var timeoutTimer = null;
    var finished = false;

    function finish(result, uri) {
      if (finished) return;
      finished = true;
      if (vibrationTimer) clearTimeout(vibrationTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      log('background.download.finished', {
        result: result,
        startedAt: startedAt,
        finishedAt: Date.now(),
        uri: uri || null
      });
      log('device.status', {
        state: result === 'COMPLETE' ? 'completed' : 'error',
        detail: '持续下载测试 ' + result
      });
      if (!uri || !api.file || typeof api.file.delete !== 'function') {
        log('background.download.cleanup', { uri: uri || null, result: 'unavailable' });
        resolve(result);
        return;
      }
      try {
        api.file.delete({
          uri: uri,
          success: function () {
            log('background.download.cleanup', { uri: uri, result: 'deleted' });
            resolve(result);
          },
          fail: function (data, code) {
            log('background.download.cleanup', { uri: uri, result: 'failed', data: data, code: code });
            resolve(result + '_CLEANUP_FAILED');
          }
        });
      } catch (error) {
        log('background.download.cleanup', { uri: uri, result: 'error', error: String(error) });
        resolve(result + '_CLEANUP_FAILED');
      }
    }

    if (!api.request || typeof api.request.download !== 'function' ||
        typeof api.request.onDownloadComplete !== 'function') {
      log('background.download.unavailable', {
        loaded: !!api.request,
        error: loadErrors.request || null
      });
      finish('UNAVAILABLE');
      return;
    }

    timeoutTimer = setTimeout(function () {
      log('background.download.timeout', { elapsedMs: Date.now() - startedAt });
      finish('TIMEOUT');
    }, 120000);

    try {
      api.request.download({
        url: 'https://xiaomi-watch.t.daozzg.com/debug/data?seconds=90',
        filename: 'banddebug-background-stream.txt',
        success: function (response) {
          var token = response && response.token;
          if (!token) {
            log('background.download.start.failed', { response: response || null });
            finish('NO_DOWNLOAD_TOKEN');
            return;
          }
          var downloadStartedAt = Date.now();
          var targetAt = downloadStartedAt + 60000;
          log('device.status', { state: 'downloading', detail: 'system.request.download 90 秒探针' });
          log('background.download.started', {
            downloadStartedAt: downloadStartedAt,
            tokenReceived: true,
            targetAt: targetAt
          });
          vibrationTimer = setTimeout(function () {
            var actualAt = Date.now();
            var result = { targetAt: targetAt, actualAt: actualAt, delayMs: actualAt - targetAt };
            log('background.timer.callback', result);
            try {
              var returned = api.vibrator.vibrate({ mode: 'long' });
              log('background.vibration.call', { result: 'called', returned: returned });
            } catch (error) {
              log('background.vibration.call', { result: 'error', error: String(error) });
            }
          }, 60000);
          log('background.timer.registered', { targetAt: targetAt, delayMs: 60000 });
          try {
            api.request.onDownloadComplete({
              token: token,
              success: function (result) {
                log('background.download.complete', {
                  completedAt: Date.now(),
                  elapsedMs: Date.now() - startedAt,
                  uri: result && result.uri || null
                });
                finish('COMPLETE', result && result.uri);
              },
              fail: function (data, code) {
                log('background.download.complete.failed', {
                  elapsedMs: Date.now() - startedAt,
                  data: data,
                  code: code
                });
                finish('DOWNLOAD_FAILED');
              }
            });
          } catch (error) {
            log('background.download.listen.error', { error: String(error) });
            finish('LISTENER_ERROR');
          }
        },
        fail: function (data, code) {
          log('background.download.start.failed', {
            elapsedMs: Date.now() - startedAt,
            data: data,
            code: code
          });
          finish('START_FAILED');
        },
        complete: function () {
          log('background.download.request.complete', { elapsedMs: Date.now() - startedAt });
        }
      });
    } catch (error) {
      log('background.download.start.error', { error: String(error) });
      finish('START_ERROR');
    }
  });
});
