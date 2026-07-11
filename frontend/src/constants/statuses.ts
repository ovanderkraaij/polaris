export const statuses = [
    {value: 0, label: "Product challenges", bgColor: "#F4E3AC"},
    {value: 1, label: "Problem discovery", bgColor: "#F5D06A"},
    {value: 2, label: "Pitch 1", bgColor: "#E8A598"},
    {value: 3, label: "Problem definition", bgColor: "#C8E6A0"},
    {value: 4, label: "Pitch 2", bgColor: "#D49A8A"},
    {value: 6, label: "PI planning", bgColor: "#9BB8E8"},
    {value: 7, label: "In delivery", bgColor: "#80CC3E"},
    {value: 9, label: "Released", bgColor: "#4A9BB8"},
];

/** Map retired lifecycle columns onto their replacements when loading saved roadmaps. */
export function normalizeLifecycleStatus(status: number): number {
    if (status === 5) return 6; // Solution development → PI planning
    if (status === 8) return 7; // Ready for release → In delivery
    return status;
}
