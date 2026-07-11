import { Release, Team } from "@/classes/businessObjects";

export const useTeams = (teams: Team[] = []) => {
    const getTeamLabel = (abb: string) =>
        teams.find((t) => t.abb === abb)?.label || abb;

    const getTeamColor = (abb: string) =>
        teams.find((t) => t.abb === abb)?.color || "#333";

    const getTeamBgColor = (abb: string) =>
        teams.find((t) => t.abb === abb)?.bgColor || "#eee";

    const getFilteredReleasesByTeam = (releases: Release[], selectedTeams: string[]) => {
        if (!selectedTeams.length) return releases;
        return releases.map(release => ({
            ...release,
            initiatives: release.initiatives?.filter(i => selectedTeams.includes(i.teamAbb))
        }));
    };

    const getTeamsFromFirstThreeReleases = (releases: Release[]) => {
        const tms = new Set<string>();
        releases.slice(0, 3).forEach((r, releaseIndex) => {
            r.initiatives?.forEach(i => {
                i.teams?.forEach(team => {
                    if (team) {
                        tms.add(team);
                    } else {
                    }
                });
            });
        });
        const result = Array.from(tms);
        return result;
    };

    return {
        getTeamLabel,
        getTeamColor,
        getTeamBgColor,
        getFilteredReleasesByTeam,
        getTeamsFromFirstThreeReleases
    };
};