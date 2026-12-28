import React, { ReactNode, useState } from 'react';
import { ArrowRight } from 'lucide-react';

const gradients = [
   'from-blue-500 to-indigo-600',
   'from-emerald-500 to-teal-600',
   'from-orange-400 to-rose-500',
   'from-pink-500 to-fuchsia-600',
   'from-cyan-500 to-blue-600',
   'from-amber-400 to-orange-500',
   'from-violet-500 to-purple-600',
   'from-teal-500 to-green-600'
];

interface Method2SelectionCardProps {
   title: string;
   detail?: string;
   imageUrl?: string;
   fallbackIcon: ReactNode;
   index: number;
   variant?: 'gradient' | 'subject';
   onClick: () => void;
}

const Method2SelectionCard: React.FC<Method2SelectionCardProps> = ({
   title, detail, imageUrl, fallbackIcon, index, variant = 'gradient', onClick
}) => {
   const [imageFailed, setImageFailed] = useState(false);
   const hasUrduTitle = /[\u0600-\u06ff]/.test(title);
   const image = imageUrl && !imageFailed
      ? <img src={imageUrl} alt="" onError={() => setImageFailed(true)} className="h-full w-full object-contain" loading="lazy" />
      : <span className="flex h-full w-full items-center justify-center">{fallbackIcon}</span>;

   if (variant === 'subject') {
      return (
         <button type="button" onClick={onClick} className="group flex min-h-36 items-center gap-4 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-all hover:-translate-y-1 hover:border-indigo-300 hover:shadow-lg">
            <span className="flex h-[110px] w-[80px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-indigo-50 text-indigo-600">{image}</span>
            <span className="min-w-0 flex-1">
               <span dir="auto" className={`block text-base font-black leading-snug text-slate-900 ${hasUrduTitle ? 'font-urdu' : ''}`}>{title}</span>
               {detail && <span className="mt-2 block text-xs font-bold text-slate-500">{detail}</span>}
            </span>
            <ArrowRight size={18} className="mr-1 shrink-0 text-indigo-500 opacity-0 transition-opacity group-hover:opacity-100" />
         </button>
      );
   }

   return (
      <button
         type="button"
         onClick={onClick}
         className={`group relative flex min-h-[230px] flex-col items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${gradients[index % gradients.length]} px-4 py-5 text-center text-white shadow-lg transition-all duration-200 hover:-translate-y-1 hover:shadow-xl`}
      >
         <span className="mb-3 flex h-[110px] w-[110px] items-center justify-center overflow-hidden rounded-2xl bg-white/95 p-2 text-indigo-600 shadow-md">{image}</span>
         <span className="text-lg font-black leading-tight">{title}</span>
         <span className="mt-1 text-[10px] font-black uppercase tracking-[0.18em] text-white/80">{detail || (variant === 'gradient' ? 'Syllabus' : '')}</span>
         <ArrowRight size={18} className="absolute right-4 top-1/2 -translate-y-1/2 opacity-0 transition-all group-hover:translate-x-1 group-hover:opacity-100" />
      </button>
   );
};

export default Method2SelectionCard;
