import { readFileSync, writeFileSync } from "node:fs";
import { buildJointIndex } from "./schedule-tools.mjs";

const { groups } = JSON.parse(readFileSync("schedule.json", "utf8"));
writeFileSync("data/joint.json", JSON.stringify(buildJointIndex(groups)));
const subjects = new Set(Object.values(groups).flat().filter(l => l.type !== "Инфо").map(l => l.subject));
writeFileSync("data/subjects.json", JSON.stringify([...subjects].sort((a, b) => a.localeCompare(b, "ru"))));
