var key='bd-web-test-'+Date.now(),value='probe-'+Date.now();
return test('storage roundtrip',async function(){try{await call('storage','set',{key:key,value:value});var r=await call('storage','get',{key:key});log('read',r);if(r!==value)throw Error('mismatch');return 'PASS';}finally{await call('storage','delete',{key:key});}});
