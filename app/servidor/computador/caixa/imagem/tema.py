import os
import re
from pathlib import Path
from xml.etree import ElementTree as xml

PALETAS = {
    False: dict(
        fundo='#fcfcfc',
        elevado='#ffffff',
        lateral='#f5f5f5',
        campo='#ffffff',
        hover='#ececec',
        ativo='#e4e4e4',
        suave='#ebebeb',
        terminal='#f6f6f5',
        borda='#e6e6e6',
        borda_forte='#d4d4d4',
        texto='#1c1c1c',
        texto_sec='#636363',
        texto_terc='#757575',
        azul='#016ee4',
        vermelho='#dc2626',
    ),
    True: dict(
        fundo='#121212',
        elevado='#1b1b1b',
        lateral='#171717',
        campo='#1e1e1e',
        hover='#262626',
        ativo='#2e2e2e',
        suave='#272727',
        terminal='#171717',
        borda='#2a2a2a',
        borda_forte='#3a3a3a',
        texto='#f2f2f2',
        texto_sec='#a3a3a3',
        texto_terc='#868686',
        azul='#3b93f7',
        vermelho='#f87171',
    ),
}

# Paleta calma de 16 cores para o terminal da mesa (claro e escuro).
ANSI_TERMINAL = {
    False: [
        '#1c1c1c', '#dc2626', '#16a34a', '#b45309', '#016ee4', '#7c3aed', '#0d9488', '#636363',
        '#525252', '#ef4444', '#22c55e', '#d97706', '#2563eb', '#8b5cf6', '#14b8a6', '#1c1c1c',
    ],
    True: [
        '#2a2a2a', '#f87171', '#4ade80', '#fbbf24', '#60a5fa', '#c084fc', '#2dd4bf', '#d4d4d4',
        '#737373', '#fca5a5', '#86efac', '#fcd34d', '#93c5fd', '#d8b4fe', '#5eead4', '#f2f2f2',
    ],
}


def paleta(escuro):
    return PALETAS[bool(escuro)]


def nome_tema_gtk(escuro):
    return 'Timobot-Escuro' if escuro else 'Timobot-Claro'


def nome_icones(escuro):
    return 'Papirus-Dark' if escuro else 'Papirus-Light'


def css_gtk(escuro):
    p = paleta(escuro)
    base_url = 'resource:///org/gtk/libgtk/theme/Adwaita/gtk-dark.css' if escuro else 'resource:///org/gtk/libgtk/theme/Adwaita/gtk.css'
    sel_fg = '#ffffff'
    rolagem = 'rgba(255, 255, 255, 0.18)' if escuro else 'rgba(0, 0, 0, 0.16)'
    rolagem_hover = 'rgba(255, 255, 255, 0.32)' if escuro else 'rgba(0, 0, 0, 0.30)'
    return f'''@import url("{base_url}");

@define-color theme_bg_color {p['lateral']};
@define-color theme_fg_color {p['texto']};
@define-color theme_base_color {p['elevado']};
@define-color theme_text_color {p['texto']};
@define-color theme_selected_bg_color {p['azul']};
@define-color theme_selected_fg_color {sel_fg};
@define-color insensitive_bg_color {p['lateral']};
@define-color insensitive_fg_color {p['texto_terc']};
@define-color insensitive_base_color {p['elevado']};
@define-color theme_unfocused_bg_color {p['lateral']};
@define-color theme_unfocused_fg_color {p['texto_sec']};
@define-color theme_unfocused_base_color {p['elevado']};
@define-color theme_unfocused_text_color {p['texto']};
@define-color theme_unfocused_selected_bg_color {p['ativo']};
@define-color theme_unfocused_selected_fg_color {p['texto']};
@define-color borders {p['borda']};
@define-color unfocused_borders {p['borda']};
@define-color content_view_bg {p['elevado']};
@define-color text_view_bg {p['elevado']};
@define-color wm_bg {p['lateral']};
@define-color wm_border {p['borda']};

window, .background {{
  background-color: {p['lateral']};
  color: {p['texto']};
}}

headerbar, .titlebar, toolbar, menubar, .primary-toolbar {{
  background-image: none;
  background-color: {p['lateral']};
  color: {p['texto']};
  border-color: {p['borda']};
  box-shadow: none;
}}

toolbar {{
  border-bottom: 1px solid {p['borda']};
  padding: 4px 6px;
}}

menubar {{
  border-bottom: 1px solid {p['borda']};
}}

menu, .menu, .context-menu, popover, popover.background {{
  background-image: none;
  background-color: {p['elevado']};
  color: {p['texto']};
  border: 1px solid {p['borda']};
  border-radius: 10px;
  padding: 4px;
  box-shadow: none;
}}

/* O canto do menu é do compositor: arredondado pelo GTK ele sobra em preto. */
menu, .menu, .context-menu {{
  border-radius: 0;
}}

menu menuitem, .menu menuitem {{
  padding: 6px 12px;
  border-radius: 6px;
  color: {p['texto']};
}}

menu menuitem:hover, .menu menuitem:hover {{
  background-color: {p['hover']};
  color: {p['texto']};
}}

menu separator, .menu separator {{
  background-color: {p['borda']};
  margin: 4px 6px;
}}

entry {{
  background-image: none;
  background-color: {p['campo']};
  color: {p['texto']};
  border: 1px solid {p['borda_forte']};
  border-radius: 8px;
  box-shadow: none;
}}

entry:focus {{
  border-color: {p['azul']};
  box-shadow: none;
}}

button {{
  background-image: none;
  background-color: transparent;
  color: {p['texto']};
  border: 1px solid transparent;
  border-radius: 8px;
  box-shadow: none;
  text-shadow: none;
  -gtk-icon-shadow: none;
}}

button:hover {{
  background-color: {p['hover']};
}}

button:active, button:checked {{
  background-color: {p['ativo']};
}}

dialog button, messagedialog button, .dialog-action-area button {{
  background-color: {p['suave']};
  border-color: {p['borda']};
  padding: 6px 14px;
}}

dialog button:hover, .dialog-action-area button:hover {{
  background-color: {p['hover']};
}}

.view, iconview.view, treeview.view, textview, textview text {{
  background-color: {p['elevado']};
  color: {p['texto']};
}}

.view:selected, iconview.view:selected, treeview.view:selected {{
  background-color: {p['azul']};
  color: {sel_fg};
}}

paned > separator {{
  background-image: none;
  background-color: {p['borda']};
  min-width: 1px;
  min-height: 1px;
}}

notebook > header {{
  background-color: {p['lateral']};
  border-color: {p['borda']};
}}

notebook > header > tabs > tab {{
  background-color: transparent;
  color: {p['texto_sec']};
  border-color: transparent;
}}

notebook > header > tabs > tab:checked {{
  background-color: {p['elevado']};
  color: {p['texto']};
  border-color: {p['borda']};
}}

scrollbar {{
  background-color: transparent;
  border: none;
}}

scrollbar slider {{
  min-width: 6px;
  min-height: 6px;
  margin: 2px;
  border-radius: 9999px;
  background-color: {rolagem};
}}

scrollbar slider:hover {{
  background-color: {rolagem_hover};
}}

/* Thunar: barra lateral no mesmo cinza da barra de título e área de arquivos limpa. */
window.thunar, window.thunar toolbar, window.thunar .location-bar {{
  background-color: {p['lateral']};
  color: {p['texto']};
}}

window.thunar .sidebar, window.thunar .shortcuts-pane,
window.thunar .shortcuts-pane treeview.view, window.thunar .shortcuts-pane .view {{
  background-color: {p['lateral']};
  color: {p['texto']};
}}

window.thunar .shortcuts-pane treeview.view:selected {{
  background-color: {p['ativo']};
  color: {p['texto']};
  border-radius: 6px;
}}

window.thunar .standard-view, window.thunar .standard-view .view,
window.thunar .standard-view iconview.view, window.thunar .standard-view treeview.view {{
  background-color: {p['elevado']};
  color: {p['texto']};
}}

window.thunar .path-bar button {{
  background: none;
  border-color: transparent;
  box-shadow: none;
  border-radius: 6px;
  padding: 3px 8px;
}}

window.thunar .path-bar button:hover {{
  background: {p['hover']};
}}

/* As setas de rolar o caminho só aparecem quando há para onde rolar. */
window.thunar .path-bar button:disabled {{
  opacity: 0;
}}

window.thunar .path-bar button:checked {{
  background: {p['ativo']};
}}
'''


def instalar_temas_gtk(casa):
    casa = Path(casa)
    for escuro in (False, True):
        nome = nome_tema_gtk(escuro)
        raiz = casa / '.themes' / nome
        (raiz / 'gtk-3.0').mkdir(parents=True, exist_ok=True)
        (raiz / 'index.theme').write_text(
            f'[Desktop Entry]\nType=X-GNOME-Metatheme\nName={nome}\n'
            f'[X-GNOME-Metatheme]\nGtkTheme={nome}\nIconTheme={nome_icones(escuro)}\n'
        )
        (raiz / 'gtk-3.0' / 'gtk.css').write_text(css_gtk(escuro))


def escrever_settings_gtk(casa, escuro):
    arquivo = Path(casa) / '.config/gtk-3.0/settings.ini'
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    arquivo.write_text(
        '[Settings]\n'
        f'gtk-theme-name={nome_tema_gtk(escuro)}\n'
        f'gtk-application-prefer-dark-theme={int(bool(escuro))}\n'
        'gtk-font-name=Geist 10\n'
        f'gtk-icon-theme-name={nome_icones(escuro)}\n'
        'gtk-decoration-layout=menu:minimize,maximize,close\n'
    )


def _xbm(nome, tamanho, grade):
    linhas_bytes = []
    largura_bytes = (tamanho + 7) // 8
    for y in range(tamanho):
        for bx in range(largura_bytes):
            val = 0
            for bit in range(8):
                x = bx * 8 + bit
                if x < tamanho and grade[y][x]:
                    val |= 1 << bit
            linhas_bytes.append(f'0x{val:02x}')
    corpo = ', '.join(linhas_bytes)
    return (
        f'#define {nome}_width {tamanho}\n'
        f'#define {nome}_height {tamanho}\n'
        f'static unsigned char {nome}_bits[] = {{ {corpo} }};\n'
    )


def _desenhar_botao(tipo, preenchido, tamanho=20):
    g = [[0] * tamanho for _ in range(tamanho)]
    c = (tamanho - 1) / 2.0
    r_ext = tamanho / 2.0 - 0.6
    r_int = r_ext - 1.15
    for y in range(tamanho):
        for x in range(tamanho):
            d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if preenchido:
                if d <= r_ext:
                    g[y][x] = 1
            else:
                if r_int <= d <= r_ext:
                    g[y][x] = 1

    def ponto(px, py):
        if 0 <= px < tamanho and 0 <= py < tamanho:
            g[py][px] = 0 if preenchido else 1

    meio = tamanho // 2
    if tipo == 'close':
        for i in range(-3, 4):
            ponto(meio + i - 1, meio + i - 1)
            ponto(meio + i, meio + i - 1)
            ponto(meio + i - 1, meio - i)
            ponto(meio + i, meio - i)
    elif tipo == 'max':
        x0, x1 = meio - 4, meio + 3
        for k in range(x0, x1 + 1):
            ponto(k, x0)
            ponto(k, x1)
            ponto(x0, k)
            ponto(x1, k)
    elif tipo == 'max_toggled':
        x0, x1 = meio - 4, meio + 1
        for k in range(x0, x1 + 1):
            ponto(k, x0 + 2)
            ponto(k, x1 + 2)
            ponto(x0, k + 2)
            ponto(x1, k + 2)
        for k in range(x0 + 2, x1 + 3):
            ponto(k, x0)
        for k in range(x0, x1 + 1):
            ponto(x1 + 2, k)
    elif tipo == 'iconify':
        for k in range(meio - 4, meio + 4):
            ponto(k, meio)
            ponto(k, meio - 1)
    return g


def instalar_tema_openbox(casa, escuro):
    p = paleta(escuro)
    pasta = Path(casa) / '.themes/Timobot/openbox-3'
    pasta.mkdir(parents=True, exist_ok=True)
    # Botões redondos discretos: contorno fino em repouso, círculo preenchido ao passar o mouse.
    for tipo in ('close', 'max', 'max_toggled', 'iconify'):
        (pasta / f'{tipo}.xbm').write_text(_xbm(tipo, 20, _desenhar_botao(tipo, False, 20)))
        (pasta / f'{tipo}_hover.xbm').write_text(_xbm(tipo + '_hover', 20, _desenhar_botao(tipo, True, 20)))
        (pasta / f'{tipo}_pressed.xbm').write_text(_xbm(tipo + '_pressed', 20, _desenhar_botao(tipo, True, 20)))
    (pasta / 'themerc').write_text(f'''border.width: 1
padding.width: 10
padding.height: 7
window.handle.width: 0
window.client.padding.width: 0
window.client.padding.height: 0
window.active.client.color: {p['elevado']}
window.inactive.client.color: {p['elevado']}
window.active.border.color: {p['borda_forte']}
window.inactive.border.color: {p['borda']}
window.active.title.separator.color: {p['borda']}
window.inactive.title.separator.color: {p['borda']}
window.*.title.bg: flat solid
window.*.title.bg.color: {p['lateral']}
window.*.label.bg: parentrelative
window.active.label.text.color: {p['texto']}
window.inactive.label.text.color: {p['texto_sec']}
window.label.text.justify: center
window.*.button.*.bg: parentrelative
window.active.button.unpressed.image.color: {p['texto_sec']}
window.inactive.button.unpressed.image.color: {p['texto_terc']}
window.*.button.hover.image.color: {p['texto']}
window.*.button.pressed.image.color: {p['texto']}
window.*.button.toggled.unpressed.image.color: {p['texto_sec']}
window.*.button.toggled.hover.image.color: {p['texto']}
window.*.button.toggled.pressed.image.color: {p['texto']}
window.*.button.disabled.image.color: {p['borda_forte']}
menu.border.width: 1
menu.border.color: {p['borda']}
menu.overlap.x: -4
menu.overlap.y: 0
menu.items.bg: flat solid
menu.items.bg.color: {p['elevado']}
menu.items.text.color: {p['texto']}
menu.items.disabled.text.color: {p['texto_terc']}
menu.items.active.bg: flat solid
menu.items.active.bg.color: {p['hover']}
menu.items.active.text.color: {p['texto']}
menu.title.bg: flat solid
menu.title.bg.color: {p['lateral']}
menu.title.text.color: {p['texto_sec']}
menu.title.text.justify: left
menu.separator.color: {p['borda']}
menu.separator.width: 1
menu.separator.padding.width: 8
menu.separator.padding.height: 4
''')


def escrever_openbox_rc(destino):
    conf = xml.parse('/etc/xdg/openbox/rc.xml')
    ns = conf.getroot().tag.split('}')[0][1:]
    xml.register_namespace('', ns)
    for tag, valor in [
        ('desktops/{*}number', '1'),
        ('margins/{*}bottom', '74'),
        ('theme/{*}titleLayout', 'LIMC'),
        ('theme/{*}name', 'Timobot'),
        ('theme/{*}keepBorder', 'no'),
    ]:
        campo = conf.find('.//{*}' + tag)
        if campo is not None:
            campo.text = valor
    for bloco in conf.findall('.//{*}theme/{*}font'):
        place = bloco.get('place', '')
        nome = bloco.find('{*}name')
        tam = bloco.find('{*}size')
        peso = bloco.find('{*}weight')
        if nome is not None:
            nome.text = 'Geist Medium' if 'Window' in place else 'Geist'
        if tam is not None:
            tam.text = '10'
        if peso is not None:
            peso.text = 'Normal'
    # Janela nova nasce no meio: com o Chrome maximizado atrás, a posição automática cai no canto.
    raiz = conf.getroot()
    programas = raiz.find('{*}applications')
    if programas is None:
        programas = xml.SubElement(raiz, f'{{{ns}}}applications')
    regra = xml.SubElement(programas, f'{{{ns}}}application', {'type': 'normal'})
    posicao = xml.SubElement(regra, f'{{{ns}}}position', {'force': 'no'})
    for eixo in ('x', 'y'):
        xml.SubElement(posicao, f'{{{ns}}}{eixo}').text = 'center'
    Path(destino).write_text(xml.tostring(raiz, encoding='unicode'))


def escrever_picom_conf(destino, escuro, sombra=True):
    opacidade = '0.42' if escuro else '0.20'
    Path(destino).write_text(f'''backend = "xrender";
vsync = false;
use-damage = true;
fading = false;

corner-radius = 10;
rounded-corners-exclude = [
  "window_type = 'desktop'",
  "window_type = 'dock'",
  "window_type = 'tooltip'",
  "window_type = 'utility'",
  "_NET_WM_STATE@[*] *= '_NET_WM_STATE_MAXIMIZED_HORZ' && _NET_WM_STATE@[*] *= '_NET_WM_STATE_MAXIMIZED_VERT'",
  "_NET_WM_STATE@[*] *= '_NET_WM_STATE_FULLSCREEN'"
];

shadow = {'true' if sombra else 'false'};
shadow-radius = 16;
shadow-offset-x = -16;
shadow-offset-y = -10;
shadow-opacity = {opacidade};
shadow-exclude = [
  "window_type = 'desktop'",
  "window_type = 'dnd'",
  "window_type = 'tooltip'",
  "_GTK_FRAME_EXTENTS@:c",
  "_NET_WM_STATE@[*] *= '_NET_WM_STATE_MAXIMIZED_HORZ' && _NET_WM_STATE@[*] *= '_NET_WM_STATE_MAXIMIZED_VERT'",
  "_NET_WM_STATE@[*] *= '_NET_WM_STATE_FULLSCREEN'"
];
''')


def configurar_thunar(casa):
    casa = Path(casa)
    cfg = casa / '.config/xfce4/xfconf/xfce-perchannel-xml/thunar.xml'
    cfg.parent.mkdir(parents=True, exist_ok=True)
    # Sem menu (Alt mostra), sem barra de status, sem Dispositivos nem Sistema de arquivos.
    cfg.write_text('''<?xml version="1.0" encoding="UTF-8"?>
<channel name="thunar" version="1.0">
  <property name="last-view" type="string" value="ThunarIconView"/>
  <property name="last-icon-view-zoom-level" type="string" value="THUNAR_ZOOM_LEVEL_100_PERCENT"/>
  <property name="last-window-width" type="int" value="760"/>
  <property name="last-window-height" type="int" value="480"/>
  <property name="last-window-maximized" type="bool" value="false"/>
  <property name="last-separator-position" type="int" value="164"/>
  <property name="last-menubar-visible" type="bool" value="false"/>
  <property name="last-statusbar-visible" type="bool" value="false"/>
  <property name="last-side-pane" type="string" value="ThunarShortcutsPane"/>
  <property name="last-location-bar" type="string" value="ThunarLocationButtons"/>
  <property name="shortcuts-icon-size" type="string" value="THUNAR_ICON_SIZE_16"/>
  <property name="misc-single-click" type="bool" value="false"/>
  <property name="misc-show-delete-action" type="bool" value="true"/>
  <property name="misc-full-path-in-tab-title" type="bool" value="false"/>
  <property name="hidden-bookmarks" type="array">
    <value type="string" value="computer:///"/>
    <value type="string" value="file:///"/>
    <value type="string" value="file:///home/mesa"/>
    <value type="string" value="trash:///"/>
    <value type="string" value="recent:///"/>
    <value type="string" value="network:///"/>
  </property>
  <property name="hidden-devices" type="array">
    <value type="string" value="computer:///"/>
    <value type="string" value="file:///"/>
    <value type="string" value="Sistema de arquivos"/>
    <value type="string" value="File System"/>
  </property>
</channel>
''')
    # Sem ações de fábrica: a única é "Open Terminal Here", em inglês.
    acoes = casa / '.config/Thunar/uca.xml'
    acoes.parent.mkdir(parents=True, exist_ok=True)
    acoes.write_text('<?xml version="1.0" encoding="UTF-8"?>\n<actions>\n</actions>\n')
    marcadores = casa / '.config/gtk-3.0/bookmarks'
    marcadores.parent.mkdir(parents=True, exist_ok=True)
    marcadores.write_text('file:///trabalho Trabalho\nfile:///trabalho/Downloads Downloads\n')
    pastas = casa / '.config/user-dirs.dirs'
    pastas.parent.mkdir(parents=True, exist_ok=True)
    pastas.write_text(
        'XDG_DESKTOP_DIR="$HOME/"\n'
        'XDG_DOWNLOAD_DIR="/trabalho/Downloads"\n'
        'XDG_DOCUMENTS_DIR="/trabalho"\n'
        'XDG_TEMPLATES_DIR="$HOME/"\n'
        'XDG_PUBLICSHARE_DIR="/trabalho"\n'
        'XDG_MUSIC_DIR="/trabalho"\n'
        'XDG_PICTURES_DIR="/trabalho"\n'
        'XDG_VIDEOS_DIR="/trabalho"\n'
    )


# Quem abre cada tipo no clique duplo. Sem isto, o "Abrir com" do sistema escolheria por conta própria.
ABRE_COM = {
    'timobot-abrir.desktop': (
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
        'application/vnd.oasis.opendocument.spreadsheet',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword',
        'application/vnd.oasis.opendocument.text', 'application/rtf',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint',
        'application/vnd.oasis.opendocument.presentation',
    ),
    'org.xfce.mousepad.desktop': (
        'text/plain', 'text/html', 'application/xhtml+xml', 'text/csv', 'text/tab-separated-values', 'text/markdown',
        'application/json', 'application/xml',
    ),
    'org.xfce.ristretto.desktop': (
        'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/svg+xml',
    ),
}


def associar_arquivos(casa):
    casa = Path(casa)
    atalho = casa / '.local/share/applications/timobot-abrir.desktop'
    atalho.parent.mkdir(parents=True, exist_ok=True)
    atalho.write_text('[Desktop Entry]\nType=Application\nName=Timobot\nNoDisplay=true\n'
                      'Exec=python3 -B /opt/timobot/mesa.py abrir %f\n')
    lista = casa / '.config/mimeapps.list'
    lista.parent.mkdir(parents=True, exist_ok=True)
    lista.write_text('[Default Applications]\n' + ''.join(
        f'{tipo}={programa}\n' for programa, tipos in ABRE_COM.items() for tipo in tipos))


def cor_do_svg(svg, padrao):
    m = re.search(r'<rect[^>]*fill="(#[0-9a-fA-F]{3,6})"', svg)
    return m.group(1) if m else padrao
