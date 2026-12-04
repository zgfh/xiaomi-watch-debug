log('short');api.vibrator.vibrate({mode:'short'});return sleep(4000).then(function(){log('long');api.vibrator.vibrate({mode:'long'});log('MANUAL','确认两次马达震动');});
