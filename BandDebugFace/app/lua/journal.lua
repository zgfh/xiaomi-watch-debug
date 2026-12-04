local M = {}
local function quote(s)
  return '"' .. tostring(s):gsub('[%z\1-\31\\"]', function(c)
    if c == '\\' then return '\\\\' elseif c == '"' then return '\\"' end
    return string.format('\\u%04x', c:byte())
  end) .. '"'
end
function M.json(v, depth, seen)
  depth, seen = depth or 0, seen or {}
  local t = type(v)
  if t == 'nil' then return 'null' end
  if t == 'boolean' then return tostring(v) end
  if t == 'number' then return (v == v and math.abs(v) < math.huge) and tostring(v) or 'null' end
  if t ~= 'table' then return quote(t == 'string' and v or tostring(v)) end
  if depth >= 4 or seen[v] then return quote('[depth/repeated]') end
  seen[v] = true
  local parts, n = {}, 0
  for k, item in pairs(v) do
    n = n + 1; if n > 32 then parts[#parts+1] = '"_truncated":true'; break end
    parts[#parts+1] = quote(k) .. ':' .. M.json(item,depth+1,seen)
  end
  seen[v] = nil
  table.sort(parts)
  return '{' .. table.concat(parts,',') .. '}'
end
function M.read(path, limit)
  local f, e = io.open(path,'rb'); if not f then return nil,e end
  local s = f:read(limit+1) or ''; f:close()
  if #s > limit then return nil,'too large' end
  return s
end
function M.write(path, text)
  local f,e = io.open(path,'wb'); if not f then return nil,e end
  local ok,err = f:write(text); local closed,ce = f:close()
  if not ok or not closed then return nil,err or ce end
  return true
end
function M.parse(s)
  if type(s) ~= 'string' then return nil end
  local g,n,body = s:match('^BDLOG1 (%d+) (%d+)\n(.*)\nEND BDLOG1\n$')
  if not g then return nil end
  local lines = {}; for line in body:gmatch('[^\n]+') do
    if line:sub(1,1) ~= '{' or line:sub(-1) ~= '}' then return nil end
    lines[#lines+1] = line
  end
  if #lines ~= tonumber(n) then return nil end
  return {generation=tonumber(g),lines=lines}
end
function M.identity(line)
  if not line then return nil end
  local id,seq=line:match('^{"run_id":"([%w_%-]+)","seq":(%d+),'); return id,tonumber(seq)
end
function M.open(dir, cfg)
  local self = {dir=dir,lines={},generation=0,slot=0,seq=0,error=nil,dropped=0,cfg=cfg}
  local function path(slot) return dir .. 'bd-lua-log-' .. slot .. '.txt' end
  for i=0,1 do
    local s = M.read(path(i),cfg.max_bytes+1024); local p = M.parse(s)
    if p and p.generation >= self.generation then self.generation=p.generation;self.lines=p.lines;self.slot=i end
  end
  self.run_id = tostring(os.time())..'-'..tostring(self.generation+1)..'-'..tostring({}):gsub('[^%w]','')
  function self:save()
    local nextslot,g = 1-self.slot,self.generation+1
    local body = 'BDLOG1 '..g..' '..#self.lines..'\n'..table.concat(self.lines,'\n')..'\nEND BDLOG1\n'
    local ok,e = M.write(path(nextslot),body)
    if not ok then self.error=tostring(e);return false end
    self.slot,self.generation,self.error=nextslot,g,nil;return true
  end
  function self:add(level,msg,data,script_id,run_id)
    self.seq=self.seq+1
    local rec={source='lua',run_id=run_id or self.run_id,script_id=script_id or 'system',seq=self.seq,timestamp=os.time()*1000,level=level,message=tostring(msg):sub(1,180),data=data}
    local function encode() local id,seq=rec.run_id,rec.seq;rec.run_id,rec.seq=nil,nil;local body=M.json(rec);rec.run_id,rec.seq=id,seq;return '{"run_id":'..quote(id)..',"seq":'..seq..','..body:sub(2) end
    local line=encode()
    if #line>2400 then rec.data={truncated=true,bytes=#line};line=encode() end
    if #self.lines>=cfg.max_logs or #table.concat(self.lines,'\n')+#line+1>cfg.max_bytes then self.dropped=self.dropped+1;self.error='LOG FULL: upload then ACK';return false end
    self.lines[#self.lines+1]=line
    self:save(); return true
  end
  function self:ack()
    local s=M.read(dir..'bd-lua-ack.txt',512)
    if not s then return false,'no ACK' end
    local count,id,seq=s:match('^BDACK1 (%d+) ([%w_%-]+) (%d+)\n$');count,seq=tonumber(count),tonumber(seq)
    if not count or count<1 or count>#self.lines then return false,'ACK count mismatch' end
    local actualId,actualSeq=M.identity(self.lines[count]);if actualId~=id or actualSeq~=seq then return false,'ACK identity mismatch' end
    local old=self.lines;local keep={};for i=count+1,#old do keep[#keep+1]=old[i] end; self.lines=keep
    if not self:save() then self.lines=old;return false,self.error end
    return true,count
  end
  return self
end
return M
