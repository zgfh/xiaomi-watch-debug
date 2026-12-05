return test('service.background', async function () {

    log('native.loadErrors', loadErrors);

    if (!api.serviceclient) {
        throw new Error(
            'SERVICECLIENT_NOT_LOADED: ' +
            loadErrors.serviceclient
        );
    }

    if (
        typeof api.serviceclient.connect
        !== 'function'
    ) {
        throw new Error('CONNECT_NOT_AVAILABLE');
    }

    var runId = String(Date.now());

    var service = api.serviceclient.connect({
        name: 'banddebug_timer',
        policy: 'always'
    });

    if (!service) {
        throw new Error('CONNECT_RETURNED_EMPTY');
    }

    log('service.connected', {
        type: typeof service,
        postMessage: typeof service.postMessage,
        disconnect: typeof service.disconnect
    });

    return new Promise(function (resolve, reject) {

        var settled = false;

        var timeout = setTimeout(function () {
            if (settled) return;
            settled = true;

            try {
                service.disconnect();
            } catch (e) {}

            reject(new Error('SERVICE_ACK_TIMEOUT'));

        }, 10000);

        service.onerror = function (err) {
            log('service.error', err);

            if (settled) return;

            settled = true;
            clearTimeout(timeout);

            try {
                service.disconnect();
            } catch (e) {}

            reject(new Error(JSON.stringify(err)));
        };

        service.onmessage = function (message) {
            log('service.message', message);

            if (settled) return;

            var data = message.params || message;

            if (data.state === 'ARMED') {
                settled = true;
                clearTimeout(timeout);

                service.disconnect();

                log('MANUAL',
                    '请退出应用并息屏，60秒后应自动震动'
                );

                resolve({
                    state: 'ARMED',
                    runId: runId,
                    durationMs: 60000
                });
            }
        };

        try {
            service.postMessage({
                action: 'start',
                runId: runId,
                durationMs: 60000
            });
        } catch (e) {
            settled = true;
            clearTimeout(timeout);

            try {
                service.disconnect();
            } catch (ignored) {}

            reject(e);
        }
    });
});