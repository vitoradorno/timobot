# A base do computador: tudo menos o navegador, que muda toda semana e fica em Navegador.Dockerfile.
FROM node:24-trixie-slim
ENV DEBIAN_FRONTEND=noninteractive
RUN echo ETAPA_MESA && apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl locales tzdata dbus-x11 xauth x11-xserver-utils tigervnc-standalone-server \
    openbox thunar mousepad ristretto xdotool xclip wmctrl imagemagick librsvg2-bin \
    python3-gi python3-cairo python3-gi-cairo gir1.2-gtk-3.0 gir1.2-vte-2.91 \
    papirus-icon-theme gnome-themes-extra fonts-noto-core fonts-noto-color-emoji fonts-liberation \
    fonts-crosextra-carlito fonts-crosextra-caladea woff2 acl && \
    localedef -i pt_BR -f UTF-8 pt_BR.UTF-8 && rm -rf /var/lib/apt/lists/*
ENV LANG=pt_BR.UTF-8 LANGUAGE=pt_BR
RUN echo ETAPA_FERRAMENTAS && apt-get update && apt-get install -y --no-install-recommends \
    python3-pip python3-venv python3-pandas python3-openpyxl python3-docx python3-lxml python3-xlsxwriter python3-typing-extensions x11-utils python3-matplotlib \
    python3-reportlab python3-pypdf python3-pil python3-requests python3-bs4 \
    git jq ripgrep unzip ffmpeg poppler-utils tesseract-ocr tesseract-ocr-por pandoc && pip install --break-system-packages --no-cache-dir --no-deps python-pptx==1.0.2 && rm -rf /var/lib/apt/lists/*
COPY fontes/ /usr/local/share/fonts/geist/
RUN echo ETAPA_FONTES && cd /usr/local/share/fonts/geist && for f in *.woff2; do woff2_decompress "$f"; done && rm *.woff2 && fc-cache -f
ARG DONO
RUN userdel -r node && groupadd trabalho && useradd -u "$DONO" -m -G trabalho -s /bin/bash bot && \
    useradd -m -G trabalho navegador && chmod 700 /home/* && mkdir /trabalho && chown bot:bot /trabalho
RUN echo ETAPA_TEMA && echo 'path-include=/usr/share/locale/pt_BR/*' > /etc/dpkg/dpkg.cfg.d/zz-timobot && \
    apt-get update && apt-get install -y --no-install-recommends --reinstall librsvg2-common xsettingsd thunar thunar-data libgtk-3-common picom && \
    groupadd -f tela && (id mesa >/dev/null 2>&1 || useradd -m -G trabalho,tela -s /bin/bash mesa) && \
    usermod -aG tela navegador && chmod 700 /home/* && \
    (grep -q enable-bracketed-paste /etc/inputrc 2>/dev/null || echo 'set enable-bracketed-paste on' >> /etc/inputrc) && \
    mkdir -p /etc/opt/chrome/policies/managed /etc/chromium/policies/managed && \
    printf '%s\n' '{"BrowserSignin":0,"SyncDisabled":true,"PromotionalTabsEnabled":false,"DefaultBrowserSettingEnabled":false,"MetricsReportingEnabled":false,"FeedbackSurveysEnabled":false,"CommandLineFlagSecurityWarningsEnabled":false,"NTPCardsVisible":false,"NTPMiddleSlotAnnouncementVisible":false,"ShowHomeButton":false,"BookmarkBarEnabled":false}' \
      | tee /etc/opt/chrome/policies/managed/timobot.json /etc/chromium/policies/managed/timobot.json >/dev/null && \
    printf '#!/bin/sh\nexec python3 -B /opt/timobot/para_pdf.py "$@"\n' > /usr/local/bin/para-pdf && chmod 755 /usr/local/bin/para-pdf && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /opt/timobot
ENTRYPOINT ["python3","-B","-u","corpo.py"]
