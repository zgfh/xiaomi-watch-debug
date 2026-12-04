return test('battery.getStatus', function(){return call('battery','getStatus').then(function(d){log('sample',d);return 'PASS_CALLBACK';});});
