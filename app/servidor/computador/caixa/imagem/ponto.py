"""Leva o ponteiro até um ponto e diz qual janela está embaixo dele.

O xdotool devolve zero quando um menu está aberto, então a pergunta vai direto ao X.
"""
import ctypes as c
import sys

x = c.CDLL('libX11.so.6')
x.XOpenDisplay.restype = c.c_void_p
x.XDefaultRootWindow.restype = c.c_ulong
tela = x.XOpenDisplay(None)
if not tela:
    sys.exit('A tela não respondeu.')
tela = c.c_void_p(tela)
raiz = c.c_ulong(x.XDefaultRootWindow(tela))
x.XWarpPointer(tela, c.c_ulong(0), raiz, 0, 0, 0, 0, int(sys.argv[1]), int(sys.argv[2]))
pai, embaixo, n, mascara = c.c_ulong(), c.c_ulong(), c.c_int(), c.c_uint()
x.XQueryPointer(tela, raiz, c.byref(pai), c.byref(embaixo), *[c.byref(n)] * 4, c.byref(mascara))
print(embaixo.value)
