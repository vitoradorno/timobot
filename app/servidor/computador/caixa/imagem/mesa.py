import json
import os
import re
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path
import tema as tm

RUN = Path('/run/mesa')

if sys.argv[1:] == ['janelas']:
    tm.instalar_tema_openbox(Path.home(), False)
    tm.escrever_openbox_rc(RUN / 'mesa.xml')
    os.execvp('openbox', ['openbox', '--config-file', str(RUN / 'mesa.xml')])

import gi
gi.require_version('Gtk', '3.0')
gi.require_version('Gdk', '3.0')
gi.require_version('Vte', '2.91')
from gi.repository import GLib
if sys.argv[1:] == ['terminal']:
    # Antes do Gtk: é daqui que sai a classe da janela.
    GLib.set_prgname('timobot-terminal')
from gi.repository import Gdk, Gio, Gtk, GdkPixbuf, GLib, Vte, Pango
import cairo

if sys.argv[1:] == ['terminal']:
    Gdk.set_program_class('Timobot-terminal')

arquivo_tema = RUN / 'tema.json'
estilo = Gtk.CssProvider()
Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), estilo, 800)
config = Gtk.Settings.get_default()
config.set_property('gtk-font-name', 'Geist 10')


def cor(hexadecimal):
    valor = Gdk.RGBA()
    valor.parse(hexadecimal)
    return valor


def executar(*args):
    # Em grupo próprio: se a barra cair, o programa que a pessoa abriu por ela continua aberto.
    subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)


def pedir_navegador(caminho=''):
    try:
        with socket.socket(socket.AF_UNIX) as cliente:
            cliente.connect('/run/abrir')
            cliente.sendall(caminho.encode())
    except OSError:
        pass


def terminal():
    janela = Gtk.Window(title='Terminal')
    janela.set_default_size(680, 410)
    janela.set_icon_name('org.gnome.Terminal')
    janela.connect('destroy', Gtk.main_quit)
    v = Vte.Terminal()
    v.set_font(Pango.FontDescription('Geist Mono 13'))
    v.set_scrollback_lines(10000)
    v.set_cursor_blink_mode(Vte.CursorBlinkMode.OFF)
    v.connect('child-exited', lambda *_: janela.destroy())
    janela.add(v)

    def colar_seguro():
        clip = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        texto = clip.wait_for_text()
        if not texto:
            return
        # Remove escapes para nada fechar o modo de colagem com colchetes do shell.
        limpo = texto.replace('\x1b', '')
        if limpo != texto:
            clip.set_text(limpo, -1)
        v.paste_clipboard()

    def ao_teclar(_, evento):
        estado = evento.state & Gtk.accelerator_get_default_mod_mask()
        ctrl_shift = Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.SHIFT_MASK
        if estado == ctrl_shift:
            tecla = Gdk.keyval_to_lower(evento.keyval)
            if tecla == Gdk.KEY_v:
                colar_seguro()
                return True
            if tecla == Gdk.KEY_c:
                v.copy_clipboard_format(Vte.Format.TEXT)
                return True
        return False

    def ao_clicar(_, evento):
        # Impede colagem do botão do meio sem proteção.
        if evento.button == 2:
            colar_seguro()
            return True
        return False

    v.connect('key-press-event', ao_teclar)
    v.connect('button-press-event', ao_clicar)

    def cores(*_):
        try:
            escuro = bool(json.loads(arquivo_tema.read_text())['escuro'])
        except (OSError, ValueError, KeyError):
            escuro = False
        p = tm.paleta(escuro)
        ansi = [cor(c) for c in tm.ANSI_TERMINAL[escuro]]
        v.set_colors(cor(p['texto']), cor(p['terminal']), ansi)
        # Sem isto a seleção inverte as cores e vira um bloco preto em cima do texto.
        v.set_color_highlight(cor('#2c4a6e' if escuro else '#cfe3fc'))
        v.set_color_highlight_foreground(cor(p['texto']))
        estilo.load_from_data(
            f"window, vte-terminal {{ background: {p['terminal']}; }} "
            f"vte-terminal {{ padding: 16px 20px; }}".encode()
        )
        return False

    cores()
    mon = Gio.File.new_for_path(str(arquivo_tema)).monitor_file(Gio.FileMonitorFlags.NONE, None)
    mon.connect('changed', lambda *_: GLib.idle_add(cores))
    janela.show_all()
    rc = RUN / 'terminal.sh'
    rc.write_text(
        "source ~/.bashrc 2>/dev/null || true\n"
        "bind 'set enable-bracketed-paste on' 2>/dev/null || true\n"
        "PS1='\\[\\e[34m\\]\\W\\[\\e[0m\\] › '\n"
    )
    v.spawn_async(Vte.PtyFlags.DEFAULT, '/trabalho', ['/bin/bash', '--rcfile', str(rc)], None,
                  GLib.SpawnFlags.DEFAULT, None, None, -1, None, None, None)
    Gtk.main()


def abrir_arquivo(caminho):
    """Clique duplo no gerenciador de arquivos: PDF vai para o navegador, e o resto daqui não tem programa."""
    if caminho.lower().endswith('.pdf'):
        return pedir_navegador(caminho)
    try:
        escuro = bool(json.loads(arquivo_tema.read_text())['escuro'])
    except (OSError, ValueError, KeyError):
        escuro = False
    config.set_property('gtk-theme-name', tm.nome_tema_gtk(escuro))
    config.set_property('gtk-application-prefer-dark-theme', escuro)
    aviso = Gtk.MessageDialog(message_type=Gtk.MessageType.INFO, buttons=Gtk.ButtonsType.NONE,
                              text='Veja este arquivo pelo Timobot')
    aviso.set_title('Arquivos')
    aviso.format_secondary_text(f'“{Path(caminho).name}” não abre aqui dentro. '
                                'No Timobot, a aba Arquivos do computador mostra o que tem nele e baixa para você.')
    aviso.add_button('Entendi', Gtk.ResponseType.OK)
    aviso.run()


if sys.argv[1:] == ['terminal']:
    terminal()
    sys.exit()
if sys.argv[1:2] == ['abrir']:
    abrir_arquivo(sys.argv[2])
    sys.exit()


def janela(tipo, rgba=False):
    j = Gtk.Window()
    j.set_type_hint(tipo)
    j.set_decorated(False)
    j.set_skip_taskbar_hint(True)
    j.set_skip_pager_hint(True)
    j.set_accept_focus(False)
    if rgba:
        visual = j.get_screen().get_rgba_visual()
        if visual is not None:
            j.set_visual(visual)
            j.set_app_paintable(True)
    return j


mesa = janela(Gdk.WindowTypeHint.DESKTOP)
mesa.set_name('fundo')
mesa.set_keep_below(True)
icones = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
icones.set_valign(Gtk.Align.START)
icones.set_halign(Gtk.Align.START)
icones.set_margin_top(22)
icones.set_margin_start(20)
mesa.add(icones)

barra = janela(Gdk.WindowTypeHint.DOCK, rgba=True)
barra.set_name('barra-janela')
barra.set_keep_above(True)
barra.set_resizable(False)
casca_barra = Gtk.Box(spacing=4)
casca_barra.set_name('barra')
barra.add(casca_barra)
tela = mesa.get_screen()

PROGRAMAS = [
    ('navegador', 'Navegador', 'google-chrome' if Path('/usr/bin/google-chrome').exists() else 'chromium',
     [], ('google-chrome', 'chromium')),
    ('arquivos', 'Arquivos', 'folder', ['thunar', '/trabalho'], ('thunar',)),
    ('terminal', 'Terminal', 'org.gnome.Terminal', ['python3', '-B', __file__, 'terminal'], ('timobot-terminal',)),
]

janelas_por_chave = {}
botoes_barra = {}
pontos_barra = {}


def posicionar(*_):
    w, h = tela.get_width(), tela.get_height()
    mesa.move(0, 0)
    mesa.resize(w, h)
    _, nat = barra.get_preferred_size()
    largura, altura = max(1, nat.width), max(1, nat.height)
    barra.resize(largura, altura)
    barra.move((w - largura) // 2, h - altura - 12)
    win = barra.get_window()
    if win is not None:
        if tela.is_composited():
            win.shape_combine_region(None, 0, 0)
        else:
            mascara = cairo.Region()
            for y in range(altura):
                d = max(0, 16 - min(y, altura - 1 - y))
                x = round(16 - (256 - d * d) ** 0.5)
                mascara.union(cairo.RectangleInt(x, y, largura - x * 2, 1))
            win.shape_combine_region(mascara, 0, 0)
    return False


def abrir(_, chave, args):
    abertas = janelas_por_chave.get(chave, [])
    if abertas:
        executar('wmctrl', '-ia', abertas[0])
        return
    if args:
        executar(*args)
    else:
        pedir_navegador()


for chave, nome, icone, args, _ in PROGRAMAS:
    b = Gtk.Button()
    b.set_name('item-barra')
    b.set_tooltip_text(nome)
    b.get_accessible().set_name(nome)
    pilha = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=3)
    pilha.set_halign(Gtk.Align.CENTER)
    pilha.set_valign(Gtk.Align.CENTER)
    imagem = Gtk.Image.new_from_icon_name(icone, Gtk.IconSize.DIALOG)
    imagem.set_pixel_size(30)
    ponto = Gtk.Box()
    ponto.set_size_request(4, 4)
    ponto.set_halign(Gtk.Align.CENTER)
    ponto.get_style_context().add_class('ponto')
    pilha.add(imagem)
    pilha.add(ponto)
    b.add(pilha)
    b.connect('clicked', abrir, chave, args)
    casca_barra.add(b)
    botoes_barra[chave] = b
    pontos_barra[chave] = ponto

sep = Gtk.Separator(orientation=Gtk.Orientation.VERTICAL)
casca_barra.add(sep)
relogio = Gtk.Label()
relogio.set_name('relogio')
relogio.set_valign(Gtk.Align.CENTER)
casca_barra.add(relogio)


def hora():
    relogio.set_text(time.strftime('%H:%M'))
    GLib.idle_add(posicionar)
    return True


def pastas(*_):
    for filho in icones.get_children():
        filho.destroy()
    # Fica numa coluna só à esquerda para nunca encostar nos olhos do papel de parede.
    limite = max(1, (tela.get_height() - 120) // 92)
    for d in sorted(Path('/trabalho').iterdir()):
        if d.name.startswith('.') or not d.is_dir() or d.is_symlink():
            continue
        botao = Gtk.Button()
        botao.get_style_context().add_class('icone-mesa')
        pilha = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        imagem = Gtk.Image.new_from_icon_name('folder-download' if d.name == 'Downloads' else 'folder', Gtk.IconSize.DIALOG)
        imagem.set_pixel_size(42)
        pilha.add(imagem)
        nome = Gtk.Label(label=d.name)
        nome.set_max_width_chars(12)
        nome.set_ellipsize(Pango.EllipsizeMode.END)
        pilha.add(nome)
        botao.add(pilha)
        botao.connect('clicked', lambda _, caminho=str(d): executar('thunar', caminho))
        icones.add(botao)
        if len(icones.get_children()) >= limite:
            break
    icones.show_all()


SUFIXOS_TITULO = (
    ' - Thunar',
    ' - Mousepad',
    ' - Ristretto',
    ' - Google Chrome',
    ' - Chromium',
)


def limpar_titulo(titulo):
    novo = titulo.strip()
    for sufixo in SUFIXOS_TITULO:
        if novo.endswith(sufixo):
            novo = novo[:-len(sufixo)].strip()
            break
    if novo == 'trabalho':
        return 'Trabalho'
    return novo


def atualizar_janelas():
    try:
        saida = subprocess.check_output(['wmctrl', '-lx'], stderr=subprocess.DEVNULL).decode(errors='replace')
    except (OSError, subprocess.CalledProcessError):
        return False
    host = os.uname().nodename + ' '
    mapa = {chave: [] for chave, *_ in PROGRAMAS}
    for linha in saida.splitlines():
        campos = linha.split(None, 4)
        if len(campos) != 5:
            continue
        wid, classe, titulo = campos[0], campos[2].lower(), campos[4].removeprefix(host)
        if 'mesa.py' in classe:
            continue
        for chave, _, _, _, padroes in PROGRAMAS:
            if any(p in classe for p in padroes):
                mapa[chave].append(wid)
                break
        limpo = limpar_titulo(titulo)
        if limpo and limpo != titulo:
            executar('wmctrl', '-i', '-r', wid, '-N', limpo)
    janelas_por_chave.clear()
    janelas_por_chave.update(mapa)
    for chave, ponto in pontos_barra.items():
        ctx = ponto.get_style_context()
        if mapa.get(chave):
            ctx.add_class('aberto')
        else:
            ctx.remove_class('aberto')
    return False


espiao_janelas = None


def vigiar_janelas():
    global espiao_janelas
    espiao_janelas = subprocess.Popen(
        ['xprop', '-spy', '-root', '_NET_CLIENT_LIST', '_NET_ACTIVE_WINDOW'],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
    )
    agendado = [False]

    def ao_mudar(canal, _):
        linha = canal.readline()
        if not linha:
            return False
        if not agendado[0]:
            agendado[0] = True
            def rodar():
                agendado[0] = False
                atualizar_janelas()
                return False
            GLib.timeout_add(120, rodar)
        return True

    GLib.io_add_watch(espiao_janelas.stdout, GLib.IO_IN, ao_mudar)


ajustes = None
compositor = None
sombra_ativa = True
temas_instalados = False


def reiniciar_compositor(escuro):
    global compositor
    arq = RUN / 'picom.conf'
    tm.escrever_picom_conf(arq, escuro, sombra=sombra_ativa)
    if compositor is not None and compositor.poll() is None:
        compositor.terminate()
        try:
            compositor.wait(timeout=1)
        except subprocess.TimeoutExpired:
            compositor.kill()
    compositor = subprocess.Popen(
        ['picom', '--config', str(arq)],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


resto_entrada = b''
avisada = False


def avisar_pronta():
    # Quem ligou a mesa espera esta linha para mostrar a tela.
    print('pronta', flush=True)
    return False


def configurar(canal, _):
    global ajustes, temas_instalados, resto_entrada, avisada
    # Lê tudo o que chegou e aplica o último pedido. Com readline, um segundo pedido que viesse
    # junto ficava no buffer sem novo aviso, e o tema escuro pedido logo ao ligar se perdia.
    pedaco = os.read(canal.fileno(), 1 << 20)
    if not pedaco:
        return False
    *linhas, resto_entrada = (resto_entrada + pedaco).split(b'\n')
    if not linhas:
        return True
    linha = linhas[-1].decode() + '\n'
    dados = json.loads(linha)
    escuro = bool(dados['escuro'])
    casa = Path.home()
    if not temas_instalados:
        tm.instalar_temas_gtk(casa)
        tm.configurar_thunar(casa)
        tm.associar_arquivos(casa)
        temas_instalados = True
    # Grava tema.json de forma atômica para terminais abertos trocarem de cor na hora.
    tmp = RUN / 'tema.json.tmp'
    tmp.write_text(linha)
    os.replace(tmp, arquivo_tema)

    p = tm.paleta(escuro)
    nome_gtk = tm.nome_tema_gtk(escuro)
    icone = tm.nome_icones(escuro)
    config.set_property('gtk-theme-name', nome_gtk)
    config.set_property('gtk-application-prefer-dark-theme', escuro)
    config.set_property('gtk-icon-theme-name', icone)
    tm.escrever_settings_gtk(casa, escuro)
    tm.instalar_tema_openbox(casa, escuro)

    arquivo_x = RUN / 'ajustes'
    arquivo_x.write_text(
        f'Net/ThemeName "{nome_gtk}"\n'
        f'Net/IconThemeName "{icone}"\n'
        'Gtk/FontName "Geist 10"\n'
        f'Gtk/ApplicationPreferDarkTheme {int(escuro)}\n'
        'Xft/Antialias 1\n'
        'Xft/Hinting 1\n'
        'Xft/HintStyle "hintslight"\n'
    )
    if ajustes is None or ajustes.poll() is not None:
        ajustes = subprocess.Popen(['xsettingsd', '-c', str(arquivo_x)], stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        ajustes.send_signal(signal.SIGHUP)
    executar('openbox', '--reconfigure')
    reiniciar_compositor(escuro)

    fundo_svg = tm.cor_do_svg(dados.get('papelDeParede', ''), '#141414' if escuro else p['lateral'])
    rotulo_bg = 'rgba(27, 27, 27, 0.84)' if escuro else 'rgba(255, 255, 255, 0.88)'
    css = f'''
      #fundo {{ background-color: {fundo_svg}; }}
      #barra-janela {{ background: transparent; }}
      #barra {{
        background: {p['elevado']};
        color: {p['texto']};
        border: 1px solid {p['borda']};
        border-radius: 16px;
        padding: 5px 12px 4px 10px;
      }}
      #relogio {{
        font: 500 13px Geist;
        color: {p['texto']};
        padding: 0 2px 0 8px;
      }}
      #barra separator {{
        margin: 8px 4px 10px 4px;
        background-color: {p['borda']};
        min-width: 1px;
      }}
      #item-barra {{
        border: 0;
        box-shadow: none;
        background: transparent;
        padding: 4px 6px 2px 6px;
        border-radius: 10px;
      }}
      #item-barra:hover {{ background: {p['hover']}; }}
      #item-barra:active {{ background: {p['ativo']}; }}
      .ponto {{
        border-radius: 9999px;
        background: transparent;
      }}
      .ponto.aberto {{
        background: {p['texto_sec']};
      }}
      .icone-mesa {{
        border: 0;
        box-shadow: none;
        background: transparent;
        padding: 5px 6px;
        border-radius: 10px;
      }}
      .icone-mesa:hover {{ background: alpha({p['elevado']}, 0.22); }}
      #fundo label {{
        color: {p['texto']};
        background: {rotulo_bg};
        font: 500 11px Geist;
        padding: 2px 7px;
        border-radius: 7px;
      }}
    '''
    try:
        caminho = RUN / f'parede-{int(escuro)}.svg'
        caminho.write_text(dados['papelDeParede'])
        GdkPixbuf.Pixbuf.new_from_file_at_size(str(caminho), 16, 16)
        css += f'#fundo {{ background-image: url("{caminho.as_uri()}"); background-size: cover; background-position: center; }}'
    except GLib.Error:
        pass
    estilo.load_from_data(css.encode())
    GLib.timeout_add(150, posicionar)
    GLib.timeout_add(300, atualizar_janelas)
    if not avisada:
        avisada = True
        # Prioridade baixa: só depois de o papel de parede e a barra estarem desenhados.
        GLib.idle_add(avisar_pronta, priority=GLib.PRIORITY_LOW)
    return True


hora()
GLib.timeout_add_seconds(5, hora)
monitor = Gio.File.new_for_path('/trabalho').monitor_directory(Gio.FileMonitorFlags.NONE, None)
monitor.connect('changed', pastas)
pastas()
vigiar_janelas()
tela.connect('size-changed', posicionar)
tela.connect('composited-changed', posicionar)
mesa.show_all()
barra.show_all()
GLib.io_add_watch(sys.stdin, GLib.IO_IN, configurar)
GLib.timeout_add(120, posicionar)
GLib.timeout_add_seconds(2, lambda: (atualizar_janelas(), True)[1])
Gtk.main()
