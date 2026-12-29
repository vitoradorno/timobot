# O Timobot num contêiner, para o servidor do time. Monta a partir do pacote pronto (timobot-X.Y.Z.tgz) que estiver
# nesta pasta: nada é baixado do Timobot nem compilado aqui.
FROM node:24-trixie-slim

ARG PACOTE

# Chromium para os bots navegarem e para gerar PDF; as letras para a página não sair cheia de quadrados.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# O comando do Docker só é usado no computador completo (docker-compose.computador.yml). Sem o socket, não faz nada.
COPY --from=docker:cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:cli /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/docker-buildx

ADD ${PACOTE} /opt/
RUN mv /opt/timobot-* /opt/timobot \
 && chmod 755 /opt/timobot/bin/timobot.mjs && ln -s /opt/timobot/bin/timobot.mjs /usr/local/bin/timobot \
 && mkdir -p /dados/timobot && chown -R node:node /dados

WORKDIR /opt/timobot
# Os dados ficam um nível abaixo do volume: restaurar uma cópia guarda o que havia numa pasta ao lado.
ENV NODE_ENV=production TIMOBOT_CONTEINER=1 TIMOBOT_DADOS=/dados/timobot TIMOBOT_PORTA=8466 TIMOBOT_ESCUTA=0.0.0.0
# Nada roda como root.
USER node
EXPOSE 8466
CMD ["node", "--disable-warning=ExperimentalWarning", "servidor/index.js"]
