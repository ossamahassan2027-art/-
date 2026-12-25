import type { ScreenDefinition, ScreenId, TableSchemaInfo, WeekDayId } from '../types/system';

export const SCREENS: ScreenDefinition[] = [
  {
    id: 'dashboard',
    label: 'لوحة المدير',
    keywords: ['لوحة', 'المدير', 'الرئيسية', 'ملخص', 'متابعة'],
    tabs: [
      { id: 'overview', label: 'النظرة العامة' },
      { id: 'alerts', label: 'التنبيهات والمتابعة' },
      { id: 'activity', label: 'السجل العام' },
    ],
  },
  {
    id: 'children',
    label: 'الأطفال',
    keywords: ['طفل', 'الأطفال', 'الاطفال', 'حالات', 'ملفات', 'أولياء الأمور'],
    tabs: [
      { id: 'files', label: 'ملفات الأطفال' },
      { id: 'parents', label: 'أولياء الأمور' },
      { id: 'archive', label: 'الأرشيف' },
    ],
  },
  {
    id: 'assessments',
    label: 'التقييمات والمقاييس',
    keywords: ['تقييم', 'تقييمات', 'مقاييس', 'اختبار', 'فحص'],
    tabs: [
      { id: 'list', label: 'سجل التقييمات' },
      { id: 'scales', label: 'تطبيق المقاييس' },
      { id: 'results', label: 'النتائج والمقارنة' },
    ],
  },
  {
    id: 'plans',
    label: 'الخطط العلاجية',
    keywords: ['خطة', 'خطط', 'علاجية', 'أهداف', 'تأهيل', 'برنامج'],
    tabs: [
      { id: 'active', label: 'الخطط النشطة' },
      { id: 'goals', label: 'الأهداف الفردية' },
      { id: 'progress', label: 'متابعة التقدم' },
      { id: 'archive', label: 'الأرشيف' },
    ],
  },
  {
    id: 'sessions',
    label: 'الجلسات والمواعيد',
    keywords: ['جلسة', 'جلسات', 'موعد', 'مواعيد', 'جدول', 'حضور'],
    tabs: [
      { id: 'today', label: 'مواعيد اليوم' },
      { id: 'week', label: 'جدول الأسبوع' },
      { id: 'all', label: 'كل المواعيد' },
      { id: 'archive', label: 'الأرشيف' },
    ],
  },
  {
    id: 'finance',
    label: 'المالية',
    keywords: ['مالية', 'فلوس', 'دفع', 'مدفوعات', 'اشتراك', 'اشتراكات', 'باقات', 'فواتير', 'أخصائي', 'طبيب', 'متدرب'],
    tabs: [
      { id: 'payments', label: 'مدفوعات أولياء الأمور' },
      { id: 'specialists', label: 'حساب الأخصائيين' },
      { id: 'doctors', label: 'حساب الأطباء المحولين' },
      { id: 'trainees', label: 'حساب المتدربين' },
    ],
  },
  {
    id: 'library',
    label: 'المكتبة',
    keywords: ['مكتبة', 'برامج', 'اختبارات', 'أنشطة', 'أرشيف'],
    tabs: [
      { id: 'programs', label: 'برامج التأهيل' },
      { id: 'tests', label: 'اختبارات ومقاييس' },
      { id: 'activities', label: 'بنك الأنشطة' },
      { id: 'archive', label: 'الأرشيف' },
    ],
  },
  {
    id: 'referrals',
    label: 'الحالات المحولة - أطباء وجهات',
    keywords: ['تحويل', 'محولة', 'أطباء', 'اطباء', 'دكتور', 'جهات', 'مستشفيات'],
    tabs: [
      { id: 'doctors', label: 'الأطباء والجهات المحولة' },
      { id: 'cases', label: 'الحالات المحولة' },
      { id: 'archive', label: 'الأرشيف' },
    ],
  },
  {
    id: 'training',
    label: 'تدريب الكوادر',
    keywords: ['تدريب', 'كورسات', 'دبلومات', 'ورش', 'تدريب عملي', 'متدربين', 'دورات', 'تطوير'],
    tabs: [
      { id: 'courses', label: 'كورسات' },
      { id: 'diplomas', label: 'دبلومات' },
      { id: 'workshops', label: 'ورش عمل' },
      { id: 'practical', label: 'تدريب عملي' },
    ],
  },
  {
    id: 'inpatient',
    label: 'الإقامة الداخلية',
    keywords: ['إقامة', 'داخلية', 'غرفة', 'مبيت', 'رعاية داخلية', 'مقيم'],
    tabs: [
      { id: 'stays', label: 'حالات الإقامة الداخلية' },
      { id: 'archive', label: 'حالات منتهية' },
    ],
  },
  {
    id: 'staff',
    label: 'الأخصائيين والموظفين',
    keywords: ['أخصائي', 'اخصائيين', 'موظف', 'موظفين', 'فريق', 'كوادر'],
    tabs: [
      { id: 'specialists', label: 'الأخصائيين' },
      { id: 'employees', label: 'الموظفين' },
      { id: 'archive', label: 'الأرشيف' },
    ],
  },
  {
    id: 'reports',
    label: 'التقارير الذكية',
    keywords: ['تقرير', 'تقارير', 'طباعة', 'تصدير', 'إحصائيات', 'حالة', 'أخصائي', 'طبيب', 'متدرب', 'مدير'],
    tabs: [
      { id: 'case_report', label: 'تقرير حالة' },
      { id: 'specialist_report', label: 'تقرير أخصائي' },
      { id: 'doctor_report', label: 'تقرير طبيب' },
      { id: 'trainee_report', label: 'تقرير متدرب' },
      { id: 'manager_finance_report', label: 'تقرير مالي للمدير' },
    ],
  },
  {
    id: 'notifications_center',
    label: 'واتساب + إشعارات',
    keywords: ['واتساب', 'رسائل', 'إشعارات', 'تنبيهات', 'رسالة', 'جماعية'],
    tabs: [
      { id: 'individual', label: 'رسائل فردية' },
      { id: 'bulk', label: 'رسائل جماعية' },
      { id: 'scheduled', label: 'رسائل مجدولة' },
      { id: 'alerts', label: 'الإشعارات والتنبيهات' },
    ],
  },
  {
    id: 'attendance',
    label: 'استعراض الحضور والغياب',
    keywords: ['حضور', 'غياب', 'بصمة', 'تأخير', 'كشف', 'استقبال'],
    tabs: [
      { id: 'daily_overview', label: 'كشف حضور اليوم' },
      { id: 'monthly_child', label: 'تقرير حضور الطفل الشهري' },
      { id: 'staff_fingerprint', label: 'بصمة حضور الموظفين' },
    ],
  },
  {
    id: 'settings',
    label: 'الإعدادات',
    keywords: ['إعدادات', 'اعدادات', 'واتساب', 'إشعارات', 'اشعارات', 'هوية', 'نسخ احتياطي', 'الخط', 'صلاحيات', 'غرف', 'سجل'],
    tabs: [
      { id: 'identity', label: 'هوية المشروع' },
      { id: 'operations', label: 'التشغيل والخط والغرف' },
      { id: 'notifications', label: 'الرسائل والإشعارات' },
      { id: 'permissions', label: 'صلاحيات المستخدمين' },
      { id: 'custom_fields', label: 'الحقول المخصصة وقاعدة البيانات' },
      { id: 'backup', label: 'النسخ الاحتياطي' },
      { id: 'copy_center', label: 'مركز توليد النسخ' },
      { id: 'audit_log', label: 'سجل التعديلات' },
    ],
  },
];

export const ALL_21_TABLES: TableSchemaInfo[] = [
  { name: 'children', arabicLabel: 'الأطفال' },
  { name: 'parents', arabicLabel: 'أولياء الأمور' },
  { name: 'specialists', arabicLabel: 'الأخصائيين' },
  { name: 'employees', arabicLabel: 'الموظفين' },
  { name: 'referring_doctors', arabicLabel: 'الأطباء المحولين' },
  { name: 'entities', arabicLabel: 'الجهات' },
  { name: 'services', arabicLabel: 'الخدمات' },
  { name: 'subscriptions', arabicLabel: 'الاشتراكات' },
  { name: 'packages', arabicLabel: 'الباقات والعروض' },
  { name: 'assessments', arabicLabel: 'التقييمات' },
  { name: 'goals', arabicLabel: 'الأهداف' },
  { name: 'activity_bank', arabicLabel: 'بنك الأنشطة' },
  { name: 'plans', arabicLabel: 'الخطط' },
  { name: 'appointments', arabicLabel: 'المواعيد' },
  { name: 'sessions', arabicLabel: 'الجلسات' },
  { name: 'payments', arabicLabel: 'المدفوعات' },
  { name: 'program_library', arabicLabel: 'مكتبة البرامج' },
  { name: 'test_library', arabicLabel: 'مكتبة الاختبارات' },
  { name: 'reports', arabicLabel: 'التقارير' },
  { name: 'notifications', arabicLabel: 'الإشعارات' },
  { name: 'courses_trainees', arabicLabel: 'الكورسات والمتدربين' },
];

export const WEEK_DAYS: { id: WeekDayId; label: string }[] = [
  { id: 'saturday', label: 'السبت' },
  { id: 'sunday', label: 'الأحد' },
  { id: 'monday', label: 'الاثنين' },
  { id: 'tuesday', label: 'الثلاثاء' },
  { id: 'wednesday', label: 'الأربعاء' },
  { id: 'thursday', label: 'الخميس' },
  { id: 'friday', label: 'الجمعة' },
];

export function getScreenById(id: ScreenId): ScreenDefinition {
  return SCREENS.find((s) => s.id === id) ?? SCREENS[0];
}
