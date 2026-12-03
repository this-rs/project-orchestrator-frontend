import type { Translation } from '../../catalog.ts'

export default {
  ask: {
    composerTitle: "Uma pergunta para você",
    composerHint: "Escolha uma opção ou escreva sua resposta abaixo.",
    questionCount: "Pergunta {index} de {total}",
    answered: "Respondido:",
    placeholder: "Ou digite sua resposta...",
    submit: "Enviar",
    expired: "Esta pergunta já não pode ser respondida. Se ainda precisas de uma resposta, envia uma mensagem normal.",
    notSent: "Não enviado: conexão perdida. Sua resposta foi mantida; tente novamente quando reconectar."
  },
  attachments: {
    processing: "Processando…",
    remove: "Remover",
    removeAria: "Remover {name}",
    pendingSend: "A mensagem será enviada quando o upload terminar"
  },
  upload: {
    network: "Erro de rede — o arquivo nunca chegou ao servidor",
    timeout: "O servidor não respondeu a tempo — remova o arquivo e adicione-o novamente",
    tooLarge: "Arquivo grande demais",
    unsupported: "Formato de arquivo não suportado",
    unreadable: "Não foi possível ler o arquivo (malformado ou danificado)",
    forbidden: "Sem permissão para enviar arquivos aqui",
    failed: "Falha no upload (HTTP {status})"
  },
  action: {
    send: "Enviar mensagem",
    stop: "Parar a geração",
    stopping: "Parando…",
    waiting: "Aguardando o upload dos anexos terminar",
    idle: "Enviar mensagem",
    removeFailed: "Remova primeiro o anexo com falha",
    waitingUpload: "Aguardando o upload terminar"
  },
  composer: {
    imageName: "imagem",
    alreadyIn: "{label} já está na mensagem.",
    added: "{label} adicionado à mensagem.",
    close: "Fechar",
    maxRefs: "Máximo de {max} referências por mensagem: a última não foi adicionada.",
    references: "Referências",
    placeholder: "Enviar uma mensagem...",
    attach: "Anexar um arquivo",
    override: "(substituído)",
    default: "padrão",
    drop: "Solte para anexar",
    sendNowHint: "{key}+Enter envia agora e interrompe a resposta em andamento"
  },
  refs: {
    picker: {
      all: "Tudo",
      filterByKind: "Filtrar por tipo",
      hintActors: "atores",
      hintSearch: "pesquisar",
      kindOnly: "Apenas {kind}",
      resultsOne: "{count} resultado",
      resultsMany: "{count} resultados",
      noResults: "Nenhum resultado",
      searching: "Pesquisando…",
      noActors: "Nenhum ator disponível neste servidor",
      needsProject: "Selecione um projeto para pesquisar personas e skills",
      close: "Fechar referências"
    }
  }
} satisfies Translation<'chatA-input'>
