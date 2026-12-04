log('short vibration'); api.vibrator.vibrate({mode:'short'});
return sleep(4000).then(function(){log('long vibration');api.vibrator.vibrate({mode:'long'});log('manual motor confirmation required');});
