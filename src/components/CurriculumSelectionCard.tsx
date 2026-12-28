import React, { ReactNode } from 'react';

export interface CurriculumIconFields {
   logo?: string | null;
   logoUrl?: string | null;
   symbol?: string | null;
}

export const getCurriculumIcon = (item?: CurriculumIconFields | null) =>
   item?.logoUrl || item?.logo || item?.symbol || '';

interface CurriculumSelectionCardProps {
   title: string;
   detail?: string;
   imageUrl?: string;
   fallbackIcon: ReactNode;
   onClick: () => void;
   selected?: boolean;
}

const CurriculumSelectionCard: React.FC<CurriculumSelectionCardProps> = ({
   title,
   detail,
   imageUrl,
   fallbackIcon,
   onClick,
   selected = false
}) => (
   <button
      type="button"
      onClick={onClick}
      className={`group flex min-w-0 flex-col items-center rounded-3xl border-2 bg-white p-4 text-center shadow-[0_8px_24px_rgba(0,0,0,0.08)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_14px_32px_rgba(0,0,0,0.14)] sm:p-5 ${
         selected ? 'border-emerald-600 bg-emerald-50/60' : 'border-slate-100 hover:border-indigo-200'
      }`}
   >
      <span className="mb-3 flex h-[92px] w-[92px] items-center justify-center overflow-hidden rounded-[20px] bg-indigo-50 text-indigo-600 sm:h-[120px] sm:w-[120px]">
         {imageUrl
            ? <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
            : <span className="flex h-full w-full items-center justify-center">{fallbackIcon}</span>}
      </span>
      <span className="line-clamp-2 text-base font-black leading-snug text-slate-900 sm:text-lg">{title}</span>
      {detail && <span className="mt-1.5 line-clamp-2 text-xs font-medium text-slate-500">{detail}</span>}
   </button>
);

export default CurriculumSelectionCard;
