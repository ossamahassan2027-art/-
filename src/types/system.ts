export type ScreenId =
  | 'dashboard'
  | 'children'
  | 'assessments'
  | 'plans'
  | 'sessions'
  | 'finance'
  | 'library'
  | 'referrals'
  | 'training'
  | 'inpatient'
  | 'staff'
  | 'reports'
  | 'notifications_center'
  | 'attendance'
  | 'settings';

export type TableName =
  | 'children'
  | 'parents'
  | 'specialists'
  | 'employees'
  | 'referring_doctors'
  | 'entities'
  | 'services'
  | 'subscriptions'
  | 'packages'
  | 'assessments'
  | 'goals'
  | 'activity_bank'
  | 'plans'
  | 'appointments'
  | 'sessions'
  | 'payments'
  | 'program_library'
  | 'test_library'
  | 'reports'
  | 'notifications'
  | 'courses_trainees';

export type WeekDayId =
  | 'saturday'
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday';

export type FontSizeOption = 'small' | 'medium' | 'large';
export type SessionDurationOption = 30 | 45 | 60;
export type NotificationRecipientMode = 'parent_only' | 'parent_and_specialist';
export type NotificationSendTiming =
  | 'before_24h'
  | 'before_2h'
  | 'daily_fixed'
  | 'weekly_fixed';

export interface PaymentMethodItem {
  id: string;
  label: string;
  enabled: boolean;
}

export interface NotificationToggles {
  welcome: boolean;
  appointmentReminder: boolean;
  weeklyReport: boolean;
  paymentNotice: boolean;
  sessionChange: boolean;
}

export interface AutoAlertToggles {
  tomorrowSession: boolean;
  cancelledSession: boolean;
  overdueInstallment: boolean;
  readyReport: boolean;
  childBirthday: boolean;
  lowPackage: boolean;
  inactive14Days: boolean;
  subscriptionEnded: boolean;
  planExpiring7Days?: boolean;
  certificateExpiring30Days?: boolean;
}

export type UserRoleId = 'manager' | 'specialist' | 'reception' | 'parent';

export interface RolePermissionConfig {
  canViewAllChildren: boolean;
  canEditChildren: boolean;
  canViewFinance: boolean;
  canEditFinance: boolean;
  canViewMedicalReports: boolean;
  canEditMedicalReports: boolean;
  canViewAttendance: boolean;
  canEditAttendance: boolean;
  canEditSettings: boolean;
}

export type RolePermissionsMap = Record<UserRoleId, RolePermissionConfig>;

export interface CustomWhatsappTemplate {
  id: string;
  title: string;
  text: string;
}

export interface SystemSettings {
  // هوية المشروع
  centerName: string;
  logoDataUrl: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  primaryColor: string;
  secondaryColor: string;
  systemLanguage: 'ar';
  reportIncludeHijri: boolean;
  currency: string;

  // مواعيد العمل والتشغيل
  workStart: string;
  workEnd: string;
  workingDays: WeekDayId[];
  offDays: WeekDayId[];
  defaultSessionDuration: SessionDurationOption;
  paymentMethods: PaymentMethodItem[];
  fontSize: FontSizeOption;

  // الرسائل والإشعارات
  notificationToggles: NotificationToggles;
  autoAlertToggles?: AutoAlertToggles;
  weeklyAutoSendDay?: WeekDayId;
  welcomeMessage: string;
  appointmentReminderMessage: string;
  weeklyReportMessage: string;
  birthdayMessage?: string;
  absenceMessage?: string;
  rescheduleMessage?: string;
  installmentReminderMessage?: string;
  goalAchievedMessage?: string;
  customWhatsappTemplates?: CustomWhatsappTemplate[];
  recipientMode: NotificationRecipientMode;
  sendTiming: NotificationSendTiming;
  sendClockTime: string;

  // صلاحيات وجدولة وتلقائية إضافية
  activeUserRole?: UserRoleId;
  activeActorName?: string;
  rolePermissions?: RolePermissionsMap;
  autoBackupEnabled?: boolean;
  autoBackupTime?: string; // HH:mm e.g. 23:00
  monthlyAutoReportEnabled?: boolean;
  monthlyAutoReportDay?: number; // 1..28
}

export type CustomFieldType = 'text' | 'number' | 'date' | 'select' | 'image';
export type CustomFieldScope = 'all_children' | 'single_child';

export interface CustomFieldDefinition {
  id: string;
  screenId: ScreenId;
  tabId: string;
  label: string;
  type: CustomFieldType;
  options?: string[];
  scope: CustomFieldScope;
  targetChildCode?: string;
  createdAt: string;
}

export interface CustomFieldValueRecord {
  fieldId: string;
  entityKey: string; // e.g., 'global' or childCode like 'C-001'
  value: string;
  updatedAt: string;
}

export interface BaseEntityRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
  [key: string]: unknown;
}

export interface ChildRecord extends BaseEntityRecord {
  code: string; // C-001, C-002 ...
  fullName: string;
  birthDate: string;
  motherName: string;
}

export interface TabDefinition {
  id: string;
  label: string;
}

export interface ScreenDefinition {
  id: ScreenId;
  label: string;
  keywords: string[];
  tabs: TabDefinition[];
}

export interface TableSchemaInfo {
  name: TableName;
  arabicLabel: string;
}

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: string;
  settings: SystemSettings;
  customFields: CustomFieldDefinition[];
  customFieldValues: CustomFieldValueRecord[];
  autofillHistory: Record<string, string[]>;
  tables: Record<TableName, BaseEntityRecord[]>;
  copyCenter?: CopyCenterBackupData;
}

export interface DailyAutoBackupRecord {
  dateKey: string; // YYYY-MM-DD
  savedAt: string;
  payload: BackupPayload;
}

export interface AutofillConfirmationRequest {
  fieldKey: string;
  fieldLabel: string;
  currentValue: string;
  suggestedValue: string;
  onConfirm: (valueToApply: string) => void;
}

// --- Phase 1: Public Library & Activity Bank Types ---

export type ProgramCategory =
  | 'تخاطب'
  | 'تنمية مهارات'
  | 'تكامل حسي'
  | 'علاج وظيفي'
  | 'صعوبات تعلم'
  | 'غيره';

export type TestCategory =
  | 'تخاطب'
  | 'تنمية مهارات'
  | 'ذكاء وقدرات معرفية'
  | 'تكامل حسي'
  | 'صعوبات تعلم'
  | 'سلوكي ونفسي'
  | 'غيره';

export interface ProgramGoalActivity {
  id: string;
  name: string;
  tools?: string;
  duration?: string;
  executionMethod?: string;
  notes?: string;
  sourceActivityId?: string;
}

export interface ProgramGoal {
  id: string;
  title: string;
  activities: ProgramGoalActivity[];
}

export interface ProgramStage {
  id: string;
  title: string;
  goals: ProgramGoal[];
}

export interface ProgramCustomField {
  id: string;
  label: string;
  type: CustomFieldType;
  options?: string[];
  value: string;
  scope: 'single_program' | 'all_programs';
}

export interface RehabProgramRecord extends BaseEntityRecord {
  name: string;
  description: string;
  category: ProgramCategory;
  stages: ProgramStage[];
  customFields: ProgramCustomField[];
  archived: boolean;
}

export interface TestAnswerOption {
  id: string;
  label: string;
  score: number;
  mentalAgeEquivalent: string;
  interpretation: string;
}

export interface TestQuestion {
  id: string;
  text: string;
  options: TestAnswerOption[];
}

export interface RehabTestRecord extends BaseEntityRecord {
  name: string;
  description: string;
  category: TestCategory;
  questionCount: number;
  scoringMethod: string;
  questions: TestQuestion[];
  customFields?: ProgramCustomField[];
  archived: boolean;
}

export interface ActivityBankRecord extends BaseEntityRecord {
  name: string;
  goalId: string;
  goalTitle: string;
  programId?: string;
  programName?: string;
  category: ProgramCategory;
  tools: string;
  duration: string;
  executionMethod: string;
  notes: string;
  archived: boolean;
}

export interface GoalOptionItem {
  id: string;
  title: string;
  programId?: string;
  programName?: string;
}

export interface ChildIndependentProgramCopy {
  copyId: string;
  sourceProgramId: string;
  childId: string;
  childCode: string;
  name: string;
  description: string;
  category: ProgramCategory;
  stages: ProgramStage[];
  customFields: ProgramCustomField[];
  copiedAt: string;
  isIndependentCopy: true;
}

export interface ChildIndependentTestCopy {
  copyId: string;
  sourceTestId: string;
  childId: string;
  childCode: string;
  name: string;
  description: string;
  category: TestCategory;
  questionCount: number;
  scoringMethod: string;
  questions: TestQuestion[];
  copiedAt: string;
  isIndependentCopy: true;
}

export interface ImportedTestDraft {
  name: string;
  description: string;
  category: TestCategory;
  scoringMethod: string;
  questions: TestQuestion[];
  sourceFileName: string;
  sourceFileType: 'word' | 'excel' | 'pdf' | 'json' | 'image';
  imagePreviewDataUrl?: string;
}

// --- Phase 2: Children, Specialists, Employees & Referring Doctors Types ---

export type ChildStatus = 'نشط' | 'منقطع' | 'انتظار' | 'أنهى برامجه';
export type SubscriptionPlanType =
  | 'جلسات فردية'
  | 'مجاميع'
  | 'رعاية نهارية'
  | 'برنامج مكثف شامل'
  | 'إقامة داخلية شاملة'
  | 'مكثف'
  | 'إقامة داخلية';

export type ReferralSourceType =
  | 'طبيب'
  | 'جهة خارجية'
  | 'ولي أمر مباشر'
  | 'إعلان / سوشيال ميديا'
  | 'ترشيح من حالة أخرى'
  | 'أخرى';

export type ChildAttachmentCategory =
  | 'صور'
  | 'تحاليل'
  | 'تقارير طبية'
  | 'ملف قبل وبعد (صور ومستندات)';

export interface ChildAttachment {
  id: string;
  name: string;
  category?: ChildAttachmentCategory;
  fileType: string;
  dataUrl: string;
  uploadedAt: string;
  archived?: boolean;
}

export type BloodTypeOption = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';

export interface ChildProfileRecord extends ChildRecord {
  guardianName: string;
  guardianPhone: string;
  guardianWhatsapp: string;
  photoDataUrl?: string;
  bloodType?: BloodTypeOption | '';
  allergies?: string;
  medications?: string;
  address?: string;
  diagnosis?: string;
  subscriptionType?: SubscriptionPlanType | '';
  nationalId?: string;
  referralSourceType?: ReferralSourceType | '';
  referralDoctorId?: string;
  referralDoctorName?: string;
  referralEntityDetails?: string;
  notes?: string;
  status: ChildStatus;
  archived: boolean;
  parentAccessCode: string;
  parentLinkRevoked?: boolean;
  independentPrograms?: ChildIndependentProgramCopy[];
  independentTests?: ChildIndependentTestCopy[];
  attachments?: ChildAttachment[];
  customFields?: ProgramCustomField[];
}

export interface ParentRecord extends BaseEntityRecord {
  fullName: string;
  phone: string;
  whatsapp: string;
  address?: string;
}

export type SpecialistSpecialty =
  | 'تخاطب'
  | 'تنمية مهارات'
  | 'تكامل حسي'
  | 'علاج وظيفي'
  | 'تأهيل حركي'
  | 'علاج طبيعي'
  | 'إرشاد نفسي'
  | 'صعوبات تعلم'
  | 'غيره';

export type SpecialistPayMethod =
  | 'نسبة من إيراد الجلسة'
  | 'مكافأة'
  | 'شهري ثابت'
  | 'إضافة أخرى';

export type SpecialistStatus = 'نشط' | 'منقطع' | 'انتظار' | 'أنهى برامجه';

export interface SpecialistCertificateItem {
  id: string;
  name: string;
  issuer: string;
  issueDate: string;
  expiryDate: string;
  imageDataUrl?: string;
}

export interface SpecialistRecord extends BaseEntityRecord {
  fullName: string;
  birthDate?: string;
  nationalId?: string;
  referralSourceType?: ReferralSourceType | '';
  referralDoctorId?: string;
  referralDoctorName?: string;
  referralEntityDetails?: string;
  specialty: SpecialistSpecialty;
  phone: string;
  whatsapp: string;
  workSchedule: string;
  sessionPrice: string;
  payMethod: SpecialistPayMethod;
  payValue: string;
  notes: string;
  status: SpecialistStatus;
  certificates?: SpecialistCertificateItem[];
  archived: boolean;
}

export type ReferralAgreementType = 'عمولة %' | 'مبلغ ثابت' | 'مكافأة' | 'مجاناً';
export type ReferralCalcMethod =
  | 'عن كل جلسة للطفل'
  | 'عن كل تحويل'
  | 'شهري مبلغ محدد'
  | 'مجاناً';
export type ReferralDoctorStatus = 'نشط' | 'منقطع' | 'انتظار' | 'إنهاء تعاون';

export interface ReferralDoctorRecord extends BaseEntityRecord {
  fullName: string;
  specialty: string;
  phone: string;
  whatsapp: string;
  address: string;
  agreementType: ReferralAgreementType;
  commissionValue: string;
  calcMethod: ReferralCalcMethod;
  notes: string;
  status: ReferralDoctorStatus;
  incomingCasesCount: number | null;
  outgoingCasesCount: number | null;
  totalCommissionDue: number | null;
  archived: boolean;
}

export type EmployeeJobTitle = 'استقبال' | 'محاسب' | 'مشرف' | 'سائق' | 'عامل' | 'غيره';
export type EmployeeStatus = 'نشط' | 'منقطع' | 'انتظار' | 'أنهى';

export interface EmployeeRecord extends BaseEntityRecord {
  fullName: string;
  birthDate?: string;
  nationalId?: string;
  referralSourceType?: ReferralSourceType | '';
  referralDoctorId?: string;
  referralDoctorName?: string;
  referralEntityDetails?: string;
  jobTitle: EmployeeJobTitle;
  phone: string;
  salary: string;
  payMethod: string;
  hireDate: string;
  notes: string;
  status: EmployeeStatus;
  archived: boolean;
}

// --- Phase 3: Assessments (BLAF + Library Tests) & Treatment Plans / Goals ---

export type BlafDomainId =
  | 'auditory_reception'
  | 'verbal_expression'
  | 'visual_reception'
  | 'non_verbal_expression'
  | 'memory'
  | 'attention'
  | 'cognition'
  | 'concepts'
  | 'social_skills'
  | 'fine_motor'
  | 'gross_motor'
  | 'self_care';

export type BlafInterpretationLevel = 'قوي' | 'متوسط' | 'ضعيف';

export interface BlafDomainScore {
  domainId: BlafDomainId;
  domainName: string;
  score: number | null; // 1..5 or null if not scored yet
  mentalAgeMonths: number | null;
  developmentRatio: number | null; // (mentalAge / chronologicalAge) * 100
  level: BlafInterpretationLevel | null;
  interpretationText: string;
}

export type GuidedDiagnosisOption =
  | 'اضطراب طيف التوحد'
  | 'فرط حركة وتشتت انتباه'
  | 'تأخر لغوي'
  | 'تأخر عقلي'
  | 'صعوبات تعلم'
  | 'اضطراب تواصل'
  | 'أخرى';

export type ConfidenceLevel = 'مرتفع' | 'متوسط' | 'منخفض';

export interface GenericTestAnswerRecord {
  questionId: string;
  questionText: string;
  selectedOptionId: string;
  selectedOptionLabel: string;
  score: number;
  mentalAgeEquivalent: string;
  interpretation: string;
}

export interface AssessmentRecord extends BaseEntityRecord {
  childId: string;
  childCode: string;
  childName: string;
  childBirthDate: string;
  childAgeLabel: string;
  childAgeMonths: number | null;
  specialistId: string;
  specialistName: string;
  assessmentDate: string;
  testType: 'blaf' | 'library_test';
  sourceTestId: string;
  testName: string;
  // BLAF specific fields
  blafDomains?: BlafDomainScore[];
  blafTotalScore?: number | null;
  blafGeneralMentalAgeMonths?: number | null;
  strengths?: string[];
  weaknesses?: string[];
  guidedDiagnoses?: GuidedDiagnosisOption[];
  otherDiagnosisText?: string;
  confidenceLevel?: ConfidenceLevel | '';
  suggestedExams?: string;
  // Generic library test specific fields
  questionsSnapshot?: TestQuestion[];
  genericAnswers?: GenericTestAnswerRecord[];
  genericTotalScore?: number | null;
  genericSummary?: string;
  customFields?: ProgramCustomField[];
  notes?: string;
}

export type PlanGoalStatus = 'لم يبدأ' | 'قيد التنفيذ' | 'تحقق' | 'تعثر';

export interface PlanGoalActivityItem {
  id: string;
  name: string;
  tools: string;
  executionMethod: string;
  sourceActivityId?: string;
}

export interface PlanGoalItem {
  id: string;
  title: string;
  domainId?: BlafDomainId;
  status: PlanGoalStatus;
  progressPercent: number;
  lastProgressDate?: string;
  expectedSessionsToAchieve: string; // numeric string or empty '-'
  notes: string;
  activities: PlanGoalActivityItem[]; // Strictly max 3 activities
}

export type PlanSpecialty =
  | 'تخاطب'
  | 'تنمية مهارات'
  | 'تكامل حسي'
  | 'علاج وظيفي'
  | 'تأهيل حركي'
  | 'صعوبات تعلم'
  | 'إرشاد نفسي';

export type PlanDurationMonths = 3 | 6 | 12;

export interface TreatmentPlanRecord extends BaseEntityRecord {
  childId: string;
  childCode: string;
  childName: string;
  childDiagnosis: string;
  latestBlafSummary: string;
  strengthsSnapshot: string[];
  weaknessesSnapshot: string[];
  specialty: PlanSpecialty;
  sourceProgramId: string;
  sourceProgramName: string;
  specialistId: string;
  specialistName: string;
  name: string;
  durationMonths?: PlanDurationMonths;
  startDate: string;
  expectedEndDate: string;
  expectedSessionsCount: string;
  notes: string;
  goals: PlanGoalItem[];
  progressPercent: number | null;
  status?: 'نشطة' | 'منتهية';
  renewedFromPlanId?: string;
  customFields: ProgramCustomField[];
  archived: boolean;
}

// --- Phase 4: Sessions, Appointments, Overlap Prevention & Specialist Schedule Types ---

export type SessionStatus = 'محجوزة' | 'تمت' | 'غياب' | 'تأجيل' | 'إلغاء';

export type SessionPerformanceLevel = 'ممتاز' | 'جيد جداً' | 'جيد' | 'ضعيف';

export interface SessionScheduleHistoryItem {
  previousDate: string;
  previousTime: string;
  changedAt: string;
  reason?: string;
}

export interface SessionRecord extends BaseEntityRecord {
  childId: string;
  childCode: string;
  childName: string;
  childSpecialtiesSnapshot: string;
  childPlanId: string;
  childPlanName: string;
  childPackageSnapshot: string;
  childRemainingBalance: string;
  specialty: PlanSpecialty;
  specialistId: string;
  specialistName: string;
  sessionDate: string; // YYYY-MM-DD
  dayLabel: string;
  sessionTime: string; // HH:mm
  durationMinutes: SessionDurationOption;
  status: SessionStatus;
  notes: string;
  sessionSummary?: string;
  completedActivityIds?: string[];
  completedActivityNames?: string[];
  performanceLevel?: SessionPerformanceLevel | '';
  specialistNotes?: string;
  parentNotes?: string;
  absenceReason?: string;
  rescheduleHistory?: SessionScheduleHistoryItem[];
  cancelReason?: string;
  parentResponseRating?: number | null; // 1..5
  specialistSessionNote?: string;
  roomId?: string;
  roomName?: string;
  archived: boolean;
  customFields: ProgramCustomField[];
}

// --- Phase 5: Finance, Packages, Specialist/Doctor/Trainee Accounts & Referral Cases ---

export type PaymentMethodType =
  | 'نقدي'
  | 'شهري'
  | 'مقدم عدد جلسات'
  | 'فودافون كاش'
  | 'فيزا'
  | 'انستاباي'
  | 'تحويل بنكي'
  | 'تقسيط'
  | 'مجاناً';

export type PackageType =
  | 'باقة جلسات'
  | 'اشتراك شهري'
  | 'عرض شهري'
  | 'عرض على الجلسات';

export interface PackageRecord extends BaseEntityRecord {
  name: string;
  packageType: PackageType;
  sessionsCount: number | null;
  originalPrice: number | null;
  discountedPrice: number | null;
  offerStartDate: string;
  offerEndDate: string;
  notes: string;
  archived: boolean;
}

export interface PaymentRecord extends BaseEntityRecord {
  childId: string;
  childCode: string;
  childName: string;
  packageId?: string;
  packageName?: string;
  paymentMethod: PaymentMethodType;
  paidAmount: number | null; // null when مجاناً
  paymentDate: string; // YYYY-MM-DD
  payerName: string;
  receiptNumber: string;
  notes: string;
  prepaidSessionsCount?: number | null;
  prepaidSessionPrice?: number | null;
  consumedSessionIds?: string[];
  installmentTotalAmount?: number | null;
  installmentDownPayment?: number | null;
  installmentCount?: number | null;
  installmentRemaining?: number | null;
  installmentPerUnit?: number | null;
  freeReason?: string;
  remainingBalanceSnapshot?: number | null;
  customFields?: ProgramCustomField[];
}

export interface ReferralCaseRecord extends BaseEntityRecord {
  recordType: 'referral_case';
  doctorId: string;
  doctorName: string;
  childId: string;
  childCode: string;
  childName: string;
  direction: 'incoming' | 'outgoing';
  referralDate: string; // YYYY-MM-DD
  notes: string;
  archived: boolean;
}

export type TraineeCalcMethod =
  | 'عن كل جلسة يحضرها'
  | 'عن كل ورشة'
  | 'يومي'
  | 'أسبوعي'
  | 'شهري'
  | 'كورس محدد'
  | 'دبلومة محددة'
  | 'تدريب عملي محدد';

export interface TraineeAttendanceItem {
  id: string;
  date: string;
  unitsCount: number;
  notes?: string;
}

export interface TraineePaymentItem {
  id: string;
  date: string;
  amount: number;
  method: string;
  notes?: string;
}

export interface TraineeFinanceRecord extends BaseEntityRecord {
  recordType: 'trainee';
  fullName: string;
  birthDate?: string;
  nationalId?: string;
  referralSourceType?: ReferralSourceType | '';
  referralDoctorId?: string;
  referralDoctorName?: string;
  referralEntityDetails?: string;
  phone: string;
  whatsapp?: string;
  trainingType: string;
  calcMethod: TraineeCalcMethod;
  unitRate: number | null;
  attendanceLogs: TraineeAttendanceItem[];
  paymentsLogs: TraineePaymentItem[];
  points?: number | null;
  trainingCompleted?: boolean;
  completionDate?: string;
  status?: TraineeStatusType;
  notes: string;
  archived: boolean;
}

export interface SpecialistMonthlyAdjustmentRecord extends BaseEntityRecord {
  recordType: 'specialist_monthly_adjustment';
  specialistId: string;
  yearMonth: string; // YYYY-MM
  bonusAmount: string;
  bonusReason: string;
  customAgreementAmount: string;
  customAgreementReason: string;
}

// --- Phase 6: Smart Reports, Live Editable Preview & 100% Identical Export Types ---

export type ReportKind =
  | 'case_report'
  | 'specialist_report'
  | 'doctor_report'
  | 'trainee_report'
  | 'manager_finance_report';

export type ReportPeriodType = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export type ReportLanguage = 'ar' | 'en';

export type ReportSectionKey =
  | 'executiveSummary'
  | 'domainDetails'
  | 'mentalAge'
  | 'suggestedDiagnosis'
  | 'treatmentPlan'
  | 'goalsAndActivities'
  | 'sessions'
  | 'finance'
  | 'parentGuidance'
  | 'chart';

export interface SmartReportRecord extends BaseEntityRecord {
  recordType: 'smart_report';
  reportKind: ReportKind;
  entityId: string;
  entityCode?: string;
  entityName: string;
  childId?: string;
  periodType: ReportPeriodType;
  periodFrom: string;
  periodTo: string;
  periodLabel: string;
  sectionToggles: Record<ReportSectionKey, boolean>;
  showNationalIdInReport?: boolean;
  previewLanguage: ReportLanguage;
  editedTexts: Record<string, string>;
  customFields: ProgramCustomField[];
  isWeeklyAuto?: boolean;
  archived: boolean;
}

// --- Phase 7: WhatsApp Messaging, Auto Alerts, Training Courses & Inpatient Care ---

export type AutoAlertType =
  | 'tomorrowSession'
  | 'cancelledSession'
  | 'overdueInstallment'
  | 'readyReport'
  | 'childBirthday'
  | 'lowPackage'
  | 'inactive14Days'
  | 'subscriptionEnded';

export type WhatsappMessageType =
  | 'ترحيب'
  | 'تذكير موعد'
  | 'تقرير أسبوعي'
  | 'تنبيه متأخرات'
  | 'عرض'
  | 'رسالة مخصصة';

export type WhatsappRecipientRole =
  | 'ولي أمر طفل'
  | 'أخصائي'
  | 'طبيب'
  | 'متدرب'
  | 'موظف';

export interface WhatsappMessageLogRecord extends BaseEntityRecord {
  recordType: 'wa_individual';
  recipientRole: WhatsappRecipientRole;
  recipientId: string;
  recipientName: string;
  recipientCode?: string;
  whatsappPhone: string;
  linkedChildId?: string;
  linkedChildName?: string;
  messageType: WhatsappMessageType;
  messageText: string;
  sendStatus?: 'تم الإرسال' | 'في انتظار الإرسال';
  customFields?: ProgramCustomField[];
  sentAt: string;
}

export interface WhatsappScheduledMessageRecord extends BaseEntityRecord {
  recordType: 'wa_scheduled';
  recipientRole: WhatsappRecipientRole;
  recipientId: string;
  recipientName: string;
  recipientCode?: string;
  whatsappPhone: string;
  messageType: WhatsappMessageType;
  messageText: string;
  scheduledDateTime: string; // YYYY-MM-DDTHH:mm
  status: 'مجدولة' | 'تم الإرسال';
  sentAt?: string;
}

export interface WhatsappBulkCampaignRecord extends BaseEntityRecord {
  recordType: 'wa_bulk';
  audienceLabel: string;
  recipientsCount: number;
  recipients: {
    id: string;
    name: string;
    role: WhatsappRecipientRole;
    whatsappPhone: string;
  }[];
  sentRecipientIds: string[];
  messageType: WhatsappMessageType;
  messageText: string;
  sentAt: string;
}

export interface NotificationReadStateRecord extends BaseEntityRecord {
  recordType: 'alert_read_state';
  alertId: string;
  isRead: boolean;
  readAt: string;
}

export type TrainingProgramKind = 'courses' | 'diplomas' | 'workshops' | 'practical';

export interface TrainingAttendanceDay {
  id: string;
  date: string;
  presentTraineeIds: string[];
}

export interface TrainingPostTestQuestion {
  id: string;
  text: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export interface TrainingPostTestAttempt {
  id: string;
  traineeId: string;
  traineeName: string;
  score: number;
  totalQuestions: number;
  percent: number;
  passed: boolean;
  attemptDate: string;
}

export interface TrainingProgramRecord extends BaseEntityRecord {
  recordType: 'training_program';
  kind: TrainingProgramKind;
  name: string;
  description: string;
  trainerId: string;
  trainerName: string;
  startDate: string;
  duration: string;
  price: number | null;
  seatsCount: number | null;
  notes: string;
  enrolledTraineeIds: string[];
  attendanceDays: TrainingAttendanceDay[];
  postTestQuestions?: TrainingPostTestQuestion[];
  postTestAttempts?: TrainingPostTestAttempt[];
  archived: boolean;
}

export type TraineeStatusType = 'نشط' | 'منقطع' | 'انتظار' | 'أنهى';

export interface InpatientScheduleItem {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes: number;
  activityType: 'وجبة' | 'نشاط' | 'رعاية' | 'راحة';
  title: string;
  notes?: string;
}

export interface InpatientVisitItem {
  id: string;
  visitorName: string;
  relation: string;
  entryTime: string;
  exitTime: string;
  visitDate: string;
  notes: string;
}

export interface InpatientStayRecord extends BaseEntityRecord {
  recordType: 'inpatient_stay';
  childId: string;
  childCode: string;
  childName: string;
  startDate: string;
  expectedEndDate: string;
  roomNumber: string;
  supervisorId: string;
  supervisorName: string;
  includedServices: PlanSpecialty[];
  otherServicesText?: string;
  monthlyPrice: number | null;
  paymentMethod: string;
  notes: string;
  dailyScheduleItems: InpatientScheduleItem[];
  visits?: InpatientVisitItem[];
  status: 'مقيم حالياً' | 'انتهت الإقامة';
  closingReportText?: string;
  endedAt?: string;
  archived: boolean;
}

// --- Combined Modification Extension Records ---

export type CenterRoomStatus = 'فاضية' | 'مشغولة' | 'تحت الصيانة';

export interface CenterRoomRecord extends BaseEntityRecord {
  recordType: 'center_room';
  name: string;
  roomNumber: string;
  specialty: string;
  status: CenterRoomStatus;
  currentChildId?: string;
  currentChildName?: string;
  currentSpecialistId?: string;
  currentSpecialistName?: string;
  notes: string;
  archived: boolean;
}

export type PresencePersonKind = 'child' | 'specialist' | 'employee';
export type PresenceStatus = 'موجود' | 'في استراحة' | 'انصرف';

export interface CenterPresenceRecord extends BaseEntityRecord {
  recordType: 'presence_checkin';
  personKind: PresencePersonKind;
  personId: string;
  personCode?: string;
  personName: string;
  dateKey: string; // YYYY-MM-DD
  checkInTime: string; // HH:mm
  checkOutTime?: string;
  status: PresenceStatus;
  lateMinutes?: number | null;
  notes?: string;
}

export interface ParentSatisfactionRatingRecord extends BaseEntityRecord {
  recordType: 'parent_rating';
  specialistId: string;
  specialistName: string;
  childId: string;
  childName: string;
  ratingDate: string; // YYYY-MM-DD
  rating: number; // 1..5
  comment: string;
}

export type ExpenseCategory =
  | 'إيجار'
  | 'كهرباء'
  | 'مياه'
  | 'أدوات'
  | 'مرتبات'
  | 'صيانة'
  | 'أخرى';

export interface CenterExpenseRecord extends BaseEntityRecord {
  recordType: 'center_expense';
  category: ExpenseCategory;
  amount: number;
  expenseDate: string; // YYYY-MM-DD
  notes: string;
  archived: boolean;
}

export interface ProgramRatingRecord extends BaseEntityRecord {
  recordType: 'program_rating';
  programId: string;
  programName: string;
  specialistId: string;
  specialistName: string;
  rating: number; // 1..5
  comment: string;
  ratingDate: string;
}

export interface TrainerRatingRecord extends BaseEntityRecord {
  recordType: 'trainer_rating';
  trainerId: string;
  trainerName: string;
  traineeId: string;
  traineeName: string;
  rating: number; // 1..5
  comment: string;
  ratingDate: string;
}

export interface SpecialistLeaveRequestRecord extends BaseEntityRecord {
  recordType: 'specialist_leave';
  specialistId: string;
  specialistName: string;
  fromDate: string;
  toDate: string;
  reason: string;
  status: 'انتظار' | 'موافقة' | 'رفض';
  decidedAt?: string;
  affectedRescheduledCount?: number;
}

export interface AuditLogRecord extends BaseEntityRecord {
  recordType: 'audit_log';
  actorRole: UserRoleId;
  actorName: string;
  actionLabel: string;
  tableName: TableName | 'settings';
  entityId: string;
  entityLabel: string;
  oldSummary: string;
  newSummary: string;
}

// --- Copy Generation Center & Smart Sync Types ---

export type CopyTypeId =
  | 'main_center'
  | 'manager'
  | 'secretary'
  | 'specialist'
  | 'parent'
  | 'trial';

export type CopyStatusLabel =
  | 'مفعلة'
  | 'تجريبية'
  | 'منتهية'
  | 'موقوفة'
  | 'بها مشكلة';

export type CopyPermissionKey =
  | 'viewChildren'
  | 'editChildren'
  | 'deleteMainData'
  | 'viewAppointments'
  | 'editAppointments'
  | 'viewAttendance'
  | 'editAttendance'
  | 'viewSessions'
  | 'editSessionNotes'
  | 'viewPlans'
  | 'editPlans'
  | 'viewFinance'
  | 'editFinance'
  | 'viewReports'
  | 'viewStaff'
  | 'editSettings'
  | 'sendParentCopy'
  | 'exportSync';

export type CopyPermissionsMap = Record<CopyPermissionKey, boolean>;

export interface CopyProblemRecord {
  id: string;
  description: string;
  date: string;
  solutionSteps: string;
  resolved: boolean;
  resolvedAt?: string;
}

export interface CopyActivityEntry {
  id: string;
  copyId: string;
  copyNumber: string;
  actorName: string;
  actorRole: CopyTypeId;
  action: string;
  details: string;
  timestamp: string;
}

export interface GeneratedCopyRecord {
  copyId: string;
  copyNumber: string;
  copyType: CopyTypeId;
  recipientName: string;
  recipientPhone: string;
  createdByRole: CopyTypeId;
  createdByName: string;
  createdAt: string;
  expiresAt: string | null; // YYYY-MM-DD or null for no expiry
  status: CopyStatusLabel;
  activationToken: string;
  unbindCode?: string;
  unbindCodeUsed?: boolean;
  boundDeviceHint?: string;
  assignedChildCodes: string[];
  childCode?: string; // for parent copies
  childName?: string;
  customPermissions: CopyPermissionsMap;
  lastFollowUpAt: string;
  shareUrl?: string;
  whatsappSent?: boolean;
  lastWhatsappSentAt?: string;
  lastWhatsappTarget?: 'mobile' | 'desktop';
  receivedAt?: string;
  activatedAt?: string;
  notes: string;
  problems: CopyProblemRecord[];
  activityLog: CopyActivityEntry[];
}

export interface CopyUpdateFilePayload {
  kind: 'rehab_copy_update_v1';
  issuedAt: string;
  copyId: string;
  copyNumber: string;
  action: 'stop' | 'reactivate' | 'extend' | 'update_permissions' | 'unbind_device';
  newExpiresAt?: string | null;
  customPermissions?: CopyPermissionsMap;
  unbindCode?: string;
  message: string;
}

export interface OptionalUserLoginConfig {
  enabled: boolean;
  username: string;
  passwordHash: string;
  updatedAt: string;
}

export interface SyncConflictItem {
  tableName: TableName;
  recordId: string;
  recordLabel: string;
  keptSource: 'local' | 'incoming';
  keptTime: string;
  replacedTime: string;
  sourceCopyLabel: string;
}

export interface SmartSyncPayload {
  kind: 'rehab_smart_sync_v1';
  exportedAt: string;
  since: string | null;
  senderCopyId: string;
  senderCopyNumber: string;
  senderCopyType: CopyTypeId;
  senderName: string;
  tables: Partial<Record<TableName, BaseEntityRecord[]>>;
  parentCopiesLog: GeneratedCopyRecord[];
  activityLog: CopyActivityEntry[];
  settingsSnapshot?: Partial<SystemSettings>;
}

export interface SmartSyncMergeReport {
  syncedAt: string;
  sourceCopyLabel: string;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  conflictCount: number;
  conflicts: SyncConflictItem[];
  parentCopiesMerged: number;
  activityEntriesMerged: number;
}

export interface CopyCenterBackupData {
  copiesLog: GeneratedCopyRecord[];
  activityLog: CopyActivityEntry[];
  devPinHash: string | null;
  userLoginConfig: OptionalUserLoginConfig | null;
  lastSyncAt: string | null;
}

