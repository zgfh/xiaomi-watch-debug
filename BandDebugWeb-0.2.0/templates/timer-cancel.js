var fired=false;var id=setTimeout(function(){fired=true;error('cancelled timer fired');},2000);clearTimeout(id);return sleep(3000).then(function(){log('cancel.result',fired?'FAIL':'PASS');});
