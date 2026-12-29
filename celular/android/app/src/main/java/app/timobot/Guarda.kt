package app.timobot

import android.content.Context
import org.json.JSONArray

/** O que o app lembra: endereços e escolhas. A sessão fica só nos cookies da WebView; senha nunca é guardada. */
class Guarda(contexto: Context) {
    private val dados = contexto.applicationContext.getSharedPreferences("timobot", Context.MODE_PRIVATE)

    fun servidores(): List<String> {
        val lista = JSONArray(dados.getString("servidores", "[]"))
        return (0 until lista.length()).map { lista.getString(it) }
    }

    var atual: String?
        get() = dados.getString("atual", null)?.takeIf { it in servidores() }
        set(valor) {
            val lista = servidores()
            val editor = dados.edit().putString("atual", valor)
            if (valor != null && valor !in lista) editor.putString("servidores", JSONArray(lista + valor).toString())
            editor.apply()
        }

    fun esquecer(origem: String) {
        dados.edit()
            .putString("servidores", JSONArray(servidores() - origem).toString())
            .remove("ultimo:$origem").remove("avisos:$origem").apply()
    }

    fun ultimo(origem: String): String? = dados.getString("ultimo:$origem", null)
    fun lembrar(origem: String, caminho: String) = dados.edit().putString("ultimo:$origem", caminho).apply()

    fun avisos(origem: String) = dados.getBoolean("avisos:$origem", false)
    fun ligarAvisos(origem: String, sim: Boolean) = dados.edit().putBoolean("avisos:$origem", sim).apply()
    fun comAvisos() = servidores().filter { avisos(it) }
}
