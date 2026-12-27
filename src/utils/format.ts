/**
 * Shared display/sorting helpers for curriculum labels ("Class 4", "Chapter 10: ...").
 */

/** Numeric-aware comparison so "Class 2" and "Chapter 2" sort before 10. */
export const naturalCompare = (a: any, b: any): number =>
   String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

/** Leading chapter/unit number: "Chapter 10: Sound" -> 10, "Unit 3" -> 3, "4. Kinematics" -> 4. */
export const extractUnitNumber = (value: any): number | null => {
   const s = String(value ?? '').trim();
   if (!s) return null;
   const prefixed = s.match(/^(?:chapter|ch|unit|lesson|module|part)\s*[#.:-]?\s*0*(\d+)/i);
   if (prefixed) return parseInt(prefixed[1], 10);
   const leading = s.match(/^0*(\d+)\s*[.):\-]/);
   if (leading) return parseInt(leading[1], 10);
   return null;
};

const defaultName = (item: any): string => String(item?.name ?? item ?? '');

/** Chapters/units first in numeric order, then any unnumbered ones alphabetically. */
export const sortChapters = <T = any>(items: T[], getName: (item: T) => string = defaultName): T[] =>
   [...(items || [])].sort((a, b) => {
      const aName = getName(a) || '';
      const bName = getName(b) || '';
      const aNum = extractUnitNumber(aName);
      const bNum = extractUnitNumber(bName);
      if (aNum !== null && bNum !== null && aNum !== bNum) return aNum - bNum;
      if (aNum !== null && bNum === null) return -1;
      if (aNum === null && bNum !== null) return 1;
      return naturalCompare(aName, bName);
   });

/** Natural alphabetical order (subjects, scheme names). */
export const sortByNaturalName = <T = any>(items: T[], getName: (item: T) => string = defaultName): T[] =>
   [...(items || [])].sort((a, b) => naturalCompare(getName(a), getName(b)));

/** Grade order: numeric class first (Class 1..12), unnumbered names last. */
export const sortGrades = <T = any>(items: T[], getName: (item: T) => string = defaultName): T[] =>
   [...(items || [])].sort((a, b) => {
      const aName = String(getName(a) ?? '');
      const bName = String(getName(b) ?? '');
      const aNum = parseInt(aName.replace(/[^0-9]/g, ''), 10);
      const bNum = parseInt(bName.replace(/[^0-9]/g, ''), 10);
      const aHasNum = Number.isFinite(aNum);
      const bHasNum = Number.isFinite(bNum);
      if (aHasNum && bHasNum && aNum !== bNum) return aNum - bNum;
      if (aHasNum && !bHasNum) return -1;
      if (!aHasNum && bHasNum) return 1;
      return naturalCompare(aName, bName);
   });

/**
 * Formats a grade for display without ever producing "Class Class 4".
 * "4" -> "Class 4", "Class 4" -> "Class 4", "Class Class 4" -> "Class 4".
 */
export const formatGradeLabel = (value: any): string => {
   const raw = String(value ?? '').trim().replace(/\s+/g, ' ');
   if (!raw) return '';
   const deduped = raw.replace(/^(class|grade)(\s+(?:class|grade))+/i, '$1');
   if (/^(class|grade)\b/i.test(deduped)) return deduped;
   if (/^\d+[a-z]?$/i.test(deduped)) return `Class ${deduped}`;
   return deduped;
};

/** Collapses duplicated grade prefixes before persisting ("Class Class 4" -> "Class 4"). */
export const normalizeGradeValue = (value: any): string => {
   return String(value ?? '').trim().replace(/\s+/g, ' ').replace(/^(class|grade)(\s+(?:class|grade))+/i, '$1');
};

export const slugify = (value: any): string =>
   String(value ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
