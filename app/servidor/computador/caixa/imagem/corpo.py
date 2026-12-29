import asyncio as a
import base64
import os
import re
import signal
import sys
from pathlib import Path
import canal
import processos
from chrome import Chrome
from escritorio import VNC, Escritorio
from processos import BOT, MESA, NAV, iniciar, rodar

chrome = Chrome()
escritorio = Escritorio(chrome)
teclas = a.Lock()

PROGRAMAS_MESA = {
    'arquivos': ['thunar', '/trabalho'],
    'terminal': ['python3', '-B', '/opt/timobot/mesa.py', 'terminal'],
    'notas': ['mousepad'],
}

IMAGENS = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'}
# O bot mexe nestes por código. A pessoa vê e baixa pela aba Arquivos do app.
SEM_PROGRAMA = {'.xlsx', '.xls', '.ods', '.docx', '.doc', '.odt', '.rtf', '.pptx', '.ppt', '.odp'}

CLASSES_TERMINAL = ('timobot-terminal', 'terminal', 'xterm', 'urxvt', 'alacritty', 'kitty', 'konsole', 'wezterm')


async def internet(entrada, saida):
    ip, porta = saida.get_extra_info('peername')
    # Confere o par inteiro e o estado ESTABLISHED antes de atribuir a origem.
    if ip == '127.0.0.1':
        with open('/proc/net/tcp') as tabela:
            for linha in tabela:
                campos = linha.split()
                if campos[1:4] == [f'0100007F:{porta:04X}', '0100007F:0C38', '01']:
                    origem = {BOT.pw_uid: 'terminal', MESA.pw_uid: 'terminal', NAV.pw_uid: 'navegador'}.get(int(campos[7]))
                    if origem:
                        canal.abrir({'tipo': 'internet', 'origem': origem}, canal.ligar, (entrada, saida))
                        return
    saida.close()


async def mostrar_navegador():
    try:
        await rodar('wmctrl', '-xa', 'google-chrome' if Path('/usr/bin/google-chrome').exists() else 'chromium')
    except ValueError:
        pass  # a janela ainda está nascendo, e ela já nasce na frente


async def abrir_pdf(caminho):
    """Só PDF abre no navegador: uma página da pasta (html, svg) rodaria script com a internet dele."""
    await chrome.abrir(caminho)
    await mostrar_navegador()


async def pedido_da_mesa(entrada, saida):
    """A barra chama sem dizer nada, para abrir o navegador. O gerenciador de arquivos manda o caminho de um PDF."""
    try:
        caminho = (await a.wait_for(entrada.read(), 5)).decode()
        real = caminho and await processos.achar_no_trabalho(caminho, MESA)
        if real and Path(real).suffix.lower() == '.pdf':
            await abrir_pdf(real)
        elif not caminho:
            await chrome.garantir()
            await mostrar_navegador()
    except (ValueError, OSError, EOFError, TimeoutError) as erro:
        print('[mesa] o navegador não abriu:', erro, file=sys.stderr)
    finally:
        saida.close()


async def geometria():
    return list(map(int, (await rodar('xdotool', 'getdisplaygeometry', usuario=MESA)).split()))


async def foto(p):
    w, h = await geometria()
    escala = max(1, max(w, h) / max(1, p.get('lado') or max(w, h)))
    largura, altura = max(1, round(w / escala)), max(1, round(h / escala))
    qualidade = str(min(100, max(1, p.get('qualidade') or 85)))
    dados = await rodar('import', '-window', 'root', '-resize', f'{largura}x{altura}!',
                        '-quality', qualidade, 'jpeg:-', usuario=MESA)
    return dict(jpeg=base64.b64encode(dados).decode(), largura=largura, altura=altura, escala=escala)


async def mouse(acao):
    def mover(p):
        return ['mousemove', str(int(p['x'])), str(int(p['y']))]
    tipo = acao['tipo']
    if tipo == 'arrastar':
        args = mover(acao['de']) + ['mousedown', '1', 'sleep', '0.05'] + mover(acao['ate']) + ['mouseup', '1']
    else:
        args = mover(acao)
        if tipo == 'clicar':
            botao = {'esquerdo': '1', 'meio': '2', 'direito': '3'}[acao.get('botao', 'esquerdo')]
            args += ['click', '--repeat', str(int(acao.get('vezes', 1))), botao]
        elif tipo == 'rolar':
            botao = {'cima': '4', 'baixo': '5', 'esquerda': '6', 'direita': '7'}[acao['direcao']]
            args += ['click', '--repeat', str(min(100, int(acao['passos']))), botao]
    await rodar('xdotool', *args, usuario=MESA)


async def copiar(texto):
    proc = await iniciar('xclip', '-selection', 'clipboard', '-in', usuario=MESA, stdin=a.subprocess.PIPE)
    await proc.communicate(texto.encode())


async def ler_transferencia():
    try:
        return (await rodar('xclip', '-selection', 'clipboard', '-out', usuario=MESA)).decode(errors='replace')
    except ValueError:
        return None


async def janela_ativa_eh_terminal():
    try:
        wid = (await rodar('xdotool', 'getactivewindow', usuario=MESA)).decode().strip()
        if not wid:
            return False
        classe = (await rodar('xprop', '-id', wid, 'WM_CLASS', usuario=MESA)).decode(errors='replace').lower()
        return any(nome in classe for nome in CLASSES_TERMINAL)
    except ValueError:
        return False


async def teclado(acao):
    if acao['tipo'] == 'escrever':
        anterior = await ler_transferencia()
        no_terminal = await janela_ativa_eh_terminal()
        await copiar(acao['texto'])
        try:
            await rodar('xdotool', 'key', '--clearmodifiers', 'ctrl+shift+v' if no_terminal else 'ctrl+v', usuario=MESA)
            await a.sleep(.12)
        finally:
            await copiar(anterior if anterior is not None else '')
    else:
        nome = '+'.join({'Enter': 'Return', 'Esc': 'Escape', 'Space': 'space'}.get(t, t)
                        for t in acao['combinacao'].split('+'))
        if not all(c.isalnum() or c in '+_' for c in nome):
            raise ValueError('Tecla desconhecida. Confira a combinação.')
        await rodar('xdotool', 'key', '--clearmodifiers', nome, usuario=MESA)


async def janelas(todas=False):
    try:
        ativa = int(await rodar('xdotool', 'getactivewindow', usuario=MESA))
    except ValueError:
        ativa = 0
    lista = []
    for linha in (await rodar('wmctrl', '-lx', usuario=MESA)).decode(errors='replace').splitlines():
        campos = linha.split(None, 4)
        if len(campos) == 5 and (todas or 'mesa.py' not in campos[2].lower()):
            lista.append(dict(id=campos[0], programa=campos[2].split('.')[-1],
                              titulo=campos[4].removeprefix(os.uname().nodename + ' '), ativa=int(campos[0], 16) == ativa))
    return lista


async def janela_no_ponto(p):
    sob = int(await rodar('python3', '-I', '/opt/timobot/ponto.py', str(int(p['x'])), str(int(p['y'])), usuario=MESA))
    if not sob:
        return dict(id=None, programa='')
    # O openbox põe cada janela numa moldura, e é a moldura que o X devolve: a janela é filha dela.
    filhas = (await rodar('xwininfo', '-children', '-id', str(sob), usuario=MESA)).decode(errors='replace')
    dentro = {sob, *(int(w, 16) for w in re.findall(r'^ +(0x[0-9a-f]+) ', filhas, re.M))}
    lista = await janelas(todas=True)
    dona = next((j for j in lista if int(j['id'], 16) in dentro), None)
    # Menu e aviso solto não têm moldura nem nome, mas o número deles começa igual ao das janelas do mesmo programa.
    dona = dona or next((j for j in lista if int(j['id'], 16) >> 21 == sob >> 21), None)
    return dict(id=dona['id'], programa=dona['programa']) if dona else dict(id=None, programa='')


async def tela_parada():
    """A janela aparece antes de acabar de se desenhar. Duas fotos pequenas iguais dizem que acabou."""
    antes = None
    for _ in range(12):
        await a.sleep(.35)
        agora = await rodar('import', '-window', 'root', '-resize', '80x50!', '-colorspace', 'Gray', '-depth', '4',
                            'gray:-', usuario=MESA)
        if agora == antes:
            return
        antes = agora


async def abrir_e_esperar(cmd):
    """O programa leva um instante para aparecer. Sem esperar, a foto seguinte sairia sem a janela."""
    def agora(lista):
        # O navegador abre sozinho quando o computador liga, e não é ele que se espera aqui.
        lista = [j for j in lista if 'chrom' not in j['programa'].lower()]
        return {j['id'] for j in lista}, next((j['id'] for j in lista if j['ativa']), None)
    antes, na_frente = agora(await janelas())
    await iniciar(*cmd, usuario=MESA)
    for _ in range(60):
        await a.sleep(.3)
        ids, ativa = agora(await janelas())
        if ids - antes or (ativa and ativa != na_frente):
            return await tela_parada()
    # O arquivo que já estava aberto na frente não muda nada na lista de janelas.
    programa = 'terminal' if cmd[-1] == 'terminal' else cmd[0]
    if not any(programa in j['programa'].lower() for j in await janelas()):
        raise ValueError('O programa não abriu. Tente de novo.')


async def abrir_na_mesa(alvo):
    if not isinstance(alvo, dict):
        raise ValueError('Escolha um programa ou arquivo para abrir.')
    if 'programa' in alvo:
        cmd = PROGRAMAS_MESA.get(alvo['programa'])
        if not cmd:
            raise ValueError('Programa desconhecido. Escolha arquivos, terminal ou notas.')
        return await abrir_e_esperar(cmd)
    caminho = alvo.get('caminho')
    if not isinstance(caminho, str) or not caminho.strip():
        raise ValueError('Informe o caminho do arquivo para abrir.')
    real = await processos.achar_no_trabalho(Path('/trabalho') / caminho, MESA)
    if not real:
        raise ValueError('Arquivo não encontrado na pasta de trabalho.')
    extensao = Path(real).suffix.lower()
    if await processos.eh_pasta(real, MESA):
        await abrir_e_esperar(['thunar', real])
    elif extensao == '.pdf':
        await abrir_pdf(real)
        await tela_parada()
    elif extensao in SEM_PROGRAMA:
        raise ValueError('Aqui não há programa para esse arquivo. Leia e altere pelo terminal, com openpyxl, '
                         'python-docx ou python-pptx, e entregue com guardar_arquivo.')
    else:
        await abrir_e_esperar(['ristretto' if extensao in IMAGENS else 'mousepad', real])


async def conferir():
    """Prova uma imagem nova antes de ela virar o computador dos bots: a tela desenha, e tudo que está na barra abre."""
    await chrome.garantir()
    for _ in range(100):
        if any('chrom' in j['programa'].lower() for j in await janelas()):
            break
        await a.sleep(.3)
    else:
        raise ValueError('O navegador não apareceu na tela.')
    for cmd in PROGRAMAS_MESA.values():
        await abrir_e_esperar(cmd)
    pontos = await rodar('import', '-window', 'root', '-resize', '160x100!', '-colorspace', 'Gray', '-depth', '8', 'gray:-')
    media = sum(pontos) / len(pontos)
    if (sum((p - media) ** 2 for p in pontos) / len(pontos)) ** .5 < 8:
        raise ValueError('A tela abriu vazia.')


async def pedido(p):
    tipo = p['tipo']
    if tipo == 'inicio':
        escritorio.ligar(p['aparencia'])
        return
    if tipo == 'terminal':
        processos.tamanho(p['numero'], p['colunas'], p['linhas'])
        return
    await escritorio.garantir()
    if tipo == 'navegador':
        await chrome.garantir()
    elif tipo == 'conferir':
        await conferir()
    elif tipo == 'aparencia':
        await escritorio.aparencia(p['aparencia'])
    elif tipo == 'abrir':
        await abrir_na_mesa(p.get('alvo'))
    elif tipo == 'foto':
        return await foto(p)
    elif tipo == 'janelas':
        return await janelas()
    elif tipo == 'ponto':
        return await janela_no_ponto(p)
    elif tipo == 'focar':
        await rodar('wmctrl', '-ia', str(int(p['id'], 0)), usuario=MESA)
    elif tipo == 'tamanho':
        w, h = int(p['largura']), int(p['altura'])
        if not 320 <= w <= 4096 or not 200 <= h <= 4096:
            raise ValueError('Use uma tela entre 320 × 200 e 4096 × 4096.')
        nome = f'{w}x{h}'
        if ('   ' + nome + ' ') not in (await rodar('xrandr', usuario=MESA)).decode():
            await rodar('xrandr', '--newmode', nome, str(round((w+160)*(h+30)*60/1e6, 3)),
                        *map(str, [w, w+48, w+80, w+160, h, h+3, h+9, h+30]), usuario=MESA)
            await rodar('xrandr', '--addmode', 'VNC-0', nome, usuario=MESA)
        await rodar('xrandr', '--output', 'VNC-0', '--mode', nome, usuario=MESA)
    elif tipo == 'ler':
        return (await ler_transferencia()) or ''
    elif tipo in ('mouse', 'teclado', 'escrever'):
        async with teclas:
            if tipo == 'mouse':
                await mouse(p['acao'])
            elif tipo == 'teclado':
                await teclado(p['acao'])
            else:
                await copiar(p['texto'])


async def atender(f, dados):
    tipo = dados['tipo']
    if tipo == 'terminal':
        await processos.terminal(f, dados)
    elif tipo == 'tela':
        await escritorio.garantir()
        await canal.ligar(f, await a.open_unix_connection(VNC))
    elif tipo == 'cdp':
        await escritorio.garantir()
        await chrome.conectar(f)
    elif tipo == 'pedido':
        p = await f.pedido()
        if p['tipo'] == 'comando':
            await processos.comando(f, p)
        else:
            await f.json(await pedido(p))


# Quem salva em "Área de trabalho" ou "Documentos" tem de achar o arquivo na aba Arquivos do app.
# O que já estava numa pasta dessas vai junto, sem passar por cima do que existe no trabalho.
APONTAR_PASTAS = '''
cd "$HOME" || exit 0
for n in Desktop "Área de Trabalho" "Área de trabalho" Documents Documentos; do
  if [ -d "$n" ] && [ ! -L "$n" ]; then
    find "$n" -mindepth 1 -maxdepth 1 -exec mv -n -t /trabalho {} +
    rmdir "$n" 2>/dev/null || mv -n "$n" "/trabalho/$n antiga" || continue
  fi
  [ -e "$n" ] || [ -L "$n" ] || ln -s /trabalho "$n"
done
'''


async def abrir_para_o_grupo():
    """O que o app guardou antes de ligar chega fechado, e o navegador não abriria. O que é escondido fica como está."""
    try:
        await rodar('find', '/trabalho', '-xdev', '-name', '.?*', '-prune', '-o', '!', '-perm', '-g=r', '(',
                    '-type', 'd', '-exec', 'setfacl', '-m', 'g:trabalho:rwx,m::rwx,d:g:trabalho:rwx,d:u:bot:rwx,d:o::---', '{}', '+',
                    '-o', '-type', 'f', '-exec', 'setfacl', '-m', 'g:trabalho:rwX,m::rwX', '{}', '+', ')', usuario=BOT)
    except (ValueError, TimeoutError) as erro:
        print('[mesa] arquivos antigos continuam fechados:', erro, file=sys.stderr)


async def corpo():
    os.mkdir('/run/timobot', 0o700)
    for usuario in (BOT, MESA, NAV):
        casa = Path(usuario.pw_dir)
        if not casa.exists():
            os.mkdir(casa, 0o700)
            os.chown(casa, usuario.pw_uid, usuario.pw_gid)
        dir = '/run/' + usuario.pw_name
        os.mkdir(dir, 0o700)
        os.chown(dir, usuario.pw_uid, usuario.pw_gid)
    await rodar('mkdir', '-p', '/trabalho/Downloads', usuario=BOT)
    for dir in ['/trabalho', '/trabalho/Downloads']:
        await rodar('setfacl', '-m', 'g:trabalho:rwx,d:g:trabalho:rwx,d:u:bot:rwx,d:o::---', dir, usuario=BOT)
    arrumacao = a.create_task(abrir_para_o_grupo())
    for usuario in (BOT, MESA, NAV):
        try:
            await rodar('sh', '-c', APONTAR_PASTAS, usuario=usuario)
        except (ValueError, TimeoutError):
            pass  # uma pasta que não deu para mudar não impede o computador de ligar
    await a.start_unix_server(pedido_da_mesa, '/run/abrir')
    os.chown('/run/abrir', 0, MESA.pw_gid)
    os.chmod('/run/abrir', 0o660)
    proxy = await a.start_server(internet, '127.0.0.1', 3128)
    tarefa = a.create_task(canal.servir(atender))
    a.get_running_loop().add_signal_handler(signal.SIGTERM, tarefa.cancel)
    try:
        await tarefa
    finally:
        arrumacao.cancel()
        proxy.close()
        await chrome.fechar()


a.run(corpo())
