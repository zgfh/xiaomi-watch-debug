motor('WATCH_FACE');for i,name in ipairs({'TARGET_DONE','SYSTEM_EVENT','CLOCK_ALARM'}) do local n=name;timer('motor-'..i,i*5,function() motor(n) end) end
