export type Locale = 'en' | 'bn';

export interface CopyDict {
  brandTitle: string;
  brandSubtitle: string;
  sandboxBadge: string;
  sandboxDesc: string;
  switchThemeLight: string;
  switchThemeDark: string;
  tabOverview: string;
  tabVerification: string;
  tabEstimates: string;
  tabScopeGuard: string;
  tabErq: string;
  telemetryEscrowHeld: string;
  telemetryGrossMargin: string;
  telemetryPolicyGate: string;
  telemetryBuyerFee: string;
  dualRailTitle: string;
  dualRailSubtitle: string;
  bdRailLabel: string;
  globalRailLabel: string;
  zeroBuyerFeeRule: string;
  activityRailTitle: string;
  activityRailSubtitle: string;
  noCotNotice: string;
  evidenceSheetTitle: string;
  evidenceSheetSubtitle: string;
  ackRequired: string;
  releaseFunds: string;
  cancel: string;
  override: string;
  dispute: string;
  estimatesTitle: string;
  estimatesSubtitle: string;
  createDraft: string;
  noDeleteRule: string;
  scopeGuardTitle: string;
  scopeGuardSubtitle: string;
  checkScope: string;
  draftChangeOrder: string;
  erqTitle: string;
  erqSubtitle: string;
  downloadJson: string;
  printPack: string;
  copyHash: string;
  openFullEstimates: string;
}

const en: CopyDict = {
  brandTitle: 'ScopeLedger OS',
  brandSubtitle: 'AI-native milestone verification, dual-rail escrow & FX proof packs',
  sandboxBadge: 'SANDBOX MODE',
  sandboxDesc: 'Simulated ledgers and deterministic policy evaluation. Zero real funds move.',
  switchThemeLight: 'Light mode',
  switchThemeDark: 'Dark mode',
  tabOverview: 'Overview',
  tabVerification: 'Evidence & HITL',
  tabEstimates: 'Estimates',
  tabScopeGuard: 'Scope Guard',
  tabErq: 'ERQ Proof Pack',
  telemetryEscrowHeld: 'Escrow Held',
  telemetryGrossMargin: 'Delivery Margin',
  telemetryPolicyGate: 'Policy Gate',
  telemetryBuyerFee: 'BD Buyer Fee',
  dualRailTitle: 'Dual-Rail Escrow Inspector',
  dualRailSubtitle: 'Deterministic fee routing per payment rail and regulatory jurisdiction',
  bdRailLabel: 'BD_PSO_TCSA (Local Rail)',
  globalRailLabel: 'STRIPE_CONNECT (Global Rail)',
  zeroBuyerFeeRule: 'Mandatory $0 buyer fee enforced by BD_PSO_TCSA policy check',
  activityRailTitle: 'Live Agent Activity Rail',
  activityRailSubtitle: 'Structured execution trace — verifiable steps only',
  noCotNotice: 'Private chain-of-thought hidden by design',
  evidenceSheetTitle: 'Strategic-Friction Approval Sheet',
  evidenceSheetSubtitle: 'Review verbatim SOW clauses and deliverable evidence before fund release',
  ackRequired: 'Acknowledge all discrepancies to unlock Release',
  releaseFunds: 'Approve & Release Milestone',
  cancel: 'Cancel',
  override: 'Manual Override',
  dispute: 'Raise Dispute',
  estimatesTitle: 'Account Estimates & Line Items',
  estimatesSubtitle: 'Minor-unit integer ledger · draft → sent → accepted | rejected',
  createDraft: 'New Draft Estimate',
  noDeleteRule: 'Hard deletes disabled — audit trail immutable',
  scopeGuardTitle: 'Scope Guard (SOW-RAG)',
  scopeGuardSubtitle: 'Untrusted-data delimited scope-creep checker citing verbatim SOW clauses',
  checkScope: 'Analyze Request vs SOW',
  draftChangeOrder: 'Draft Change Order',
  erqTitle: 'Bangladesh Bank FEPD-1 ERQ Proof Pack',
  erqSubtitle: 'July 2026 Circular No. 22 · 50% USD ERQ Retention / 50% BDT Conversion',
  downloadJson: 'Download JSON',
  printPack: 'Print Proof Pack',
  copyHash: 'Copy SHA-256',
  openFullEstimates: 'Open account estimates page',
};

const bn: CopyDict = {
  brandTitle: 'স্কোপলেজার ওএস',
  brandSubtitle: 'এআই-নির্ভর মাইলস্টোন যাচাই, ডুয়েল-রেইল এসক্রো ও এফএক্স প্রুফ প্যাক',
  sandboxBadge: 'স্যান্ডবক্স মোড',
  sandboxDesc: 'সিমুলেটেড লেজার ও নির্ধারক নীতি যাচাই। কোনো আসল অর্থ স্থানান্তর হয় না।',
  switchThemeLight: 'লাইট মোড',
  switchThemeDark: 'ডার্ক মোড',
  tabOverview: 'সারসংক্ষেপ',
  tabVerification: 'প্রমাণ ও অনুমোদন',
  tabEstimates: 'এস্টিমেটস',
  tabScopeGuard: 'স্কোপ গার্ড',
  tabErq: 'ইআরকিউ প্রুফ প্যাক',
  telemetryEscrowHeld: 'সংরক্ষিত এসক্রো',
  telemetryGrossMargin: 'ডেলিভারি মার্জিন',
  telemetryPolicyGate: 'পলিসি গেট',
  telemetryBuyerFee: 'বিডি বায়ার ফি',
  dualRailTitle: 'ডুয়েল-রেইল এসক্রো ইন্সপেক্টর',
  dualRailSubtitle: 'পেমেন্ট রেইল ও নিয়ন্ত্রক বিধি অনুযায়ী নির্ধারক ফি হিসাব',
  bdRailLabel: 'BD_PSO_TCSA (স্থানীয় রেইল)',
  globalRailLabel: 'STRIPE_CONNECT (বৈশ্বিক রেইল)',
  zeroBuyerFeeRule: 'BD_PSO_TCSA নীতিমালায় ক্রেতার ফি বাধ্যতামূলকভাবে $0',
  activityRailTitle: 'লাইভ এজেন্ট অ্যাক্টিভিটি রেইল',
  activityRailSubtitle: 'কাঠামোবদ্ধ সম্পাদন লগ — কেবল যাচাইযোগ্য ধাপসমূহ',
  noCotNotice: 'নিরাপত্তার জন্য ব্যক্তিগত চেইন-অব-থট গোপন রাখা হয়েছে',
  evidenceSheetTitle: 'কৌশলগত যাচাই অনুমোদন শিট',
  evidenceSheetSubtitle: 'অর্থ ছাড়ের আগে SOW ধারা ও ডেলিভারেবল প্রমাণ সরাসরি যাচাই করুন',
  ackRequired: 'অর্থ ছাড় সক্রিয় করতে সব অসঙ্গতি স্বীকার করুন',
  releaseFunds: 'অনুমোদন ও মাইলস্টোন ছাড়',
  cancel: 'বাতিল',
  override: 'ম্যানুয়াল ওভাররাইড',
  dispute: 'বিতর্ক দায়ের করুন',
  estimatesTitle: 'অ্যাকাউন্ট এস্টিমেট ও লাইন আইটেম',
  estimatesSubtitle: 'মাইনর-ইউনিট পূর্ণসংখ্যার হিসাব · draft → sent → accepted | rejected',
  createDraft: 'নতুন ড্রাফট এস্টিমেট',
  noDeleteRule: 'হার্ড ডিলিট নিষ্ক্রিয় — অডিট ট্রেইল অপরিবর্তনীয়',
  scopeGuardTitle: 'স্কোপ গার্ড (SOW-RAG)',
  scopeGuardSubtitle: 'হুবহু SOW ধারা উদ্ধৃত করে স্কোপ-ক্রিপ যাচাইকারী',
  checkScope: 'অনুরোধ ও SOW তুলনা করুন',
  draftChangeOrder: 'চেঞ্জ অর্ডার ড্রাফট করুন',
  erqTitle: 'বাংলাদেশ ব্যাংক FEPD-1 ইআরকিউ প্রুফ প্যাক',
  erqSubtitle: 'জুলাই ২০২৬ সার্কুলার নং ২২ · ৫০% USD ERQ / ৫০% BDT রূপান্তর',
  downloadJson: 'JSON ডাউনলোড',
  printPack: 'প্রুফ প্যাক প্রিন্ট',
  copyHash: 'SHA-256 কপি',
  openFullEstimates: 'অ্যাকাউন্ট এস্টিমেট পেজে যান',
};

export function getCopy(locale: Locale): CopyDict {
  return locale === 'bn' ? bn : en;
}
