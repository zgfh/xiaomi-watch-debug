return test('alarm.getProvider',function(){if(!api.alarm||typeof api.alarm.getProvider!=='function')throw Error('UNSUPPORTED');var v=api.alarm.getProvider();log('return',v);return 'CALL_OK';});
