return test('device.getInfo', function(){return call('device','getInfo').then(function(d){log('sample',d);return 'PASS_CALLBACK';});});
