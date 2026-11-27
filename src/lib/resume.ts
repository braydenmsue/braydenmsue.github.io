import { existsSync } from "node:fs";
import { RESUME_FILE } from "../site";

/** URL of the resume PDF, or null if public/<RESUME_FILE> doesn't exist. */
// Builds run from the project root, so this resolves to public/<file>.
export const RESUME_URL = existsSync(`public/${RESUME_FILE}`) ? `/${RESUME_FILE}` : null;
