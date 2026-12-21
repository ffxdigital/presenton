// Textos legais do Presentor (Termos de Uso e Política de Privacidade).
//
// LEGAL_VERSION precisa ser igual a TERMS_VERSION de
// servers/fastapi/services/legal.py (um teste confere). Mudou o texto de forma
// relevante, mude a data nos dois lados: o cadastro grava a versão aceita.
//
// ATENÇÃO: texto redigido sem revisão jurídica. Antes de abrir o cadastro,
// revise com quem responde pela empresa e preencha LEGAL_COMPANY_ID (CNPJ).

export const LEGAL_VERSION = "2026-12-21";

export const LEGAL_COMPANY_NAME = "Rainha do PPT";
// CNPJ e razão social ainda não definidos no repositório; quando houver, a linha
// aparece sozinha nas duas páginas.
export const LEGAL_COMPANY_ID: string | null = null;
export const LEGAL_CONTACT_EMAIL = "contato@rainhadoppt.com.br";

export type LegalSection = {
  id: string;
  title: string;
  paragraphs?: string[];
  items?: string[];
};

export type LegalDocument = {
  title: string;
  intro: string;
  sections: LegalSection[];
};

export function formatLegalVersion(version: string = LEGAL_VERSION): string {
  const [year, month, day] = version.split("-");
  return `${day}/${month}/${year}`;
}

export const TERMS: LegalDocument = {
  title: "Termos de Uso",
  intro:
    "Estes Termos regulam o uso do Presentor, o serviço de criação de apresentações com inteligência artificial oferecido pela Rainha do PPT. Ao criar uma conta ou usar o serviço, você declara que leu e concorda com eles e com a Política de Privacidade.",
  sections: [
    {
      id: "servico",
      title: "1. O serviço",
      paragraphs: [
        "O Presentor gera, edita e exporta apresentações a partir de textos, arquivos e do kit de marca que você fornece. A geração usa modelos de inteligência artificial de terceiros; por isso o resultado pode conter erros, omissões ou trechos imprecisos, e a revisão do conteúdo antes do uso é de sua responsabilidade.",
      ],
    },
    {
      id: "conta",
      title: "2. Conta e cadastro",
      items: [
        "O cadastro é para pessoas com 18 anos ou mais e com capacidade civil para contratar.",
        "Você deve informar dados verdadeiros e confirmar seu e-mail para ativar a conta.",
        "Você é responsável por manter a senha em sigilo e por tudo o que ocorre na sua conta. Avise-nos se suspeitar de uso indevido.",
        "Cada conta é pessoal; não a compartilhe nem a revenda.",
      ],
    },
    {
      id: "pagamento",
      title: "3. Créditos, planos e pagamento",
      paragraphs: [
        "O uso do serviço consome créditos. Ao confirmar o e-mail você pode receber créditos de boas-vindas, que podem ter prazo de validade. Os recursos disponíveis (por exemplo, geração inteligente, templates próprios e kit de marca) dependem do plano contratado.",
        "Os planos mensais ou anuais são cobrados pelo Stripe e se renovam automaticamente até o cancelamento. Você pode cancelar a qualquer momento; o plano segue ativo até o fim do período já pago e não há cobrança de novos períodos. Créditos não consumidos não são convertidos em dinheiro, salvo quando a lei exigir.",
        "Você pode desistir da contratação em até 7 dias, nos termos do art. 49 do Código de Defesa do Consumidor. Podemos alterar preços e a quantidade de créditos dos planos, com aviso prévio, valendo para os períodos seguintes.",
      ],
    },
    {
      id: "conteudo",
      title: "4. Seu conteúdo",
      items: [
        "O que você envia (textos, arquivos, logotipos, fontes, imagens) e as apresentações que cria continuam sendo seus.",
        "Você nos autoriza a armazenar e processar esse conteúdo, inclusive enviando-o a provedores de inteligência artificial, apenas para prestar o serviço que você pediu.",
        "Você declara ter os direitos necessários sobre o que envia, inclusive sobre marcas, logotipos e fontes, e responde por eles perante terceiros.",
        "Não usamos o seu conteúdo para anunciar nem o divulgamos a outros usuários.",
      ],
    },
    {
      id: "uso-aceitavel",
      title: "5. Uso aceitável",
      paragraphs: ["Não é permitido usar o Presentor para:"],
      items: [
        "violar leis ou direitos de terceiros, incluindo direitos autorais, de marca e de imagem;",
        "criar conteúdo ilegal, discriminatório, fraudulento, difamatório ou que exponha dados pessoais de outras pessoas sem base legal;",
        "tentar acessar contas, dados ou sistemas que não sejam seus, ou contornar limites, créditos e medidas de segurança;",
        "sobrecarregar o serviço, usar robôs ou extração automatizada sem autorização;",
        "revender o acesso ou oferecer o serviço a terceiros como se fosse seu.",
      ],
    },
    {
      id: "propriedade",
      title: "6. Software, templates e licenças",
      paragraphs: [
        "O Presentor é baseado em software de código aberto (Presenton, licença Apache 2.0), cujas licenças continuam valendo para os respectivos componentes. Os templates, estilos, textos e a marca Rainha do PPT pertencem à Rainha do PPT; você recebe uma licença limitada, não exclusiva e intransferível para usá-los nas apresentações que criar pelo serviço.",
        "Algumas fontes são de terceiros e têm licença própria. Ao exportar, confira se a fonte pode ser usada e instalada nos computadores onde a apresentação será aberta.",
      ],
    },
    {
      id: "disponibilidade",
      title: "7. Disponibilidade e limitação de responsabilidade",
      paragraphs: [
        "Trabalhamos para manter o serviço disponível, mas ele pode ficar indisponível por manutenção, falha de terceiros ou motivo de força maior. Não garantimos que o resultado gerado atenda a uma finalidade específica.",
        "Na medida permitida pela lei, nossa responsabilidade se limita aos valores que você pagou nos 12 meses anteriores ao fato, sem prejuízo dos direitos que a lei do consumidor assegura a você.",
      ],
    },
    {
      id: "encerramento",
      title: "8. Suspensão e encerramento",
      paragraphs: [
        "Podemos suspender ou encerrar contas que violem estes Termos ou a lei, avisando sempre que possível. Você pode encerrar a conta a qualquer momento pedindo pelo e-mail de contato; apagaremos os dados conforme a Política de Privacidade.",
      ],
    },
    {
      id: "alteracoes",
      title: "9. Alterações destes Termos",
      paragraphs: [
        "Podemos atualizar estes Termos. Quando a mudança for relevante, avisaremos por e-mail ou no aplicativo e a nova versão será indicada no topo desta página. Continuar usando o serviço depois do aviso significa concordar com a versão nova.",
      ],
    },
    {
      id: "foro",
      title: "10. Lei aplicável e foro",
      paragraphs: [
        "Estes Termos seguem as leis do Brasil. Fica eleito o foro do seu domicílio para resolver conflitos decorrentes deles, como assegura o Código de Defesa do Consumidor.",
      ],
    },
    {
      id: "contato",
      title: "11. Contato",
      paragraphs: [`Dúvidas sobre estes Termos: ${LEGAL_CONTACT_EMAIL}.`],
    },
  ],
};

export const PRIVACY: LegalDocument = {
  title: "Política de Privacidade",
  intro:
    "Esta Política explica quais dados pessoais o Presentor trata, por quê, com quem os compartilha e como você exerce os seus direitos, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, a LGPD).",
  sections: [
    {
      id: "controlador",
      title: "1. Quem trata os seus dados",
      paragraphs: [
        `O controlador dos dados é a ${LEGAL_COMPANY_NAME}. Para qualquer pedido sobre dados pessoais, escreva para ${LEGAL_CONTACT_EMAIL}; esse canal atende também como contato do encarregado pelo tratamento de dados.`,
      ],
    },
    {
      id: "dados",
      title: "2. Dados que tratamos",
      items: [
        "Conta: nome de usuário, e-mail, senha (guardada apenas em forma criptografada irreversível) e a data e a versão do aceite destes documentos.",
        "Conteúdo: textos, arquivos, imagens, logotipos, fontes, kit de marca e apresentações que você envia ou cria.",
        "Uso: registros de consumo de créditos, plano contratado e ações no serviço necessárias para cobrar e proteger a conta.",
        "Pagamento: processado pelo Stripe. Não guardamos número de cartão; ficam conosco apenas identificadores da assinatura e do cliente.",
        "Dados técnicos: endereço IP e informações do navegador, usados em registros de segurança e em limites contra abuso, e um cookie de sessão para manter você conectado.",
      ],
    },
    {
      id: "finalidades",
      title: "3. Para que usamos e em que base legal",
      items: [
        "Criar e manter a conta, gerar, editar e exportar apresentações, e prestar o suporte: execução do contrato.",
        "Cobrar planos, controlar créditos e cumprir obrigações fiscais e contábeis: execução do contrato e cumprimento de obrigação legal.",
        "Prevenir fraude, abuso e acessos indevidos, e manter a segurança e os backups do serviço: legítimo interesse.",
        "Enviar e-mails do serviço (confirmação de conta, redefinição de senha, avisos de cobrança): execução do contrato.",
        "Qualquer outro uso que dependa de consentimento será pedido de forma separada, e você poderá retirá-lo quando quiser.",
      ],
    },
    {
      id: "compartilhamento",
      title: "4. Com quem compartilhamos",
      paragraphs: [
        "Não vendemos dados pessoais. Compartilhamos o necessário com empresas que operam partes do serviço sob nossas instruções:",
      ],
      items: [
        "Provedores de inteligência artificial (hoje, a Anthropic): recebem o texto, os trechos de arquivos, as instruções e o resumo do kit de marca ou do template que você escolhe, para gerar a apresentação. Provedores de imagem recebem apenas o pedido da imagem, quando você usa esse recurso.",
        "Stripe: pagamentos e assinaturas.",
        "Hostinger: hospedagem do serviço e envio dos e-mails.",
        "Cloudflare: verificação anti-robô no cadastro e armazenamento das cópias de segurança.",
        "Autoridades públicas, quando a lei ou uma ordem judicial exigir.",
        "Ao usar \"importar de um site\", nosso servidor acessa o endereço que você digitar para ler cores, fontes e logotipo.",
      ],
    },
    {
      id: "internacional",
      title: "5. Transferência para o exterior",
      paragraphs: [
        "Alguns dos provedores acima tratam dados fora do Brasil. Nesses casos, a transferência acontece com as garantias previstas no art. 33 da LGPD, e enviamos aos provedores somente o necessário para cada função.",
      ],
    },
    {
      id: "cookies",
      title: "6. Cookies e análise de uso",
      paragraphs: [
        "Usamos o cookie de sessão, essencial para o login, e o recurso anti-robô da Cloudflare no cadastro. Não usamos cookies de publicidade. A telemetria de análise de uso de terceiros vem desligada por padrão no serviço hospedado por nós.",
      ],
    },
    {
      id: "retencao",
      title: "7. Por quanto tempo guardamos",
      items: [
        "Conta e conteúdo: enquanto a conta existir. Você pode apagar apresentações a qualquer momento, e pedir o encerramento da conta e a exclusão dos dados pelo e-mail de contato.",
        "Cópias de segurança: mantidas por até 30 dias e depois descartadas; um dado apagado pode permanecer nelas durante esse período.",
        "Dados de cobrança e registros exigidos por lei: pelo prazo legal, mesmo após o encerramento da conta.",
      ],
    },
    {
      id: "direitos",
      title: "8. Seus direitos",
      paragraphs: [
        `Pelo art. 18 da LGPD, você pode pedir confirmação do tratamento, acesso, correção, anonimização, portabilidade, informação sobre compartilhamento, eliminação de dados tratados com consentimento, revogação do consentimento e oposição a tratamento feito sem base legal adequada. Envie o pedido para ${LEGAL_CONTACT_EMAIL}; respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).`,
      ],
    },
    {
      id: "seguranca",
      title: "9. Segurança",
      paragraphs: [
        "Usamos conexão criptografada (HTTPS), senhas armazenadas de forma irreversível, isolamento do conteúdo entre contas, limites contra abuso e cópias de segurança. Nenhum sistema é totalmente imune; em caso de incidente com risco relevante para você, comunicaremos você e a ANPD, como a lei determina.",
      ],
    },
    {
      id: "criancas",
      title: "10. Crianças e adolescentes",
      paragraphs: [
        "O serviço é destinado a maiores de 18 anos. Se soubermos que uma conta pertence a menor sem o consentimento exigido por lei, vamos encerrá-la.",
      ],
    },
    {
      id: "alteracoes",
      title: "11. Alterações desta Política",
      paragraphs: [
        "Podemos atualizar esta Política. A versão vigente e a data aparecem no topo da página, e avisaremos sobre mudanças relevantes por e-mail ou no aplicativo.",
      ],
    },
  ],
};
