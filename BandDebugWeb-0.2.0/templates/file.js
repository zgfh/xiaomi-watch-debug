var uri='internal://files/bd-web-test-'+Date.now()+'.txt',value='probe-'+Date.now();
return test('file roundtrip',async function(){try{await call('file','writeText',{uri:uri,text:value,append:false});var r=await call('file','readText',{uri:uri});log('read',r);if(!r||r.text!==value)throw Error('mismatch');return 'PASS';}finally{await call('file','delete',{uri:uri});}});
