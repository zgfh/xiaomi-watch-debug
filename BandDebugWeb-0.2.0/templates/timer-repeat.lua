local n=0;timer('repeat',2,function() n=n+1;log('tick',{count=n,actual=os.time()}) end,3)
