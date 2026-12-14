import { parseCal, serializeCal, type CalData } from "./lib/calibration";

export type DeviceFamily = "litevna" | "nanovna" | "librevna";
export type CalibrationProfiles = Record<string, string>;

export const familyForModel = (model: string | undefined | null): DeviceFamily | null => {
  if (!model) return null;
  const value = model.toLowerCase();
  if (value.includes("librevna")) return "librevna";
  if (value.includes("litevna")) return "litevna";
  if (value.includes("nanovna") || value.includes("nano vna")) return "nanovna";
  return null;
};

export const profileStorageKey = (family: DeviceFamily) => `webvna.calprofiles.v1.${family}`;
export const activeProfileStorageKey = (family: DeviceFamily) => `webvna.activecal.v2.${family}`;

export function readProfiles(family: DeviceFamily): CalibrationProfiles {
  try {
    const value = localStorage.getItem(profileStorageKey(family));
    if (!value) return {};
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch { return {}; }
}

export function writeProfiles(family: DeviceFamily, profiles: CalibrationProfiles): boolean {
  try { localStorage.setItem(profileStorageKey(family), JSON.stringify(profiles)); return true; }
  catch { return false; /* storage unavailable or full */ }
}

export function readActiveProfile(family: DeviceFamily): CalData | null {
  try {
    const value = localStorage.getItem(activeProfileStorageKey(family));
    return value ? parseCal(value) : null;
  } catch { return null; }
}

/** Returns false when the browser refused the write (quota, private mode) so callers can say so. */
export function writeActiveProfile(family: DeviceFamily, cal: CalData | null): boolean {
  try {
    if (cal) localStorage.setItem(activeProfileStorageKey(family), serializeCal(cal));
    else localStorage.removeItem(activeProfileStorageKey(family));
    return true;
  } catch { return false; }
}
