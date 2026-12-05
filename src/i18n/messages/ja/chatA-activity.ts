import type { Translation } from '../../catalog.ts'

export default {
  kindName: {
    run: "実行",
    workflow: "ワークフロー",
    agent: "エージェント",
    shell: "シェル",
    monitor: "モニター"
  },
  kindCount: {
    run: {
      one: "{count} 件の実行",
      many: "{count} 件の実行"
    },
    workflow: {
      one: "{count} 件のワークフロー",
      many: "{count} 件のワークフロー"
    },
    agent: {
      one: "{count} 件のエージェント",
      many: "{count} 件のエージェント"
    },
    shell: {
      one: "{count} 件のシェル",
      many: "{count} 件のシェル"
    },
    monitor: {
      one: "{count} 件のモニター",
      many: "{count} 件のモニター"
    }
  },
  row: {
    progress: "{settled}/{total} エージェント",
    stopping: "停止中…",
    stoppingTitle: "停止中…",
    stop: "停止",
    stopAria: "{title} を停止",
    stopRun: "この実行を停止",
    show: "会話内で表示",
    showAria: "{title} を会話内で表示",
    openConversation: "会話を開く",
    openConversationAria: "{title} の会話を開く",
    dashboard: "ランナーのダッシュボードを開く",
    dashboardAria: "{title} のランナーのダッシュボードを開く"
  },
  bar: {
    acknowledge: "このタスクを確認済み — 次のリクエストを許可",
    runningAria: "実行中: {summary}",
    stoppedOne: "{count}個のプロセスへの信号が受け付けられました。まだ実行中の可能性があります。",
    stoppedMany: "{count}個のプロセスへの信号が受け付けられました。まだ実行中の可能性があります。",
    noPid: "このタスクへの信号は確認されていません。結果は不明です。タスクの動作を確認してください。"
  },
  cancelAll: {
    open: "このセッションとサブエージェントのツールを停止",
    explain: "このセッションの全ツールプロセスに中断信号を送りますが、ターンは続行します。プロセスは信号を無視したり存続したりする場合があります。後で実際の状態を確認してください。サブエージェントのツールプロセスも子孫プロセスであれば影響を受ける可能性があります。一部は存続する場合があります。",
    confirm: "セッションとサブエージェントのツールに中断信号を送る",
    back: "戻る",
    sending: "中断信号を送信中…",
    signalled: "1つの所有者から応答を受けました。信号はプロセスの停止を保証せず、他の操作が続いている可能性があります。セッションの動作を確認してください。",
    capped: "1つの所有者がレート制限を報告しました。他の所有者がまだ動作する可能性があります。再試行前にセッションを確認してください。",
    uncertain: "結果は不明です。信号が後から送られる可能性があります。再試行前にセッションを確認してください。",
    refused: "あるエンジンから拒否が返されました。",
    unsupported: "この会話では、Project Orchestrator を通じてターンを中断せずにツールを停止する機能は提供されていません。この状態だけでは、モデルやプロバイダー固有の制限があるとは判断できません。応答を停止するとターンは中断されますが、すべてのツールプロセスが停止したことは確認できません。",
    ownerUnreachable: "所有者に接続できず、停止は確認されていません。セッションの動作を確認してください。",
    identityChanged: "認証済みの本人を確認できなかったため、リクエストは送信されませんでした。セッションを確認し、必要なら再度ログインしてください。",
    reset: "このセッションを確認済み — 次のリクエストを許可",
  },
  cancel: {
    unsupportedNotice: "拒否が返されましたが、停止状態は確認されていません。セッションの動作を確認してください。",
    unknownNotice: "この停止リクエストの結果は不明です。セッションの動作を確認してください。",
    retryNotice: "結果は確認されていません。このタスクの停止を再試行する前に動作を確認してください。",
    timeoutNotice: "停止の応答が時間内にありませんでした。停止はまだ行われる可能性があります。",
    taskRefusedNotice: "拒否が返されましたが、停止状態は確認されていません。セッションの動作を確認してください。",
    unauthenticatedNotice: '認証が拒否されました (401): サインインしていないか、期限が切れています。停止は確認されていません。再度サインインしてから、セッションの動作を確認してください。',
    forbiddenNotice: '認可が拒否されました (403): このアカウントにはこれらのツールを停止する権限がありません。停止は確認されていません。セッションの動作を確認してください。',
  },
  stopDialog: {
    title: "このセッションのツールを停止",
    description: "確認するまで何も送信されません。動かし続けたいものはチェックを外してください。",
    empty: "個別のアクティビティはありません。確認すると、フォアグラウンドのものを含むセッションのすべてのツールを停止します。",
    selected: "{total} 件中 {selected} 件を選択",
    quick: {
      label: "クイック選択",
      all: "すべて",
      none: "なし",
      onlyOld: "古いものだけ",
      onlyOldHint: "開始から {minutes} 分未満のもののチェックを外します",
      keepBackground: "バックグラウンドタスクは残す",
      keepMonitors: "モニターは残す",
      keepAgents: "サブエージェントは残す",
    },
    group: { agent: "サブエージェント", background: "バックグラウンドタスク", monitor: "モニター", other: "その他" },
    age: { unknown: "経過時間不明", lessThanMinute: "1 分未満", minutes: "{count} 分", hours: "{count} 時間" },
    alreadyRequested: "このタスクの停止はすでに要求されています。",
    foregroundWarning: "フォアグラウンドのツールは停止されません。個別の識別子がないためです。停止できるのは「すべて」だけです。",
    untargetableWarning: "個別に停止できないチェック済みの項目（サブエージェント、実行）：{count} 件。すべてチェックしない限り動き続けます。",
    confirmOne: "{count} 件を停止",
    confirmMany: "{count} 件を停止",
    cancel: "キャンセル",
    close: "閉じる",
    resultsIntro: "項目ごとの結果。シグナルはプロセスの停止を保証しません。",
    results: "項目別の結果",
  },
  agent: {
    subAgent: "サブエージェント",
    toolOne: "{count} 個のツール",
    toolMany: "{count} 個のツール",
    running: "{count} 件実行中",
    runningIndicator: "エージェントを実行中..."
  },
  status: {
    spawning: "起動中",
    running: "実行中",
    verifying: "検証中",
    completed: "完了",
    failed: "失敗",
    interrupted: "中断"
  },
  banner: {
    elapsed: "経過時間",
    cost: "コスト",
    ram: "RAM（常駐）",
    cpu: "CPU",
    pidTitle: "PID {pid} · {threads} スレッド · {status}",
    viewAgent: "このエージェントの会話を表示",
    view: "表示",
    interrupt: "このエージェントを中断",
    runTitle: "実行 {id}",
    runShort: "実行 {id}",
    wave: "ウェーブ {wave}",
    openDashboard: "ランナーの完全なダッシュボードを開く",
    dashboard: "ダッシュボード",
    spawning: "エージェントを起動中…",
    noAgents: "アクティブなエージェントはありません",
    title: "エージェントモード",
    activeOne: "{count} 件の実行がアクティブ",
    activeMany: "{count} 件の実行がアクティブ",
    cumulative: "累計 {cost}"
  },
  pill: {
    title: "エージェントモード",
    state: {
      idle: "アイドル",
      ready: "準備完了",
      running: "実行中",
      completed: "完了"
    },
    workingOne: "エージェントモード — {count} 個のエージェントが作業中",
    workingMany: "エージェントモード — {count} 個のエージェントが作業中",
    completedOne: "エージェントモード — {count} 件の実行が完了",
    completedMany: "エージェントモード — {count} 件の実行が完了",
    ready: "エージェントモード — 準備完了",
    streamingOne: "現在 {count} 件の実行がストリーミング中です。下のバナーにエージェントがリアルタイムで表示されます。",
    streamingMany: "現在 {count} 件の実行がストリーミング中です。下のバナーにエージェントがリアルタイムで表示されます。",
    more: "ほか {count} 件",
    readyNote: "このチャットにはリンクされたプランがありますが、現在ストリーミング中のものはありません。",
    ranOne: "このチャットから {count} 件の実行が行われました。現在ストリーミング中のものはありません。",
    ranMany: "このチャットから {count} 件の実行が行われました。現在ストリーミング中のものはありません。",
    openDashboard: "ランナーのダッシュボードを開く"
  },
  bg: {
    title: "バックグラウンドアクティビティ",
    listAria: "バックグラウンドアクティビティ一覧",
    noWork: "プロバイダーの通知のみ",
    noticeOne: "プロバイダー通知 {count} 件",
    noticeMany: "プロバイダー通知 {count} 件",
    noticesAria: "プロバイダー通知 — テレメトリー、作業なし",
    summary: {
      running: "{count} 件実行中",
      queued: "{count} 件待機中",
      failed: "{count} 件失敗",
      done: "{count} 件完了",
      cancelled: "{count} 件キャンセル",
      ended: "{count} 件終了"
    }
  },
  card: {
    showMore: "もっと見る",
    showLess: "閉じる",
    lineOne: "{count} 行",
    lineMany: "{count} 行",
    earlierLineOne: "以前の {count} 行を表示",
    earlierLineMany: "以前の {count} 行を表示",
    progressOf: "{title} の進捗",
    agents: "{settled}/{total} エージェント",
    agentsOf: "{title} のエージェント",
    tokens: "{count} トークン",
    toolUseOne: "ツール使用 {count} 回",
    toolUseMany: "ツール使用 {count} 回",
    timeline: "タイムライン",
    eventOne: "{count} 件のイベント",
    eventMany: "{count} 件のイベント",
    eventsOf: "{title} のイベント",
    hiddenEventOne: "… 以前の {count} 件のイベントは保持されていません",
    hiddenEventMany: "… 以前の {count} 件のイベントは保持されていません",
    rawPayload: "生のペイロード",
    parameters: "パラメーター",
    latestOutput: "最新の出力",
    output: "出力",
    result: "結果",
    watched: "監視中の出力",
    outputInFile: "出力はタスクのファイル（上記）に書き込まれ、プロバイダーはストリームに流しません。",
    toolsAria: "呼び出したツール",
    kind: {
      workflow: "ワークフロー",
      shell: "バックグラウンドコマンド",
      monitor: "モニター",
      agent: "サブエージェント",
      message: "バックグラウンドエージェント",
      notice: "プロバイダー通知",
      generic: "バックグラウンドアクティビティ"
    },
    status: {
      running: "実行中",
      queued: "待機中",
      done: "完了",
      failed: "失敗",
      cancelled: "キャンセル済み",
      ended: "終了"
    }
  },
  runs: {
    finished: "終了",
    view: "実行を表示",
    stop: "実行を停止",
    loading: "実行を読み込み中…",
    noDetails: "実行の詳細はありません。",
    inProgressOne: "{count} 件の実行が進行中",
    inProgressMany: "{count} 件の実行が進行中",
    completedOne: "{count} 件の実行が完了",
    completedMany: "{count} 件の実行が完了",
    done: "{count} 件完了"
  },
  work: {
    kind: {
      plan: "プラン",
      task: "タスク"
    },
    steps: "ステップ {done}/{total}",
    openPlan: "プラン {title} を開く",
    openTask: "タスク {title} を開く",
    plans: {
      one: "プラン {count} 件",
      many: "プラン {count} 件"
    },
    tasks: {
      one: "タスク {count} 件",
      many: "タスク {count} 件"
    },
    barAria: "進行中: {summary}",
    barAriaCurrent: "進行中: {summary} — 現在のタスク: {title}"
  }
} satisfies Translation<'chatA-activity'>
