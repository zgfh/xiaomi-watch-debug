return test('brightness.getMode', function(){return call('brightness','getMode').then(function(d){log('sample',d);return 'PASS_CALLBACK';});});
