import type { Translation } from '../../catalog.ts'

export default {
  imageRefusal: {
    title: "此操作的图像请求已被拒绝",
    noModelConclusion: "此次拒绝并不能证明模型存在图像能力限制",
    adapterUnavailable: "此 Project Orchestrator 适配器中的图像传输被标记为不可用",
    catalogUnavailable: "缓存的模型目录声明此组合无法接收图像输入",
    reportedUnavailable: "提供商声明此组合无法接收图像输入",
    configuredUnavailable: "实例配置将此组合的图像输入标记为不可用",
    probedUnavailable: "图像探测报告此组合不受支持",
  },
  copy: {
    title: "复制为 Markdown",
    copied: "已复制！",
    popupTitle: "消息 Markdown"
  },
  compact: {
    label: "上下文已压缩",
    trigger: {
      auto: "自动",
      manual: "手动"
    },
    tokens: "约 {count}K 个 token"
  },
  continued: {
    label: "已继续",
    afterOne: "{count} 轮后",
    afterMany: "{count} 轮后"
  },
  bubble: {
    references: "引用",
    attachments: "附件",
    openAttachment: "打开 {name}",
    copyMessage: "将消息复制为 Markdown",
    copyReply: "将回复复制为 Markdown",
    thinking: "思考中..."
  },
  list: {
    loading: "正在加载消息...",
    loadingOlder: "正在加载更早的消息...",
    beginning: "— 对话开始 —",
    loadingNewer: "正在加载更新的消息...",
    scrollMore: "— 向下滚动查看更多 —",
    catchingUp: "正在追赶…",
    newActivity: "新活动 ↓"
  },
  compaction: {
    label: "正在压缩上下文"
  },
  spawn: {
    runner: "执行器",
    conversation: "派生",
    delegation: "委派",
    pipeline: "流水线",
    gate: "质量门",
    trigger: "触发器",
    mirrorClaudeCode: "子代理 (Claude Code)",
    subagentOf: "另一个对话的子代理"
  },
  welcome: {
    title: "Project Orchestrator",
    subtitle: "你想做什么？",
    quickActions: "快捷操作",
    selectProject: "请在上方选择项目以使用快捷操作",
    projectStatus: "项目状态",
    activePlanOne: "{count} 个活动计划",
    activePlanMany: "{count} 个活动计划",
    toReview: "{count} 个待复核",
    allClear: "一切就绪",
    notesOne: "{count} 条笔记",
    notesMany: "{count} 条笔记",
    synced: "{when}同步",
    untitled: "无标题",
    untitledConversation: "无标题对话",
    recent: "最近的对话",
    actions: {
      next: {
        label: "下一个任务",
        description: "获取下一个可用任务",
        prompt: "活动计划中下一个可用的任务是什么？请告诉我它的上下文和步骤。"
      },
      plan: {
        label: "规划一些事情",
        description: "规划一项实现",
        prompt: "规划以下内容的实现："
      },
      impact: {
        label: "影响分析",
        description: "分析变更的影响",
        prompt: "分析更改以下内容的影响："
      },
      arch: {
        label: "架构",
        description: "代码库概览",
        prompt: "请给我项目架构的概览"
      },
      search: {
        label: "代码搜索",
        description: "在代码库中搜索",
        prompt: "在代码中搜索："
      },
      roadmap: {
        label: "路线图",
        description: "里程碑与发布",
        prompt: "请给我展示包含里程碑和发布的完整路线图"
      },
      prepare: {
        label: "准备某事",
        description: "一个活动、一个文件、一次发布",
        prompt: "帮我准备以下内容，以带有依赖关系的任务计划呈现："
      },
      track: {
        label: "记录某事",
        description: "预算、日程、清单",
        prompt: "建立一种方式来记录以下内容：带有任务的计划、对我说的话的记录，以及每次我做选择时的决定。要记录的内容如下："
      },
      resume: {
        label: "继续已停止的事",
        description: "接续等待中的工作",
        prompt: "有什么停止了或在等我？列出来，然后继续第一项。"
      },
      decided: {
        label: "我们决定了什么？",
        description: "决定及其理由",
        prompt: "到目前为止我们决定了什么，为什么？列出决定及其理由和被放弃的备选方案。"
      },
      standing: {
        label: "我们进展如何？",
        description: "目标、计划、进度",
        prompt: "告诉我我们的进展：目标、计划、已完成的和接下来的。"
      }
    },
    time: {
      now: "刚刚",
      minutes: "{count} 分钟前",
      hours: "{count} 小时前",
      days: "{count} 天前",
      months: "{count} 个月前"
    },
    plan: {
      draft: "草稿",
      approved: "已批准",
      in_progress: "进行中",
      completed: "已完成",
      cancelled: "已取消"
    }
  },
  panel: {
    connected: "已连接",
    reconnecting: "正在重新连接…",
    disconnected: "已断开",
    connectionLost: "连接已断开",
    exportTitle: "聊天导出",
    newChatTitle: "新聊天",
    chatTitle: "聊天",
    conversations: "对话",
    newConversation: "新对话",
    backToChat: "返回聊天",
    sessions: "会话",
    newChat: "新聊天",
    assistantTree: "助手树",
    permissionSettings: "权限设置",
    copied: "已复制！",
    copyChat: "将聊天复制为 Markdown",
    exitFullscreen: "退出全屏",
    close: "关闭",
    backToParent: "返回上级",
    mirrorBanner: "Claude Code 子代理的只读镜像",
    subagentNotice: "此消息将发送给子代理，而不是父对话。",
    openParent: "打开父对话",
    actions: "对话操作",
    attach: "关联到计划或任务…",
    hideTree: "隐藏助手树",
    showTree: "显示助手树",
    fullscreen: "全屏",
    noProjectsTitle: "暂无项目",
    noProjectsBody: "向此工作区添加项目，即可开始与 Claude 对话。",
    addProject: "添加项目"
  },
  attachment: {
    download: "下载",
    noPreview: "无法在此显示该格式 — 仍可下载该文件。",
    noText: "无法从该文件提取文本 — 仍可下载。",
    loadFailed: "无法读取该文件。",
    truncated: "预览仅限前 {chars} 个字符 — 下载文件以查看其余内容。",
  },
} satisfies Translation<'chatA-messages'>
