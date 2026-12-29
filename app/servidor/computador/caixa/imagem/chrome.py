import asyncio as a
import json
import os
import signal
import socket
import sys
from pathlib import Path
from processos import NAV, PROXY, iniciar, matar, rodar

PERFIL = '/home/navegador/perfil'
PERGUNTA = -900001

# Somente o filho já sem privilégios recebe as duas pontas do cano de depuração.
if __name__ == '__main__':
    leitura, escrita = map(int, sys.argv[1:3])
    os.dup2(leitura, 3)
    os.dup2(escrita, 4)
    os.execv('/usr/local/bin/navegador', sys.argv[3:])


class Chrome:
    def __init__(self):
        self.trava = a.Lock()
        self.proc = self.cliente = None
        self.sem_sandbox = False
        self.escuro = False
        self.temas_prontos = False
        self.entre_mensagens = True
        self.resposta = None

    async def preparar_tema(self, escuro):
        self.escuro = bool(escuro)
        codigo = f"""
import sys
sys.path.insert(0, '/opt/timobot')
import tema
if {not self.temas_prontos!r}:
    tema.instalar_temas_gtk('/home/navegador')
tema.escrever_settings_gtk('/home/navegador', {self.escuro!r})
# Atalho para a pasta do bot na janela de anexar arquivo.
open('/home/navegador/.config/gtk-3.0/bookmarks', 'w').write('file:///trabalho Trabalho\\n')
"""
        await rodar('/usr/bin/python3', '-I', '-c', codigo, usuario=NAV)
        self.temas_prontos = True

    async def iniciar(self):
        entrada, leitura = socket.socketpair()
        saida, escrita = socket.socketpair()
        args = ['navegador', '--user-data-dir=' + PERFIL, '--remote-debugging-pipe',
                '--no-first-run', '--no-default-browser-check', '--disable-session-crashed-bubble',
                '--hide-crash-restore-bubble', '--restore-last-session', '--start-maximized',
                '--disable-background-networking', '--disable-sync', '--disable-dev-shm-usage',
                '--disable-quic', '--disable-gpu', '--lang=pt-BR', '--password-store=basic',
                '--disable-infobars', '--disable-features=MediaRouter',
                '--proxy-server=' + PROXY, '--proxy-bypass-list=<-loopback>']
        if self.sem_sandbox:
            args.append('--no-sandbox')
        try:
            self.proc = await iniciar('/usr/bin/python3', '-B', __file__, str(leitura.fileno()),
                                      str(escrita.fileno()), *args, usuario=NAV,
                                      pass_fds=(leitura.fileno(), escrita.fileno()))
        finally:
            leitura.close()
            escrita.close()
        self.leitor, self.retorno = await a.open_connection(sock=saida, limit=64 << 20)
        self.entrada, self.escritor = await a.open_connection(sock=entrada)
        self.entre_mensagens = True
        await self.mandar({'id': -1, 'method': 'Browser.getVersion'})
        await a.wait_for(self.leitor.readuntil(b'\0'), 10)

    async def mandar(self, mensagem):
        self.escritor.write(json.dumps(mensagem).encode() + b'\0')
        await self.escritor.drain()

    async def responde(self):
        """Um Chrome travado continua na lista de processos. Só se sabe perguntando."""
        if not self.entre_mensagens:
            return True  # quem está ligado mandou meia mensagem: escrever agora estragaria a dele
        self.resposta = a.get_running_loop().create_future()
        try:
            await self.mandar({'id': PERGUNTA, 'method': 'Browser.getVersion'})
            await a.wait_for(self.resposta, 20)
            return True
        except (OSError, TimeoutError):
            return False
        finally:
            self.resposta = None

    async def garantir(self):
        async with self.trava:
            if self.proc and self.proc.returncode is None:
                if await self.responde():
                    return
                print('[mesa] o navegador travou e vai ser aberto de novo', file=sys.stderr)
                await self.fechar()
            await self.preparar_tema(self.escuro)
            escuro = self.escuro
            await rodar('/usr/bin/python3', '-I', '-c', f"""
import json, os
os.makedirs('/home/navegador/perfil/Default', exist_ok=True)
# Este volume é exclusivo de um único contêiner. O nome da máquina muda ao religar.
for marca in ['SingletonLock', 'SingletonCookie', 'SingletonSocket']:
    try: os.unlink('/home/navegador/perfil/' + marca)
    except FileNotFoundError: pass
estado = '/home/navegador/perfil/Local State'
try:
    with open(estado) as f: local = json.load(f)
except (FileNotFoundError, ValueError): local = {{}}
local.setdefault('intl', {{}})['app_locale'] = 'pt-BR'
with open(estado, 'w') as f: json.dump(local, f)
arquivo = '/home/navegador/perfil/Default/Preferences'
try:
    with open(arquivo) as f: dados = json.load(f)
except (FileNotFoundError, ValueError): dados = {{}}
dados['download'] = {{'default_directory': '/trabalho/Downloads', 'prompt_for_download': False}}
dados.setdefault('intl', {{}})['accept_languages'] = 'pt-BR,pt,en-US,en'
dados.setdefault('profile', {{}})['exit_type'] = 'Normal'
dados.setdefault('session', {{}})['restore_on_startup'] = 1
# O tema do próprio Chrome. O do sistema (1) desenha as abas antigas do GTK.
dados.setdefault('extensions', {{}}).setdefault('theme', {{}})['system_theme'] = 0
dados.setdefault('browser', {{}}).setdefault('theme', {{}})['follows_system_colors'] = False
dados['browser']['theme']['color_scheme2'] = {2 if escuro else 1}
# 'shortcust' é a grafia do próprio Chrome.
dados.setdefault('ntp', {{}}).update(shortcust_visible=False, shortcuts_visible=False)
with open(arquivo, 'w') as f: json.dump(dados, f)
""", usuario=NAV)
            # O executável do Chrome pode abrir um diálogo e esperar para sempre sem user namespaces.
            try:
                await rodar('/usr/bin/unshare', '--user', '--map-root-user', 'true', usuario=NAV)
            except (ValueError, OSError):
                self.sem_sandbox = True
            try:
                await self.iniciar()
            except (EOFError, OSError, TimeoutError):
                await self.fechar()
                if self.sem_sandbox:
                    raise ValueError('O navegador não abriu. Desligue o computador e tente de novo.')
                self.sem_sandbox = True
                await self.iniciar()
            self.bomba = a.create_task(self.receber(self.leitor))

    async def abrir(self, caminho):
        """Mais uma aba no Chrome que já está aberto: o segundo processo só entrega o endereço e sai."""
        await self.garantir()
        args = ['--no-sandbox'] if self.sem_sandbox else []
        await rodar('/usr/local/bin/navegador', '--user-data-dir=' + PERFIL, *args, Path(caminho).as_uri(), usuario=NAV)

    async def receber(self, leitor):
        try:
            while True:
                dados = await leitor.readuntil(b'\0')
                # Esta pergunta é daqui. As outras com número negativo são da ponte do app: seguem para ela.
                if dados.startswith(b'{"id":%d,' % PERGUNTA):
                    if self.resposta and not self.resposta.done():
                        self.resposta.set_result(None)
                elif self.cliente:
                    await self.cliente.enviar(dados)
        except (EOFError, OSError):
            pass
        finally:
            if self.cliente and leitor == self.leitor:
                self.cliente.tarefa.cancel()
                self.cliente = None

    async def conectar(self, f):
        await self.garantir()
        if self.cliente:
            raise ValueError('O navegador já está conectado. Tente de novo.')
        self.cliente = f
        try:
            while parte := await f.ler():
                self.escritor.write(parte)
                self.entre_mensagens = parte.endswith(b'\0')
                await self.escritor.drain()
        finally:
            if self.cliente == f:
                self.cliente = None
                if not self.entre_mensagens:
                    self.escritor.write(b'\0')  # quem saiu no meio de uma mensagem não estraga a do próximo
                    self.entre_mensagens = True

    async def fechar(self):
        if self.proc and self.proc.returncode is None:
            try:
                await self.mandar({'id': -2, 'method': 'Browser.close'})
                await a.wait_for(self.proc.wait(), 2)
            except (OSError, TimeoutError):
                if self.proc.returncode is None:
                    self.proc.send_signal(signal.SIGTERM)
                    try:
                        await a.wait_for(self.proc.wait(), 1)
                    except TimeoutError:
                        matar(self.proc)
        for nome in ['escritor', 'retorno']:
            if hasattr(self, nome):
                getattr(self, nome).close()
