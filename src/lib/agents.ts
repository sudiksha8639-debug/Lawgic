export type SupportedLanguage = 'en' | 'hi' | 'hinglish'

export type CaseIntake = {
  userNarrative: string
  language: SupportedLanguage
  locationHint?: string
}

export type AgentStepId =
  | 'intake'
  | 'issue_classifier'
  | 'rights_mapper'
  | 'questions'
  | 'draft_complaint'
  | 'action_plan'

export type AgentStepResult = {
  step: AgentStepId
  title: string
  summary: string
  output: Record<string, unknown>
}

function clampText(s: string, max = 1200) {
  const v = (s ?? '').trim()
  return v.length > max ? `${v.slice(0, max)}…` : v
}

function guessCategory(narrative: string) {
  const t = narrative.toLowerCase()
  if (/(whatsapp|instagram|dm|message|chat|stalker|stalk|blackmail|threat)/.test(t))
    return 'online harassment / threats'
  if (/(landlord|rent|deposit|owner|tenant|evict)/.test(t)) return 'housing / rent dispute'
  if (/(work|salary|boss|office|termination|harass at work)/.test(t))
    return 'workplace issue'
  if (/(scam|fraud|upi|bank|otp|payment|refund)/.test(t)) return 'financial fraud / scam'
  if (/(assault|hit|beat|violence|fight|injury)/.test(t)) return 'physical violence'
  if (/(dowry|domestic|husband|wife|in-laws)/.test(t)) return 'domestic violence'
  return 'general legal guidance'
}

function localize(lang: SupportedLanguage, en: string, hi: string, hinglish: string) {
  if (lang === 'hi') return hi
  if (lang === 'hinglish') return hinglish
  return en
}

export async function runMultiAgentPipeline(intake: CaseIntake) {
  const narrative = clampText(intake.userNarrative)
  const category = guessCategory(narrative)
  const location = intake.locationHint?.trim() || undefined

  const results: AgentStepResult[] = []

  results.push({
    step: 'intake',
    title: localize(
      intake.language,
      'Situation understanding',
      'स्थिति की समझ',
      'Situation samajhna',
    ),
    summary: localize(
      intake.language,
      'We captured your situation as a structured case note.',
      'हमने आपकी स्थिति को एक संरचित केस-नोट में बदला।',
      'Aapki situation ko structured case-note mein convert kiya.',
    ),
    output: {
      narrative,
      category_guess: category,
      location_hint: location ?? null,
    },
  })

  results.push({
    step: 'issue_classifier',
    title: localize(intake.language, 'Issue classifier', 'मामले की श्रेणी', 'Issue classifier'),
    summary: localize(
      intake.language,
      `Likely category: ${category}.`,
      `संभावित श्रेणी: ${category}.`,
      `Likely category: ${category}.`,
    ),
    output: {
      category,
      confidence: 0.74,
      signals: {
        keywords: narrative
          .toLowerCase()
          .split(/[^a-z0-9\u0900-\u097f]+/i)
          .filter(Boolean)
          .slice(0, 12),
      },
    },
  })

  results.push({
    step: 'rights_mapper',
    title: localize(
      intake.language,
      'Rights & options',
      'अधिकार और विकल्प',
      'Rights & options',
    ),
    summary: localize(
      intake.language,
      'Mapped high-level rights and immediate options (prototype mock).',
      'उच्च-स्तरीय अधिकार और त्वरित विकल्प (प्रोटोटाइप डेमो)।',
      'High-level rights + immediate options (prototype demo).',
    ),
    output: {
      rights_overview: [
        localize(
          intake.language,
          'Right to file a complaint and receive an acknowledgement.',
          'शिकायत दर्ज करने और रसीद/स्वीकृति पाने का अधिकार।',
          'Complaint file karne aur acknowledgement paane ka right.',
        ),
        localize(
          intake.language,
          'Right to legal aid in eligible cases.',
          'योग्य मामलों में कानूनी सहायता (Legal Aid) का अधिकार।',
          'Eligible cases mein legal aid ka right.',
        ),
      ],
      cautions: [
        localize(
          intake.language,
          'This is a demo; verify with a qualified advocate before submitting.',
          'यह डेमो है; जमा करने से पहले वकील से सत्यापित करें।',
          'Ye demo hai; submit karne se pehle advocate se verify karein.',
        ),
      ],
    },
  })

  results.push({
    step: 'questions',
    title: localize(intake.language, 'Clarifying questions', 'स्पष्ट करने वाले प्रश्न', 'Questions'),
    summary: localize(
      intake.language,
      'A short checklist to reduce back-and-forth and preserve context.',
      'आगे-पीछे की बातचीत कम करने के लिए छोटा चेकलिस्ट।',
      'Back-and-forth kam karne ke liye short checklist.',
    ),
    output: {
      checklist: [
        localize(
          intake.language,
          'When did it start? (date/time range)',
          'यह कब शुरू हुआ? (तारीख/समय)',
          'Kab start hua? (date/time range)',
        ),
        localize(
          intake.language,
          'Who is involved? (names/handles if online)',
          'कौन शामिल है? (नाम/हैंडल)',
          'Kaun involved hai? (names/handles)',
        ),
        localize(
          intake.language,
          'What evidence do you have? (screenshots, calls, photos, receipts)',
          'क्या सबूत हैं? (स्क्रीनशॉट, कॉल, फोटो, रसीद)',
          'Kya evidence hai? (screenshots/calls/photos/receipts)',
        ),
      ],
    },
  })

  results.push({
    step: 'draft_complaint',
    title: localize(
      intake.language,
      'Complaint draft',
      'शिकायत का मसौदा',
      'Complaint draft',
    ),
    summary: localize(
      intake.language,
      'Generated a structured complaint draft you can edit.',
      'एक संरचित शिकायत मसौदा तैयार किया (आप संपादित कर सकते हैं)।',
      'Structured complaint draft banaya (aap edit kar sakte ho).',
    ),
    output: {
      format: 'plain_text',
      draft: [
        'To,',
        'The Station House Officer (SHO)',
        location ? `Police Station: ${location}` : 'Police Station: __________________',
        '',
        `Subject: Complaint regarding ${category}`,
        '',
        'Respected Sir/Madam,',
        '',
        `I would like to report the following issue: ${narrative}`,
        '',
        'I request you to kindly register my complaint and take necessary action as per law.',
        '',
        'Sincerely,',
        'Name: __________________',
        'Phone: __________________',
        'Address: __________________',
        'Date: __________________',
      ].join('\n'),
    },
  })

  results.push({
    step: 'action_plan',
    title: localize(
      intake.language,
      'Next actions (60 seconds)',
      'अगले कदम (60 सेकंड)',
      'Next actions (60 sec)',
    ),
    summary: localize(
      intake.language,
      'Turn awareness into action with hyperlocal links and a shareable packet.',
      'जानकारी को कार्रवाई में बदलें: नज़दीकी सहायता और साझा करने योग्य पैकेट।',
      'Awareness ko action mein badlo: nearby help + shareable packet.',
    ),
    output: {
      actions: [
        localize(
          intake.language,
          'Open nearest police station on maps.',
          'मैप पर नज़दीकी पुलिस स्टेशन खोलें।',
          'Nearest police station maps pe kholen.',
        ),
        localize(
          intake.language,
          'Attach evidence packet and submit to legal aid/advocate.',
          'एविडेंस पैकेट जोड़ें और लीगल एड/वकील को दें।',
          'Evidence packet attach karke legal aid/advocate ko dein.',
        ),
        localize(
          intake.language,
          'Save the complaint draft as PDF or copy to email/WhatsApp.',
          'शिकायत मसौदे को PDF में सेव करें या ईमेल/व्हाट्सएप पर भेजें।',
          'Complaint draft PDF mein save karein ya WhatsApp/email pe bhejein.',
        ),
      ],
    },
  })

  // Small delay to make the pipeline feel real
  await new Promise((r) => setTimeout(r, 450))
  return results
}

