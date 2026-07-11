import {Release, Theme} from "@/classes/businessObjects";
import { themes } from "@/constants/themes";

export function useThemes() {
    const getThemeColor = (theme: string) => {
        const foundTheme = themes.find((t) => t.value === theme);
        return foundTheme ? foundTheme.color : "#ccc";
    };

    const getThemeBgColor = (theme: string) => {
        const foundTheme = themes.find((t) => t.value === theme);
        return foundTheme ? foundTheme.bgColor : "#ccc";
    };

    const getThemeLabel = (theme: string) => {
        const foundTheme = themes.find((t) => t.value === theme);
        return foundTheme ? foundTheme.label : "Unknown";
    };

    const getThemesWithInitiatives = (releases: Release[], allThemes: Theme[]) => {
        const themeSet = new Set<string>();

        releases.slice(0, 3).forEach(release => {
            release.initiatives.forEach(initiative => {
                initiative.themes.forEach(theme => {
                    themeSet.add(theme.value);
                });
            });
        });

        // Convert theme values to full theme objects
        return allThemes.filter(theme => themeSet.has(theme.value));
    };

    const getFilteredReleasesByTheme = (themeValue: string, releases) => {
        return releases.slice(0, 3).filter(release =>
            release.initiatives.some(initiative => initiative.themes.includes(themeValue))
        );
    };

    const getThemesFromFirstThreeReleases = (releases: Release[]) => {
        if (!Array.isArray(releases)) return new Set(); // Ensure releases is an array

        return new Set(
            releases.slice(0, 3) // Get the first three releases
                .flatMap(release => release.initiatives) // Extract all initiatives
                .flatMap(initiative => initiative.themes) // Extract themes from initiatives
        );
    };

    return {themes, getThemeColor, getThemeBgColor, getThemeLabel, getThemesWithInitiatives, getFilteredReleasesByTheme, getThemesFromFirstThreeReleases };
}
