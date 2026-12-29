// Adaptado de desktop/regras.mjs, que adapta OpenMausBot (Apache-2.0): electron/server-probe.mjs
package app.timobot

import java.net.URI
import org.json.JSONArray
import org.json.JSONObject

/** Regras sem Android: endereço, navegação, respostas do servidor e avisos. Testadas em `RegrasTest.kt`. */
object Regras {
    class Recusa(mensagem: String) : Exception(mensagem)

    private const val SO_ENDERECO = "Cole só o endereço, como https://bots.empresa.com.br."
    const val NAO_E_TIMOBOT = "Esse site não respondeu como Timobot. Confira o endereço."
    private val ESCRITO = Regex("^https?://[^/?#@\\\\\\s]+/?$", RegexOption.IGNORE_CASE)
    private val VERSAO = Regex("^\\d+\\.\\d+\\.\\d+[\\w.+-]{0,32}$")
    private val DESTINO = Regex("^/e/[\\w-]+(/c/[\\w-]+(\\?m=[\\w-]+)?|/paravoce)?$")
    private val ESPACO = Regex("^e_[0-9a-f]{12}$")

    /** As mesmas regras de `desktop/regras.mjs`: devolve só a origem, e `http://` só em rede particular. */
    fun endereco(valor: String): String {
        val texto = valor.trim()
        if (!ESCRITO.matches(texto)) throw Recusa(SO_ENDERECO)
        val uri = runCatching { URI(texto) }.getOrNull() ?: throw Recusa(SO_ENDERECO)
        val host = uri.host?.lowercase() ?: throw Recusa(SO_ENDERECO)
        val esquema = uri.scheme.lowercase()
        if (uri.userInfo != null || uri.port == 0 || uri.port > 65535) throw Recusa(SO_ENDERECO)
        if (esquema == "http" && !particular(host)) throw Recusa("Fora da rede particular, use um endereço com https://.")
        val padrao = if (esquema == "http") 80 else 443
        val porta = if (uri.port == -1 || uri.port == padrao) "" else ":${uri.port}"
        return "$esquema://$host$porta"
    }

    /** Quem digita no celular costuma esquecer o começo: sem `http`, vale `https`. */
    fun digitado(valor: String): String {
        val texto = valor.trim()
        return endereco(if (texto.isEmpty() || texto.contains("://")) texto else "https://$texto")
    }

    fun particular(host: String): Boolean {
        val h = host.lowercase()
        if (h == "localhost" || h == "[::1]" || Regex("^\\[f[cd][0-9a-f]{2}:.*]$").matches(h)) return true
        val partes = h.split(".")
        if (partes.size != 4) return false
        val n = partes.map { p -> p.toIntOrNull()?.takeIf { it in 0..255 && p == it.toString() } ?: return false }
        return n[0] == 127 || n[0] == 10 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && n[1] in 16..31)
    }

    /** O próprio aparelho não pede a licença de rede local do Android. */
    fun naRedeLocal(origem: String): Boolean {
        val host = URI(origem).host ?: return false
        return particular(host) && host != "localhost" && host != "[::1]" && !host.startsWith("127.")
    }

    enum class Caminho { AQUI, FORA, NEGAR }

    fun navegar(alvo: String, origem: String): Caminho {
        val uri = runCatching { URI(alvo) }.getOrNull() ?: return Caminho.NEGAR
        val esquema = uri.scheme?.lowercase()
        if (esquema == "mailto" || esquema == "tel") return Caminho.FORA
        if (esquema != "http" && esquema != "https") return Caminho.NEGAR
        if (uri.userInfo != null || uri.rawAuthority?.contains("@") == true) return Caminho.NEGAR
        return if (origemDe(alvo) == origem) Caminho.AQUI else Caminho.FORA
    }

    fun origemDe(alvo: String): String? = runCatching {
        val uri = URI(alvo)
        val esquema = uri.scheme.lowercase()
        val padrao = if (esquema == "http") 80 else 443
        val porta = if (uri.port == -1 || uri.port == padrao) "" else ":${uri.port}"
        "$esquema://${uri.host.lowercase()}$porta"
    }.getOrNull()

    /** Só endereço de tela de conversa ou da lista "Para você": é o que aviso e atalho podem abrir. */
    fun destino(valor: String?): String? = valor?.takeIf { DESTINO.matches(it) }

    fun saude(corpo: String): String {
        val dado = runCatching { JSONObject(corpo) }.getOrNull()
        val versao = dado?.opt("versao") as? String
        if (dado?.opt("ok") != true || versao == null || !VERSAO.matches(versao)) throw Recusa(NAO_E_TIMOBOT)
        return versao
    }

    /** `erro` é o nome da exceção seguido da mensagem, como o Android entrega. */
    fun diagnostico(erro: String): String = when {
        Regex("UnknownHost|NAME_NOT_RESOLVED|EAI_", RegexOption.IGNORE_CASE).containsMatchIn(erro) ->
            "Não encontrei esse endereço. Confira o nome e a conexão."
        Regex("SSL|CERT|Certificate|CertPath", RegexOption.IGNORE_CASE).containsMatchIn(erro) ->
            "O certificado não é válido. Peça a quem cuida do servidor para conferir."
        Regex("Timeout|timed.?out", RegexOption.IGNORE_CASE).containsMatchIn(erro) ->
            "O servidor demorou para responder. Tente de novo."
        Regex("ECONNREFUSED|CONNECTION_REFUSED|ConnectException", RegexOption.IGNORE_CASE).containsMatchIn(erro) ->
            "O servidor não aceitou a conexão. Confira se está ligado."
        else -> "Sem conexão com o servidor. Confira a rede e tente de novo."
    }

    /** `timobot://entrar?servidor=...`: devolve o endereço como veio, para a pessoa conferir antes de entrar. */
    fun convite(link: String): String? {
        val uri = runCatching { URI(link) }.getOrNull() ?: return null
        if (uri.scheme != "timobot" || uri.host != "entrar") return null
        val valor = uri.rawQuery?.split("&")?.firstOrNull { it.startsWith("servidor=") }?.substringAfter("=")
            ?: return null
        val texto = runCatching { java.net.URLDecoder.decode(valor, "UTF-8") }.getOrNull() ?: return null
        return runCatching { endereco(texto) }.getOrNull()
    }

    fun espacos(corpo: String): List<String> {
        val lista = runCatching { JSONArray(corpo) }.getOrNull() ?: return emptyList()
        return (0 until lista.length()).mapNotNull { i ->
            lista.optJSONObject(i)?.optString("id")?.takeIf { ESPACO.matches(it) }
        }
    }

    data class Aviso(
        val titulo: String, val texto: String, val destino: String, val tag: String,
        val agrupar: String?, val som: Boolean, val pedido: Boolean,
    )

    fun aviso(dado: String): Aviso? {
        val o = runCatching { JSONObject(dado) }.getOrNull() ?: return null
        val alvo = destino(o.optString("destino")) ?: return null
        val titulo = o.optString("titulo").take(80).ifBlank { return null }
        return Aviso(
            titulo, o.optString("texto").take(240), alvo, o.optString("tag").take(200).ifBlank { alvo },
            o.optString("agrupar").take(100).ifBlank { null }, o.optBoolean("som", true), o.optBoolean("pedido", false),
        )
    }

    /** Lê o fluxo de avisos linha a linha (`text/event-stream`). Devolve o dado quando um evento termina. */
    class Fluxo {
        private val dado = StringBuilder()
        private var id: String? = null
        var ultimo: String? = null
            private set

        fun linha(linha: String): String? {
            when {
                linha.isEmpty() -> {
                    if (dado.isEmpty()) return null
                    val pronto = dado.toString()
                    dado.setLength(0)
                    ultimo = id ?: ultimo
                    return pronto
                }
                linha.startsWith("data:") && dado.length < 16_384 -> dado.append(linha.removePrefix("data:").trim())
                linha.startsWith("id:") -> id = linha.removePrefix("id:").trim().takeIf { it.all(Char::isDigit) }
            }
            return null
        }
    }

    /** Espera antes de tentar de novo: 2 s, 4 s, 8 s... até 5 minutos. */
    fun espera(falhas: Int): Long = minOf(2_000L shl minOf(maxOf(falhas - 1, 0), 8), 300_000L)

    fun nomeDeArquivo(nome: String): String =
        nome.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().trimStart('.').takeLast(120).ifBlank { "arquivo" }
}
