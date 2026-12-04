log('vibration probe', {now=os.time()})
motor('WATCH_FACE')
timer('target',5,function() motor('TARGET_DONE') end)
timer('system',10,function() motor('SYSTEM_EVENT') end)
