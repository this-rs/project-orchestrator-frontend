import type { Translation } from '../../catalog.ts'

export default {
  kindName: {
    run: "تشغيل",
    workflow: "سير عمل",
    agent: "وكيل",
    shell: "صدفة",
    monitor: "مراقب"
  },
  kindCount: {
    run: {
      one: "{count} تشغيل",
      many: "{count} تشغيلات"
    },
    workflow: {
      one: "{count} سير عمل",
      many: "{count} مسارات عمل"
    },
    agent: {
      one: "{count} وكيل",
      many: "{count} وكلاء"
    },
    shell: {
      one: "{count} صدفة",
      many: "{count} أصداف"
    },
    monitor: {
      one: "{count} مراقب",
      many: "{count} مراقبين"
    }
  },
  row: {
    progress: "{settled}/{total} وكلاء",
    stopping: "جارٍ الإيقاف…",
    stoppingTitle: "جارٍ الإيقاف…",
    stop: "إيقاف",
    stopAria: "إيقاف {title}",
    stopRun: "إيقاف هذا التشغيل",
    show: "إظهار في المحادثة",
    showAria: "إظهار {title} في المحادثة",
    openConversation: "فتح محادثته",
    openConversationAria: "فتح محادثة {title}",
    dashboard: "فتح لوحة تحكم المشغّل",
    dashboardAria: "فتح لوحة تحكم المشغّل الخاصة بـ {title}"
  },
  bar: {
    acknowledge: "تحققت من هذه المهمة — السماح بطلب آخر",
    runningAria: "قيد التشغيل: {summary}",
    stoppedOne: "قُبلت الإشارة للعملية {count}. قد تظل قيد التشغيل.",
    stoppedMany: "قُبلت الإشارة لعدد {count} من العمليات. قد تظل قيد التشغيل.",
    noPid: "لم يتأكد إرسال أي إشارة لهذه المهمة. النتيجة غير معروفة؛ تحقّق من نشاطها."
  },
  cancelAll: {
    open: "إيقاف أدوات الجلسة، بما فيها أدوات الوكلاء الفرعيين",
    explain: "يرسل هذا إشارة مقاطعة إلى جميع عمليات الأدوات في هذه الجلسة، بينما يستمر الدور. قد تتجاهل العمليات الإشارة أو تستمر. تحقّق من حالتها الفعلية بعد ذلك. قد تتأثر أيضًا عمليات أدوات الوكلاء الفرعيين إذا كانت عمليات متفرعة؛ وقد يستمر بعضها.",
    confirm: "إرسال إشارة المقاطعة إلى أدوات الجلسة والوكلاء الفرعيين",
    back: "رجوع",
    sending: "جارٍ إرسال المقاطعة…",
    signalled: "تم استلام رد من مالك واحد. الإشارة لا تضمن توقف العمليات؛ قد تظل عمليات أخرى جارية. تحقّق من نشاط الجلسة.",
    capped: "أبلغ أحد المالكين عن حدّ للمعدل. قد يستمر آخرون في التصرف؛ تحقّق من الجلسة قبل إعادة المحاولة.",
    uncertain: "النتيجة غير معروفة. قد تُرسل الإشارة لاحقًا؛ تحقّق من الجلسة قبل إعادة المحاولة.",
    refused: "تم استلام رفض من أحد المحركات.",
    unsupported: "لا يتيح Project Orchestrator في هذه المحادثة إيقاف الأدوات دون مقاطعة الدور. لا تثبت هذه الحالة وجود قيد جوهري في النموذج أو المزوّد. إيقاف الرد يقاطع الدور، لكنه لا يؤكد توقف جميع عمليات الأدوات.",
    ownerUnreachable: "تعذر الوصول إلى المالك؛ لم يتأكد الإيقاف. تحقّق من نشاط الجلسة.",
    identityChanged: "لم يُرسل الطلب لأنه تعذّر التحقق من الهوية المصادَق عليها. تحقّق من الجلسة وسجّل الدخول مجددًا عند الحاجة.",
    reset: "تحققت من هذه الجلسة — السماح بطلب آخر",
  },
  cancel: {
    unsupportedNotice: "تم استلام رفض؛ لم تتأكد نتيجة الإيقاف. تحقّق من نشاط الجلسة.",
    unknownNotice: "نتيجة طلب الإيقاف هذا غير معروفة. تحقّق من نشاط الجلسة.",
    retryNotice: "النتيجة غير مؤكدة. تحقّق من النشاط قبل إعادة محاولة إيقاف هذه المهمة.",
    timeoutNotice: "لم يصل رد على طلب الإيقاف في الوقت المناسب — قد يحدث الإيقاف لاحقًا.",
    taskRefusedNotice: "تم استلام رفض؛ لم تتأكد نتيجة الإيقاف. تحقّق من نشاط الجلسة.",
    unauthenticatedNotice: 'رُفضت المصادقة (401): تسجيل الدخول مفقود أو منتهي الصلاحية. لم يتأكد أي إيقاف؛ سجّل الدخول مجددًا، ثم تحقّق من نشاط الجلسة.',
    forbiddenNotice: 'رُفض التفويض (403): لا يُسمح لهذا الحساب بإيقاف هذه الأدوات. لم يتأكد أي إيقاف؛ تحقّق من نشاط الجلسة.',
  },
  stopDialog: {
    title: "إيقاف أدوات هذه الجلسة",
    description: "لن يُرسَل شيء قبل أن تؤكّد. ألغِ تحديد ما يجب أن يستمر.",
    empty: "لا يوجد نشاط فردي في القائمة. يؤدي التأكيد إلى إيقاف جميع أدوات الجلسة، بما فيها التي تعمل في المقدّمة.",
    selected: "تم تحديد {selected} من {total}",
    quick: {
      label: "تحديد سريع",
      all: "الكل",
      none: "لا شيء",
      onlyOld: "القديمة فقط",
      onlyOldHint: "يلغي تحديد ما بدأ منذ أقل من {minutes} دقائق",
      keepBackground: "إبقاء المهام الخلفية",
      keepMonitors: "إبقاء المراقِبات",
      keepAgents: "إبقاء الوكلاء الفرعيين",
    },
    group: { agent: "الوكلاء الفرعيون", background: "المهام الخلفية", monitor: "المراقِبات", other: "أخرى" },
    age: { unknown: "المدة غير معروفة", lessThanMinute: "منذ أقل من دقيقة", minutes: "منذ {count} دقيقة", hours: "منذ {count} ساعة" },
    alreadyRequested: "سبق طلب إيقاف هذه المهمة.",
    foregroundWarning: "لا تُوقَف الأدوات العاملة في المقدّمة: ليس لها معرّف خاص. «الكل» وحده يوقفها.",
    untargetableWarning: "عناصر محددة لا يمكن إيقافها واحدًا واحدًا (وكلاء فرعيون، تشغيلات): {count}. تستمر ما لم يُحدَّد كل شيء.",
    confirmOne: "إيقاف {count} عنصر",
    confirmMany: "إيقاف {count} عنصر",
    cancel: "إلغاء",
    close: "إغلاق",
    resultsIntro: "النتيجة لكل عنصر. الإشارة لا تضمن توقف العملية.",
    results: "النتائج لكل عنصر",
  },
  agent: {
    subAgent: "وكيل فرعي",
    toolOne: "{count} أداة",
    toolMany: "{count} أدوات",
    running: "{count} قيد التشغيل",
    runningIndicator: "الوكيل قيد التشغيل..."
  },
  status: {
    spawning: "قيد البدء",
    running: "قيد التشغيل",
    verifying: "قيد التحقق",
    completed: "مكتمل",
    failed: "فشل",
    interrupted: "تمت المقاطعة"
  },
  banner: {
    elapsed: "المنقضي",
    cost: "التكلفة",
    ram: "الذاكرة RAM (المقيمة)",
    cpu: "وحدة المعالجة CPU",
    pidTitle: "PID {pid} · {threads} خيوط · {status}",
    viewAgent: "عرض محادثة هذا الوكيل",
    view: "عرض",
    interrupt: "مقاطعة هذا الوكيل",
    runTitle: "التشغيل {id}",
    runShort: "تشغيل {id}",
    wave: "الموجة {wave}",
    openDashboard: "فتح لوحة تحكم المشغّل الكاملة",
    dashboard: "لوحة التحكم",
    spawning: "جارٍ بدء الوكلاء…",
    noAgents: "لا يوجد وكلاء نشطون",
    title: "وضع الوكيل",
    activeOne: "{count} تشغيل نشط",
    activeMany: "{count} تشغيلات نشطة",
    cumulative: "المجموع التراكمي {cost}"
  },
  pill: {
    title: "وضع الوكيل",
    state: {
      idle: "خامل",
      ready: "جاهز",
      running: "قيد التشغيل",
      completed: "مكتمل"
    },
    workingOne: "وضع الوكيل — {count} وكيل يعمل",
    workingMany: "وضع الوكيل — {count} وكلاء يعملون",
    completedOne: "وضع الوكيل — اكتمل {count} تشغيل",
    completedMany: "وضع الوكيل — اكتملت {count} تشغيلات",
    ready: "وضع الوكيل — جاهز",
    streamingOne: "{count} تشغيل قيد البث حاليًا. يعرض الشريط أدناه الوكلاء في الوقت الفعلي.",
    streamingMany: "{count} تشغيلات قيد البث حاليًا. يعرض الشريط أدناه الوكلاء في الوقت الفعلي.",
    more: "+ {count} إضافي",
    readyNote: "توجد خطط مرتبطة بهذه المحادثة لكن لا شيء منها قيد البث حاليًا.",
    ranOne: "تم إطلاق {count} تشغيل من هذه المحادثة. لا شيء منها قيد البث حاليًا.",
    ranMany: "تم إطلاق {count} تشغيلات من هذه المحادثة. لا شيء منها قيد البث حاليًا.",
    openDashboard: "فتح لوحة تحكم المشغّل"
  },
  bg: {
    title: "نشاط في الخلفية",
    listAria: "أنشطة الخلفية",
    noWork: "مجرد إشعارات من المزود",
    noticeOne: "{count} إشعار من المزود",
    noticeMany: "{count} إشعارات من المزود",
    noticesAria: "إشعارات المزود — قياسات، لا عمل",
    summary: {
      running: "{count} قيد التشغيل",
      queued: "{count} في الانتظار",
      failed: "{count} فاشل",
      done: "{count} منجز",
      cancelled: "{count} ملغى",
      ended: "{count} منتهٍ"
    }
  },
  card: {
    showMore: "عرض المزيد",
    showLess: "عرض أقل",
    lineOne: "{count} سطر",
    lineMany: "{count} أسطر",
    earlierLineOne: "عرض {count} سطر سابق",
    earlierLineMany: "عرض {count} أسطر سابقة",
    progressOf: "تقدّم {title}",
    agents: "{settled}/{total} وكلاء",
    agentsOf: "وكلاء {title}",
    tokens: "{count} رمز",
    toolUseOne: "{count} استخدام للأداة",
    toolUseMany: "{count} استخدامات للأدوات",
    timeline: "الجدول الزمني",
    eventOne: "{count} حدث",
    eventMany: "{count} أحداث",
    eventsOf: "أحداث {title}",
    hiddenEventOne: "… {count} حدث سابق غير محفوظ",
    hiddenEventMany: "… {count} أحداث سابقة غير محفوظة",
    rawPayload: "البيانات الخام",
    parameters: "المعاملات",
    latestOutput: "أحدث مخرجات",
    output: "المخرجات",
    result: "النتيجة",
    watched: "المخرجات المراقبة",
    outputInFile: "ذهبت المخرجات إلى ملف المهمة (أعلاه)؛ المزود لا يرسلها إلى التدفق.",
    toolsAria: "الأدوات المستخدمة",
    kind: {
      workflow: "سير عمل",
      shell: "أمر في الخلفية",
      monitor: "مراقب",
      agent: "وكيل فرعي",
      message: "وكيل في الخلفية",
      notice: "إشعار المزود",
      generic: "نشاط في الخلفية"
    },
    status: {
      running: "قيد التشغيل",
      queued: "في الانتظار",
      done: "منجز",
      failed: "فشل",
      cancelled: "ملغى",
      ended: "منتهٍ"
    }
  },
  runs: {
    finished: "منتهٍ",
    view: "عرض التشغيل",
    stop: "إيقاف التشغيل",
    loading: "جارٍ تحميل عمليات التنفيذ…",
    noDetails: "لا توجد تفاصيل تنفيذ متاحة.",
    inProgressOne: "{count} تشغيل قيد التنفيذ",
    inProgressMany: "{count} تشغيلات قيد التنفيذ",
    completedOne: "اكتمل {count} تشغيل",
    completedMany: "اكتملت {count} تشغيلات",
    done: "{count} منجز"
  },
  work: {
    kind: {
      plan: "خطة",
      task: "مهمة"
    },
    steps: "الخطوة {done}/{total}",
    openPlan: "فتح الخطة {title}",
    openTask: "فتح المهمة {title}",
    plans: {
      one: "خطط: {count}",
      many: "خطط: {count}"
    },
    tasks: {
      one: "مهام: {count}",
      many: "مهام: {count}"
    },
    barAria: "قيد التنفيذ: {summary}",
    barAriaCurrent: "قيد التنفيذ: {summary} — المهمة الحالية: {title}"
  }
} satisfies Translation<'chatA-activity'>
