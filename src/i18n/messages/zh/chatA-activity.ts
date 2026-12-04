import type { Translation } from '../../catalog.ts'

export default {
  kindName: {
    run: "运行",
    workflow: "工作流",
    agent: "智能体",
    shell: "Shell",
    monitor: "监视器"
  },
  kindCount: {
    run: {
      one: "{count} 个运行",
      many: "{count} 个运行"
    },
    workflow: {
      one: "{count} 个工作流",
      many: "{count} 个工作流"
    },
    agent: {
      one: "{count} 个智能体",
      many: "{count} 个智能体"
    },
    shell: {
      one: "{count} 个 Shell",
      many: "{count} 个 Shell"
    },
    monitor: {
      one: "{count} 个监视器",
      many: "{count} 个监视器"
    }
  },
  row: {
    progress: "{settled}/{total} 个智能体",
    stopping: "正在停止…",
    stoppingTitle: "正在停止…",
    stop: "停止",
    stopAria: "停止 {title}",
    stopRun: "停止此运行",
    show: "在对话中显示",
    showAria: "在对话中显示 {title}",
    openConversation: "打开其对话",
    openConversationAria: "打开 {title} 的对话",
    dashboard: "打开 Runner 仪表板",
    dashboardAria: "打开 {title} 的 Runner 仪表板"
  },
  bar: {
    acknowledge: "我已检查此任务 — 允许再次请求",
    runningAria: "运行中：{summary}",
    stoppedOne: "已接受发送给 {count} 个进程的信号。该进程可能仍在运行。",
    stoppedMany: "已接受发送给 {count} 个进程的信号。它们可能仍在运行。",
    noPid: "尚未确认向此任务发送任何信号。结果未知；请检查其活动状态。"
  },
  cancelAll: {
    open: "停止此会话及子代理的工具",
    explain: "这会向此会话的所有工具进程发送中断信号，但当前回合继续。进程可能忽略信号或继续运行。请随后检查实际状态。子代理的工具进程如果是后代进程也可能受到影响；部分进程可能继续运行。",
    confirm: "向会话及子代理的工具发送中断信号",
    back: "返回",
    sending: "正在发送中断…",
    signalled: "收到一个所有者的响应。信号不能保证进程停止；其他操作可能仍在进行。请检查会话活动。",
    capped: "一个所有者报告了速率限制。其他所有者仍可能执行操作；重试前请检查会话。",
    uncertain: "结果未知。信号仍可能发出；重试前请检查会话。",
    refused: "收到一个引擎的拒绝。",
    unsupported: "在此对话中，Project Orchestrator 不提供在不中断回合的情况下停止工具的功能。这一状态并不能证明模型或提供方存在固有限制。停止响应会中断回合，但不能确认所有工具进程都已停止。",
    ownerUnreachable: "无法联系所有者；未确认停止。请检查会话活动。",
    identityChanged: "未发送请求：无法验证已认证身份。请检查会话，必要时重新登录。",
    reset: "我已检查此会话 — 允许再次请求",
  },
  cancel: {
    unsupportedNotice: "收到拒绝；停止状态尚未确认。请检查会话活动。",
    unknownNotice: "此停止请求的结果未知。请检查会话活动。",
    retryNotice: "结果尚未确认。再次尝试停止此任务前，请检查活动状态。",
    timeoutNotice: "停止请求未及时得到响应——停止仍可能生效。",
    taskRefusedNotice: "收到拒绝；停止状态尚未确认。请检查会话活动。",
    unauthenticatedNotice: '身份验证被拒绝 (401)：您未登录或登录已过期。未确认停止；请重新登录，然后检查会话活动。',
    forbiddenNotice: '授权被拒绝 (403)：此账户无权停止这些工具。未确认停止；请检查会话活动。',
  },
  stopDialog: {
    title: "停止此会话的工具",
    description: "确认之前不会发送任何内容。取消勾选需要继续运行的项目。",
    empty: "列表中没有单独的活动。确认将停止会话中的所有工具，包括前台工具。",
    selected: "已选 {selected} / {total}",
    quick: {
      label: "快速选择",
      all: "全部",
      none: "全不选",
      onlyOld: "仅较早的",
      onlyOldHint: "取消勾选开始不足 {minutes} 分钟的项目",
      keepBackground: "保留后台任务",
      keepMonitors: "保留监视器",
      keepAgents: "保留子代理",
    },
    group: { agent: "子代理", background: "后台任务", monitor: "监视器", other: "其他" },
    age: { unknown: "时长未知", lessThanMinute: "不足 1 分钟", minutes: "已 {count} 分钟", hours: "已 {count} 小时" },
    alreadyRequested: "已请求停止此任务。",
    foregroundWarning: "前台工具不会被停止：它们没有单独的标识符。只有“全部”才能停止它们。",
    untargetableWarning: "已勾选但无法单独停止的项目（子代理、运行）：{count}。除非全部勾选，否则它们会继续运行。",
    confirmOne: "停止 {count} 项",
    confirmMany: "停止 {count} 项",
    cancel: "取消",
    close: "关闭",
    resultsIntro: "每一项的结果。信号不保证进程已停止。",
    results: "各项结果",
  },
  agent: {
    subAgent: "子智能体",
    toolOne: "{count} 个工具",
    toolMany: "{count} 个工具",
    running: "{count} 个运行中",
    runningIndicator: "智能体运行中..."
  },
  status: {
    spawning: "启动中",
    running: "运行中",
    verifying: "验证中",
    completed: "已完成",
    failed: "失败",
    interrupted: "已中断"
  },
  banner: {
    elapsed: "已用时",
    cost: "费用",
    ram: "内存（常驻）",
    cpu: "CPU",
    pidTitle: "PID {pid} · {threads} 个线程 · {status}",
    viewAgent: "查看此智能体的对话",
    view: "查看",
    interrupt: "中断此智能体",
    runTitle: "运行 {id}",
    runShort: "运行 {id}",
    wave: "第 {wave} 波",
    openDashboard: "打开完整的 Runner 仪表板",
    dashboard: "仪表板",
    spawning: "正在启动智能体…",
    noAgents: "没有活动的智能体",
    title: "智能体模式",
    activeOne: "{count} 个运行进行中",
    activeMany: "{count} 个运行进行中",
    cumulative: "累计 {cost}"
  },
  pill: {
    title: "智能体模式",
    state: {
      idle: "空闲",
      ready: "就绪",
      running: "运行中",
      completed: "已完成"
    },
    workingOne: "智能体模式 — {count} 个智能体工作中",
    workingMany: "智能体模式 — {count} 个智能体工作中",
    completedOne: "智能体模式 — {count} 个运行已完成",
    completedMany: "智能体模式 — {count} 个运行已完成",
    ready: "智能体模式 — 就绪",
    streamingOne: "当前有 {count} 个运行正在流式传输。下方横幅实时显示智能体。",
    streamingMany: "当前有 {count} 个运行正在流式传输。下方横幅实时显示智能体。",
    more: "另有 {count} 个",
    readyNote: "此聊天已关联计划，但当前没有正在流式传输的运行。",
    ranOne: "此聊天已启动 {count} 个运行，当前没有正在流式传输的运行。",
    ranMany: "此聊天已启动 {count} 个运行，当前没有正在流式传输的运行。",
    openDashboard: "打开 Runner 仪表板"
  },
  bg: {
    title: "后台活动",
    listAria: "后台活动列表",
    noWork: "仅有提供方通知",
    noticeOne: "{count} 条提供方通知",
    noticeMany: "{count} 条提供方通知",
    noticesAria: "提供方通知 — 遥测，不是工作",
    summary: {
      running: "{count} 个运行中",
      queued: "{count} 个排队中",
      failed: "{count} 个失败",
      done: "{count} 个完成",
      cancelled: "{count} 个已取消",
      ended: "{count} 个已结束"
    }
  },
  card: {
    showMore: "显示更多",
    showLess: "显示更少",
    lineOne: "{count} 行",
    lineMany: "{count} 行",
    earlierLineOne: "显示更早的 {count} 行",
    earlierLineMany: "显示更早的 {count} 行",
    progressOf: "{title} 的进度",
    agents: "{settled}/{total} 个智能体",
    agentsOf: "{title} 的智能体",
    tokens: "{count} 个 token",
    toolUseOne: "{count} 次工具调用",
    toolUseMany: "{count} 次工具调用",
    timeline: "时间线",
    eventOne: "{count} 个事件",
    eventMany: "{count} 个事件",
    eventsOf: "{title} 的事件",
    hiddenEventOne: "… 更早的 {count} 个事件未保留",
    hiddenEventMany: "… 更早的 {count} 个事件未保留",
    rawPayload: "原始载荷",
    parameters: "参数",
    latestOutput: "最新输出",
    output: "输出",
    result: "结果",
    watched: "被监视的输出",
    outputInFile: "输出写入了任务文件（见上），提供方不会把它放进流。",
    toolsAria: "调用的工具",
    kind: {
      workflow: "工作流",
      shell: "后台命令",
      monitor: "监视器",
      agent: "子智能体",
      message: "后台代理",
      notice: "提供方通知",
      generic: "后台活动"
    },
    status: {
      running: "运行中",
      queued: "排队中",
      done: "完成",
      failed: "失败",
      cancelled: "已取消",
      ended: "已结束"
    }
  },
  runs: {
    finished: "已结束",
    view: "查看运行",
    stop: "停止运行",
    loading: "正在加载执行记录…",
    noDetails: "没有可用的执行详情。",
    inProgressOne: "{count} 个运行进行中",
    inProgressMany: "{count} 个运行进行中",
    completedOne: "{count} 个运行已完成",
    completedMany: "{count} 个运行已完成",
    done: "{count} 个完成"
  },
  work: {
    kind: {
      plan: "计划",
      task: "任务"
    },
    steps: "步骤 {done}/{total}",
    openPlan: "打开计划 {title}",
    openTask: "打开任务 {title}",
    plans: {
      one: "{count} 个计划",
      many: "{count} 个计划"
    },
    tasks: {
      one: "{count} 个任务",
      many: "{count} 个任务"
    },
    barAria: "进行中：{summary}",
    barAriaCurrent: "进行中：{summary} — 当前任务：{title}"
  }
} satisfies Translation<'chatA-activity'>
