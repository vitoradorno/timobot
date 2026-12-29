package app.timobot

import android.app.Activity
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.concurrent.thread

private fun coluna(tela: Activity, montar: (LinearLayout) -> Unit): View {
    val corpo = LinearLayout(tela).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        val borda = Visual.dp(tela, 24)
        setPadding(borda, borda, borda, borda)
    }
    montar(corpo)
    return ScrollView(tela).apply {
        isFillViewport = true
        setBackgroundColor(tela.getColor(R.color.fundo))
        isClickable = true
        val meio = FrameLayout(tela)
        val largura = minOf(tela.resources.displayMetrics.widthPixels, Visual.dp(tela, 420))
        meio.addView(corpo, FrameLayout.LayoutParams(largura, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        addView(meio)
    }
}

private fun cabeca(tela: Activity, corpo: LinearLayout, titulo: String, apoio: String) {
    val rosto = ImageView(tela).apply { setImageResource(R.drawable.rosto) }
    corpo.addView(rosto, Visual.dp(tela, 72), Visual.dp(tela, 72))
    corpo.addView(Visual.texto(tela, titulo, 24f, peso = 540).also { Visual.linha(it, tela, 16) })
    corpo.addView(Visual.texto(tela, apoio, 15f, R.color.texto_secundario).also { Visual.linha(it, tela, 8) })
}

/** "Entrar no meu servidor": os mesmos textos do aplicativo de computador. */
fun telaDeEntrada(
    tela: Activity, guarda: Guarda, preenchido: String?, aoEntrar: (String) -> Unit, aoEsquecer: (String) -> Unit,
): View = coluna(tela) { corpo ->
    cabeca(tela, corpo, "Entrar no meu servidor",
        if (preenchido == null) "Use o endereço que você abre no navegador."
        else "Confira se este é o endereço do seu Timobot antes de entrar.")
    val campo = EditText(tela).apply {
        hint = "https://bots.empresa.com.br"
        contentDescription = "Endereço do Timobot"
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        imeOptions = EditorInfo.IME_ACTION_GO
        isSingleLine = true
        Visual.letra(this, 16f, R.color.texto)
        setHintTextColor(tela.getColor(R.color.texto_apagado))
        background = Visual.caixa(tela, R.color.campo, 24).apply {
            setStroke(Visual.dp(tela, 1), tela.getColor(R.color.linha))
        }
        val borda = Visual.dp(tela, 16)
        setPadding(borda, 0, borda, 0)
        setText(preenchido.orEmpty())
    }
    corpo.addView(campo, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Visual.dp(tela, 48)).apply {
        topMargin = Visual.dp(tela, 24)
    })
    val aviso = Visual.texto(tela, "O endereço usa HTTP, sem criptografia. Continue só se confiar na rede.",
        13f, R.color.atencao)
    Visual.linha(aviso, tela, 8)
    corpo.addView(aviso)
    val recado = Visual.texto(tela, "", 14f, R.color.erro).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    Visual.linha(recado, tela, 8)
    corpo.addView(recado)
    val mostrarAviso = {
        aviso.visibility = if (campo.text.trim().startsWith("http://", true)) View.VISIBLE else View.GONE
    }
    mostrarAviso()
    campo.addTextChangedListener(object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = Unit
        override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {
            recado.text = ""
            mostrarAviso()
        }
        override fun afterTextChanged(s: Editable?) = Unit
    })

    var espera = false
    fun entrar(botao: TextView) {
        if (espera) return
        val origem = try {
            if (campo.text.isBlank()) throw Regras.Recusa("Cole o endereço do seu Timobot.")
            Regras.digitado(campo.text.toString())
        } catch (erro: Regras.Recusa) {
            recado.text = erro.message
            return
        }
        // O Android 17 pede licença para falar com a rede local. Depois de concedida, a pessoa toca de novo.
        if (pedirRedeLocal(tela, origem)) {
            recado.text = "Permita o acesso à rede local e toque em Entrar de novo."
            return
        }
        espera = true
        botao.text = "Conferindo o endereço…"
        recado.text = ""
        thread {
            val falha = runCatching { Rede.conferir(origem) }.exceptionOrNull()
            tela.runOnUiThread {
                espera = false
                botao.text = "Entrar"
                if (falha == null) aoEntrar(origem)
                else recado.text = (falha as? Regras.Recusa)?.message ?: Regras.diagnostico(falha.toString())
            }
        }
    }
    lateinit var botao: TextView
    botao = Visual.botao(tela, "Entrar", true) { entrar(botao) }
    Visual.linha(botao, tela, 8)
    corpo.addView(botao)
    campo.setOnEditorActionListener { _, _, _ -> entrar(botao); true }

    val salvos = guarda.servidores()
    if (salvos.isNotEmpty()) {
        val titulo = Visual.texto(tela, "Já usados neste aparelho", 13f, R.color.texto_secundario, 440)
        Visual.linha(titulo, tela, 32)
        corpo.addView(titulo)
        for (origem in salvos) {
            val item = Visual.botao(tela, origem.substringAfter("://"), false) { aoEntrar(origem) }
            item.contentDescription = "Abrir $origem. Segure para esquecer."
            item.setOnLongClickListener { aoEsquecer(origem); true }
            Visual.linha(item, tela, 8)
            corpo.addView(item)
        }
        val dica = Visual.texto(tela, "Segure um endereço para esquecer.", 13f, R.color.texto_apagado)
        Visual.linha(dica, tela, 8)
        corpo.addView(dica)
    }
}

fun telaDeFalha(tela: Activity, motivo: String, denovo: () -> Unit, trocar: () -> Unit): View = coluna(tela) { corpo ->
    cabeca(tela, corpo, "Não deu para abrir", motivo)
    val principal = Visual.botao(tela, "Tentar de novo", true, denovo)
    Visual.linha(principal, tela, 24)
    corpo.addView(principal)
    val outro = Visual.botao(tela, "Trocar de servidor", false, trocar)
    Visual.linha(outro, tela, 8)
    corpo.addView(outro)
}

/** Devolve verdadeiro quando abriu o pedido de licença. */
fun pedirRedeLocal(tela: Activity, origem: String): Boolean {
    if (android.os.Build.VERSION.SDK_INT < 37 || !Regras.naRedeLocal(origem)) return false
    val licenca = "android.permission.ACCESS_LOCAL_NETWORK"
    if (tela.checkSelfPermission(licenca) == android.content.pm.PackageManager.PERMISSION_GRANTED) return false
    tela.requestPermissions(arrayOf(licenca), 4)
    return true
}
