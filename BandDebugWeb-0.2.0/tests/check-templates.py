#!/usr/bin/env python3
"""Check embedded template catalog and Lua 5.4 / JS script syntax."""
import ctypes as C, ctypes.util, json, pathlib, subprocess
root=pathlib.Path(__file__).resolve().parents[1]; p=root/'templates'; rows=json.loads((p/'index.json').read_text()); files={r['file'] for r in rows}; assert len(files)==len(rows); assert files=={f.name for f in p.iterdir() if f.suffix in ('.lua','.js')}
lib=C.CDLL(ctypes.util.find_library('lua5.4') or 'liblua5.4.so.0');lib.luaL_newstate.restype=C.c_void_p;lib.luaL_loadfilex.argtypes=[C.c_void_p,C.c_char_p,C.c_char_p];lib.luaL_loadfilex.restype=C.c_int;lib.lua_tolstring.argtypes=[C.c_void_p,C.c_int,C.c_void_p];lib.lua_tolstring.restype=C.c_char_p;lib.lua_close.argtypes=[C.c_void_p]
for r in rows:
 f=p/r['file']
 if r['runtime']=='lua':
  state=lib.luaL_newstate()
  try:
   if lib.luaL_loadfilex(state,str(f).encode(),None):raise RuntimeError(lib.lua_tolstring(state,-1,None).decode())
  finally:lib.lua_close(state)
 else:
  subprocess.run(['node','-e',"const code=require('fs').readFileSync(process.argv[1],'utf8');new Function('api','log','warn','error','console','call','sleep','test','setTimeout','clearTimeout','setInterval','clearInterval','\\\"use strict\\\";\\n'+code)",str(f)],check=True)
print('Syntax checks passed:',len(rows),'templates')
