return test('service.result', async function () {

    var result = await call(
        'storage',
        'get',
        {
            key: 'banddebug_service_result'
        }
    );

    log('service.saved.raw', result);

    var data = typeof result === 'string'
        ? JSON.parse(result)
        : result;

    if (data && data.events) {
        data.events.forEach(function (event) {
            log('service.event', event);
        });
    }

    if (data && data.task) {
        log('service.task', data.task);
    }

    return data && data.task
        ? data.task
        : 'NO_RESULT';
});