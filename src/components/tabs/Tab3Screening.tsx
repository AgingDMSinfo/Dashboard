import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ScreeningByYear, ScreeningProvinceData } from '../../types';
import rawScreeningProvinces from '../../data/screeningProvinces.json';
import { KPICard } from '../KPICard';
import { ThailandScreeningMap, ScreeningMetricKey, METRIC_CONFIG } from '../ThailandScreeningMap';
import { MobileBottomSheet } from '../MobileBottomSheet';
import { DomainCard } from '../DomainCard';
import { RankedDomainList } from '../RankedDomainList';
import { DOMAIN_META } from '../../constants/domainIcons';
import { TabHeader } from '../TabHeader';
import { EmptyState, TableEmptyRow } from '../EmptyState';
import {
  ShieldAlert, Eye, Stethoscope, Activity, HeartHandshake,
  Sparkles, Layers, Search, X, MapPin, ArrowUpDown,
  Flame, CheckCircle2, ListFilter, Map, Info, Filter
} from 'lucide-react';
import {
  BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { CHART_PALETTE, rechartsTooltipStyle } from '../../theme/chartTheme';

// Labels and descriptions for the 9 screening domains (numbers are computed from province data)
const DOMAIN_INFO: Record<ScreeningMetricKey, { label: string; short: string; desc: string; badge: string; finding: string }> = {
  vision: { label: 'สายตา/การมองเห็น', short: 'สายตา', desc: 'ต้อกระจก สายตาเลือนราง เสี่ยงต่ออุบัติเหตุ', badge: 'ต้อกระจก/เลือนราง', finding: 'พบความเสี่ยง' },
  oral: { label: 'สุขภาพช่องปาก', short: 'ช่องปาก', desc: 'มีฟันเคี้ยวอาหารน้อยกว่า 20 ซี่ กระทบภาวะโภชนาการ', badge: 'ฟันแท้ < 20 ซี่', finding: 'ปัญหาเคี้ยวอาหาร' },
  movement: { label: 'การเคลื่อนไหว/หกล้ม', short: 'การเคลื่อนไหว', desc: 'ทดสอบ TUG ลุกยืนเดิน ทรงตัวบกพร่อง เสี่ยงต่อการหกล้ม', badge: 'TUG ผิดปกติ', finding: 'เสี่ยงต่อการหกล้ม' },
  adl: { label: 'กิจวัตรประจำวัน (ADL)', short: 'ADL ติดบ้าน/ติดเตียง', desc: 'กลุ่มติดบ้านและติดเตียง ต้องการผู้ดูแล (Caregiver)', badge: 'ต้องการ Caregiver', finding: 'พึ่งพิงผู้อื่น' },
  hearing: { label: 'การได้ยิน (หูตึง/หนวก)', short: 'การได้ยิน', desc: 'ได้ยินไม่ชัดเจน นำไปสู่ภาวะแยกตัวจากสังคม', badge: 'หูตึง/หนวก', finding: 'ได้ยินไม่ชัด' },
  cognition: { label: 'ความคิดความจำ', short: 'ความคิดความจำ', desc: 'สงสัยสมองเสื่อม (Dementia) จากแบบประเมิน Mini-Cog', badge: 'Mini-Cog ผิดปกติ', finding: 'สงสัยสมองเสื่อม' },
  urine: { label: 'การกลั้นปัสสาวะ', short: 'การกลั้นปัสสาวะ', desc: 'ปัสสาวะเล็ดราด กระทบสุขอนามัยและคุณภาพชีวิต', badge: 'ปัสสาวะเล็ดราด', finding: 'พบความเสี่ยง' },
  nutrition: { label: 'ภาวะโภชนาการ', short: 'โภชนาการ', desc: 'ภาวะขาดสารอาหาร/น้ำหนักลดผิดปกติในผู้สูงอายุ', badge: 'น้ำหนักลดผิดปกติ', finding: 'พบความเสี่ยง' },
  depression: { label: 'ภาวะซึมเศร้า (2Q)', short: 'ซึมเศร้า', desc: 'คัดกรองเบื้องต้นด้วยแบบคัดกรอง 2 คำถาม (2Q)', badge: '2Q ผิดปกติ', finding: 'พบความเสี่ยง' },
};

const formatPeople = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)} ล้านคน` : `${n.toLocaleString()} คน`;

// Monthly snapshots written by scripts/fetch_screening_snapshot.mjs (30th of each month; 28th in February)
interface ScreeningSnapshot {
  fiscal_year: string;
  month: string; // YYYY-MM (CE)
  snapshot_date: string; // YYYY-MM-DD (CE, Bangkok)
  hdc_processed: string | null;
  provinces: ScreeningProvinceData[];
}
const SNAPSHOTS: ScreeningSnapshot[] = Object.values(
  import.meta.glob('../../data/screening-snapshots/*.json', { eager: true, import: 'default' }) as Record<string, ScreeningSnapshot>
).sort((a, b) => b.month.localeCompare(a.month));

// Whole-fiscal-year cumulative data from the same HDC table (finished years), keyed by fiscal year
const YEARLY_FILES: Record<string, ScreeningSnapshot> = Object.fromEntries(
  Object.values(
    import.meta.glob('../../data/screening-yearly/*.json', { eager: true, import: 'default' }) as Record<string, ScreeningSnapshot>
  ).map(s => [s.fiscal_year, s])
);

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thaiDate = (iso: string | null | undefined) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
};
const thaiMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${THAI_MONTHS[m - 1]} ${y + 543}`;
};
const YEARLY = 'YEARLY';
const SHOWN_FISCAL_YEARS = ['2568', '2569', '2570'];

// The 12 months of a Thai fiscal year (BE), October..September, as YYYY-MM (CE)
const fiscalMonths = (fiscalYearBE: string) => {
  const startCE = Number(fiscalYearBE) - 544; // October of the previous CE year
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((9 + i) % 12) + 1;
    const y = i < 3 ? startCE : startCE + 1;
    return `${y}-${String(m).padStart(2, '0')}`;
  });
};
const currentMonthKey = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit' }).format(new Date());
// Data is refreshed on the 30th of each month (28th in February)
const updateDayLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${m === 2 ? 28 : 30} ${THAI_MONTHS[m - 1]} ${y + 543}`;
};
// Next scheduled update (Bangkok): this month's update day if not yet passed, otherwise next month's
const nextUpdateLabel = () => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date())
    .split('-')
    .map(Number);
  const dayOf = (month: number) => (month === 2 ? 28 : 30);
  if (d < dayOf(m)) return updateDayLabel(`${y}-${String(m).padStart(2, '0')}`);
  const nm = m === 12 ? 1 : m + 1;
  const ny = m === 12 ? y + 1 : y;
  return updateDayLabel(`${ny}-${String(nm).padStart(2, '0')}`);
};

interface Tab3ScreeningProps {
  screeningByYear?: Record<string, any>;
  selectedZone?: string;
  selectedYear: string;
}

export const Tab3Screening: React.FC<Tab3ScreeningProps> = ({
  screeningByYear,
  selectedZone = 'ALL',
  selectedYear
}) => {
  const provincesByYearRecord = rawScreeningProvinces as unknown as Record<string, any>;

  // Fiscal years available: yearly datasets + years that have monthly snapshots (newest first)
  const yearOptions = useMemo(
    () =>
      Array.from(new Set([...Object.keys(provincesByYearRecord), ...Object.keys(YEARLY_FILES), ...SNAPSHOTS.map(s => s.fiscal_year)]))
        .filter(y => SHOWN_FISCAL_YEARS.includes(y))
        .sort()
        .reverse(),
    [provincesByYearRecord]
  );

  // Default: the newest fiscal year and its latest monthly snapshot
  const [dataYear, setDataYear] = useState<string>(() => yearOptions[0] || selectedYear);
  const monthOptions = useMemo(() => SNAPSHOTS.filter(s => s.fiscal_year === dataYear), [dataYear]);
  const hasYearly = Boolean(provincesByYearRecord[dataYear]);
  const [dataMonth, setDataMonth] = useState<string>(() => monthOptions[0]?.month || YEARLY);

  const changeYear = (year: string) => {
    setDataYear(year);
    const latest = SNAPSHOTS.find(s => s.fiscal_year === year);
    setDataMonth(latest ? latest.month : YEARLY);
  };

  const monthlySnapshot = dataMonth === YEARLY ? null : monthOptions.find(s => s.month === dataMonth) || null;
  // Year-only fiscal years (no monthly data): whole-year cumulative from HDC
  const yearlyFile = monthlySnapshot ? null : YEARLY_FILES[dataYear] || null;
  const activeSnapshot = monthlySnapshot || yearlyFile;
  const isYearOnly = monthOptions.length === 0;
  const dataAsOfLabel = monthlySnapshot
    ? `ข้อมูลสะสม ณ ${thaiDate(monthlySnapshot.snapshot_date)}`
    : 'ข้อมูลสะสมทั้งปีงบประมาณ';

  const currentProvinces: ScreeningProvinceData[] = useMemo(() => {
    if (activeSnapshot) return activeSnapshot.provinces;
    const raw = provincesByYearRecord[dataYear] || provincesByYearRecord['2569'] || provincesByYearRecord['2568'];
    if (Array.isArray(raw) && raw.length > 0) return raw as ScreeningProvinceData[];
    if (raw?.provinces && Array.isArray(raw.provinces) && raw.provinces.length > 0) return raw.provinces as ScreeningProvinceData[];
    const currentData = screeningByYear?.[dataYear] || screeningByYear?.['2569'] || screeningByYear?.['2568'];
    if (Array.isArray(currentData) && currentData.length > 0) return currentData as ScreeningProvinceData[];
    return (currentData as any)?.provinces || [];
  }, [dataYear, activeSnapshot, screeningByYear, provincesByYearRecord]);

  // Active risk metric filter
  const [activeMetric, setActiveMetric] = useState<ScreeningMetricKey>('vision');
  // Province scope filter: 'ALL' = whole zone (or whole country). Drives every section of this tab.
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'map' | 'table' | 'ranking'>('map');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [zoneFilter, setZoneFilter] = useState<string>(selectedZone || 'ALL');
  const [riskLevelFilter, setRiskLevelFilter] = useState<'ALL' | 'HOTSPOT' | 'LOW'>('ALL');
  const [sortBy, setSortBy] = useState<'risk_desc' | 'risk_cases_desc' | 'name_asc'>('risk_desc');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState<boolean>(false);

  // Keep in step with the global zone selector in the header
  useEffect(() => {
    setZoneFilter(selectedZone || 'ALL');
  }, [selectedZone]);

  const activeFilterCount =
    (zoneFilter !== 'ALL' ? 1 : 0) +
    (provinceFilter !== 'ALL' ? 1 : 0) +
    (riskLevelFilter !== 'ALL' ? 1 : 0) +
    (sortBy !== 'risk_desc' ? 1 : 0);

  const activeMetricCfg = METRIC_CONFIG[activeMetric];

  // Domain card ref list for accessible arrow-key focus management
  const domainRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const matchesZone = (p: ScreeningProvinceData, zone: string) => {
    if (zone === 'ALL') return true;
    const zNum = zone.replace(/^0+/, '');
    return p.zone_code === zone || p.zone === `เขตสุขภาพที่ ${zNum}`;
  };

  // Provinces inside the selected health zone (whole country when zone = ALL)
  const zoneProvinces = useMemo(
    () => currentProvinces.filter(p => matchesZone(p, zoneFilter)),
    [currentProvinces, zoneFilter]
  );

  // If the chosen province is not in the chosen zone (or this year), drop back to the whole zone
  useEffect(() => {
    if (provinceFilter !== 'ALL' && !zoneProvinces.some(p => p.province === provinceFilter)) {
      setProvinceFilter('ALL');
    }
  }, [zoneProvinces, provinceFilter]);

  const provinceOptions = useMemo(
    () => [...zoneProvinces].sort((a, b) => a.province.localeCompare(b.province, 'th')),
    [zoneProvinces]
  );

  // The area every summary on this tab describes: one province, one zone, or the whole country
  const scopeProvinces = useMemo(
    () => (provinceFilter !== 'ALL' ? zoneProvinces.filter(p => p.province === provinceFilter) : zoneProvinces),
    [zoneProvinces, provinceFilter]
  );

  const scopeLabel = useMemo(() => {
    if (provinceFilter !== 'ALL') return `จ.${provinceFilter}`;
    if (zoneFilter !== 'ALL') return `เขตสุขภาพที่ ${zoneFilter.replace(/^0+/, '')}`;
    return 'ทั่วประเทศ';
  }, [provinceFilter, zoneFilter]);

  const sumDomains = (list: ScreeningProvinceData[]) => {
    const totals = {} as Record<ScreeningMetricKey, { risk: number; screened: number; riskPct: number }>;
    (Object.keys(DOMAIN_INFO) as ScreeningMetricKey[]).forEach(key => {
      let risk = 0;
      let screened = 0;
      list.forEach(p => {
        risk += p.domains[key]?.risk || 0;
        screened += p.domains[key]?.screened || 0;
      });
      totals[key] = { risk, screened, riskPct: screened > 0 ? Number(((risk / screened) * 100).toFixed(1)) : 0 };
    });
    return totals;
  };

  // National averages for the selected year (summed from all 77 provinces)
  const nationalTotals = useMemo(() => sumDomains(currentProvinces), [currentProvinces]);
  const nationalAvg = nationalTotals[activeMetric].riskPct;

  // 9 domains for the current scope, ranked by risk prevalence
  const scope9Domains = useMemo(() => {
    const totals = sumDomains(scopeProvinces);
    return (Object.keys(DOMAIN_INFO) as ScreeningMetricKey[])
      .map(key => ({
        key,
        label: DOMAIN_INFO[key].label,
        desc: DOMAIN_INFO[key].desc,
        icon: DOMAIN_META[key].icon,
        screened: totals[key].screened,
        risk: totals[key].risk,
        riskPct: totals[key].riskPct,
      }))
      .sort((a, b) => b.riskPct - a.riskPct)
      .map((d, i) => ({ ...d, name: `${i + 1}. ${d.label}` }));
  }, [scopeProvinces]);

  const scopeMaxRiskPct = Math.max(1, ...scope9Domains.map(d => d.riskPct));
  const national9Domains = scope9Domains;

  const handleDomainKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let targetIndex = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      targetIndex = (index + 1) % national9Domains.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      targetIndex = (index - 1 + national9Domains.length) % national9Domains.length;
    } else if (e.key === 'Home') {
      e.preventDefault();
      targetIndex = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      targetIndex = national9Domains.length - 1;
    }

    if (targetIndex >= 0) {
      const nextDomain = national9Domains[targetIndex];
      setActiveMetric(nextDomain.key as ScreeningMetricKey);
      domainRefs.current[targetIndex]?.focus();
    }
  };

  const getMetricRiskPct = (p: ScreeningProvinceData): number => {
    return p.domains[activeMetric]?.risk_pct || 0;
  };

  const getMetricRiskCount = (p: ScreeningProvinceData): number => {
    return p.domains[activeMetric]?.risk || 0;
  };

  const filteredProvinces = useMemo(() => {
    let list = [...zoneProvinces];

    if (searchTerm.trim()) {
      const term = searchTerm.trim().toLowerCase();
      list = list.filter(p =>
        p.province.toLowerCase().includes(term) ||
        p.zone.toLowerCase().includes(term) ||
        p.top_risk_name.toLowerCase().includes(term)
      );
    }

    if (riskLevelFilter === 'HOTSPOT') {
      list = list.filter(p => getMetricRiskPct(p) > nationalAvg);
    } else if (riskLevelFilter === 'LOW') {
      list = list.filter(p => getMetricRiskPct(p) <= nationalAvg);
    }

    list.sort((a, b) => {
      if (sortBy === 'risk_desc') {
        return getMetricRiskPct(b) - getMetricRiskPct(a);
      }
      if (sortBy === 'risk_cases_desc') {
        return getMetricRiskCount(b) - getMetricRiskCount(a);
      }
      if (sortBy === 'name_asc') {
        return a.province.localeCompare(b.province, 'th');
      }
      return 0;
    });

    return list;
  }, [zoneProvinces, searchTerm, riskLevelFilter, sortBy, activeMetric, nationalAvg]);

  // Hotspot rankings are drawn from the selected zone (whole country when zone = ALL)
  const top5RiskProvinces = useMemo(() => {
    return [...zoneProvinces]
      .sort((a, b) => getMetricRiskPct(b) - getMetricRiskPct(a))
      .slice(0, 5);
  }, [zoneProvinces, activeMetric]);

  const bottom5RiskProvinces = useMemo(() => {
    return [...zoneProvinces]
      .filter(p => getMetricRiskPct(p) > 0)
      .sort((a, b) => getMetricRiskPct(a) - getMetricRiskPct(b))
      .slice(0, 5);
  }, [zoneProvinces, activeMetric]);

  const findProvince = (name: string) =>
    currentProvinces.find(p =>
      p.province === name ||
      (name === 'กรุงเทพฯ' && p.province === 'กรุงเทพมหานคร') ||
      (name === 'กรุงเทพมหานคร' && p.province === 'กรุงเทพฯ')
    );

  const selectedProvinceName = provinceFilter === 'ALL' ? '' : provinceFilter;
  const selectedProvince = useMemo(
    () => (provinceFilter === 'ALL' ? null : findProvince(provinceFilter) || null),
    [currentProvinces, provinceFilter]
  );

  // Selecting a province anywhere (map, table, hotspot list) re-scopes the whole tab
  const selectProvince = (name: string) => {
    const p = findProvince(name);
    if (!p) return;
    if (!matchesZone(p, zoneFilter)) setZoneFilter(p.zone_code);
    setProvinceFilter(p.province);
  };

  const changeZone = (zone: string) => {
    setZoneFilter(zone);
    setProvinceFilter('ALL');
  };

  const resetAllFilters = () => {
    setSearchTerm('');
    setZoneFilter('ALL');
    setProvinceFilter('ALL');
    setRiskLevelFilter('ALL');
    setSortBy('risk_desc');
  };

  const zoneOptions = [
    { code: 'ALL', name: 'ทุกเขตสุขภาพ (ทั่วประเทศ)' },
    { code: '01', name: 'เขตสุขภาพที่ 1 (ภาคเหนือตอนบน)' },
    { code: '02', name: 'เขตสุขภาพที่ 2 (ภาคเหนือตอนล่าง 1)' },
    { code: '03', name: 'เขตสุขภาพที่ 3 (ภาคเหนือตอนล่าง 2)' },
    { code: '04', name: 'เขตสุขภาพที่ 4 (ภาคกลางตอนบน)' },
    { code: '05', name: 'เขตสุขภาพที่ 5 (ภาคกลางตอนล่าง)' },
    { code: '06', name: 'เขตสุขภาพที่ 6 (ภาคตะวันออก)' },
    { code: '07', name: 'เขตสุขภาพที่ 7 (ภาคอีสานตอนกลาง)' },
    { code: '08', name: 'เขตสุขภาพที่ 8 (ภาคอีสานตอนบน)' },
    { code: '09', name: 'เขตสุขภาพที่ 9 (ภาคอีสานตอนล่าง 1)' },
    { code: '10', name: 'เขตสุขภาพที่ 10 (ภาคอีสานตอนล่าง 2)' },
    { code: '11', name: 'เขตสุขภาพที่ 11 (ภาคใต้ตอนบน)' },
    { code: '12', name: 'เขตสุขภาพที่ 12 (ภาคใต้ตอนล่าง)' },
    { code: '13', name: 'เขตสุขภาพที่ 13 (กรุงเทพมหานคร)' },
  ];

  // Zone-level aggregate shaped like a province record, so the risk inspector can show a zone/country scope
  const scopeAggregate = useMemo<ScreeningProvinceData>(() => {
    const domains = {} as Record<string, any>;
    scope9Domains.forEach(d => {
      domains[d.key] = { name: d.label, screened: d.screened, normal: d.screened - d.risk, risk: d.risk, risk_pct: d.riskPct };
    });
    return { province: scopeLabel, domains } as unknown as ScreeningProvinceData;
  }, [scope9Domains, scopeLabel]);

  const selectClass =
    'w-full bg-transparent text-[#17191c] font-normal focus:outline-none cursor-pointer text-sm min-h-[36px]';
  const selectBoxClass =
    'flex items-center bg-white border border-[#ececec] rounded-[16px] px-3.5 py-1.5 text-sm text-[#17191c] min-h-[44px] focus-within:border-[#17191c] transition-colors';

  const viewModeButtons = (size: 'sm' | 'lg') => (
    <div className="flex items-center gap-1.5">
      {([
        { mode: 'map', Icon: Map, label: size === 'lg' ? 'แผนที่ฮีทแมพ' : 'แผนที่' },
        { mode: 'table', Icon: ListFilter, label: size === 'lg' ? `ตาราง (${filteredProvinces.length} จังหวัด)` : `ตาราง (${filteredProvinces.length})` },
        { mode: 'ranking', Icon: Flame, label: size === 'lg' ? '5 อันดับ Hotspot' : '5 Hotspot' },
      ] as const).map(({ mode, Icon, label }) => (
        <button
          key={mode}
          onClick={() => setViewMode(mode)}
          className={`flex items-center gap-2 px-4 py-2 rounded-full ${size === 'lg' ? 'text-sm' : 'text-xs'} transition-all min-h-[44px] font-medium ${
            viewMode === mode ? 'bg-[#17191c] text-white' : 'text-[#5f6370] hover:text-[#17191c] border border-transparent'
          }`}
        >
          <Icon className={size === 'lg' ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-12 text-[#17191c]">
      {/* Editorial Section Header */}
      <TabHeader
        badge={`Health Risk Screening · การคัดกรองสุขภาพผู้สูงอายุ 9 ด้าน · ปีงบประมาณ ${dataYear}`}
        title="ความเสี่ยงต่อปัญหาสุขภาพ ผู้สูงอายุ 9 ด้าน"
        subtitle="วิเคราะห์ความชุกและตรวจจับพื้นที่เสี่ยงสูง (Risk Hotspots) ราย 77 จังหวัด จำแนกตาม 9 มิติสุขภาพสำคัญ"
        illustrationSrc={`${import.meta.env.BASE_URL}images/illustrations/tab-screening.webp`}
      />

      {/* FILTER TOOLBAR (top of tab): zone + province scope every section below */}
      <div className="bg-white rounded-[20px] shadow-[0_0_0_1px_rgba(4,23,43,0.05),0_20px_25px_-5px_rgba(0,0,0,0.1),0_8px_10px_-6px_rgba(0,0,0,0.1)] p-4 sm:p-5 space-y-4 !mt-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,0.8fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.2fr)] gap-3">
          {/* Fiscal year */}
          <label className="space-y-1 block">
            <span className="text-xs text-[#5f6370] font-medium block">ปีงบประมาณ</span>
            <div className={selectBoxClass}>
              <select value={dataYear} onChange={(e) => changeYear(e.target.value)} className={selectClass} aria-label="เลือกปีงบประมาณ">
                {yearOptions.map(y => (
                  <option key={y} value={y}>ปีงบ {y}</option>
                ))}
              </select>
            </div>
          </label>

          {/* Month (monthly snapshots: 30th of each month, 28th in February) */}
          <label className="space-y-1 block">
            <span className="text-xs text-[#5f6370] font-medium block">เดือน (ข้อมูลสะสม)</span>
            <div className={`${selectBoxClass} ${isYearOnly ? 'bg-[#f2f2f3] opacity-70' : ''}`}>
              <select
                value={dataMonth}
                onChange={(e) => setDataMonth(e.target.value)}
                className={`${selectClass} ${isYearOnly ? 'cursor-not-allowed' : ''}`}
                aria-label="เลือกเดือน"
                disabled={isYearOnly}
                title={isYearOnly ? 'ปีงบประมาณนี้แสดงเป็นยอดสะสมทั้งปี' : undefined}
              >
                {isYearOnly && <option value={YEARLY}>สะสมทั้งปีงบประมาณ</option>}
                {!isYearOnly && fiscalMonths(dataYear)
                  // Hide months before the first snapshot (no data can ever exist for them)
                  .filter(ym => ym >= monthOptions[monthOptions.length - 1].month)
                  .map(ym => {
                  const snap = monthOptions.find(s => s.month === ym);
                  const note = snap ? '' : ym > currentMonthKey() ? ` (รออัปเดต ${updateDayLabel(ym)})` : ' (ไม่มีข้อมูล)';
                  return (
                    <option key={ym} value={ym} disabled={!snap}>
                      {thaiMonth(ym)}{note}
                    </option>
                  );
                })}
              </select>
            </div>
          </label>

          {/* Zone */}
          <label className="space-y-1 block">
            <span className="text-xs text-[#5f6370] font-medium block">เขตสุขภาพ</span>
            <div className={selectBoxClass}>
              <MapPin className="w-4 h-4 text-[#5f6370] mr-2 shrink-0" />
              <select value={zoneFilter} onChange={(e) => changeZone(e.target.value)} className={selectClass} aria-label="เลือกเขตสุขภาพ">
                {zoneOptions.map(z => (
                  <option key={z.code} value={z.code}>{z.name}</option>
                ))}
              </select>
            </div>
          </label>

          {/* Province */}
          <label className="space-y-1 block">
            <span className="text-xs text-[#5f6370] font-medium block">จังหวัด</span>
            <div className={selectBoxClass}>
              <MapPin className="w-4 h-4 text-[#5d2a1a] mr-2 shrink-0" />
              <select value={provinceFilter} onChange={(e) => setProvinceFilter(e.target.value)} className={selectClass} aria-label="เลือกจังหวัด">
                <option value="ALL">
                  {zoneFilter === 'ALL' ? 'ทุกจังหวัด (77 จังหวัด)' : `ทุกจังหวัดในเขต (${zoneProvinces.length} จังหวัด)`}
                </option>
                {provinceOptions.map(p => (
                  <option key={p.province} value={p.province}>{p.province}</option>
                ))}
              </select>
            </div>
          </label>

          {/* Sort (tablet/desktop; mobile has it in the sheet) */}
          <label className="space-y-1 hidden sm:block">
            <span className="text-xs text-[#5f6370] font-medium block">การจัดเรียง</span>
            <div className={selectBoxClass}>
              <ArrowUpDown className="w-4 h-4 text-[#5f6370] mr-2 shrink-0" />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className={selectClass} aria-label="การจัดเรียง">
                <option value="risk_desc">ความเสี่ยงสูงสุด ➔ ต่ำสุด</option>
                <option value="risk_cases_desc">จำนวนผู้พบเสี่ยงมากสุด</option>
                <option value="name_asc">ชื่อจังหวัด (ก-ฮ)</option>
              </select>
            </div>
          </label>

          {/* Search */}
          <label className="space-y-1 block">
            <span className="text-xs text-[#5f6370] font-medium block">ค้นหาในตาราง</span>
            <div className="relative">
              <Search className="w-4 h-4 text-[#5f6370] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ชื่อจังหวัด เช่น เชียงใหม่, ขอนแก่น"
                className="w-full pl-10 pr-9 py-2.5 text-sm rounded-[16px] border border-[#ececec] focus:outline-none focus:border-[#17191c] bg-white transition-all text-[#17191c] placeholder-[#a3a6af] min-h-[44px]"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#5f6370] hover:text-[#17191c] min-h-[32px] min-w-[32px] flex items-center justify-center"
                  aria-label="ล้างคำค้นหา"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </label>
        </div>

        {/* Current scope + reset */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-[#5f6370]">
            <span>กำลังแสดงข้อมูล:</span>
            <span className="px-3 py-1 rounded-full bg-[#fbe1d1] text-[#5d2a1a] font-medium">{scopeLabel}</span>
            <span className="tabular-nums">ปีงบประมาณ {dataYear} · {dataAsOfLabel}</span>
            {activeSnapshot?.hdc_processed && (
              <span className="text-xs text-[#6b6f7a] tabular-nums">(HDC ประมวลผล {thaiDate(activeSnapshot.hdc_processed)})</span>
            )}
          </div>
          {activeFilterCount + (searchTerm ? 1 : 0) > 0 && (
            <button
              onClick={resetAllFilters}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#ececec] text-[#17191c] hover:bg-[#fafafb] text-xs font-medium min-h-[36px]"
            >
              <X className="w-3.5 h-3.5" />
              ล้างตัวกรองทั้งหมด
            </button>
          )}
        </div>

        {/* Desktop: risk level pills + view mode (>=1024px) */}
        <div className="hidden lg:flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#ececec] text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#5f6370] text-xs mr-1 font-medium">ระดับความเสี่ยง:</span>
            {([
              { key: 'ALL', label: `ทั้งหมด (${zoneProvinces.length})` },
              { key: 'HOTSPOT', label: `เสี่ยงสูงกว่าค่าเฉลี่ยชาติ (>${nationalAvg}%)` },
              { key: 'LOW', label: 'เสี่ยงต่ำกว่าค่าเฉลี่ยชาติ' },
            ] as const).map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setRiskLevelFilter(key)}
                className={`px-4 py-2 rounded-full transition-all min-h-[44px] flex items-center font-medium ${
                  riskLevelFilter === key
                    ? 'bg-[#17191c] text-white'
                    : 'bg-transparent border border-[#ececec] text-[#17191c] hover:bg-[#fafafb]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {viewModeButtons('lg')}
        </div>

        {/* Tablet: view mode (640px-1023px) */}
        <div className="hidden sm:flex lg:hidden items-center justify-end pt-3 border-t border-[#ececec]">
          {viewModeButtons('sm')}
        </div>

        {/* Mobile (<640px): more-filters sheet + view mode */}
        <div className="flex sm:hidden items-center justify-between gap-2 pt-3 border-t border-[#ececec]">
          <button
            onClick={() => setIsMobileFilterOpen(true)}
            className="flex-1 flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-full bg-[#17191c] text-white text-xs font-medium shadow-sm transition-all"
          >
            <Filter className="w-4 h-4" />
            <span>ตัวกรองเพิ่มเติม</span>
            {(riskLevelFilter !== 'ALL' ? 1 : 0) + (sortBy !== 'risk_desc' ? 1 : 0) > 0 && (
              <span className="w-5 h-5 rounded-full bg-[#5d2a1a] text-white text-[11px] flex items-center justify-center font-bold tabular-nums">
                {(riskLevelFilter !== 'ALL' ? 1 : 0) + (sortBy !== 'risk_desc' ? 1 : 0)}
              </span>
            )}
          </button>
          <div className="flex items-center gap-1">
            {([
              { mode: 'map', Icon: Map, label: 'แผนที่' },
              { mode: 'table', Icon: ListFilter, label: 'ตาราง' },
              { mode: 'ranking', Icon: Flame, label: 'Hotspot' },
            ] as const).map(({ mode, Icon, label }) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`p-2.5 rounded-full min-h-[44px] min-w-[44px] flex items-center justify-center transition-all ${
                  viewMode === mode ? 'bg-[#17191c] text-white' : 'border border-[#ececec] text-[#5f6370]'
                }`}
                title={label}
                aria-label={label}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        </div>

        {/* Mobile Bottom Sheet: sort + risk level */}
        <MobileBottomSheet
          isOpen={isMobileFilterOpen}
          onClose={() => setIsMobileFilterOpen(false)}
          title="ตัวกรองเพิ่มเติม"
          activeCount={(riskLevelFilter !== 'ALL' ? 1 : 0) + (sortBy !== 'risk_desc' ? 1 : 0)}
          onClear={() => {
            setRiskLevelFilter('ALL');
            setSortBy('risk_desc');
          }}
          onApply={() => setIsMobileFilterOpen(false)}
        >
          <div className="space-y-1.5">
            <label className="text-xs text-[#5f6370] font-medium block">การจัดเรียงลำดับ:</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full bg-[#f2f2f3] text-[#17191c] border border-[#ececec] rounded-[16px] px-3.5 py-2.5 text-sm min-h-[44px] focus:outline-none"
            >
              <option value="risk_desc">ความเสี่ยงสูงสุด ➔ ต่ำสุด</option>
              <option value="risk_cases_desc">จำนวนผู้พบเสี่ยงมากสุด</option>
              <option value="name_asc">ชื่อจังหวัด (ก-ฮ)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#5f6370] font-medium block">ระดับความเสี่ยง:</label>
            <div className="flex flex-col gap-2">
              {([
                { key: 'ALL', label: `ทั้งหมด (${zoneProvinces.length} จังหวัด)` },
                { key: 'HOTSPOT', label: `เสี่ยงสูงกว่าค่าเฉลี่ยชาติ (>${nationalAvg}%)` },
                { key: 'LOW', label: 'เสี่ยงต่ำกว่าค่าเฉลี่ยชาติ' },
              ] as const).map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => setRiskLevelFilter(key)}
                  className={`w-full min-h-[44px] px-4 py-2.5 rounded-2xl text-left text-sm font-medium transition-all ${
                    riskLevelFilter === key ? 'bg-[#17191c] text-white' : 'bg-[#f2f2f3] text-[#17191c] border border-[#ececec]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </MobileBottomSheet>
      </div>

      {/* Top 5 Risk KPI Cards for the current scope, ranked by prevalence */}
      <div className="kpi-grid">
        {scope9Domains.slice(0, 5).map((d, i) => (
          <KPICard
            key={`${scopeLabel}-${d.key}`}
            title={`ความเสี่ยงอันดับ ${i + 1}: ${DOMAIN_INFO[d.key].short}`}
            value={`${d.riskPct}%`}
            subtitle={`${DOMAIN_INFO[d.key].finding} ${formatPeople(d.risk)}`}
            badge={DOMAIN_INFO[d.key].badge}
            icon={d.icon}
            variant={i === 0 ? 'peach' : activeMetric === d.key ? 'selected' : 'neutral'}
            alwaysSpin={i === 0 ? true : undefined}
            onClick={() => setActiveMetric(d.key)}
          />
        ))}
      </div>

      {/* 9 DOMAINS SELECTOR SECTION (Compact) */}
      <section
        className="bg-[#f2f2f3] rounded-[24px] p-4 sm:p-6 space-y-4"
        style={{ overflow: 'visible', height: 'auto' }}
        aria-labelledby="domains-heading"
      >
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-full bg-[#fbe1d1] flex items-center justify-center text-[#5d2a1a] shrink-0 mt-0.5">
            <Layers className="w-4 h-4 stroke-[1.75]" />
          </div>
          <div className="space-y-0.5">
            <h3
              id="domains-heading"
              className="font-serif font-normal text-[#17191c] leading-[1.3]"
              style={{ fontSize: 'clamp(1.25rem, 1rem + 0.6vw, 1.625rem)' }}
            >
              เลือกมิติสุขภาพที่ต้องการเฝ้าระวังความเสี่ยง (9 ด้าน) · {scopeLabel}
            </h3>
            <p className="text-[0.9375rem] text-[#5f6370] leading-[1.4]">
              คลิกเลือกมิติเพื่อเปลี่ยนการแสดงผลบนแผนที่ ตาราง และอันดับ Hotspot
            </p>
          </div>
        </div>

        <div
          role="radiogroup"
          aria-label="เลือกมิติสุขภาพที่ต้องการเฝ้าระวังความเสี่ยง 9 ด้าน"
          className="domain-grid"
        >
          {scope9Domains.map((d, index) => {
            const isSelected = activeMetric === d.key;
            const meta = DOMAIN_META[d.key];
            return (
              <div key={d.key} className="domain-card-item">
                <DomainCard
                  name={d.name}
                  slug={meta?.slug || d.key}
                  icon={meta?.icon || d.icon}
                  riskPct={d.riskPct}
                  risk={d.risk}
                  screened={d.screened}
                  maxRiskPct={scopeMaxRiskPct}
                  isSelected={isSelected}
                  onClick={() => setActiveMetric(d.key)}
                  onKeyDown={(e) => handleDomainKeyDown(e, index)}
                  cardRef={(el) => { domainRefs.current[index] = el; }}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* VIEW MODE 1: RISK HEATMAP & PROVINCE RISK INSPECTOR */}
      {viewMode === 'map' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-5 items-stretch w-full">
          {/* Left: Risk Heatmap Map */}
          <div className="min-w-0 w-full h-full flex flex-col">
            <ThailandScreeningMap
              provinces={currentProvinces}
              selectedProvinceName={selectedProvinceName}
              onSelectProvince={(pName) => selectProvince(pName)}
              activeZone={zoneFilter}
              activeMetric={activeMetric}
              onChangeMetric={(m) => setActiveMetric(m)}
            />
          </div>

          {/* Right: Selected Province Risk Inspector */}
          <div className="min-w-0 w-full h-full flex flex-col">
            {selectedProvince ? (
              <div className="bg-[#f2f2f3] rounded-[24px] p-3 sm:p-3.5 flex flex-col justify-between gap-2 h-full">
                {/* Province Header */}
                <div className="flex items-start justify-between border-b border-[#ececec] pb-2 mb-0.5">
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-white text-[#5f6370] border border-[#ececec]">
                        {selectedProvince.zone}
                      </span>
                      <span className="text-xs text-[#6b6f7a]">รหัส {selectedProvince.province_code}</span>
                    </div>
                    <h3 className="text-[20px] sm:text-[22px] font-serif font-normal text-[#17191c] flex items-center gap-1.5 leading-tight">
                      <MapPin className="w-4 h-4 text-[#17191c]" />
                      จังหวัด{selectedProvince.province}
                    </h3>
                  </div>

                  <span className="px-2.5 py-1 rounded-full text-xs font-medium border border-[#ececec] bg-white text-[#5d2a1a] shrink-0">
                    เสี่ยงสูงสุด: {selectedProvince.top_risk_name}
                  </span>
                </div>

                {/* Key Risk Statistics for Selected Province */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 sm:px-3 sm:py-2.5 rounded-2xl bg-white border border-[#ececec]">
                    <span className="text-xs text-[#5f6370] block font-medium">ผู้พบความเสี่ยงรวมทุกมิติ</span>
                    <strong className="text-[19px] sm:text-[21px] font-serif font-normal text-[#17191c] tabular-nums block mt-0.5 leading-tight">
                      {selectedProvince.total_risk_cases.toLocaleString()} ราย
                    </strong>
                    <span className="text-[11px] text-[#6b6f7a] block mt-0.5">รวมทุกภาวะที่ตรวจพบ</span>
                  </div>

                  <div className="p-2.5 sm:px-3 sm:py-2.5 rounded-2xl bg-[#fbe1d1] text-[#5d2a1a] border-0">
                    <span className="text-xs text-[#5d2a1a] block font-medium">ความเสี่ยง ({activeMetricCfg.shortName.split(' ')[1]})</span>
                    <strong className="text-[19px] sm:text-[21px] font-serif font-normal text-[#5d2a1a] tabular-nums block mt-0.5 leading-tight">
                      {getMetricRiskPct(selectedProvince)}%
                    </strong>
                    <span className="text-[11px] text-[#5d2a1a]/90 block mt-0.5 truncate">
                      {getMetricRiskPct(selectedProvince) > nationalAvg
                        ? `สูงกว่าค่าเฉลี่ยชาติ (+${(getMetricRiskPct(selectedProvince) - nationalAvg).toFixed(1)}%)`
                        : `ต่ำกว่าค่าเฉลี่ยชาติ (-${(nationalAvg - getMetricRiskPct(selectedProvince)).toFixed(1)}%)`}
                    </span>
                  </div>
                </div>

                {/* Ranked 1-9 Grid List for 9 Risk Domains */}
                <div className="flex-1 flex flex-col justify-center">
                  <RankedDomainList
                    selectedProvince={selectedProvince}
                    activeMetric={activeMetric}
                    onSelectMetric={(metric) => setActiveMetric(metric)}
                  />
                </div>

                <div className="text-xs text-[#5f6370] bg-white p-2 sm:p-2.5 rounded-xl border border-[#ececec] flex items-center gap-2 mt-auto">
                  <Info className="w-4 h-4 text-[#17191c] shrink-0" />
                  <span>คลิกเลือกจังหวัดอื่น ๆ บนแผนที่ฮีทแมพเพื่อตรวจดูสถานการณ์ความเสี่ยงรายพื้นที่</span>
                </div>
              </div>
            ) : (
              <div className="bg-[#f2f2f3] rounded-[24px] p-3 sm:p-3.5 flex flex-col justify-between gap-2 h-full">
                <div className="flex items-start justify-between border-b border-[#ececec] pb-2 mb-0.5">
                  <div>
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-white text-[#5f6370] border border-[#ececec] inline-block mb-1">
                      {zoneFilter === 'ALL' ? 'ทั่วประเทศ' : 'ภาพรวมเขตสุขภาพ'}
                    </span>
                    <h3 className="text-[20px] sm:text-[22px] font-serif font-normal text-[#17191c] flex items-center gap-1.5 leading-tight">
                      <MapPin className="w-4 h-4 text-[#17191c]" />
                      {zoneFilter === 'ALL' ? 'ภาพรวมสุขภาพผู้สูงอายุไทย' : scopeLabel}
                    </h3>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-medium border border-[#ececec] bg-white text-[#5d2a1a] shrink-0 tabular-nums">
                    {zoneProvinces.length} จังหวัด
                  </span>
                </div>

                {/* Ranked 1-9 Grid List (National Overview Fallback) */}
                <div className="flex-1 flex flex-col justify-center">
                  <RankedDomainList
                    selectedProvince={scopeAggregate}
                    scopeLabel={scopeLabel}
                    activeMetric={activeMetric}
                    onSelectMetric={(metric) => setActiveMetric(metric)}
                  />
                </div>

                <div className="text-xs text-[#5f6370] bg-white p-2 sm:p-2.5 rounded-xl border border-[#ececec] flex items-center gap-2 mt-auto">
                  <Info className="w-4 h-4 text-[#17191c] shrink-0" />
                  <span>คลิกเลือกจังหวัดอื่น ๆ บนแผนที่ฮีทแมพเพื่อตรวจดูสถานการณ์ความเสี่ยงรายพื้นที่</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW MODE 2: FULL 77-PROVINCE RISK SURVEILLANCE TABLE */}
      {viewMode === 'table' && (
        <div className="bg-white rounded-[24px] border border-[#ececec] overflow-hidden w-full min-w-0">
          <div className="p-5 bg-[#fafafb] border-b border-[#ececec] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-normal text-[#17191c]">
                ตารางเฝ้าระวังพื้นที่เสี่ยงสุขภาพ · {zoneFilter === 'ALL' ? 'ทั่วประเทศ' : `เขตสุขภาพที่ ${zoneFilter.replace(/^0+/, '')}`} ({filteredProvinces.length} จังหวัด)
              </h3>
              <p className="text-xs text-[#777b86]">
                จัดอันดับตามความชุกของภาวะเสี่ยงในมิติ: <strong className="text-[#17191c] font-normal">{activeMetricCfg.name}</strong> (ค่าเฉลี่ยประเทศ: {nationalAvg}%)
              </p>
            </div>
            <span className="text-xs px-3 py-1 rounded-full bg-white border border-[#ececec] text-[#777b86] tabular-nums">
              ปีงบประมาณ {dataYear} · {dataAsOfLabel}
            </span>
          </div>

          {/* Mobile Scroll Hint */}
          <div className="flex sm:hidden items-center justify-end px-4 py-2 text-xs text-[#5f6370] bg-[#fafafb] border-b border-[#ececec]">
            <span>เลื่อนดูเพิ่มเติม →</span>
          </div>

          <div className="overflow-x-auto touch-scroll">
            <table className="w-full text-left text-base text-[#17191c] min-w-[760px]">
              <thead className="bg-[#fafafb] text-[#5f6370] font-medium text-sm border-b border-[#ececec] sticky top-0 z-20">
                <tr>
                  <th className="py-3.5 px-3 text-center sticky left-0 bg-[#fafafb] z-20 w-[60px]">อันดับ</th>
                  <th className="py-3.5 px-4 text-left sticky left-[60px] bg-[#fafafb] z-20 w-[120px] border-r border-[#ececec] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">จังหวัด</th>
                  <th className="py-3.5 px-4">เขตสุขภาพ</th>
                  <th className="py-3.5 px-4 text-right">ผู้พบเสี่ยง (คน)</th>
                  <th className="py-3.5 px-4 text-right">อัตราความเสี่ยง (%)</th>
                  <th className="py-3.5 px-4">ระดับความรุนแรงเทียบค่าเฉลี่ยชาติ</th>
                  <th className="py-3.5 px-4">มิติเสี่ยงสูงสุดประจำจังหวัด</th>
                  <th className="py-3.5 px-4 text-center">การจัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececec]">
                {filteredProvinces.length > 0 ? (
                  filteredProvinces.map((p, idx) => {
                    const rPct = getMetricRiskPct(p);
                    const rCount = getMetricRiskCount(p);
                    const isHigh = rPct > nationalAvg;
                    const isSelected = selectedProvinceName === p.province;

                    return (
                      <tr
                        key={p.province}
                        className={`hover:bg-[#fafafb] transition-colors h-[54px] group ${
                          isSelected ? 'bg-[#f2f2f3]' : ''
                        }`}
                      >
                        <td className={`py-3.5 px-3 text-center sticky left-0 z-10 w-[60px] ${isSelected ? 'bg-[#f2f2f3]' : 'bg-white group-hover:bg-[#fafafb]'}`}>
                          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-medium tabular-nums bg-[#f2f2f3] text-[#17191c]">
                            {idx + 1}
                          </span>
                        </td>
                        <td className={`py-3.5 px-4 font-medium text-[#17191c] text-base text-left sticky left-[60px] z-10 w-[120px] border-r border-[#ececec] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)] ${isSelected ? 'bg-[#f2f2f3]' : 'bg-white group-hover:bg-[#fafafb]'}`}>
                          จ.{p.province}
                        </td>
                        <td className="py-3.5 px-4 text-[#5f6370] text-sm">
                          {p.zone}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-[#17191c] text-base">
                          {rCount.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-medium text-[#5d2a1a] text-base tabular-nums">
                          {rPct}%
                        </td>
                        <td className="py-3.5 px-4 min-w-[150px]">
                          <div className="flex items-center gap-2">
                            <div className="w-full h-2 bg-[#f2f2f3] rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#5d2a1a]"
                                style={{ width: `${Math.min(100, (rPct / activeMetricCfg.maxScale) * 100)}%` }}
                              />
                            </div>
                            <span className="text-xs whitespace-nowrap text-[#5f6370] tabular-nums">
                              {isHigh ? 'สูงกว่าชาติ' : 'ต่ำกว่าชาติ'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#5f6370] text-sm">
                          <span>{p.top_risk_name}</span>{' '}
                          <span className="text-xs text-[#6b6f7a]">({p.top_risk_pct}%)</span>
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <button
                            onClick={() => {
                              selectProvince(p.province);
                              setViewMode('map');
                            }}
                            className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#fafafb] text-[#17191c] border border-[#ececec] text-xs font-medium transition-colors min-h-[44px]"
                          >
                            เจาะลึก →
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <TableEmptyRow
                    colSpan={8}
                    message="ไม่พบข้อมูลตามตัวกรองที่เลือก"
                    description="ลองปรับเปลี่ยนคำค้นหา หรือล้างตัวกรองเขตสุขภาพและระดับความเสี่ยง"
                    onReset={resetAllFilters}
                  />
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW MODE 3: TOP 5 RISK HOTSPOTS */}
      {viewMode === 'ranking' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
          {/* Top 5 Risk Hotspot Provinces in Active Domain */}
          <div className="bg-[#f2f2f3] p-6 rounded-[24px] space-y-4 min-w-0 w-full">
            <div className="flex items-center justify-between pb-3 border-b border-[#ececec]">
              <h3 className="font-medium text-[#17191c] text-base flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#5d2a1a]" />
                5 จังหวัดที่มีความเสี่ยงสูงสุด: {activeMetricCfg.name}
              </h3>
              <span className="text-xs text-[#5d2a1a] font-medium">พื้นที่เฝ้าระวังเข้มข้น</span>
            </div>

            <div className="space-y-3">
              {top5RiskProvinces.map((p, i) => {
                const rPct = getMetricRiskPct(p);
                const rCount = getMetricRiskCount(p);

                return (
                  <div
                    key={p.province}
                    onClick={() => {
                      selectProvince(p.province);
                      setViewMode('map');
                    }}
                    className="p-4 rounded-2xl bg-white border border-[#ececec] hover:border-[#17191c] transition-all cursor-pointer flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-full bg-[#17191c] text-white text-xs flex items-center justify-center shrink-0 tabular-nums font-medium">
                        {i + 1}
                      </span>
                      <div>
                        <div className="font-medium text-[#17191c] text-base">จ.{p.province}</div>
                        <span className="text-sm text-[#5f6370] tabular-nums">{p.zone} • พบกลุ่มเสี่ยง {rCount.toLocaleString()} คน</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-medium text-[#5d2a1a] text-lg tabular-nums leading-[1.35]">{rPct}%</span>
                      <span className="text-xs text-[#5f6370] block tabular-nums">
                        สูงกว่าค่าเฉลี่ย +{(rPct - nationalAvg).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5 Lowest Risk Provinces in Active Domain */}
          <div className="bg-[#f2f2f3] p-6 rounded-[24px] space-y-4 min-w-0 w-full">
            <div className="flex items-center justify-between pb-3 border-b border-[#ececec]">
              <h3 className="font-medium text-[#17191c] text-base flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#17191c]" />
                5 จังหวัดที่มีความเสี่ยงต่ำสุด: {activeMetricCfg.name}
              </h3>
              <span className="text-xs text-[#5f6370] font-medium">ความชุกต่ำสุด</span>
            </div>

            <div className="space-y-3">
              {bottom5RiskProvinces.map((p, i) => {
                const rPct = getMetricRiskPct(p);
                const rCount = getMetricRiskCount(p);

                return (
                  <div
                    key={p.province}
                    onClick={() => {
                      selectProvince(p.province);
                      setViewMode('map');
                    }}
                    className="p-4 rounded-2xl bg-white border border-[#ececec] hover:border-[#17191c] transition-all cursor-pointer flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-full bg-[#f2f2f3] text-[#17191c] text-xs flex items-center justify-center shrink-0 tabular-nums font-medium">
                        {i + 1}
                      </span>
                      <div>
                        <div className="font-medium text-[#17191c] text-base">จ.{p.province}</div>
                        <span className="text-sm text-[#5f6370] tabular-nums">{p.zone} • พบกลุ่มเสี่ยง {rCount.toLocaleString()} คน</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-medium text-[#17191c] text-lg tabular-nums leading-[1.35]">{rPct}%</span>
                      <span className="text-xs text-[#5f6370] block tabular-nums">
                        ต่ำกว่าค่าเฉลี่ย -{(nationalAvg - rPct).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Top Rank 9 Domains Overview: Horizontal Bars in #5d2a1a in descending order */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full">
        <div className="lg:col-span-7 min-w-0 w-full bg-[#f2f2f3] p-6 rounded-[24px]">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-base font-medium text-[#17191c]">
                ความชุกของภาวะเสี่ยง รายมิติการคัดกรอง 9 ด้าน ({scopeLabel})
              </h3>
              <p className="text-sm text-[#5f6370]">
                แท่งนอนสี #5d2a1a เรียงมากไปน้อย พร้อมตัวเลขกำกับ (% Risk Prevalence)
              </p>
            </div>
            <span className="text-xs px-3 py-1 rounded-full bg-white text-[#5f6370] border border-[#ececec]">
              WHO ICOPE
            </span>
          </div>

          <div className="h-[380px] sm:h-[400px] w-full mt-4 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={national9Domains} layout="vertical" margin={{ top: 5, right: 25, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#ececec" />
                <XAxis type="number" unit="%" tick={{ fontSize: 13, fill: '#5f6370', fontFamily: "'Inter', 'Noto Sans Thai', sans-serif" }} domain={[0, Math.max(18, Math.ceil(scopeMaxRiskPct + 2))]} />
                <YAxis dataKey="name" type="category" tick={{ fontSize: 13, fill: '#5f6370', fontFamily: "'Inter', 'Noto Sans Thai', sans-serif" }} width={150} />
                <Tooltip
                  cursor={{ fill: 'rgba(251, 225, 209, 0.4)' }}
                  wrapperStyle={{ zIndex: 1000 }}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const d = payload[0].payload;
                      return (
                        <div style={rechartsTooltipStyle} className="min-w-[220px]">
                          <div className="font-medium text-[#17191c] text-base mb-1.5 pb-1 border-b border-[#ececec]">
                            {d.name}
                          </div>
                          <div className="font-medium text-[#5d2a1a] text-base tabular-nums leading-[1.35]">
                            ความชุกของภาวะเสี่ยง: {d.riskPct}%
                          </div>
                          <div className="text-[#5f6370] text-sm mt-1 tabular-nums">
                            ผู้สูงอายุที่พบเสี่ยง: {Number(d.risk).toLocaleString()} คน
                          </div>
                          <div className="text-[#6b6f7a] text-xs mt-0.5 tabular-nums">
                            จากผู้ได้รับการคัดกรอง: {Number(d.screened).toLocaleString()} คน
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                {/* Horizontal bar in single color #5d2a1a as requested */}
                <Bar dataKey="riskPct" fill="#5d2a1a" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 min-w-0 w-full bg-[#f2f2f3] p-6 rounded-[24px] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-medium text-[#17191c]">สาระสำคัญสถานการณ์ความเสี่ยง · {scopeLabel}</h3>
              <span className="text-xs text-[#5f6370]">9 มิติหลัก</span>
            </div>
            <p className="text-sm text-[#5f6370] mb-4">สรุปจำนวนผู้สูงอายุที่ต้องได้รับการดูแลตามลำดับความชุก</p>

            <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
              {national9Domains.map((d, index) => (
                <div
                  key={d.name}
                  onClick={() => setActiveMetric(d.key as ScreeningMetricKey)}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border text-sm cursor-pointer transition-all ${
                    activeMetric === d.key
                      ? 'bg-[#17191c] text-white border-[#17191c]'
                      : 'bg-white border-[#ececec] text-[#17191c] hover:bg-[#fafafb]'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: CHART_PALETTE[index % CHART_PALETTE.length] }}></span>
                    <div>
                      <div className="font-medium text-base">{d.name}</div>
                      <div className={`text-xs ${activeMetric === d.key ? 'text-[#e8b9a0]' : 'text-[#5f6370]'}`}>{d.desc}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 ml-2">
                    <span className={`font-medium text-lg tabular-nums leading-[1.35] ${activeMetric === d.key ? 'text-[#fbe1d1]' : 'text-[#5d2a1a]'}`}>{d.riskPct}%</span>
                    <span className={`text-xs block tabular-nums ${activeMetric === d.key ? 'text-[#e8b9a0]' : 'text-[#5f6370]'}`}>{(d.risk / 1000).toFixed(0)}k คน</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* DATA UPDATE NOTE */}
      <div className="mt-12 pt-6 border-t border-[#ececec] text-sm text-[#5f6370] leading-[1.7] space-y-2">
        <div className="font-medium text-[#17191c] flex items-center gap-2">
          <Info className="w-4 h-4 text-[#17191c] shrink-0" />
          <span>หมายเหตุ: การอัปเดตข้อมูล</span>
        </div>
        <ul className="list-disc pl-6 space-y-1">
          <li>
            <span className="text-[#17191c]">แหล่งข้อมูล:</span> รายงานผลการคัดกรองสุขภาพผู้สูงอายุ 9 ด้าน (ตาราง s_aged9)
            ระบบคลังข้อมูลด้านการแพทย์และสุขภาพ (HDC) กระทรวงสาธารณสุข ผ่านบริการ MoPH Open Data
          </li>
          <li>
            <span className="text-[#17191c]">รอบการอัปเดต:</span> ระบบดึงข้อมูลอัตโนมัติทุกวันที่ 30 ของเดือน
            (เดือนกุมภาพันธ์ดึงวันที่ 28) เวลา 10:00 น. ·{' '}
            <span className="text-[#17191c] tabular-nums">อัปเดตครั้งถัดไป {nextUpdateLabel()}</span>
          </li>
        </ul>
        <div className="text-xs text-[#6b6f7a] pt-1 tabular-nums">
          * ข้อมูลที่แสดงอยู่: ปีงบประมาณ {dataYear} · {dataAsOfLabel}
          {activeSnapshot?.hdc_processed && ` (HDC ประมวลผล ${thaiDate(activeSnapshot.hdc_processed)})`}
        </div>
      </div>
    </div>
  );
};
