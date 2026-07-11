import type { YearWeek } from '@/utils/isoWeek';

export type GanttChartWeek = YearWeek & { label: string };

export type GanttReleaseBandDto = {
    index: number;
    title: string;
    startYear: number;
    startWeek: number;
    endYear: number;
    endWeek: number;
    weeks: YearWeek[];
    dueDate: string | null;
};

export type GanttScheduleResponse = {
    provider: string;
    chartStartYear: number;
    chartStartWeek: number;
    chartEndYear: number;
    chartEndWeek: number;
    chartWeeks: GanttChartWeek[];
    releases: GanttReleaseBandDto[];
    fallbackBandWeeks: number;
};

export async function fetchGanttReleaseBands(
    releaseTitles: string[]
): Promise<GanttScheduleResponse> {
    const res = await fetch('/api/gantt/release-bands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ releaseTitles }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
    }
    return res.json() as Promise<GanttScheduleResponse>;
}
