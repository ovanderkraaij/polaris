import {Release} from "@/classes/businessObjects";

export function useReleases() {

    const releaseNames = [
        {value: 0, label: 'Now', bgColor: '#059669'},
        {value: 1, label: 'Next', bgColor: '#D97706'},
        {value: 2, label: 'Later', bgColor: '#64748B'}
    ]

    const getReleaseColor = (index) => {
        const foundRelease = releaseNames.find(t => t.value === index);
        return foundRelease ? foundRelease.bgColor : "#ccc"; // Default to gray if not found
    };

    const getFirstThreeReleases = (releases: Release[]) => {
        if (!Array.isArray(releases)) return []; // Ensure releases is an array
        return releases.slice(0, 3); // Return only the first 3 releases
    };


    return { releaseNames, getReleaseColor, getFirstThreeReleases };
}