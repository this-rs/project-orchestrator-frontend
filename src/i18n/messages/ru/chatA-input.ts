import type { Translation } from '../../catalog.ts'

export default {
  ask: {
    composerTitle: "Вопрос для вас",
    composerHint: "Выберите вариант или напишите ответ ниже.",
    questionCount: "Вопрос {index} из {total}",
    answered: "Ответ:",
    placeholder: "Или введите свой ответ...",
    submit: "Отправить",
    expired: "На этот вопрос больше нельзя ответить. Если ответ всё ещё нужен, отправьте обычное сообщение.",
    notSent: "Не отправлено: соединение потеряно. Ваш ответ сохранён, повторите после переподключения."
  },
  attachments: {
    processing: "Обработка…",
    remove: "Убрать",
    removeAria: "Убрать {name}",
    pendingSend: "Сообщение будет отправлено после завершения загрузки"
  },
  upload: {
    network: "Ошибка сети — файл не дошёл до сервера",
    timeout: "Сервер не ответил вовремя — удалите файл и добавьте его снова",
    tooLarge: "Файл слишком большой",
    unsupported: "Неподдерживаемый формат файла",
    unreadable: "Не удалось прочитать файл (повреждён или неверный формат)",
    forbidden: "Загрузка здесь не разрешена",
    failed: "Не удалось загрузить (HTTP {status})"
  },
  action: {
    send: "Отправить сообщение",
    stop: "Остановить генерацию",
    stopping: "Останавливается…",
    waiting: "Ожидание завершения загрузки вложений",
    idle: "Отправить сообщение",
    removeFailed: "Сначала уберите вложение с ошибкой",
    waitingUpload: "Ожидание завершения загрузки"
  },
  composer: {
    imageName: "изображение",
    alreadyIn: "{label} уже есть в сообщении.",
    added: "{label} добавлено в сообщение.",
    close: "Закрыть",
    maxRefs: "Не более {max} ссылок в одном сообщении: последняя не добавлена.",
    references: "Ссылки",
    placeholder: "Отправьте сообщение...",
    attach: "Прикрепить файл",
    override: "(переопределено)",
    default: "по умолчанию",
    drop: "Отпустите, чтобы прикрепить",
    sendNowHint: "{key}+Enter — отправить сейчас, прервав текущий ответ"
  },
  refs: {
    picker: {
      all: "Все",
      filterByKind: "Фильтр по типу",
      hintActors: "участники",
      hintSearch: "поиск",
      kindOnly: "Только {kind}",
      resultsOne: "Результатов: {count}",
      resultsMany: "Результатов: {count}",
      noResults: "Ничего не найдено",
      searching: "Поиск…",
      noActors: "На этом сервере нет доступных участников",
      needsProject: "Выберите проект, чтобы искать персоны и навыки",
      close: "Закрыть ссылки"
    }
  }
} satisfies Translation<'chatA-input'>
