# O navegador e o nosso código, em cima da base. É esta parte que se refaz quando o Chrome envelhece.
ARG BASE
FROM ${BASE}
# A data muda a cada renovação: sem ela o Docker reaproveitaria o Chrome baixado da outra vez.
ARG NAVEGADOR_DE
ARG ACEITAR_CHROMIUM=1
RUN echo ETAPA_CHROME "$NAVEGADOR_DE" && apt-get update && \
    if curl -fsSL --max-time 300 --retry 2 "https://dl.google.com/linux/direct/google-chrome-stable_current_$(dpkg --print-architecture).deb" -o /tmp/chrome.deb && \
       apt-get install -y --no-install-recommends /tmp/chrome.deb; then ln -sfn /usr/bin/google-chrome /usr/local/bin/navegador; \
    elif [ "$ACEITAR_CHROMIUM" = 1 ]; then apt-get install -y --no-install-recommends chromium && ln -sfn /usr/bin/chromium /usr/local/bin/navegador; \
    else exit 1; fi && \
    rm -rf /tmp/chrome.deb /var/lib/apt/lists/* && \
    cd /usr/share/applications && rm -f google-chrome*.desktop com.google.Chrome*.desktop chromium*.desktop
# Sem os atalhos acima, o gerenciador de arquivos não abre um segundo navegador fora da conta e da internet do primeiro.
COPY *.py ./
