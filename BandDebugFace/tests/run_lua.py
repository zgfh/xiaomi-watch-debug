#!/usr/bin/env python3
"""Run Lua 5.4 tests using liblua (Linux), no third-party Python package."""
import ctypes as C, ctypes.util, pathlib, os
root=pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
lib=C.CDLL(ctypes.util.find_library('lua5.4') or 'liblua5.4.so.0')
lib.luaL_newstate.restype=C.c_void_p
lib.luaL_openlibs.argtypes=[C.c_void_p]
lib.luaL_loadfilex.argtypes=[C.c_void_p,C.c_char_p,C.c_char_p];lib.luaL_loadfilex.restype=C.c_int
lib.lua_pcallk.argtypes=[C.c_void_p,C.c_int,C.c_int,C.c_int,C.c_longlong,C.c_void_p];lib.lua_pcallk.restype=C.c_int
lib.lua_tolstring.argtypes=[C.c_void_p,C.c_int,C.c_void_p];lib.lua_tolstring.restype=C.c_char_p
lib.lua_close.argtypes=[C.c_void_p]
for p in sorted(root.glob('app/lua/*.lua')):
    L=lib.luaL_newstate(); r=lib.luaL_loadfilex(L,str(p).encode(),None)
    if r: raise RuntimeError(lib.lua_tolstring(L,-1,None).decode())
    lib.lua_close(L); print('SYNTAX OK',p.name,flush=True)
L=lib.luaL_newstate();lib.luaL_openlibs(L)
try:
    r=lib.luaL_loadfilex(L,b'tests/test_face.lua',None)
    if not r:r=lib.lua_pcallk(L,0,0,0,0,None)
    if r:raise RuntimeError(lib.lua_tolstring(L,-1,None).decode())
finally:lib.lua_close(L)
