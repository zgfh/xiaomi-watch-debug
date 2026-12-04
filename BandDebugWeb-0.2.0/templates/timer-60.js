var target=Date.now()+60000;log('timer.armed',{target:target});return sleep(60000).then(function(){var actual=Date.now();log('timer.callback',{target:target,actual:actual,delayMs:actual-target});});
