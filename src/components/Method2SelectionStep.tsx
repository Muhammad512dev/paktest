import React, { ReactNode } from 'react';
import { CurriculumIconFields, getCurriculumIcon } from './CurriculumSelectionCard';
import Method2SelectionCard from './Method2SelectionCard';

export interface Method2BreadcrumbItem {
   label: string;
   onClick?: () => void;
}

interface Method2SelectionStepProps<T extends { id: string; name: string } & CurriculumIconFields> {
   title: string;
   subtitle: string;
   items: T[];
   fallbackIcon: ReactNode;
   detailFor: (item: T) => string;
   onSelect: (item: T) => void;
   breadcrumb?: Method2BreadcrumbItem[];
   subjectCards?: boolean;
}

const Method2SelectionStep = <T extends { id: string; name: string } & CurriculumIconFields>({
   title, subtitle, items, fallbackIcon, detailFor, onSelect, breadcrumb = [], subjectCards = false
}: Method2SelectionStepProps<T>) => (
   <section>
      {!!breadcrumb.length && (
         <nav aria-label="Selection breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
            {breadcrumb.map((item, index) => (
               <React.Fragment key={`${item.label}-${index}`}>
                  {index > 0 && <span aria-hidden="true">›</span>}
                  {item.onClick
                     ? <button type="button" onClick={item.onClick} className="hover:text-indigo-700">{item.label}</button>
                     : <span className="text-slate-800">{item.label}</span>}
               </React.Fragment>
            ))}
         </nav>
      )}
      <div className="mb-6">
         <h1 className="text-2xl font-black text-slate-900 sm:text-3xl">{title}</h1>
         <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
      </div>
      {items.length ? (
         <div className={`grid gap-4 sm:gap-5 ${subjectCards ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}`}>
            {items.map((item, index) => (
               <Method2SelectionCard
                  key={item.id}
                  title={item.name}
                  detail={detailFor(item)}
                  imageUrl={getCurriculumIcon(item)}
                  fallbackIcon={fallbackIcon}
                  index={index}
                  variant={subjectCards ? 'subject' : 'gradient'}
                  onClick={() => onSelect(item)}
               />
            ))}
         </div>
      ) : (
         <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm font-semibold text-slate-500">
            No {title.toLowerCase()} are available in this curriculum yet.
         </div>
      )}
   </section>
);

export default Method2SelectionStep;
