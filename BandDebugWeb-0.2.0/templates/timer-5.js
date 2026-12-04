var target=Date.now()+5000;log('timer.armed',{target:target});return sleep(5000).then(function(){var actual=Date.now();log('timer.callback',{target:target,actual:actual,delayMs:actual-target});});
