# Adaptado de Hermes Agent (MIT): bots/desktop/launcher.sh (a espera pelo gerenciador de janelas).
# A área de trabalho: liga a tela, as janelas e a barra, e põe de pé de novo o que cair.
import asyncio as a
import json
import os
import secrets
import sys
import time
from pathlib import Path
from processos import MESA, TELA, iniciar, matar, rodar

VNC = '/run/timobot/tela'
SOQUETE_X = '/tmp/.X11-unix/X1'
NAO_ABRIU = 'A área de trabalho não abriu. Tente de novo em alguns segundos.'

PROCESSOS = {
    'recados': ['dbus-daemon', '--session', '--nofork', '--address=unix:path=/run/mesa/bus'],
    'janelas': ['python3', '-B', '/opt/timobot/mesa.py', 'janelas'],
    'mesa': ['python3', '-B', '/opt/timobot/mesa.py'],
}


class Escritorio:
    def __init__(self, chrome):
        self.chrome = chrome
        self.tema = {}
        self.subida = None
        self.processos = {}
        self.vigias = []
        self.desenhada = False

    def ligar(self, tema):
        self.tema = tema
        self.subida = self.subida or a.create_task(self.subir())

    async def garantir(self):
        """Espera a tela ficar pronta. Se ela não abriu, ou caiu depois, liga de novo."""
        if not self.subida or (self.subida.done() and self.subida.exception()):
            self.subida = a.create_task(self.subir())
        await a.shield(self.subida)

    async def aparencia(self, tema):
        self.tema = tema
        await self.mandar_tema()
        await self.chrome.preparar_tema(bool(tema.get('escuro')))

    async def mandar_tema(self):
        mesa = self.processos.get('mesa')
        if not mesa or mesa.returncode is not None:
            return
        try:
            mesa.stdin.write(json.dumps(self.tema).encode() + b'\n')
            await mesa.stdin.drain()
        except ConnectionError:
            pass  # ela caiu agora: a próxima recebe o tema ao ligar

    async def subir(self):
        self.derrubar()
        try:
            await self.abrir_tela()
            for nome in PROCESSOS:
                await self.ligar_processo(nome)
            self.vigias = [a.create_task(self.vigiar(nome)) for nome in self.processos]
            await self.esperar_pronta()
        except BaseException:
            self.derrubar()
            raise
        await self.chrome.preparar_tema(bool(self.tema.get('escuro')))
        a.create_task(self.abrir_chrome())

    async def abrir_chrome(self):
        try:
            await self.chrome.garantir()
        except (ValueError, OSError, EOFError, TimeoutError) as erro:
            print('[mesa] o navegador não abriu ao ligar:', erro, file=sys.stderr)

    async def abrir_tela(self):
        for sobra in (VNC, SOQUETE_X, '/tmp/.X1-lock'):
            Path(sobra).unlink(missing_ok=True)
        await rodar('xauth', '-f', '/run/Xauthority', 'add', ':1', '.', secrets.token_hex(16), usuario=None)
        # Apenas root, mesa e navegador (grupo tela) leem o Xauthority e o soquete do X11.
        os.chown('/run/Xauthority', 0, TELA.gr_gid)
        os.chmod('/run/Xauthority', 0o640)
        servidor = await iniciar('Xtigervnc', ':1', '-geometry', '1280x800', '-depth', '24',
                                 '-auth', '/run/Xauthority', '-nolisten', 'tcp', '-nolisten', 'local', '-rfbport', '-1',
                                 '-rfbunixpath', VNC, '-SecurityTypes', 'None', '-AlwaysShared',
                                 '-AcceptSetDesktopSize', '-MaxCutText', '262144', '-desktop', 'Timobot',
                                 usuario=None, stderr=None)
        self.processos['tela'] = servidor
        for _ in range(400):
            if servidor.returncode is not None:
                break
            if os.path.exists(VNC) and os.path.exists(SOQUETE_X):
                os.chown('/tmp/.X11-unix', 0, TELA.gr_gid)
                os.chmod('/tmp/.X11-unix', 0o750)
                os.chown(SOQUETE_X, 0, TELA.gr_gid)
                os.chmod(SOQUETE_X, 0o660)
                return
            await a.sleep(.025)
        raise ValueError(NAO_ABRIU)

    async def ligar_processo(self, nome):
        canos = dict(stdin=a.subprocess.PIPE, stdout=a.subprocess.PIPE) if nome == 'mesa' else {}
        proc = self.processos[nome] = await iniciar(*PROCESSOS[nome], usuario=MESA, stderr=None, **canos)
        if nome == 'mesa':
            await self.mandar_tema()
            a.create_task(self.ouvir_mesa(proc))

    async def ouvir_mesa(self, proc):
        # Ela escreve uma linha quando o papel de parede e a barra estão desenhados.
        if await proc.stdout.readline():
            self.desenhada = True

    async def esperar_pronta(self):
        for _ in range(200):
            if not self.processos:
                break
            if self.desenhada and await self.tem_gerenciador():
                return
            await a.sleep(.1)
        raise ValueError(NAO_ABRIU)

    async def tem_gerenciador(self):
        try:
            return b'0x' in await rodar('xprop', '-root', '_NET_SUPPORTING_WM_CHECK')
        except (ValueError, TimeoutError):
            return False

    async def vigiar(self, nome):
        quedas = []
        while True:
            proc = self.processos[nome]
            codigo = await proc.wait()
            matar(proc)  # o que ela tinha aberto por baixo (sombras, tema) não pode ficar em dobro
            agora = time.monotonic()
            quedas = [q for q in quedas if agora - q < 60] + [agora]
            print(f'[mesa] {nome} parou (código {codigo})', file=sys.stderr)
            # Sem a tela nada do resto vive. Quem cai seis vezes em um minuto não volta por insistência.
            if nome == 'tela' or len(quedas) > 5:
                self.derrubar()
                if self.subida.done():
                    self.subida = None
                return
            await a.sleep(.2 * len(quedas))
            await self.ligar_processo(nome)

    def derrubar(self):
        atual = a.current_task()
        for vigia in self.vigias:
            if vigia is not atual:
                vigia.cancel()
        self.vigias = []
        self.desenhada = False
        for proc in self.processos.values():
            if proc.returncode is None:
                matar(proc)
        self.processos = {}
