import type { Syllabus } from '../types';

const normalizeBoardName = (value: string) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const boardIdentity = (value: string) => {
   const normalized = normalizeBoardName(value);
   if (/pctb|punjab/.test(normalized)) return 'punjab';
   if (/fbise|federal/.test(normalized)) return 'federal';
   if (/kpk|khyberpakhtunkhwa/.test(normalized)) return 'kpk';
   if (/sindh/.test(normalized)) return 'sindh';
   return normalized;
};

export const boardsMatch = (left: string, right: string) => {
   const leftName = normalizeBoardName(left);
   const rightName = normalizeBoardName(right);
   if (!leftName || !rightName) return false;
   return leftName === rightName ||
      boardIdentity(left) === boardIdentity(right) ||
      leftName.includes(rightName) ||
      rightName.includes(leftName);
};

export const findSyllabusForBoard = <T extends Syllabus>(syllabuses: T[], boardName: string) =>
   syllabuses.find(syllabus => boardsMatch(syllabus.name, boardName));
