return call('device','getInfo').then(function(data){log('device result',data);return call('battery','getStatus');}).then(function(data){log('battery result',data);});
