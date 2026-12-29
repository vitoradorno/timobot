package app.timobot

import android.webkit.CookieManager
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI

/** Pedidos do próprio app ao servidor, fora da WebView. Sem seguir desvio e com resposta curta. */
object Rede {
    class Resposta(val codigo: Int, val corpo: String)

    fun abrir(origem: String, caminho: String, comSessao: Boolean): HttpURLConnection {
        val ligacao = URI(origem + caminho).toURL().openConnection() as HttpURLConnection
        ligacao.instanceFollowRedirects = false
        ligacao.useCaches = false
        ligacao.connectTimeout = 7_000
        ligacao.readTimeout = 7_000
        if (comSessao) CookieManager.getInstance().getCookie(origem)?.let { ligacao.setRequestProperty("Cookie", it) }
        return ligacao
    }

    /** O servidor renova o cookie de quem usa todo dia: guardar evita cair da conta. */
    fun guardarCookies(origem: String, ligacao: HttpURLConnection) {
        ligacao.headerFields.filterKeys { it.equals("Set-Cookie", true) }.values.flatten()
            .forEach { CookieManager.getInstance().setCookie(origem, it) }
    }

    fun pegar(origem: String, caminho: String, comSessao: Boolean = false): Resposta {
        val ligacao = abrir(origem, caminho, comSessao)
        try {
            val codigo = ligacao.responseCode
            if (comSessao) guardarCookies(origem, ligacao)
            if (codigo != 200) return Resposta(codigo, "")
            val corpo = ByteArrayOutputStream()
            ligacao.inputStream.use { entrada ->
                val pedaco = ByteArray(4096)
                while (corpo.size() < 262_144) {
                    val lidos = entrada.read(pedaco)
                    if (lidos < 0) break
                    corpo.write(pedaco, 0, lidos)
                }
            }
            return Resposta(codigo, corpo.toString("UTF-8"))
        } finally {
            ligacao.disconnect()
        }
    }

    /** Confere se o endereço é mesmo um Timobot. Chame fora da linha da tela. */
    fun conferir(origem: String) {
        val resposta = try {
            pegar(origem, "/api/saude")
        } catch (erro: Exception) {
            throw Regras.Recusa(Regras.diagnostico("${erro.javaClass.name} ${erro.message} ${erro.cause}"))
        }
        if (resposta.codigo != 200) throw Regras.Recusa(Regras.NAO_E_TIMOBOT)
        Regras.saude(resposta.corpo)
    }
}
