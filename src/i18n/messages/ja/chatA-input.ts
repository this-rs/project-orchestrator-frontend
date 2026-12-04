import type { Translation } from '../../catalog.ts'

export default {
  ask: {
    composerTitle: "質問があります",
    composerHint: "選択肢を選ぶか、下の欄に回答を入力してください。",
    questionCount: "質問 {index} / {total}",
    answered: "回答済み:",
    placeholder: "または回答を入力...",
    submit: "送信",
    expired: "この質問にはもう回答できません。回答がまだ必要な場合は、通常のメッセージを送ってください。",
    notSent: "未送信: 接続が切れました。回答は保持されています。再接続後にもう一度お試しください。"
  },
  attachments: {
    processing: "処理中…",
    remove: "削除",
    removeAria: "{name} を削除",
    pendingSend: "アップロードが終わるとメッセージが送信されます"
  },
  upload: {
    network: "ネットワークエラー — ファイルはサーバーに届きませんでした",
    timeout: "サーバーが時間内に応答しませんでした — ファイルを削除してもう一度追加してください",
    tooLarge: "ファイルが大きすぎます",
    unsupported: "サポートされていないファイル形式です",
    unreadable: "ファイルを読み取れませんでした（形式が不正または破損）",
    forbidden: "ここへのアップロードは許可されていません",
    failed: "アップロードに失敗しました（HTTP {status}）"
  },
  action: {
    send: "メッセージを送信",
    stop: "生成を停止",
    stopping: "停止中…",
    waiting: "添付ファイルのアップロード完了を待っています",
    idle: "メッセージを送信",
    removeFailed: "先に失敗した添付ファイルを削除してください",
    waitingUpload: "アップロードの完了を待っています"
  },
  composer: {
    imageName: "画像",
    alreadyIn: "{label} はすでにメッセージに含まれています。",
    added: "{label} をメッセージに追加しました。",
    close: "閉じる",
    maxRefs: "1 件のメッセージに付けられる参照は最大 {max} 件です。最後の 1 件は追加されませんでした。",
    references: "参照",
    placeholder: "メッセージを送信...",
    attach: "ファイルを添付",
    override: "（上書き）",
    default: "デフォルト",
    drop: "ドロップして添付",
    sendNowHint: "{key}+Enter で今すぐ送信し、生成中の回答を中断します"
  },
  refs: {
    picker: {
      all: "すべて",
      filterByKind: "種類で絞り込む",
      hintActors: "アクター",
      hintSearch: "検索",
      kindOnly: "{kind}のみ",
      resultsOne: "{count} 件",
      resultsMany: "{count} 件",
      noResults: "結果なし",
      searching: "検索中…",
      noActors: "このサーバーで利用できるアクターはありません",
      needsProject: "ペルソナとスキルを検索するにはプロジェクトを選択してください",
      close: "参照を閉じる"
    }
  }
} satisfies Translation<'chatA-input'>
