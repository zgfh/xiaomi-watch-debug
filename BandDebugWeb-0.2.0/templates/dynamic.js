log('dynamic', {Function: new Function('return 42')() === 42, eval: eval('6*7') === 42});
