for _,s in ipairs({10,30,60,180}) do
  timer('sleep-'..s,s,function() log('deadline',{seconds=s,actual=os.time()});if s==30 then motor('WATCH_FACE') end end)
end
subscribe('timeMinute',5)
