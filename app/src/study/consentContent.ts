/**
 * E-consent content (Ch.III E "Electronic informed consent", Ch.III J).
 * Bump CONSENT_VERSION whenever the text changes -- the version is stored
 * with each consent record and printed on the executed-consent PDF.
 *
 * NOTE: this text is drafted from the thesis proposal (CICSREC2026-SR32 v2).
 * The ethics-board-approved informed consent form is the authority -- paste
 * its final wording here before the pilot study.
 */

export const CONSENT_VERSION = "CICSREC2026-SR32 consent v3 (28 Nov 2026, participant-chosen version)";
export const SUPPORT_EMAIL = "luisjaygalvez@gmail.com";

/** Ch.III H "Medication reminder disclaimer" -- verbatim. Shown during onboarding and on the Settings screen. */
export const MEDICATION_DISCLAIMER =
  "This application is a medication reminder tool for research purposes only. It is not a substitute for professional medical advice, diagnosis, or treatment, and it does not replace the instructions of your physician or pharmacist. Do not change, skip, or delay any medication based on this application without consulting your healthcare provider.";

export interface ConsentSection {
  heading: string;
  body: string;
}

export const CONSENT_SECTIONS: ConsentSection[] = [
  {
    heading: "Study title",
    body: "Enhancing Medication Adherence in Adult Users Through a Context-Aware, Sensor-Driven Reminder System. Researchers: Abejero, Fredryk Lloyd R.; Galvez, Luis Jay; Inocencio, Sheiyn Aldrei. Adviser: Ramos, Michelle C. Department of Computer Science, University of Santo Tomas.",
  },
  {
    heading: "Purpose of the study",
    body: "We are testing whether medication reminders that adapt to your situation help adults take their daily maintenance medicines more consistently than reminders sent at fixed times. There are two versions of this app: the adaptive version and the fixed-time version. After reading this form, you will choose which version to use. You will use that one version only, for 14 days.",
  },
  {
    heading: "What the app collects",
    body: "Both versions record when each reminder is shown and whether you tap \"I took it\" or \"Not now\". In the adaptive version only, the app also collects your phone's location (GPS) and motion (accelerometer) in the background, about every 5 minutes, to decide when to show a reminder. The fixed-time version does not collect location or motion data and does not ask for those permissions.",
  },
  {
    heading: "Medicine reminders and possible delay",
    body: "Reminders for medicines that must be taken with food, before a meal, on an empty stomach, or apart from other medicines are always shown at the scheduled time. In the adaptive version, reminders for timing-flexible medicines may be delayed by up to 30 minutes while you appear busy (for example, moving or away from home). If no suitable moment is found, the reminder is shown at the end of the 30 minutes. The delay limits were reviewed by a licensed physician.",
  },
  {
    heading: "How your data is used and protected",
    body: "Your records are identified by an anonymous participant code, not your name. Your name appears only on this consent record. Location data is stored at reduced precision. Data is stored in a secured Firebase database that only the researchers can access. Raw GPS and motion data are deleted within 30 days after the final thesis defense. De-identified reminder logs, questionnaire answers, and consent records are kept for 3 years after the study ends and then permanently deleted.",
  },
  {
    heading: "Costs and risks",
    body: "Participation is free, and there is no compensation or data allowance. The app uses your own phone and internet connection. The adaptive version uses an estimated 1–5 MB of mobile data and 3–10% of battery per day. The fixed-time version uses only a small amount of data to sync reminder logs. Possible risks are privacy risk from location collection, notification fatigue, and, in the adaptive version, a reminder for a timing-flexible medicine arriving up to 30 minutes late.",
  },
  {
    heading: "Your right to withdraw",
    body: `Taking part is voluntary. You may leave the study at any time without penalty through Settings > "Withdraw from Study", or by e-mailing ${SUPPORT_EMAIL}. Withdrawing stops all study reminders and background sensing, and your study data is deleted within 30 days. Withdrawing has no effect on your access to medication.`,
  },
  {
    heading: "Role of the researchers",
    body: "The researchers are students acting in a technical and academic capacity, not clinicians. This app is a research prototype. It does not give clinical advice, diagnosis, or prescribing guidance. Keep following the instructions of your physician or pharmacist.",
  },
];

export interface ComprehensionQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  correctIndex: number;
  /** Shown when the participant answers incorrectly, before the question is asked again. */
  explanation: string;
}

/**
 * The five comprehension-check questions (Ch.III E, Appendix A of the consent
 * form). Written in plain, everyday language for participants who are not
 * technical. Each still covers its required topic.
 */
export const COMPREHENSION_QUESTIONS: ComprehensionQuestion[] = [
  {
    id: "tracking",
    topic: "Location and movement",
    question: "Your app might check where you are and whether you are walking or sitting still. Why would it do that?",
    options: [
      "To choose a good moment to remind you",
      "To share your location with other people",
      "To count how much you exercise",
    ],
    correctIndex: 0,
    explanation: "Depending on your group, your app may check where you are and whether you are moving, only to choose a good moment to remind you. Only the researchers can see this information, and it is not shared with anyone else. If you are in the other group, your app will not check this at all and will just remind you at the times you set.",
  },
  {
    id: "delay",
    topic: "Reminder timing",
    question: "For some medicines, the app may wait for a better moment before reminding you. What is the longest it will wait?",
    options: ["It never waits", "Up to 30 minutes", "Up to 3 hours"],
    correctIndex: 1,
    explanation: "The app waits at most 30 minutes, and only for some medicines. Medicines that must be taken with food, before a meal, or on an empty stomach are always reminded right on time.",
  },
  {
    id: "data-use",
    topic: "Your information",
    question: "How will the researchers know which records are yours?",
    options: ["By your full name", "By a code number, not your name", "By your phone number"],
    correctIndex: 1,
    explanation: "Your records are marked with a code number instead of your name. Your name is only written on this agreement form.",
  },
  {
    id: "withdrawal",
    topic: "Leaving the study",
    question: "Can you stop being part of the study before the 14 days are over?",
    options: ["No, I must finish all 14 days", "Yes, anytime, and nothing bad will happen", "Only if a doctor says so"],
    correctIndex: 1,
    explanation: "You can leave anytime. Just open Settings and tap \"Withdraw from Study\", or e-mail the researchers. Nothing bad will happen.",
  },
  {
    id: "non-clinical",
    topic: "Not medical advice",
    question: "Can this app replace what your doctor tells you?",
    options: ["Yes, I can follow the app instead of my doctor", "No, it only reminds me. I still follow my doctor or pharmacist"],
    correctIndex: 1,
    explanation: "The app only reminds you to take your medicine. It is not medical advice, and the researchers are students, not doctors. Always follow your doctor or pharmacist.",
  },
];
