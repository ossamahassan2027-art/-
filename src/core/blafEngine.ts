import type {
  ActivityBankRecord,
  BlafDomainId,
  BlafDomainScore,
  BlafInterpretationLevel,
  PlanGoalItem,
} from '../types/system';
import { calculateChronologicalAge } from './arabicUtils';

export interface BlafDomainDefinition {
  id: BlafDomainId;
  name: string;
  // Programmed mental age equivalents in months for scores 1..5
  mentalAgeTableMonths: Record<1 | 2 | 3 | 4 | 5, number>;
  defaultGoalTemplate: string;
}

export const BLAF_DOMAINS: BlafDomainDefinition[] = [
  {
    id: 'auditory_reception',
    name: 'الاستقبال السمعي',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تنمية مهارات الاستقبال السمعي والتمييز الصوتي وتنفيذ الأوامر',
  },
  {
    id: 'verbal_expression',
    name: 'التعبير اللفظي',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تطوير الحصيلة اللغوية والتعبير اللفظي الوظيفي وتكوين الجمل',
  },
  {
    id: 'visual_reception',
    name: 'الاستقبال البصري',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تنمية الاستقبال البصري والمطابقة والتمييز البصري للأشكال',
  },
  {
    id: 'non_verbal_expression',
    name: 'التعبير غير اللفظي',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تعزيز مهارات التواصل غير اللفظي والإشارة والتعبيرات الإيمائية',
  },
  {
    id: 'memory',
    name: 'الذاكرة',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تدريب الذاكرة السمعية والبصرية قصيرة وطويلة المدى',
  },
  {
    id: 'attention',
    name: 'الانتباه',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'زيادة مدة الانتباه والتركيز والانتباه المشترك أثناء المهام',
  },
  {
    id: 'cognition',
    name: 'الإدراك',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تطوير العمليات الإدراكية وحل المشكلات البسيطة والربط المنطقي',
  },
  {
    id: 'concepts',
    name: 'المفاهيم',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'اكتساب المفاهيم الأساسية (الألوان والأحجام والأعداد والأماكن)',
  },
  {
    id: 'social_skills',
    name: 'المهارات الاجتماعية',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تنمية التفاعل الاجتماعي والمشاركة وتبادل الأدوار مع الآخرين',
  },
  {
    id: 'fine_motor',
    name: 'المهارات الحركية الدقيقة',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تقوية المهارات الحركية الدقيقة والتآزر البصري الحركي ومسك القلم',
  },
  {
    id: 'gross_motor',
    name: 'المهارات الحركية الكبيرة',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تنمية التوازن الحركي والتناسق العضلي للمهارات الحركية الكبيرة',
  },
  {
    id: 'self_care',
    name: 'الاستقلالية والعناية بالذات',
    mentalAgeTableMonths: { 1: 12, 2: 24, 3: 36, 4: 48, 5: 60 },
    defaultGoalTemplate: 'تنمية مهارات الاعتماد على النفس والعناية بالذات في الأنشطة اليومية',
  },
];

export function getChildAgeInMonths(
  birthDateStr: string,
  referenceDateStr?: string
): number | null {
  const age = calculateChronologicalAge(birthDateStr, referenceDateStr);
  if (!age) return null;
  return Math.max(1, age.years * 12 + age.months);
}

export function formatMonthsAsYearsAndMonths(totalMonths: number | null): string {
  if (totalMonths === null || !Number.isFinite(totalMonths)) return '-';
  const rounded = Math.round(totalMonths);
  const years = Math.floor(rounded / 12);
  const months = rounded % 12;
  if (years === 0) return `${months} شهر`;
  if (months === 0) return `${years} سنة`;
  return `${years} سنة و ${months} شهر`;
}

export function interpretBlafScore(score: number): {
  level: BlafInterpretationLevel;
  defaultText: string;
} {
  if (score >= 4) {
    return {
      level: 'قوي',
      defaultText: 'أداء قوي ومرتفع في هذا المجال ويمثل نقطة قوة واضحة.',
    };
  }
  if (score === 3) {
    return {
      level: 'متوسط',
      defaultText: 'أداء متوسط في هذا المجال ويحتاج إلى تدعيم واستمرار في التدريب.',
    };
  }
  return {
    level: 'ضعيف',
    defaultText: 'أداء ضعيف في هذا المجال ويوصى بإدراجه ضمن أولويات الخطة العلاجية.',
  };
}

export function createEmptyBlafDomains(): BlafDomainScore[] {
  return BLAF_DOMAINS.map((d) => ({
    domainId: d.id,
    domainName: d.name,
    score: null,
    mentalAgeMonths: null,
    developmentRatio: null,
    level: null,
    interpretationText: '',
  }));
}

export function evaluateBlafDomain(
  domainId: BlafDomainId,
  score: 1 | 2 | 3 | 4 | 5,
  chronologicalAgeMonths: number | null,
  customInterpretation?: string
): BlafDomainScore {
  const def = BLAF_DOMAINS.find((d) => d.id === domainId)!;
  const mentalAgeMonths = def.mentalAgeTableMonths[score];
  const developmentRatio =
    chronologicalAgeMonths && chronologicalAgeMonths > 0
      ? Math.round((mentalAgeMonths / chronologicalAgeMonths) * 100)
      : null;
  const interp = interpretBlafScore(score);

  return {
    domainId,
    domainName: def.name,
    score,
    mentalAgeMonths,
    developmentRatio,
    level: interp.level,
    interpretationText:
      customInterpretation && customInterpretation.trim() !== ''
        ? customInterpretation
        : interp.defaultText,
  };
}

export function computeBlafSummary(domains: BlafDomainScore[]): {
  allCompleted: boolean;
  totalScore: number | null;
  generalMentalAgeMonths: number | null;
  strengths: string[];
  weaknesses: string[];
} {
  const scored = domains.filter((d) => d.score !== null);
  const allCompleted = scored.length === BLAF_DOMAINS.length;

  if (scored.length === 0) {
    return {
      allCompleted: false,
      totalScore: null,
      generalMentalAgeMonths: null,
      strengths: [],
      weaknesses: [],
    };
  }

  const totalScore = allCompleted
    ? scored.reduce((sum, d) => sum + (d.score ?? 0), 0)
    : null;

  const mentalAges = scored
    .map((d) => d.mentalAgeMonths)
    .filter((m): m is number => m !== null);
  const generalMentalAgeMonths =
    allCompleted && mentalAges.length === BLAF_DOMAINS.length
      ? Math.round(mentalAges.reduce((a, b) => a + b, 0) / mentalAges.length)
      : null;

  const maxScore = Math.max(...scored.map((d) => d.score ?? 0));
  const minScore = Math.min(...scored.map((d) => d.score ?? 5));

  const strengths = scored
    .filter((d) => (d.score ?? 0) >= 4 || d.score === maxScore)
    .map((d) => d.domainName);

  const weaknesses = scored
    .filter((d) => (d.score ?? 5) <= 2 || (d.score === minScore && minScore < 4))
    .map((d) => d.domainName);

  return {
    allCompleted,
    totalScore,
    generalMentalAgeMonths,
    strengths,
    weaknesses,
  };
}

export function generateGoalsFromBlafWeaknesses(
  weaknessNames: string[],
  activityBank: ActivityBankRecord[]
): PlanGoalItem[] {
  const activeBank = activityBank.filter((a) => !a.archived);
  return weaknessNames.map((wName, idx) => {
    const def = BLAF_DOMAINS.find((d) => d.name === wName);
    const matchedBankActs = activeBank
      .filter(
        (a) =>
          a.goalTitle.includes(wName) ||
          a.name.includes(wName) ||
          (def && def.id === 'verbal_expression' && a.category === 'تخاطب') ||
          (def && def.id === 'auditory_reception' && a.category === 'تخاطب') ||
          (def && def.id === 'fine_motor' && a.category === 'علاج وظيفي')
      )
      .slice(0, 3);

    const activities = Array.from({ length: 3 }, (_, slotIdx) => {
      const hit = matchedBankActs[slotIdx] ?? activeBank[slotIdx];
      return {
        id: `pga_${Date.now()}_${idx}_${slotIdx}`,
        name: hit ? hit.name : '',
        tools: hit ? hit.tools : '',
        executionMethod: hit ? hit.executionMethod : '',
        sourceActivityId: hit ? hit.id : undefined,
      };
    });

    return {
      id: `pgoal_${Date.now()}_${idx}`,
      title: def ? def.defaultGoalTemplate : `تنمية مجال ${wName}`,
      domainId: def?.id,
      status: 'لم يبدأ',
      progressPercent: 0,
      expectedSessionsToAchieve: '',
      notes: `تم توليد الهدف بناءً على نقطة ضعف (${wName}) في تقييم BLAF.`,
      activities,
    };
  });
}
