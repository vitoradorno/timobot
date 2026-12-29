import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const loja: Ficha[] = [
  {
    marca: "mercadopago", nome: "Mercado Pago", descricao: "Consultar recursos de pagamento e integração",
    exemplos: ["Como integro o pagamento por Pix?", "Mostre como consultar o estado de uma cobrança"],
    documentacao: "https://www.mercadopago.com.br/developers", apelidos: ["MercadoPago", "checkout"],
  },
  {
    marca: "stripe", nome: "Stripe", descricao: "Consultar pagamentos e assinaturas",
    exemplos: ["Liste os pagamentos recusados ontem", "Qual o total recebido na semana?"],
    documentacao: "https://docs.stripe.com/mcp", apelidos: ["cobrança"],
  },
  {
    marca: "shopify", nome: "Shopify", descricao: "Consultar estoque e pedidos",
    exemplos: ["Quais itens estão acabando?", "Liste os pedidos ainda sem envio"],
    documentacao: "https://shopify.dev/docs", apelidos: ["ecommerce"],
  },
  {
    marca: "nuvemshop", nome: "Nuvemshop", descricao: "Acompanhar produtos e pedidos",
    exemplos: ["Mostre os produtos mais vendidos", "Quais pedidos aguardam pagamento?"],
    documentacao: "https://dev.nuvemshop.com.br", apelidos: ["Tiendanube"],
  },
  {
    marca: "woocommerce", nome: "WooCommerce", descricao: "Consultar vendas da loja WordPress",
    exemplos: ["Liste os pedidos em processamento", "Quais produtos estão sem estoque?"],
    documentacao: "https://developer.woocommerce.com/docs", apelidos: ["Woo Commerce"],
  },
  {
    marca: "hotmart", nome: "Hotmart", descricao: "Ver vendas e reembolsos de cursos",
    exemplos: ["Compare as vendas dos cursos", "Some os reembolsos da semana"],
    documentacao: "https://developers.hotmart.com", apelidos: ["infoprodutos"],
  },
  {
    marca: "square", nome: "Square", descricao: "Consultar vendas e catálogo",
    exemplos: ["Liste as vendas de ontem", "Compare o movimento das lojas"],
    documentacao: "https://developer.squareup.com/docs", apelidos: ["caixa"],
  },
  {
    marca: "paypal", nome: "PayPal", descricao: "Ver cobranças e transações",
    exemplos: ["Liste as faturas pendentes", "Some os pagamentos em dólares"],
    documentacao: "https://developer.paypal.com/docs", apelidos: ["Pay Pal"],
  },
  {
    marca: "paddle", nome: "Paddle", descricao: "Consultar planos e assinaturas",
    exemplos: ["Liste os planos ativos", "Quantas assinaturas foram canceladas?"],
    documentacao: "https://developer.paddle.com", apelidos: ["assinantes"],
  },
  {
    marca: "abacatepay", nome: "AbacatePay", descricao: "Acompanhar cobranças por Pix",
    exemplos: ["Liste as cobranças pagas", "Quais Pix continuam pendentes?"],
    documentacao: "https://docs.abacatepay.com", apelidos: ["Abacate Pay"],
  },
  {
    marca: "ramp", nome: "Ramp", descricao: "Organizar gastos da empresa",
    exemplos: ["Separe as despesas por categoria", "Quais gastos estão sem recibo?"],
    documentacao: "https://docs.ramp.com", apelidos: ["despesas"],
  },
  {
    marca: "mercury", nome: "Mercury", descricao: "Consultar movimentações e saldos",
    exemplos: ["Some as entradas da semana", "Agrupe as despesas por fornecedor"],
    documentacao: "https://docs.mercury.com", apelidos: ["banco"],
  },
  {
    marca: "revenuecat", nome: "RevenueCat", descricao: "Analisar assinaturas de aplicativos",
    exemplos: ["Compare a receita por plano", "Quantos assinantes renovaram?"],
    documentacao: "https://www.revenuecat.com/docs", apelidos: ["assinantes"],
  },
  {
    marca: "superwall", nome: "Superwall", descricao: "Analisar ofertas de assinatura",
    exemplos: ["Compare as telas de oferta", "Liste os testes ativos"],
    documentacao: "https://superwall.com/docs", apelidos: ["paywall"],
  },
];
