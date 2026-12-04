var target=Date.now()+10000;log('timer.armed',{target:target});return sleep(10000).then(function(){var actual=Date.now();log('timer.callback',{target:target,actual:actual,delayMs:actual-target});});
