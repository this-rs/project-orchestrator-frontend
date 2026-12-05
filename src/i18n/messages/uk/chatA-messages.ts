import type { Translation } from '../../catalog.ts'

export default {
  imageRefusal: {
    title: "Запит зображення відхилено для цієї операції",
    noModelConclusion: "Ця відмова не доводить обмеження моделі щодо підтримки зображень",
    adapterUnavailable: "Передавання зображень позначено як недоступне в цьому адаптері Project Orchestrator",
    catalogUnavailable: "Кешований каталог моделей оголошує введення зображень недоступним для цієї пари",
    reportedUnavailable: "Провайдер оголошує введення зображень недоступним для цієї пари",
    configuredUnavailable: "Конфігурація екземпляра позначає введення зображень як недоступне для цієї пари",
    probedUnavailable: "Перевірка зображення повідомляє про відсутність підтримки для цієї пари",
  },
  copy: {
    title: "Копіювати як markdown",
    copied: "Скопійовано!",
    popupTitle: "Markdown повідомлення"
  },
  compact: {
    label: "Контекст стиснуто",
    trigger: {
      auto: "авто",
      manual: "вручну"
    },
    tokens: "~{count} тис. токенів"
  },
  continued: {
    label: "Продовжено",
    afterOne: "після ходів: {count}",
    afterMany: "після ходів: {count}"
  },
  bubble: {
    references: "Посилання",
    attachments: "Вкладення",
    openAttachment: "Відкрити {name}",
    copyMessage: "Копіювати повідомлення як markdown",
    copyReply: "Копіювати відповідь як markdown",
    thinking: "Думає..."
  },
  list: {
    loading: "Завантаження повідомлень...",
    loadingOlder: "Завантаження давніших повідомлень...",
    beginning: "— Початок розмови —",
    loadingNewer: "Завантаження новіших повідомлень...",
    scrollMore: "— Прокрутіть униз, щоб побачити більше —",
    catchingUp: "Синхронізація…",
    newActivity: "Нова активність ↓"
  },
  compaction: {
    label: "Стиснення контексту"
  },
  spawn: {
    runner: "виконавець",
    conversation: "дочірня",
    delegation: "делеговано",
    pipeline: "конвеєр",
    gate: "перевірка",
    trigger: "тригер",
    mirrorClaudeCode: "субагент (Claude Code)",
    subagentOf: "Субагент іншої розмови"
  },
  welcome: {
    title: "Project Orchestrator",
    subtitle: "Що ви хочете зробити?",
    quickActions: "Швидкі дії",
    selectProject: "Виберіть проєкт вище, щоб користуватися швидкими діями",
    projectStatus: "Стан проєкту",
    activePlanOne: "Активних планів: {count}",
    activePlanMany: "Активних планів: {count}",
    toReview: "На перевірку: {count}",
    allClear: "Усе гаразд",
    notesOne: "Нотаток: {count}",
    notesMany: "Нотаток: {count}",
    synced: "Синхронізовано {when}",
    untitled: "Без назви",
    untitledConversation: "Розмова без назви",
    recent: "Нещодавні розмови",
    actions: {
      next: {
        label: "Наступне завдання",
        description: "Отримати наступне доступне завдання",
        prompt: "Яке наступне доступне завдання в активному плані? Покажи його контекст і кроки."
      },
      plan: {
        label: "Спланувати щось",
        description: "Спланувати реалізацію",
        prompt: "Сплануй реалізацію: "
      },
      impact: {
        label: "Аналіз впливу",
        description: "Проаналізувати вплив зміни",
        prompt: "Проаналізуй вплив зміни: "
      },
      arch: {
        label: "Архітектура",
        description: "Огляд кодової бази",
        prompt: "Дай мені огляд архітектури проєкту"
      },
      search: {
        label: "Пошук у коді",
        description: "Шукати в кодовій базі",
        prompt: "Знайди в коді: "
      },
      roadmap: {
        label: "Дорожня карта",
        description: "Віхи та релізи",
        prompt: "Покажи повну дорожню карту з віхами та релізами"
      },
      prepare: {
        label: "Підготувати щось",
        description: "Подія, файл, запуск",
        prompt: "Допоможи мені підготувати наступне у вигляді плану задач із залежностями: "
      },
      track: {
        label: "Відстежувати щось",
        description: "Бюджет, розклад, список",
        prompt: "Налаштуй спосіб відстежувати наступне: план із задачами, нотатки до того, що я скажу, і рішення щоразу, коли я обираю. Ось що відстежувати: "
      },
      resume: {
        label: "Продовжити зупинене",
        description: "Повернутися до роботи, що чекає",
        prompt: "Що зупинилося або чекає на мене? Перелічи це, потім віднови перший пункт."
      },
      decided: {
        label: "Що ми вирішили?",
        description: "Рішення та їхні причини",
        prompt: "Що ми вирішили досі й чому? Перелічи рішення з причинами та відкинуті альтернативи."
      },
      standing: {
        label: "На якому ми етапі?",
        description: "Цілі, плани, прогрес",
        prompt: "Покажи, де ми є: цілі, плани, що зроблено і що далі."
      }
    },
    time: {
      now: "щойно",
      minutes: "{count} хв тому",
      hours: "{count} год тому",
      days: "{count} дн. тому",
      months: "{count} міс. тому"
    },
    plan: {
      draft: "Чернетка",
      approved: "Затверджено",
      in_progress: "У роботі",
      completed: "Готово",
      cancelled: "Скасовано"
    }
  },
  panel: {
    connected: "Підключено",
    reconnecting: "Повторне підключення…",
    disconnected: "Відключено",
    connectionLost: "З’єднання втрачено",
    exportTitle: "Експорт чату",
    newChatTitle: "Новий чат",
    chatTitle: "Чат",
    conversations: "Розмови",
    newConversation: "Нова розмова",
    backToChat: "Назад до чату",
    sessions: "Сесії",
    newChat: "Новий чат",
    assistantTree: "Дерево асистентів",
    permissionSettings: "Налаштування дозволів",
    copied: "Скопійовано!",
    copyChat: "Копіювати чат як markdown",
    exitFullscreen: "Вийти з повноекранного режиму",
    close: "Закрити",
    backToParent: "Назад до батьківської",
    mirrorBanner: "Дзеркало субагента Claude Code (лише читання)",
    subagentNotice: "Це повідомлення піде субагенту, а не в батьківську розмову.",
    openParent: "Відкрити батьківську розмову",
    actions: "Дії з розмовою",
    attach: "Прив’язати до плану чи завдання…",
    hideTree: "Сховати дерево асистентів",
    showTree: "Показати дерево асистентів",
    fullscreen: "Повний екран",
    noProjectsTitle: "Проєктів ще немає",
    noProjectsBody: "Додайте проєкт до цього робочого простору, щоб почати розмову з Claude.",
    addProject: "Додати проєкт"
  },
  attachment: {
    download: "Завантажити",
    noPreview: "Цей формат не можна показати тут — файл можна завантажити.",
    noText: "З цього файлу не вдалося витягти текст — його можна завантажити.",
    loadFailed: "Не вдалося прочитати файл.",
    truncated: "Попередній перегляд обмежено першими {chars} символами — завантажте файл, щоб побачити решту.",
  },
} satisfies Translation<'chatA-messages'>
