import asyncio as a
import fcntl
import grp
import os
import pty
import pwd
import signal
import struct
import termios
import time
from pathlib import Path

BOT = pwd.getpwnam('bot')
MESA = pwd.getpwnam('mesa')
NAV = pwd.getpwnam('navegador')
TELA = grp.getgrnam('tela')
PROXY = 'http://127.0.0.1:3128'
terminais = {}


def opcoes(usuario=BOT, ambiente=None):
    casa = usuario.pw_dir
    env = dict(HOME=casa, USER=usuario.pw_name, LOGNAME=usuario.pw_name,
               LANG='pt_BR.UTF-8', LANGUAGE='pt_BR', TZ=os.environ.get('TZ', 'UTC'),
               TERM='xterm-256color', NO_AT_BRIDGE='1', XDG_RUNTIME_DIR='/run/' + usuario.pw_name,
               PATH=f'{casa}/.local/bin:/usr/local/bin:/usr/bin:/bin',
               PIP_BREAK_SYSTEM_PACKAGES='1', NPM_CONFIG_PREFIX=casa + '/.local',
               http_proxy=PROXY, https_proxy=PROXY, HTTP_PROXY=PROXY, HTTPS_PROXY=PROXY,
               NO_PROXY='', no_proxy='', NODE_USE_ENV_PROXY='1', SHELL='/bin/bash')
    grupos = ['trabalho']
    # Somente mesa e navegador entram na tela; comandos do bot ficam sem acesso ao X11 nem ao D-Bus.
    if usuario in (MESA, NAV):
        env['DISPLAY'] = ':1'
        env['XAUTHORITY'] = '/run/Xauthority'
        grupos.append('tela')
    if usuario == MESA:
        # O gerenciador de arquivos julga a permissão só pelo grupo e ignora a ACL:
        # sem o grupo do bot, toda pasta do trabalho aparece com um "X" de bloqueada.
        grupos.append(BOT.pw_gid)
        env['DBUS_SESSION_BUS_ADDRESS'] = 'unix:path=/run/mesa/bus'
    return dict(user=usuario.pw_uid, group=usuario.pw_gid, extra_groups=grupos,
                env=env | (ambiente or {}), start_new_session=True, umask=0o002)


async def iniciar(*args, usuario=BOT, cwd=None, **extras):
    op = opcoes(usuario) if usuario else {'start_new_session': True}
    op.update(dict(stdin=a.subprocess.DEVNULL, stdout=a.subprocess.DEVNULL, stderr=a.subprocess.DEVNULL))
    op.update(extras)
    # Popen troca a pasta antes de trocar o usuário. Só quem tem permissão entra em /trabalho.
    if usuario:
        # Só o bot começa em /trabalho. Os outros ficam na própria casa: um arquivo que o bot
        # deixasse lá (json.py, por exemplo) rodaria como mesa ou navegador e leria a tela e os cookies.
        args = ('/usr/bin/env', '-C', str(cwd or ('/trabalho' if usuario is BOT else usuario.pw_dir)), *args)
    return await a.create_subprocess_exec(*args, **op)


def matar(proc):
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


async def rodar(*args, dados=None, usuario=MESA):
    proc = await iniciar(*args, usuario=usuario, stdin=a.subprocess.PIPE, stdout=a.subprocess.PIPE)
    try:
        saida, _ = await a.wait_for(proc.communicate(dados), 12)
        if proc.returncode:
            raise ValueError('A ação na tela falhou. Confira a janela e tente de novo.')
        return saida
    finally:
        if proc.returncode is None:
            matar(proc)


async def achar_no_trabalho(caminho, usuario):
    """Caminho real dentro de /trabalho, ou None se não existe.

    Quem confere é o usuário que vai usar: o root daqui não tem capacidade para entrar na pasta.
    """
    try:
        real = (await rodar('realpath', '-e', '--', str(caminho), usuario=usuario)).decode().rstrip('\n')
    except ValueError:
        return None
    if real != '/trabalho' and not real.startswith('/trabalho/'):
        raise ValueError('Caminho inválido. Escolha um arquivo da pasta de trabalho.')
    return real


async def eh_pasta(caminho, usuario):
    try:
        await rodar('test', '-d', caminho, usuario=usuario)
        return True
    except ValueError:
        return False


async def comando(f, p):
    inicio = time.monotonic()
    pasta = await achar_no_trabalho(Path('/trabalho') / (p.get('pasta') or '.'), BOT)
    if not pasta or not await eh_pasta(pasta, BOT):
        raise ValueError('Pasta inválida. Escolha uma pasta do computador.')
    proc = await iniciar('/bin/bash', '-c', p['comando'], usuario=BOT, cwd=pasta,
                         stdout=a.subprocess.PIPE, stderr=a.subprocess.STDOUT,
                         env=opcoes(BOT, p.get('ambiente'))['env'])
    motivo = 'terminou'
    try:
        async with a.timeout(p['limiteMs'] / 1000):
            while parte := await proc.stdout.read(16384):
                await f.enviar(parte)
            await proc.wait()
    except TimeoutError:
        motivo = 'tempo'
    finally:
        matar(proc)
    # Último registro tem tamanho fixo para não interpretar a saída do programa como protocolo.
    duracao = int((time.monotonic() - inicio) * 1000)
    await f.enviar(struct.pack('!iiI', proc.returncode or 0, int(motivo == 'tempo'), duracao))


def tamanho(numero, colunas, linhas):
    fcntl.ioctl(terminais[numero], termios.TIOCSWINSZ, struct.pack('HHHH', linhas, colunas, 0, 0))


async def terminal(f, dados):
    mestre, escravo = pty.openpty()
    terminais[f.numero] = mestre
    loop = a.get_running_loop()
    try:
        tamanho(f.numero, dados['colunas'], dados['linhas'])
        proc = await iniciar('/bin/bash', '-i', usuario=BOT, stdin=escravo, stdout=escravo, stderr=escravo,
                             preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
    finally:
        os.close(escravo)
    os.set_blocking(mestre, False)
    pronto = a.Event()
    livre = a.Event()

    async def escrever():
        while parte := await f.ler():
            while parte:
                try:
                    parte = parte[os.write(mestre, parte):]
                except BlockingIOError:
                    livre.clear()
                    loop.add_writer(mestre, livre.set)
                    await livre.wait()
                    loop.remove_writer(mestre)
        matar(proc)

    entrada = a.create_task(escrever())
    try:
        while True:
            pronto.clear()
            loop.add_reader(mestre, pronto.set)
            await pronto.wait()
            loop.remove_reader(mestre)
            try:
                parte = os.read(mestre, 32768)
            except OSError:
                break
            if not parte:
                break
            await f.enviar(parte)
    finally:
        entrada.cancel()
        loop.remove_reader(mestre)
        loop.remove_writer(mestre)
        os.close(terminais.pop(f.numero))
        matar(proc)
