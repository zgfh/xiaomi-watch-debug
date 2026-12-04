return test('brightness.getValue', function(){return call('brightness','getValue').then(function(d){log('sample',d);return 'PASS_CALLBACK';});});
