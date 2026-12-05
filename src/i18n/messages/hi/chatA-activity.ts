import type { Translation } from '../../catalog.ts'

export default {
  kindName: {
    run: "रन",
    workflow: "वर्कफ़्लो",
    agent: "एजेंट",
    shell: "शेल",
    monitor: "मॉनिटर"
  },
  kindCount: {
    run: {
      one: "{count} रन",
      many: "{count} रन"
    },
    workflow: {
      one: "{count} वर्कफ़्लो",
      many: "{count} वर्कफ़्लो"
    },
    agent: {
      one: "{count} एजेंट",
      many: "{count} एजेंट"
    },
    shell: {
      one: "{count} शेल",
      many: "{count} शेल"
    },
    monitor: {
      one: "{count} मॉनिटर",
      many: "{count} मॉनिटर"
    }
  },
  row: {
    progress: "{settled}/{total} एजेंट",
    stopping: "रोका जा रहा है…",
    stoppingTitle: "रोका जा रहा है…",
    stop: "रोकें",
    stopAria: "{title} को रोकें",
    stopRun: "इस रन को रोकें",
    show: "बातचीत में दिखाएँ",
    showAria: "{title} को बातचीत में दिखाएँ",
    openConversation: "उसकी बातचीत खोलें",
    openConversationAria: "{title} की बातचीत खोलें",
    dashboard: "रनर डैशबोर्ड खोलें",
    dashboardAria: "{title} का रनर डैशबोर्ड खोलें"
  },
  bar: {
    acknowledge: "मैंने यह कार्य जाँच लिया — अगला अनुरोध अनुमति दें",
    runningAria: "चल रहा है: {summary}",
    stoppedOne: "{count} प्रक्रिया के लिए संकेत स्वीकार हुआ। वह अभी भी चल सकती है।",
    stoppedMany: "{count} प्रक्रियाओं के लिए संकेत स्वीकार हुआ। वे अभी भी चल सकती हैं।",
    noPid: "इस कार्य के लिए किसी संकेत की पुष्टि नहीं हुई। परिणाम अज्ञात है; इसकी गतिविधि जाँचें।"
  },
  cancelAll: {
    open: "सत्र और उप-एजेंटों के टूल रोकें",
    explain: "इस सत्र के सभी उपकरण प्रोसेस को बाधा संकेत भेजा जाएगा, लेकिन टर्न चलता रहेगा। प्रोसेस संकेत अनदेखा कर सकते हैं या चलते रह सकते हैं। बाद में उनकी वास्तविक स्थिति जाँचें। उप-एजेंटों की उपकरण प्रक्रियाएँ भी प्रभावित हो सकती हैं यदि वे वंशज हों; कुछ चलती रह सकती हैं।",
    confirm: "सत्र और उप-एजेंटों के टूल को रुकावट संकेत भेजें",
    back: "वापस जाएँ",
    sending: "बाधा संकेत भेजा जा रहा है…",
    signalled: "एक स्वामी से उत्तर मिला। संकेत प्रक्रियाओं के रुकने की गारंटी नहीं देता; अन्य कार्रवाइयाँ अभी चल सकती हैं। सत्र की गतिविधि जाँचें।",
    capped: "एक स्वामी ने दर सीमा बताई। अन्य अभी भी कार्रवाई कर सकते हैं; पुनः प्रयास से पहले सत्र जाँचें।",
    uncertain: "परिणाम अज्ञात है। संकेत बाद में भी भेजा जा सकता है; फिर कोशिश करने से पहले सत्र जाँचें।",
    refused: "एक इंजन से अस्वीकृति मिली।",
    unsupported: "इस बातचीत में Project Orchestrator के माध्यम से बारी को बाधित किए बिना उपकरणों को रोकने की सुविधा उपलब्ध नहीं है। इससे मॉडल या प्रदाता की कोई अंतर्निहित सीमा सिद्ध नहीं होती। उत्तर रोकने से बारी बाधित होती है, लेकिन इससे सभी उपकरण प्रक्रियाओं के रुकने की पुष्टि नहीं होती।",
    ownerUnreachable: "स्वामी से संपर्क नहीं हुआ; रुकने की पुष्टि नहीं हुई। सत्र की गतिविधि जाँचें।",
    identityChanged: "कोई अनुरोध नहीं भेजा गया क्योंकि प्रमाणित पहचान सत्यापित नहीं हुई। सत्र जाँचें और आवश्यकता हो तो फिर साइन इन करें।",
    reset: "मैंने यह सत्र जाँच लिया है — दूसरा अनुरोध अनुमति दें",
  },
  cancel: {
    unsupportedNotice: "अस्वीकृति मिली; रुकने की स्थिति की पुष्टि नहीं हुई। सत्र की गतिविधि जाँचें।",
    unknownNotice: "इस रोकने के अनुरोध का परिणाम अज्ञात है। सत्र की गतिविधि जाँचें।",
    retryNotice: "परिणाम की पुष्टि नहीं हुई। इस कार्य को रोकने का पुनः प्रयास करने से पहले गतिविधि जाँचें।",
    timeoutNotice: "रोकने के अनुरोध का समय पर जवाब नहीं मिला — यह अब भी हो सकता है।",
    taskRefusedNotice: "अस्वीकृति मिली; रुकने की स्थिति की पुष्टि नहीं हुई। सत्र की गतिविधि जाँचें।",
    unauthenticatedNotice: 'प्रमाणीकरण अस्वीकृत (401): आपका साइन-इन मौजूद नहीं है या समाप्त हो गया है। रुकने की पुष्टि नहीं हुई; फिर से साइन इन करें, फिर सत्र की गतिविधि जाँचें।',
    forbiddenNotice: 'प्राधिकरण अस्वीकृत (403): इस खाते को ये टूल रोकने की अनुमति नहीं है। रुकने की पुष्टि नहीं हुई; सत्र की गतिविधि जाँचें।',
  },
  stopDialog: {
    title: "इस सत्र के टूल रोकें",
    description: "आपकी पुष्टि से पहले कुछ भी नहीं भेजा जाता। जो चलता रहना चाहिए उसका चिह्न हटा दें।",
    empty: "सूची में कोई अलग गतिविधि नहीं है। पुष्टि करने पर सत्र के सभी टूल रुक जाएँगे, अग्रभूमि वाले भी।",
    selected: "{total} में से {selected} चुने गए",
    quick: {
      label: "त्वरित चयन",
      all: "सभी",
      none: "कोई नहीं",
      onlyOld: "केवल पुराने",
      onlyOldHint: "जो {minutes} मिनट से कम पहले शुरू हुआ उसका चिह्न हटाता है",
      keepBackground: "बैकग्राउंड कार्य रखें",
      keepMonitors: "मॉनिटर रखें",
      keepAgents: "सब-एजेंट रखें",
    },
    group: { agent: "सब-एजेंट", background: "बैकग्राउंड कार्य", monitor: "मॉनिटर", other: "अन्य" },
    age: { unknown: "अवधि अज्ञात", lessThanMinute: "1 मिनट से कम से", minutes: "{count} मिनट से", hours: "{count} घंटे से" },
    alreadyRequested: "इस कार्य को रोकने का अनुरोध पहले ही किया जा चुका है।",
    foregroundWarning: "अग्रभूमि वाले टूल नहीं रोके जाते: उनकी कोई अलग पहचान नहीं होती। उन्हें केवल “सभी” रोकता है।",
    untargetableWarning: "चिह्नित वे आइटम जिन्हें एक-एक करके नहीं रोका जा सकता (सब-एजेंट, रन): {count}। सब कुछ चिह्नित न हो तो वे चलते रहेंगे।",
    confirmOne: "{count} आइटम रोकें",
    confirmMany: "{count} आइटम रोकें",
    cancel: "रद्द करें",
    close: "बंद करें",
    resultsIntro: "हर आइटम का परिणाम। सिग्नल से यह तय नहीं होता कि प्रक्रिया रुक गई।",
    results: "आइटम के अनुसार परिणाम",
  },
  agent: {
    subAgent: "सब-एजेंट",
    toolOne: "{count} टूल",
    toolMany: "{count} टूल",
    running: "{count} चल रहे हैं",
    runningIndicator: "एजेंट चल रहा है..."
  },
  status: {
    spawning: "शुरू हो रहा है",
    running: "चल रहा है",
    verifying: "सत्यापित हो रहा है",
    completed: "पूर्ण",
    failed: "विफल",
    interrupted: "बाधित"
  },
  banner: {
    elapsed: "बीता समय",
    cost: "लागत",
    ram: "RAM (रेज़िडेंट)",
    cpu: "CPU",
    pidTitle: "PID {pid} · {threads} थ्रेड · {status}",
    viewAgent: "इस एजेंट की बातचीत देखें",
    view: "देखें",
    interrupt: "इस एजेंट को बाधित करें",
    runTitle: "रन {id}",
    runShort: "रन {id}",
    wave: "वेव {wave}",
    openDashboard: "पूरा रनर डैशबोर्ड खोलें",
    dashboard: "डैशबोर्ड",
    spawning: "एजेंट शुरू हो रहे हैं…",
    noAgents: "कोई सक्रिय एजेंट नहीं",
    title: "एजेंटिक मोड",
    activeOne: "{count} रन सक्रिय",
    activeMany: "{count} रन सक्रिय",
    cumulative: "कुल {cost}"
  },
  pill: {
    title: "एजेंटिक मोड",
    state: {
      idle: "निष्क्रिय",
      ready: "तैयार",
      running: "चल रहा है",
      completed: "पूर्ण"
    },
    workingOne: "एजेंटिक मोड — {count} एजेंट काम कर रहा है",
    workingMany: "एजेंटिक मोड — {count} एजेंट काम कर रहे हैं",
    completedOne: "एजेंटिक मोड — {count} रन पूरा हुआ",
    completedMany: "एजेंटिक मोड — {count} रन पूरे हुए",
    ready: "एजेंटिक मोड — तैयार",
    streamingOne: "अभी {count} रन स्ट्रीम हो रहा है। नीचे का बैनर एजेंटों को रीयल टाइम में दिखाता है।",
    streamingMany: "अभी {count} रन स्ट्रीम हो रहे हैं। नीचे का बैनर एजेंटों को रीयल टाइम में दिखाता है।",
    more: "+ {count} और",
    readyNote: "इस चैट से जुड़े प्लान हैं, पर अभी कोई स्ट्रीम नहीं हो रहा।",
    ranOne: "इस चैट से {count} रन चलाया गया। अभी कोई स्ट्रीम नहीं हो रहा।",
    ranMany: "इस चैट से {count} रन चलाए गए। अभी कोई स्ट्रीम नहीं हो रहा।",
    openDashboard: "रनर डैशबोर्ड खोलें"
  },
  bg: {
    title: "बैकग्राउंड गतिविधि",
    listAria: "बैकग्राउंड गतिविधियाँ",
    noWork: "केवल प्रदाता की सूचनाएँ",
    noticeOne: "{count} प्रदाता सूचना",
    noticeMany: "{count} प्रदाता सूचनाएँ",
    noticesAria: "प्रदाता सूचनाएँ — टेलीमेट्री, कोई कार्य नहीं",
    summary: {
      running: "{count} चल रहे हैं",
      queued: "{count} कतार में",
      failed: "{count} विफल",
      done: "{count} पूर्ण",
      cancelled: "{count} रद्द",
      ended: "{count} समाप्त"
    }
  },
  card: {
    showMore: "और दिखाएँ",
    showLess: "कम दिखाएँ",
    lineOne: "{count} पंक्ति",
    lineMany: "{count} पंक्तियाँ",
    earlierLineOne: "{count} पिछली पंक्ति दिखाएँ",
    earlierLineMany: "{count} पिछली पंक्तियाँ दिखाएँ",
    progressOf: "{title} की प्रगति",
    agents: "{settled}/{total} एजेंट",
    agentsOf: "{title} के एजेंट",
    tokens: "{count} टोकन",
    toolUseOne: "{count} टूल उपयोग",
    toolUseMany: "{count} टूल उपयोग",
    timeline: "टाइमलाइन",
    eventOne: "{count} इवेंट",
    eventMany: "{count} इवेंट",
    eventsOf: "{title} के इवेंट",
    hiddenEventOne: "… {count} पिछला इवेंट सहेजा नहीं गया",
    hiddenEventMany: "… {count} पिछले इवेंट सहेजे नहीं गए",
    rawPayload: "रॉ पेलोड",
    parameters: "पैरामीटर",
    latestOutput: "नवीनतम आउटपुट",
    output: "आउटपुट",
    result: "परिणाम",
    watched: "निगरानी किया गया आउटपुट",
    outputInFile: "आउटपुट कार्य की फ़ाइल में गया (ऊपर); प्रदाता उसे स्ट्रीम में नहीं भेजता।",
    toolsAria: "कॉल किए गए उपकरण",
    kind: {
      workflow: "वर्कफ़्लो",
      shell: "बैकग्राउंड कमांड",
      monitor: "मॉनिटर",
      agent: "सब-एजेंट",
      message: "पृष्ठभूमि एजेंट",
      notice: "प्रदाता सूचना",
      generic: "बैकग्राउंड गतिविधि"
    },
    status: {
      running: "चल रहा है",
      queued: "कतार में",
      done: "पूर्ण",
      failed: "विफल",
      cancelled: "रद्द",
      ended: "समाप्त"
    }
  },
  runs: {
    finished: "समाप्त",
    view: "रन देखें",
    stop: "रन रोकें",
    loading: "निष्पादन लोड हो रहे हैं…",
    noDetails: "निष्पादन का कोई विवरण उपलब्ध नहीं है।",
    inProgressOne: "{count} रन जारी है",
    inProgressMany: "{count} रन जारी हैं",
    completedOne: "{count} रन पूरा हुआ",
    completedMany: "{count} रन पूरे हुए",
    done: "{count} पूर्ण"
  },
  work: {
    kind: {
      plan: "योजना",
      task: "कार्य"
    },
    steps: "चरण {done}/{total}",
    openPlan: "योजना {title} खोलें",
    openTask: "कार्य {title} खोलें",
    plans: {
      one: "{count} योजना",
      many: "{count} योजनाएँ"
    },
    tasks: {
      one: "{count} कार्य",
      many: "{count} कार्य"
    },
    barAria: "प्रगति में: {summary}",
    barAriaCurrent: "प्रगति में: {summary} — वर्तमान कार्य: {title}"
  }
} satisfies Translation<'chatA-activity'>
