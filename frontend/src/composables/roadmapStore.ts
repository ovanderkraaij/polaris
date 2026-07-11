import { reactive } from "vue";

export const store = reactive({
    selectedVersion: "master",
    versions: ["master"],
    personalCopy: null,

    setVersion(version: string) {
        this.selectedVersion = version;
    },

    createPersonalCopy(releases: any) {
        if (!releases || !Array.isArray(releases)) {
            console.error("❌ Error: Releases data is undefined or not an array");
            return; // Prevent error by stopping execution
        }

        this.personalCopy = JSON.parse(JSON.stringify(releases)); // Deep copy releases

        if (!this.versions.includes("personal")) {
            this.versions.push("personal");
        }
        this.setVersion("personal");

        console.log("✅ Personal copy created:", this.personalCopy);
    },

    savePersonalCopyAsMaster() {
        if (this.personalCopy) {
            console.log("✅ Master updated with personal copy:", this.personalCopy);
            this.setVersion("master");
        }
    },
});