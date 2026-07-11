# Roadmap sample data (automotive demo)

Fictional **automotive** epics and feature requests for the Polaris OSS demo seed. Theme and program ids live in `frontend/src/constants/themes.ts` and `domains.ts` (automotive taxonomy).

## Layout

```
roadmap/sample/
  epics/<slug>.json
  feature-requests/<slug>.json
```

## Demo catalog

| Epic | Feature requests |
|------|------------------|
| Connected EV platform | Fleet battery health dashboard; Scheduled OTA firmware updates |
| In-car experience refresh | Voice control for climate and navigation; Wireless smartphone mirroring |

Regenerate `backend/data/json/roadmaps.json` from these files:

```bash
node backend/scripts/build-generic-roadmaps-seed.js
```

Validate JSON shape and FR criteria:

```bash
cd backend && npm run roadmap:validate
```

Mock tracker seed (`backend/data/mock-redmine/issues.json`) mirrors the same epics plus one extra backlog epic (803) and unlinked intake FRs (9001–9002).
