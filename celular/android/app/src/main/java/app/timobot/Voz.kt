package app.timobot

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.util.Locale

/** A WebView não ouve nem fala: a conversa por voz usa o reconhecimento e a voz do próprio aparelho. */
class Voz(private val tela: Activity, private val enviar: (JSONObject) -> Unit) {
    private var ouvido: SpeechRecognizer? = null
    private var pedido: Pair<String, String>? = null
    private var fala: TextToSpeech? = null
    private var pronta = false
    private val fila = mutableListOf<JSONObject>()

    fun ouvir(id: String, idioma: String) {
        if (tela.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pedido = id to idioma
            tela.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), PEDIDO)
            return
        }
        parar()
        if (!SpeechRecognizer.isRecognitionAvailable(tela)) return fim(id, "language-not-supported")
        val novo = SpeechRecognizer.createSpeechRecognizer(tela)
        ouvido = novo
        novo.setRecognitionListener(object : RecognitionListener {
            override fun onPartialResults(partes: Bundle?) = texto(id, partes, false)
            override fun onResults(resultados: Bundle?) {
                if (ouvido !== novo) return
                texto(id, resultados, true)
                fim(id, null)
            }
            override fun onError(erro: Int) {
                if (ouvido !== novo) return
                fim(id, when (erro) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> null
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                    SpeechRecognizer.ERROR_AUDIO -> "audio-capture"
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                    else -> "falhou"
                })
            }
            override fun onReadyForSpeech(dados: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onRmsChanged(volume: Float) = Unit
            override fun onBufferReceived(dados: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onEvent(tipo: Int, dados: Bundle?) = Unit
        })
        novo.startListening(
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, idioma)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true),
        )
    }

    fun licenciado(codigo: Int, sim: Boolean) {
        if (codigo != PEDIDO) return
        val (id, idioma) = pedido ?: return
        pedido = null
        if (sim) ouvir(id, idioma) else fim(id, "not-allowed")
    }

    private fun texto(id: String, dados: Bundle?, certo: Boolean) {
        val frase = dados?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
        if (frase.isNotBlank()) enviar(JSONObject().put("tipo", "ouvido").put("id", id).put("texto", frase).put("certo", certo))
    }

    private fun fim(id: String, erro: String?) {
        parar()
        enviar(JSONObject().put("tipo", "escutaFim").put("id", id).put("erro", erro ?: ""))
    }

    fun parar() {
        ouvido?.destroy()
        ouvido = null
    }

    fun falar(dado: JSONObject) {
        val voz = fala
        if (voz == null) {
            fila.add(dado)
            fala = TextToSpeech(tela.applicationContext) { estado ->
                tela.runOnUiThread {
                    pronta = estado == TextToSpeech.SUCCESS
                    fala?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(id: String) = avisar("falando", id)
                        override fun onDone(id: String) = avisar("falou", id)
                        @Deprecated("Deprecated in Java")
                        override fun onError(id: String) = avisar("falou", id)
                    })
                    val espera = fila.toList()
                    fila.clear()
                    if (pronta) espera.forEach { falar(it) } else espera.forEach { avisar("falou", it.optString("id")) }
                }
            }
            return
        }
        if (!pronta) {
            fila.add(dado)
            return
        }
        voz.language = Locale.forLanguageTag(dado.optString("idioma", "pt-BR"))
        voz.setSpeechRate(dado.optDouble("velocidade", 1.0).toFloat())
        voz.setPitch(dado.optDouble("tom", 1.0).toFloat())
        voz.speak(dado.optString("texto").take(3_900), TextToSpeech.QUEUE_ADD, null, dado.optString("id"))
    }

    private fun avisar(tipo: String, id: String) {
        tela.runOnUiThread { enviar(JSONObject().put("tipo", tipo).put("id", id)) }
    }

    fun calar() {
        fila.clear()
        fala?.stop()
    }

    fun fechar() {
        parar()
        fala?.shutdown()
        fala = null
        pronta = false
    }

    companion object { const val PEDIDO = 2 }
}
