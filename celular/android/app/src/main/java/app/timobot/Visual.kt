package app.timobot

import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** As medidas e cores do DESIGN.md nas poucas telas que são do próprio app. */
object Visual {
    fun dp(c: Context, valor: Int) = (valor * c.resources.displayMetrics.density).toInt()

    fun letra(texto: TextView, tamanho: Float, cor: Int, peso: Int = 400) {
        texto.typeface = texto.resources.getFont(R.font.geist)
        texto.fontVariationSettings = "'wght' $peso"
        texto.textSize = tamanho
        texto.setTextColor(texto.context.getColor(cor))
    }

    fun texto(c: Context, frase: String, tamanho: Float = 15f, cor: Int = R.color.texto, peso: Int = 400) =
        TextView(c).apply {
            text = frase
            gravity = Gravity.CENTER
            letra(this, tamanho, cor, peso)
        }

    fun caixa(c: Context, fundo: Int, raio: Int) = GradientDrawable().apply {
        setColor(c.getColor(fundo))
        cornerRadius = dp(c, raio).toFloat()
    }

    fun botao(c: Context, frase: String, principal: Boolean, aoClicar: () -> Unit) = Button(c).apply {
        text = frase
        isAllCaps = false
        stateListAnimator = null
        letra(this, 15f, if (principal) R.color.fundo else R.color.texto, 440)
        background = RippleDrawable(
            ColorStateList.valueOf(c.getColor(R.color.toque)),
            caixa(c, if (principal) R.color.texto else R.color.botao_suave, 24), null,
        )
        minHeight = dp(c, 48)
        setOnClickListener { aoClicar() }
    }

    fun linha(vista: View, c: Context, acima: Int = 12) {
        vista.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(c, acima) }
    }
}
