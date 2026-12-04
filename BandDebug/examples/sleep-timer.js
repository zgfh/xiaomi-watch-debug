var target = Date.now() + 60000;
log('timer armed', {target:target});
return sleep(60000).then(function(){log('timer fired',{actual:Date.now(),target:target,delayMs:Date.now()-target});api.vibrator.vibrate({mode:'long'});log('motor confirmation needed');});
