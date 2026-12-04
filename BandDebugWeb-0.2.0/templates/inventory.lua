for _,name in ipairs({'vibrator','dataman','topic'}) do local m=api[name];local out={};if type(m)=='table' then for k,v in pairs(m) do out[tostring(k)]=type(v) end end;log('module.'..name,{kind=type(m),members=out}) end
if api.vibrator and type(api.vibrator.type)=='table' then log('vibrator.types',api.vibrator.type) end
